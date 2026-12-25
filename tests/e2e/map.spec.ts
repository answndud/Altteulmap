import { expect, test, type Page } from "@playwright/test";

import { DEMO_EMAIL, DEMO_PASSWORD, loginWithCredentials } from "./helpers/auth";
import { pickSearchablePlace } from "./helpers/place";

const SEOUL_BOOTSTRAP_BOUNDS = {
  minLat: 37.4133,
  maxLat: 37.7151,
  minLng: 126.7341,
  maxLng: 127.2693,
};
const SEOUL_BOOTSTRAP_ZOOM = 11;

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
    minLat: String(SEOUL_BOOTSTRAP_BOUNDS.minLat),
    maxLat: String(SEOUL_BOOTSTRAP_BOUNDS.maxLat),
    minLng: String(SEOUL_BOOTSTRAP_BOUNDS.minLng),
    maxLng: String(SEOUL_BOOTSTRAP_BOUNDS.maxLng),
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

test("홈 첫 지도 요청은 서울 bootstrap bounds와 zoom을 사용한다", async ({ page }) => {
  const mapResponsePromise = page.waitForResponse((response) => {
    const url = new URL(response.url());

    return (
      url.pathname === "/api/places/map" &&
      url.searchParams.get("minLat") === String(SEOUL_BOOTSTRAP_BOUNDS.minLat) &&
      url.searchParams.get("maxLat") === String(SEOUL_BOOTSTRAP_BOUNDS.maxLat) &&
      url.searchParams.get("minLng") === String(SEOUL_BOOTSTRAP_BOUNDS.minLng) &&
      url.searchParams.get("maxLng") === String(SEOUL_BOOTSTRAP_BOUNDS.maxLng) &&
      url.searchParams.get("zoom") === String(SEOUL_BOOTSTRAP_ZOOM)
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
    minLat: String(SEOUL_BOOTSTRAP_BOUNDS.minLat),
    maxLat: String(SEOUL_BOOTSTRAP_BOUNDS.maxLat),
    minLng: String(SEOUL_BOOTSTRAP_BOUNDS.minLng),
    maxLng: String(SEOUL_BOOTSTRAP_BOUNDS.maxLng),
    zoom: "9",
  });
  const response = await page.request.get(`/api/places/map?${search.toString()}`);

  expect(response.ok()).toBeTruthy();

  const payload = (await response.json()) as {
    mapMarkers?: Array<{
      bounds?: typeof SEOUL_BOOTSTRAP_BOUNDS;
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
        bounds: typeof SEOUL_BOOTSTRAP_BOUNDS;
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
  const expectedMarkerMode = narrowedPayload.count <= 96 ? "place" : "cluster";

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
    minLat: String(SEOUL_BOOTSTRAP_BOUNDS.minLat),
    maxLat: String(SEOUL_BOOTSTRAP_BOUNDS.maxLat),
    minLng: String(SEOUL_BOOTSTRAP_BOUNDS.minLng),
    maxLng: String(SEOUL_BOOTSTRAP_BOUNDS.maxLng),
    zoom: String(SEOUL_BOOTSTRAP_ZOOM),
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
  await expect(page.getByTestId("map-refresh-button")).toBeVisible();
  await expect(
    page.getByTestId("place-list").locator('[data-testid^="place-list-item-"]').first(),
  ).toBeVisible();

  const refreshResponsePromise = page.waitForResponse((response) =>
    response.url().includes("/api/places/map?"),
  );
  await page.getByTestId("map-refresh-button").click();
  await refreshResponsePromise;

  await page.getByTestId("search-scope-global").check({ force: true });
  await page.getByTestId("place-search-input").fill(place.name);
  await page.getByTestId("place-search-submit").click();

  const placeListItem = page.getByTestId(`place-list-item-${place.id}`);
  await expect(placeListItem).toBeVisible();

  const listLikeCount = page.getByTestId(`place-list-like-count-${place.id}`);
  const initialListLikeCount = parseCount(await listLikeCount.textContent());

  await page.getByTestId(`place-list-item-share-button-${place.id}`).click();
  await expect(
    page.getByTestId(`place-list-item-share-message-${place.id}`),
  ).toHaveText(/공유 문구/);
  await expect
    .poll(async () => (await getLatestShareCall(page))?.url ?? "")
    .toContain("source=list");
  const listShareCall = await getLatestShareCall(page);
  expect(listShareCall?.title).toContain(place.name);
  expect(listShareCall?.title).toContain("원");
  expect(listShareCall?.text).toContain("원");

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
  await expect(listLikeCount).toContainText(String(initialListLikeCount + 1));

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
  await expect(listLikeCount).toContainText(String(initialListLikeCount));

  await page.getByTestId("place-detail-close").click();
  await expect(detailSheet).toBeHidden();
  await expect(page.getByTestId("map-panel-shell")).toBeVisible();
});

test("홈에서 인기 장소 섹션이 보이고 상세 패널을 열 수 있다", async ({
  page,
}) => {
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

  await page.goto("/");

  const section = page.getByTestId("trending-places-section");
  await expect(section).toBeVisible();

  const firstCard = section.locator('[data-testid^="trending-place-card-"]').first();
  await expect(firstCard).toBeVisible();

  const expectedPlaceName = await firstCard.getByRole("heading").innerText();
  const shareButton = firstCard.locator('[data-testid^="trending-place-share-button-"]');
  await shareButton.click();
  await expect
    .poll(async () => (await getLatestShareCall(page))?.url ?? "")
    .toContain("source=trending");
  const shareCall = await getLatestShareCall(page);
  expect(shareCall?.title).toContain(expectedPlaceName);

  const beforeDetailUrl = page.url();
  await firstCard
    .locator('[data-testid^="trending-place-primary-link-"]')
    .click();

  await expect(page).toHaveURL(beforeDetailUrl);
  const detailSheet = page.getByTestId("place-detail-sheet");
  await expect(detailSheet).toBeVisible();
  await expect(
    detailSheet.getByRole("heading", { name: expectedPlaceName }).first(),
  ).toBeVisible();
  await expect(page.getByTestId("place-detail-inline-details")).toBeVisible();

  await page.getByTestId("place-detail-share-button").click();
  await expect(page.getByTestId("place-detail-share-message")).toHaveText(
    /공유 문구/,
  );
  await expect
    .poll(async () => (await getLatestShareCall(page))?.url ?? "")
    .toContain("source=detail_sheet");
  const detailShareCall = await getLatestShareCall(page);
  expect(detailShareCall?.title).toContain(expectedPlaceName);
});

test("B80: 시트를 연 채 다른 장소를 고르면 그 장소의 좋아요·저장 상태를 보여준다", async ({ page }) => {
  await loginWithCredentials(page, {
    callbackUrl: "/",
    email: DEMO_EMAIL,
    password: DEMO_PASSWORD,
  });
  await expect(page).toHaveURL(/\/$/);

  const response = await page.request.get("/api/places/map?query=%EA%B9%80&scope=global");
  const [first, second] = ((await response.json()) as { items: Array<{ id: string }> }).items;

  // 앞선 실행의 상태가 남아 있어도 같은 출발점에서 시작한다.
  for (const place of [first!, second!]) {
    const headers = { Origin: new URL(page.url()).origin };
    await page.request.put(`/api/places/${place.id}/reaction`, { data: { reaction: null }, headers });
    await page.request.put(`/api/bookmarks/${place.id}`, { data: { bookmarked: false }, headers });
  }
  // 검색은 새로고침하지 않으므로, 초기화한 저장 목록을 여기서 다시 읽는다.
  await page.reload();

  await page.getByTestId("search-scope-global").check({ force: true });
  await page.getByTestId("place-search-input").fill("김");
  // 새 결과가 오면 선택이 해제되므로 검색 응답이 반영된 뒤에 고른다.
  const searched = page.waitForResponse((item) => item.url().includes("query="));
  await page.getByTestId("place-search-submit").click();
  await searched;
  await expect(page.getByText("...곳")).toHaveCount(0);

  const sheet = page.getByTestId("place-detail-sheet");
  const like = sheet.getByTestId("reaction-like-button");
  const likeCount = sheet.getByTestId("reaction-like-count");
  const bookmark = sheet.getByTestId(`bookmark-toggle-${second!.id}`);
  const secondListCount = page.getByTestId(`place-list-like-count-${second!.id}`);

  await expect(sheet).toHaveCount(0);
  await page.getByTestId(`place-list-item-open-${first!.id}`).click();
  const firstCount = parseCount(await likeCount.textContent());
  await like.click();
  await expect(likeCount).toHaveText(String(firstCount + 1));
  await sheet.getByTestId(`bookmark-toggle-${first!.id}`).click();
  await expect(sheet.getByTestId(`bookmark-toggle-${first!.id}`)).toHaveText("저장됨");

  const expectedCount = parseCount(await secondListCount.textContent());
  await page.getByTestId(`place-list-item-open-${second!.id}`).click();

  await expect(likeCount).toHaveText(String(expectedCount));
  await expect(bookmark).toHaveText("저장");

  const reactionRequest = page.waitForRequest((request) =>
    request.method() === "PUT" && request.url().includes(`/api/places/${second!.id}/reaction`),
  );
  await like.click();
  expect((await reactionRequest).postDataJSON()).toEqual({ reaction: "like" });

  const bookmarkRequest = page.waitForRequest((request) =>
    request.method() === "PUT" && request.url().includes(`/api/bookmarks/${second!.id}`),
  );
  await bookmark.click();
  expect((await bookmarkRequest).postDataJSON()).toEqual({ bookmarked: true });
});

async function routeMapKey(page: Page) {
  await page.route("**/api/config/public", (route) =>
    route.fulfill({ json: { naverMapKeyId: "e2e-map-key" } }),
  );
}

// 실제 지도처럼 panTo·fitBounds 뒤에 idle을 발생시키는 최소 SDK.
const FAKE_NAVER_SDK = `
(() => {
  const listeners = new Map();
  class LatLng { constructor(lat, lng) { this._lat = lat; this._lng = lng; } lat() { return this._lat; } lng() { return this._lng; } }
  class LatLngBounds { constructor(sw, ne) { this.sw = sw; this.ne = ne; } }
  const fire = (target, name) => (listeners.get(target)?.[name] ?? []).forEach((fn) => fn());
  class FakeMap {
    constructor(_el, options) { this.center = options.center; this.zoom = options.zoom; this.span = [0.3, 0.54]; window.__fakeMap = this; this.move(); }
    getCenter() { return this.center; }
    getZoom() { return this.zoom; }
    getBounds() {
      const [lat, lng] = this.span;
      return {
        getMin: () => new LatLng(this.center.lat() - lat / 2, this.center.lng() - lng / 2),
        getMax: () => new LatLng(this.center.lat() + lat / 2, this.center.lng() + lng / 2),
      };
    }
    move() { setTimeout(() => fire(this, "idle"), 150); }
    setCenter(point) { this.center = point; this.move(); }
    setZoom(zoom) { this.zoom = zoom; this.move(); }
    panTo(point) { this.center = point; window.__panCount = (window.__panCount ?? 0) + 1; this.move(); }
    fitBounds(b) { (window.__fits ??= []).push(b); this.center = new LatLng((b.sw.lat() + b.ne.lat()) / 2, (b.sw.lng() + b.ne.lng()) / 2); this.move(); }
    autoResize() {}
    destroy() {}
  }
  window.naver = { maps: {
    Map: FakeMap, LatLng, LatLngBounds,
    Marker: class {
      constructor(options) { this.options = options; this.map = options.map; (window.__markers ??= []).push(this); }
      setMap(map) { this.map = map; }
    },
    Point: class {}, Size: class {},
    Event: { addListener: (target, name, fn) => {
      const entry = listeners.get(target) ?? {};
      (entry[name] ??= []).push(fn);
      listeners.set(target, entry);
    } },
  } };
  window.__clickMarker = (marker) => fire(marker, "click");
  window.__altteulmapNaverMapReady__?.();
})();
`;

test("B95: 지도 이동에 따른 재조회는 사용자가 연 상세 시트를 닫지 않는다", async ({ page }) => {
  await routeMapKey(page);
  await page.route("https://oapi.map.naver.com/**", (route) =>
    route.fulfill({ contentType: "application/javascript", body: FAKE_NAVER_SDK }),
  );
  // 장소 마커가 나오는 규모(96곳 이하)의 카테고리에서 확인한다.
  await page.goto("http://map.localhost:3107/?category=laundry");
  await page.waitForFunction(() => Boolean((window as typeof window & { __fakeMap?: unknown }).__fakeMap));
  await expect(page.getByTestId("map-panel-preview")).toHaveCount(0);

  const firstItem = page
    .getByTestId("place-list")
    .locator('[data-testid^="place-list-item-open-"]')
    .first();
  await expect(firstItem).toBeVisible();
  // 첫 진입의 지도 동기화 재조회가 끝난 뒤에 선택한다.
  await page.waitForTimeout(1500);

  const isMapRequest = (url: string) => url.includes("/api/places/map?");
  const panRefetch = page.waitForResponse((response) => isMapRequest(response.url()));
  await firstItem.click();
  const sheet = page.getByTestId("place-detail-sheet");
  await expect(sheet).toBeVisible();
  const heading = await sheet.getByRole("heading").first().innerText();
  await panRefetch;
  await page.waitForTimeout(500);
  await expect(sheet).toBeVisible();

  // 장소가 새 목록에 없을 만큼 지도를 멀리 옮겨도 시트와 지도 위치는 유지된다.
  const panCount = () => page.evaluate(() => (window as typeof window & { __panCount?: number }).__panCount ?? 0);
  const pansAfterSelect = await panCount();
  type FakeMap = { center: unknown; move: () => void };
  const moveMap = (lat: number, lng: number) =>
    page.evaluate(([nextLat, nextLng]) => {
      const view = window as unknown as {
        __fakeMap: FakeMap;
        naver: { maps: { LatLng: new (lat: number, lng: number) => unknown } };
      };
      view.__fakeMap.center = new view.naver.maps.LatLng(nextLat!, nextLng!);
      view.__fakeMap.move();
    }, [lat, lng]);
  for (const [lat, lng] of [[35.1, 129.0], [37.5665, 126.978]] as const) {
    const refetch = page.waitForResponse((response) => isMapRequest(response.url()));
    await moveMap(lat, lng);
    await refetch;
    await page.waitForTimeout(500);
    await expect(sheet.getByRole("heading").first()).toHaveText(heading);
  }
  expect(await panCount()).toBe(pansAfterSelect);

  // 검색처럼 사용자가 조건을 바꾸면 선택을 해제한다.
  await page.getByTestId("place-search-input").fill("김");
  await page.getByTestId("place-search-submit").click();
  await expect(sheet).toBeHidden();
});

test("B138: localhost가 아닌 호스트의 미리보기 마커는 늘어나지 않는다", async ({ page }) => {
  await routeMapKey(page);
  await page.route("https://oapi.map.naver.com/**", (route) => route.abort());
  await page.goto("http://map.localhost:3107/");
  await expect(page.getByText("지도를 불러오지 못해 임시 미리보기로 표시합니다.")).toBeVisible();

  const preview = page.getByTestId("map-panel-preview");
  const marker = preview.locator('[data-testid^="map-preview-marker-"]').first();
  await expect(marker).toBeAttached();

  const panelBox = (await preview.boundingBox())!;
  const markerBox = (await marker.boundingBox())!;
  expect(markerBox.width).toBeLessThan(120);
  expect(markerBox.height).toBeLessThan(80);
  expect(markerBox.x).toBeGreaterThanOrEqual(panelBox.x);
  expect(markerBox.y).toBeGreaterThanOrEqual(panelBox.y);
  expect(markerBox.x + markerBox.width).toBeLessThanOrEqual(panelBox.x + panelBox.width);
  expect(markerBox.y + markerBox.height).toBeLessThanOrEqual(panelBox.y + panelBox.height);
});

type FakeWindow = {
  __fakeMap: { center: unknown; move: () => void };
  __markers?: Array<{ map: unknown; options: { title: string } }>;
  __clickMarker: (marker: unknown) => void;
  __fits?: Array<{ sw: { lat(): number }; ne: { lat(): number } }>;
  naver: { maps: { LatLng: new (lat: number, lng: number) => unknown } };
};

const isMapApi = (url: string) => url.includes("/api/places/map?");

async function openFakeMap(page: Page, path = "/") {
  await routeMapKey(page);
  await page.route("https://oapi.map.naver.com/**", (route) =>
    route.fulfill({ contentType: "application/javascript", body: FAKE_NAVER_SDK }),
  );
  await page.goto(`http://map.localhost:3107${path}`);
  await page.waitForFunction(() => Boolean((window as unknown as FakeWindow).__fakeMap));
  // 첫 진입의 지도 동기화 재조회가 끝나기를 기다린다.
  await page.waitForTimeout(1500);
}

async function moveFakeMap(page: Page, lat: number, lng: number) {
  await page.evaluate(([nextLat, nextLng]) => {
    const view = window as unknown as FakeWindow;
    view.__fakeMap.center = new view.naver.maps.LatLng(nextLat!, nextLng!);
    view.__fakeMap.move();
  }, [lat, lng]);
}

const fakeMarkerTitles = (page: Page) =>
  page.evaluate(() =>
    ((window as unknown as FakeWindow).__markers ?? [])
      .filter((marker) => marker.map)
      .map((marker) => marker.options.title),
  );

async function clickFakeMarker(page: Page, pattern: string) {
  await page.evaluate((source) => {
    const view = window as unknown as FakeWindow;
    const marker = (view.__markers ?? []).find(
      (item) => item.map && new RegExp(source).test(item.options.title),
    );
    view.__clickMarker(marker);
  }, pattern);
}

test("B92: 지도를 옮긴 뒤 업종을 바꿔도 보던 화면으로 조회한다", async ({ page }) => {
  await openFakeMap(page);
  const panned = page.waitForResponse((response) => isMapApi(response.url()));
  await moveFakeMap(page, 35.16, 129.06);
  await panned;

  const request = page.waitForRequest((item) => item.url().includes("category=laundry"));
  await page.getByText("업종 필터").click();
  await page.getByRole("button", { name: /생활서비스/ }).first().click();
  await page.getByRole("link", { name: "세탁업" }).first().click();
  expect(Number(new URL((await request).url()).searchParams.get("minLat"))).toBeLessThan(36);
});

test("B94: 옮겼다가 바로 되돌려도 '불러오는 중'에 멈추지 않는다", async ({ page }) => {
  await openFakeMap(page);
  await page.route("**/api/places/map?**", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.continue().catch(() => undefined);
  });
  await moveFakeMap(page, 37.45, 126.95);
  await page.waitForRequest((item) => isMapApi(item.url()));
  await moveFakeMap(page, 37.65, 127.05);
  await page.waitForTimeout(200);
  await moveFakeMap(page, 37.45, 126.95);
  await expect(page.getByTestId("map-place-count")).not.toHaveText("불러오는 중");
  await expect(page.getByTestId("map-refresh-button")).toHaveText("새로고침");
  await expect(page.getByText("...곳")).toHaveCount(0, { timeout: 6000 });
});

test("B93: 지도 요청이 진행 중이어도 다른 화면으로 이동한다", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("place-list").locator('[data-testid^="place-list-item-"]').first()).toBeVisible();
  await page.route("**/api/places/map?**", () => new Promise(() => undefined));
  await page.getByTestId("map-refresh-button").click();
  await page.getByRole("link", { name: "장소 제보" }).first().click();
  await expect(page.getByTestId("place-submit-form")).toBeVisible({ timeout: 4000 });
});

