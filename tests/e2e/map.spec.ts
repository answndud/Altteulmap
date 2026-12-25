import { expect, test, type Page } from "@playwright/test";

import { pickSearchablePlace } from "./helpers/place";

const BOOTSTRAP_BOUNDS = {
  minLat: 37.553,
  maxLat: 37.585,
  minLng: 126.96,
  maxLng: 127.012,
};
const BOOTSTRAP_ZOOM = 14;
const SEOUL_BOUNDS = {
  minLat: 37.4133,
  maxLat: 37.7151,
  minLng: 126.7341,
  maxLng: 127.2693,
};

declare global {
  interface Window {
    __fakeMarkerTitles?: string[];
    __fakePanCount?: number;
    __moveFakeMap?: () => void;
  }
}

const FAKE_NAVER_SDK = `
  (() => {
    let box = { minLat: 37.553, maxLat: 37.585, minLng: 126.96, maxLng: 127.012 };
    const listeners = [];
    const live = new Set();
    window.__fakePanCount = 0;
    class LatLng { constructor(lat, lng) { this._lat = lat; this._lng = lng; } lat() { return this._lat; } lng() { return this._lng; } }
    class LatLngBounds { constructor(sw, ne) { this.sw = sw; this.ne = ne; } getMin() { return this.sw; } getMax() { return this.ne; } }
    class Point { constructor(x, y) { this.x = x; this.y = y; } }
    class Size { constructor(width, height) { this.width = width; this.height = height; } }
    class Map {
      getZoom() { return 14; }
      getCenter() { return new LatLng((box.minLat + box.maxLat) / 2, (box.minLng + box.maxLng) / 2); }
      getBounds() { return new LatLngBounds(new LatLng(box.minLat, box.minLng), new LatLng(box.maxLat, box.maxLng)); }
      panTo() { window.__fakePanCount += 1; }
      setCenter() {} setZoom() {} fitBounds() {} autoResize() {} destroy() {}
    }
    class Marker {
      constructor(options) { this.title = options.title; live.add(this); this.sync(); }
      setMap(map) { if (!map) live.delete(this); this.sync(); }
      sync() { window.__fakeMarkerTitles = [...live].map((marker) => marker.title); }
    }
    const Event = { addListener(target, name, handler) { if (target instanceof Map && name === "idle") listeners.push(handler); }, trigger() {} };
    window.naver = { maps: { LatLng, LatLngBounds, Point, Size, Map, Marker, Event } };
    window.__moveFakeMap = () => {
      box = { minLat: 37.4, maxLat: 37.42, minLng: 126.8, maxLng: 126.85 };
      listeners.forEach((handler) => handler());
    };
    window.__altteulmapNaverMapReady__?.();
  })();
`;

function parseCount(text: string | null | undefined) {
  const value = Number((text ?? "").replace(/[^\d]/g, ""));
  return Number.isFinite(value) ? value : 0;
}

async function getLatestShareCall(page: Page) {
  return page.evaluate(() => {
    const calls = (window as typeof window & {
      __shareCalls?: Array<{
        text?: string;
        title?: string;
        url?: string;
      }>;
    }).__shareCalls;

    return calls?.at(-1) ?? null;
  });
}

test("지도 map API는 클러스터 모드에서 숫자 클러스터만 반환한다", async ({ page }) => {
  const search = new URLSearchParams({
    minLat: String(SEOUL_BOUNDS.minLat),
    maxLat: String(SEOUL_BOUNDS.maxLat),
    minLng: String(SEOUL_BOUNDS.minLng),
    maxLng: String(SEOUL_BOUNDS.maxLng),
    zoom: "9",
  });
  const response = await page.request.get(`/api/places/map?${search.toString()}`);

  expect(response.ok()).toBeTruthy();

  const payload = (await response.json()) as {
    mapMarkers?: Array<{
      kind: string;
      placeCount?: number;
      previewPlaces?: unknown[];
    }>;
    markerMode?: "cluster" | "place";
  };

  expect(payload.markerMode === "cluster" || payload.markerMode === "place").toBeTruthy();
  expect(payload.mapMarkers?.length).toBeTruthy();

  if (payload.markerMode === "cluster") {
    expect(new Set(payload.mapMarkers?.map((marker) => marker.kind))).toEqual(
      new Set(["cluster"]),
    );
  }

  expect(
    payload.mapMarkers?.some(
      (marker) =>
        marker.kind === "cluster" &&
        Array.isArray(marker.previewPlaces) &&
        marker.previewPlaces.length > 0,
    ),
  ).toBe(true);
});

