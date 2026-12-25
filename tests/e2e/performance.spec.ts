import "dotenv/config";

import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

import {
  ADMIN_EMAIL,
  ADMIN_PASSWORD,
  loginWithCredentials,
} from "./helpers/auth";
import type { WorkerMapPlacesResult } from "../../src/worker/places/places-read-types";

const PERFORMANCE_BUDGET_MS = {
  "map.initial_place_list_visible": 1_500,
  "map.refresh_to_place_list_visible": 1_000,
  "map.cluster_click_to_detail_or_marker_visible": 1_500,
  "admin.price_queue_visible": 1_500,
} satisfies Record<string, number>;

type PerformanceMeasurementName = keyof typeof PERFORMANCE_BUDGET_MS;

type PerformanceMeasurement = {
  name: PerformanceMeasurementName;
  durationMs: number;
};

// 첫 화면(종로 일대) 둘레만 묶어, 클러스터가 확대된 지도 칸 안에 놓이게 한다.
const CLUSTER_QUERY =
  "/api/places/map?scope=viewport&zoom=9&minLat=37.54&maxLat=37.598&minLng=126.94&maxLng=127.032";

async function measure(
  name: PerformanceMeasurementName,
  action: () => Promise<void>,
): Promise<PerformanceMeasurement> {
  const started = performance.now();

  await action();

  return {
    name,
    durationMs: Math.round(performance.now() - started),
  };
}

async function loadClusterFixture(request: APIRequestContext) {
  const response = await request.get(CLUSTER_QUERY);

  expect(response.ok()).toBeTruthy();

  const payload = (await response.json()) as WorkerMapPlacesResult;

  expect(payload.markerMode).toBe("cluster");
  expect(payload.mapMarkers.some((marker) => marker.kind === "cluster")).toBe(true);

  return payload;
}

async function installClusterFixtureRoute(
  page: Page,
  payload: WorkerMapPlacesResult,
) {
  let shouldServeClusterFixture = false;

  await page.route("**/api/places/map?**", async (route) => {
    if (!shouldServeClusterFixture) {
      await route.continue();
      return;
    }

    shouldServeClusterFixture = false;
    await route.fulfill({
      status: 200,
      contentType: "application/json; charset=utf-8",
      headers: {
        "x-altteulmap-map-cache": "perf-fixture",
      },
      body: JSON.stringify(payload),
    });
  });

  return () => {
    shouldServeClusterFixture = true;
  };
}

async function clickFirstViewportCluster(page: Page) {
  const clusterMarkers = page.locator('[data-marker-kind="cluster"]');
  const markerCount = await clusterMarkers.count();
  // 화면 왼쪽은 목록이 덮으므로 지도 칸 안에 있는 클러스터만 누른다.
  const mapBox = await page.getByTestId("map-panel-shell").boundingBox();

  expect(markerCount, "cluster fixture should render at least one marker").toBeGreaterThan(0);
  expect(mapBox, "map panel is required for cluster click selection").toBeTruthy();

  for (let index = 0; index < markerCount; index += 1) {
    const marker = clusterMarkers.nth(index);
    const box = await marker.boundingBox();

    if (!box || !mapBox) {
      continue;
    }

    const centerX = box.x + box.width / 2;
    const centerY = box.y + box.height / 2;
    const isInMap =
      centerX >= mapBox.x &&
      centerY >= mapBox.y &&
      centerX <= mapBox.x + mapBox.width &&
      centerY <= mapBox.y + mapBox.height;

    if (!isInMap) {
      continue;
    }

    await page.mouse.click(centerX, centerY);
    return;
  }

  throw new Error("No cluster marker was clickable inside the map.");
}