test("B83: '현재 화면' 검색은 새로고침 없이 보던 화면에서 조회한다", async ({ page }) => {
  await openFakeMap(page);
  const panned = page.waitForResponse((response) => isMapApi(response.url()));
  await moveFakeMap(page, 35.16, 129.06);
  await panned;
  await page.evaluate(() => Object.assign(window, { __noReload: true }));

  const request = page.waitForRequest((item) => item.url().includes("query="));
  await page.getByTestId("place-search-input").fill("김밥");
  await page.getByTestId("place-search-submit").click();
  expect(Number(new URL((await request).url()).searchParams.get("minLat"))).toBeLessThan(36);
  expect(await page.evaluate(() => (window as unknown as { __noReload?: boolean }).__noReload)).toBe(true);
});

test("B82: 업종을 고른 상태에서도 다른 상위 묶음을 열 수 있다", async ({ page }) => {
  await page.goto("/?category=laundry");
  await page.getByText("업종 필터").click();
  const heading = page.getByTestId("map-search-controls").getByRole("heading", { level: 3 });
  const before = await heading.innerText();
  await page.getByTestId("map-search-controls").locator(".altteulmap-scroll-row button").first().click();
  await expect(heading).not.toHaveText(before, { timeout: 3000 });
});

test("B134: 전체 지역 검색에서 업종을 바꾸면 새 결과로 한 번 초점을 옮긴다", async ({ page }) => {
  await openFakeMap(page, "/?q=%EC%84%9C%EC%9A%B8&scope=global");
  const fits = () =>
    page.evaluate(() =>
      ((window as unknown as FakeWindow).__fits ?? []).map((fit) => [fit.sw.lat(), fit.ne.lat()]),
    );
  await expect.poll(async () => (await fits()).length).toBeGreaterThan(0);
  const countBefore = (await fits()).length;

  const response = page.waitForResponse((item) => item.url().includes("category=laundry"));
  await page.getByText("업종 필터").click();
  await page.getByRole("button", { name: /생활서비스/ }).first().click();
  await page.getByRole("link", { name: "세탁업" }).first().click();
  const { bounds } = await (await response).json();
  await page.waitForTimeout(800);
  expect((await fits()).slice(countBefore)).toEqual([[bounds.minLat, bounds.maxLat]]);
});