test("홈 첫 지도 요청은 종로 일대 bounds와 zoom을 사용한다", async ({ page }) => {
  const mapResponsePromise = page.waitForResponse((response) => {
    const url = new URL(response.url());

    return (
      url.pathname === "/api/places/map" &&
      url.searchParams.get("minLat") === String(BOOTSTRAP_BOUNDS.minLat) &&
      url.searchParams.get("maxLat") === String(BOOTSTRAP_BOUNDS.maxLat) &&
      url.searchParams.get("minLng") === String(BOOTSTRAP_BOUNDS.minLng) &&
      url.searchParams.get("maxLng") === String(BOOTSTRAP_BOUNDS.maxLng) &&
      url.searchParams.get("zoom") === String(BOOTSTRAP_ZOOM)
    );
  });

  await page.goto("/");
  await mapResponsePromise;
});

test("지도 SDK가 실패하면 사용자는 미리보기로 계속 장소를 확인할 수 있다", async ({ page }) => {
  await page.route("**/api/config/public", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ naverMapKeyId: "e2e-map-key" }),
    }),
  );
  await page.route("https://oapi.map.naver.com/**", (route) => route.abort());

  await page.goto("http://test.localhost:3107/");

  await expect(page.getByTestId("map-panel-shell")).toBeVisible();
  await expect(page.getByText("지도를 불러오지 못해 임시 미리보기로 표시합니다.")).toBeVisible();
});

test("지도 map API는 좁아진 클러스터 bounds에서 marker mode를 다시 계산한다", async ({ page }) => {
  const search = new URLSearchParams({
    minLat: String(SEOUL_BOUNDS.minLat),
    maxLat: String(SEOUL_BOUNDS.maxLat),
    minLng: String(SEOUL_BOUNDS.minLng),
    maxLng: String(SEOUL_BOUNDS.maxLng),
    zoom: "9",
  });
  const response = await page.request.get(`/api/places/map?${search.toString()}`);

  expect(response.ok()).toBeTruthy();

  const payload = (await response.json()) as {
    mapMarkers?: Array<{
      bounds?: typeof SEOUL_BOUNDS;
      kind: string;
      placeCount?: number;
    }>;
    markerMode?: "cluster" | "place";
  };
  const targetCluster = payload.mapMarkers
    ?.filter(
      (
        marker,
      ): marker is {
        bounds: typeof SEOUL_BOUNDS;
        kind: "cluster";
        placeCount: number;
      } =>
        marker.kind === "cluster" &&
        Boolean(marker.bounds) &&
        typeof marker.placeCount === "number",
    )
    .sort((left, right) => left.placeCount - right.placeCount)[0];

  if (!targetCluster) {
    test.skip(true, "seed data did not return a cluster marker");
    return;
  }

  const narrowedSearch = new URLSearchParams({
    minLat: String(targetCluster.bounds.minLat),
    maxLat: String(targetCluster.bounds.maxLat),
    minLng: String(targetCluster.bounds.minLng),
    maxLng: String(targetCluster.bounds.maxLng),
    zoom: "15",
  });
  const narrowedResponse = await page.request.get(
    `/api/places/map?${narrowedSearch.toString()}`,
  );

  expect(narrowedResponse.ok()).toBeTruthy();

  const narrowedPayload = (await narrowedResponse.json()) as {
    count: number;
    mapMarkers?: Array<{ kind: string }>;
    markerMode?: "cluster" | "place";
  };
  const expectedMarkerMode = narrowedPayload.count <= 160 ? "place" : "cluster";

  expect(narrowedPayload.markerMode).toBe(expectedMarkerMode);

  if (expectedMarkerMode === "place") {
    expect(new Set(narrowedPayload.mapMarkers?.map((marker) => marker.kind))).toEqual(
      new Set(["place"]),
    );
  } else {
    expect(
      narrowedPayload.mapMarkers?.some((marker) => marker.kind === "cluster"),
    ).toBe(true);
  }
});

test("지도 map API는 같은 viewport 중복 요청을 preview cache로 처리한다", async ({ page }) => {
  const search = new URLSearchParams({
    // 로컬 엣지 캐시는 실행 사이에도 남으므로, 매번 새 범위로 첫 요청이 비어 있게 한다.
    minLat: String(SEOUL_BOUNDS.minLat - Math.random() / 1_000),
    maxLat: String(SEOUL_BOUNDS.maxLat),
    minLng: String(SEOUL_BOUNDS.minLng),
    maxLng: String(SEOUL_BOUNDS.maxLng),
    zoom: "11",
  });
  const apiPath = `/api/places/map?${search.toString()}`;
  const firstResponse = await page.request.get(apiPath);
  const secondResponse = await page.request.get(apiPath);

  expect(firstResponse.ok()).toBeTruthy();
  expect(secondResponse.ok()).toBeTruthy();
  expect(["hit", "edge-hit"]).toContain(
    secondResponse.headers()["x-altteulmap-map-cache"],
  );
});