test("client interaction performance baseline", async ({ page }) => {
  test.setTimeout(45_000);

  const measurements: PerformanceMeasurement[] = [];
  const clusterPayload = await loadClusterFixture(page.request);
  const serveClusterFixtureOnce = await installClusterFixtureRoute(
    page,
    clusterPayload,
  );

  measurements.push(
    await measure("map.initial_place_list_visible", async () => {
      await page.goto("/");
      await expect(page.getByTestId("map-panel-shell")).toBeVisible();
      await expect(
        page
          .getByTestId("place-list")
          .locator('[data-testid^="place-list-item-"]')
          .first(),
      ).toBeVisible();
    }),
  );

  // 품목을 바꾼 결과가 화면에 반영됐는지 알 수 있게, 실제 응답의 첫 가게 이름만 바꿔 돌려준다.
  const refreshedName = "품목 반영 확인";

  measurements.push(
    await measure("map.refresh_to_place_list_visible", async () => {
      await page.route(
        "**/api/places/map?**",
        async (route) => {
          const response = await route.fetch();

          if (!response.ok()) {
            await route.fulfill({ response });
            return;
          }

          const payload = (await response.json()) as WorkerMapPlacesResult;
          payload.items[0].name = refreshedName;
          await route.fulfill({ response, json: payload });
        },
        { times: 1 },
      );
      const responsePromise = page.waitForResponse((response) =>
        response.url().includes("/api/places/map?"),
      );

      await page.getByTestId("price-item-filter-coffee").click();
      expect((await responsePromise).ok()).toBeTruthy();
      await expect(page.getByTestId("place-list")).toContainText(refreshedName);
    }),
  );

  measurements.push(
    await measure("map.cluster_click_to_detail_or_marker_visible", async () => {
      serveClusterFixtureOnce();
      // 품목 응답이 끝나기 전에 누르면 아래에서 그 응답을 확대 응답으로 잘못 읽는다.
      const fixtureResponsePromise = page.waitForResponse(
        (response) => response.headers()["x-altteulmap-map-cache"] === "perf-fixture",
      );
      await page.getByTestId("price-item-filter-all").click();
      await fixtureResponsePromise;

      await expect(page.locator('[data-marker-kind="cluster"]').first()).toBeVisible();

      // 클릭 전부터 있던 마커로 통과하지 않도록, 클릭이 일으킨 응답에만 있는 마커를 기다린다.
      const zoomedResponsePromise = page.waitForResponse((response) => {
        const url = new URL(response.url());

        return (
          url.pathname === "/api/places/map" &&
          Number(url.searchParams.get("zoom")) > 9
        );
      });
      await clickFirstViewportCluster(page);
      const zoomedResponse = await zoomedResponsePromise;

      expect(zoomedResponse.ok()).toBeTruthy();

      const fixtureIds = new Set(clusterPayload.mapMarkers.map((marker) => marker.id));
      const newMarker = ((await zoomedResponse.json()) as WorkerMapPlacesResult).mapMarkers.find(
        (marker) => !fixtureIds.has(marker.id),
      );

      expect(newMarker, "cluster click should load new markers").toBeDefined();
      await expect(page.getByTestId(`map-preview-marker-${newMarker?.id}`)).toBeVisible();
    }),
  );

  measurements.push(
    await measure("admin.price_queue_visible", async () => {
      await loginWithCredentials(page, {
        callbackUrl: "/admin/prices",
        email: ADMIN_EMAIL,
        password: ADMIN_PASSWORD,
      });
      await expect(page.getByTestId("admin-price-report-list")).toBeVisible();
    }),
  );

  for (const measurement of measurements) {
    const budgetMs = PERFORMANCE_BUDGET_MS[measurement.name];

    expect(
      measurement.durationMs,
      `${measurement.name} exceeded ${budgetMs}ms budget`,
    ).toBeLessThanOrEqual(budgetMs);
  }

  console.info(
    `[client-performance] ${JSON.stringify(
      {
        measuredAt: new Date().toISOString(),
        budgetsMs: PERFORMANCE_BUDGET_MS,
        baseURL: page.url().replace(/\/admin\/prices.*/, ""),
        measurements,
      },
      null,
      2,
    )}`,
  );
});