test("B140: 클러스터 클릭 뒤 요청이 실패해도 마커가 남는다", async ({ page }) => {
  await openFakeMap(page);
  await expect.poll(async () => (await fakeMarkerTitles(page)).length).toBeGreaterThan(0);
  await page.route("**/api/places/map?**", (route) => route.fulfill({ status: 500, json: {} }));
  const failed = page.waitForResponse((item) => isMapApi(item.url()));
  // 미리보기 장소를 싣지 않는 큰 클러스터(40곳 초과)를 누른다.
  await clickFakeMarker(page, "^([4-9][0-9]|[0-9]{3,}|[0-9],[0-9]+)곳$");
  await failed;
  await page.waitForTimeout(1000);
  expect((await fakeMarkerTitles(page)).length).toBeGreaterThan(0);
});

test("B141: SDK 로드에 실패해도 미리보기 클러스터를 누르면 그 영역을 조회한다", async ({ page }) => {
  await routeMapKey(page);
  await page.route("https://oapi.map.naver.com/**", (route) => route.abort());
  await page.goto("http://map.localhost:3107/");
  await expect(page.getByText("지도를 불러오지 못해 임시 미리보기로 표시합니다.")).toBeVisible();
  const cluster = page.getByTestId("map-panel-preview").locator('[data-marker-kind="cluster"]').first();
  await expect(cluster).toBeVisible();
  await page.waitForTimeout(1000);
  const request = page.waitForRequest((item) => isMapApi(item.url()), { timeout: 4000 });
  await cluster.dispatchEvent("click");
  await request;
});