test("지도 검색, 상세 시트, 비회원 좋아요, 공유, 닫기 흐름", async ({ page }) => {
  await page.addInitScript(() => {
    (
      window as typeof window & {
        __shareCalls?: unknown[];
      }
    ).__shareCalls = [];
    Object.defineProperty(window.navigator, "share", {
      configurable: true,
      value: async (payload: unknown) => {
        (
          window as typeof window & {
            __shareCalls?: unknown[];
          }
        ).__shareCalls?.push(payload);
      },
    });
  });

  const place = await pickSearchablePlace(page);

  await page.goto("/");

  await expect(page.getByTestId("map-panel-shell")).toBeVisible();
  await expect(page.getByTestId("map-current-location-button")).toBeVisible();
  await expect(
    page.getByTestId("place-list").locator('[data-testid^="place-list-item-"]').first(),
  ).toBeVisible();

  await page.getByTestId("place-search-input").fill(place.name);
  await page.getByTestId("place-search-submit").click();

  const placeListItem = page.getByTestId(`place-list-item-${place.id}`);
  await expect(placeListItem).toBeVisible();

  const openButton = page.getByTestId(`place-list-item-open-${place.id}`);
  await openButton.focus();
  await openButton.press("Enter");

  const detailSheet = page.getByTestId("place-detail-sheet");
  await expect(detailSheet).toBeVisible();
  await expect(
    detailSheet.getByRole("heading", { name: place.name }),
  ).toBeVisible();

  const likeCount = page.getByTestId("reaction-like-count");
  const initialDetailLikeCount = parseCount(await likeCount.textContent());

  await page.getByTestId("reaction-like-button").click();
  await expect(likeCount).toHaveText(String(initialDetailLikeCount + 1));

  await page.getByTestId("place-detail-share-button").click();
  await expect(page.getByTestId("place-detail-share-message")).toHaveText(
    /공유 문구/,
  );
  await expect
    .poll(async () => (await getLatestShareCall(page))?.url ?? "")
    .toContain("source=detail_sheet");
  const detailSheetShareCall = await getLatestShareCall(page);
  expect(detailSheetShareCall?.title).toContain(place.name);
  expect(detailSheetShareCall?.title).toContain("원");

  await page.getByTestId("reaction-like-button").click();
  await expect(likeCount).toHaveText(String(initialDetailLikeCount));

  await page.getByTestId("place-detail-close").click();
  await expect(detailSheet).toBeHidden();
  await expect(page.getByTestId("map-panel-shell")).toBeVisible();
});

test("지도를 다시 불러와도 보던 상세가 닫히지 않는다", async ({ page }) => {
  await page.route("**/api/config/public", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ naverMapKeyId: "e2e-map-key" }),
    }),
  );
  // 실제 SDK 대신, 지도를 옮긴 것처럼 idle 이벤트를 낼 수 있는 최소 지도를 넣는다.
  await page.route("https://oapi.map.naver.com/**", (route) =>
    route.fulfill({
      contentType: "text/javascript",
      body: FAKE_NAVER_SDK,
    }),
  );
  await page.goto("http://test.localhost:3107/");

  const firstRow = page.locator('[data-testid^="place-list-item-open-"]').first();
  await expect(firstRow).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => window.__fakeMarkerTitles?.length ?? 0))
    .toBeGreaterThan(0);
  await firstRow.click();

  const detail = page.getByTestId("place-detail-sheet");
  await expect(detail).toBeVisible();
  const placeName = await detail.getByRole("heading", { level: 1 }).innerText();

  const refetch = page.waitForResponse((response) =>
    Number(new URL(response.url()).searchParams.get("maxLat") ?? 90) < 37.5,
  );
  await page.evaluate(() => window.__moveFakeMap?.());
  await refetch;

  await expect(detail.getByRole("heading", { level: 1 })).toHaveText(placeName);
  await expect
    .poll(() => page.evaluate(() => window.__fakeMarkerTitles?.join("|") ?? ""))
    .toContain(placeName);
  // 사용자가 옮긴 지도를 고른 가게로 도로 끌어오지 않는다.
  expect(await page.evaluate(() => window.__fakePanCount)).toBe(0);
});

test("품목을 고르면 그 품목 가격만 보이고, 같은 자리에서 가격을 보낼 수 있다", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByTestId("price-item-filter-gimbap").click();
  await expect(page).toHaveURL(/item=gimbap/);
  await expect(page.getByTestId("map-place-count")).toHaveText(/^김밥 \d+곳$/);

  await page.locator('[data-testid^="place-list-item-open-"]').first().click();
  await expect(page.getByTestId("price-distribution")).toBeVisible();
  await page.getByTestId("price-report-start").click();

  const send = page.getByTestId("price-report-send");
  await expect(send).toBeDisabled();
  await page.getByRole("button", { name: "달라졌어요" }).first().click();
  await expect(send).toBeDisabled();
  await page.keyboard.type("3700");
  await expect(send).toBeEnabled();
  await send.click();

  await expect(
    page.getByRole("heading", { name: "가격을 보냈습니다" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "가게로 돌아가기" }).click();
  await expect(page.getByTestId("place-detail-sheet")).toBeVisible();
  await page.getByTestId("place-detail-close").click();
  await expect(page.getByTestId("map-place-count")).toHaveText(/^김밥/);
});