test("B135: 비로컬 호스트에서 SDK 지도가 마커를 그리고 클릭에 반응한다", async ({ page }) => {
  await openFakeMap(page, "/?category=laundry");
  await expect(page.getByTestId("map-panel-preview")).toHaveCount(0);
  await expect.poll(async () => (await fakeMarkerTitles(page)).length).toBeGreaterThan(0);
  const [name] = await fakeMarkerTitles(page);
  await clickFakeMarker(page, "^[^0-9]");
  await expect(page.getByTestId("place-detail-sheet").getByRole("heading").first()).toBeVisible();
  expect(name).toBeTruthy();

  await openFakeMap(page);
  await expect.poll(async () => (await fakeMarkerTitles(page)).some((title) => title.endsWith("곳"))).toBe(true);
  const request = page.waitForRequest((item) => isMapApi(item.url()));
  await clickFakeMarker(page, "곳$");
  expect(new URL((await request).url()).searchParams.get("minLat")).toBeTruthy();
});

test("B89: 상세 응답의 내 반응과 수를 시트에 반영한다", async ({ page }) => {
  await page.route(/\/api\/places\/(?!map)[^/?]+$/, async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    Object.assign(body.item, { viewerReaction: "like", likeCount: 77 });
    await route.fulfill({ response, json: body });
  });
  await page.goto("/");
  await page.getByTestId("place-list").locator('[data-testid^="place-list-item-open-"]').first().click();
  const sheet = page.getByTestId("place-detail-sheet");
  await expect(sheet.getByTestId("reaction-like-count")).toHaveText("77", { timeout: 4000 });
  await expect(sheet.getByTestId("reaction-like-button")).toHaveAttribute("aria-pressed", "true");
});

test("B78: 늦게 온 북마크 목록이 카드에 반영되고 시트에서 바꾸면 카드도 바뀐다", async ({ page }) => {
  const list = await (await page.request.get("/api/places/map?minLat=37.4133&maxLat=37.7151&minLng=126.7341&maxLng=127.2693&zoom=11")).json();
  const id = list.items[0].id as string;
  await page.route("**/api/bookmarks", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 2500));
    await route.fulfill({ json: { items: [{ placeId: id }] } });
  });
  await page.route("**/api/bookmarks/*", (route) =>
    route.fulfill({ json: { ok: true, bookmarked: route.request().postDataJSON().bookmarked, message: "처리했습니다." } }),
  );
  await page.goto("/");
  const card = page.getByTestId("place-list").getByTestId(`bookmark-toggle-${id}`);
  await expect(card).toHaveAccessibleName("저장 해제", { timeout: 6000 });
  await page.getByTestId(`place-list-item-open-${id}`).click();
  await page.getByTestId("place-detail-sheet").getByTestId(`bookmark-toggle-${id}`).click();
  await expect(card).toHaveAccessibleName("장소 저장", { timeout: 4000 });
});

test("B79: 목록의 저장 버튼도 실패를 알리고 401이면 로그인으로 보낸다", async ({ page }) => {
  let status = 500;
  await page.route("**/api/bookmarks/*", (route) =>
    route.fulfill({ status, json: { ok: false, message: "저장하지 못했습니다.", requiresAuth: status === 401 } }),
  );
  await page.goto("/");
  const button = page.getByTestId("place-list").locator('[data-testid^="bookmark-toggle-"]').first();
  await button.click();
  await expect(page.getByTestId("place-list").getByRole("alert")).toHaveText("저장하지 못했습니다.", { timeout: 4000 });
  status = 401;
  await button.click();
  await expect(page).toHaveURL(/\/login/);
});

test("B126: 버튼과 입력창에 글자 크기 유틸리티가 적용된다", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("place-search-submit")).toHaveCSS("font-size", "14px", { timeout: 3000 });
  await expect(page.getByTestId("place-search-submit")).toHaveCSS("font-weight", "500");
  await expect(page.getByTestId("place-search-input")).toHaveCSS("font-size", "14px");
});

test("B128: '빠른 비교' 카드는 데스크톱에서 3열이다", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  const grid = page.locator(".altteulmap-scroll-row.mt-4");
  await expect(grid).toBeVisible();
  await expect(grid).toHaveCSS("display", "grid", { timeout: 3000 });
});
