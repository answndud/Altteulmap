import { expect, test, type Page } from "@playwright/test";

import { ADMIN_EMAIL, ADMIN_PASSWORD, loginWithCredentials } from "./helpers/auth";

type Visit = { path: string; scope: string; ref?: string; source?: string };

async function captureVisits(page: Page) {
  const visits: Visit[] = [];
  page.on("request", (request) => {
    if (request.url().endsWith("/api/telemetry/visit")) visits.push(request.postDataJSON() as Visit);
  });
  return visits;
}

const changeQuery = (page: Page, query: string) =>
  page.evaluate((next) => {
    history.pushState({}, "", next);
    dispatchEvent(new PopStateEvent("popstate"));
  }, query);

test("첫 진입과 화면 이동만 한 건씩 보내고 쿼리 변경은 보내지 않는다", async ({ page }) => {
  const visits = await captureVisits(page);
  await page.goto("/");
  await expect.poll(() => visits.length).toBe(1);
  await page.getByRole("link", { name: "저장", exact: true }).click();
  await expect.poll(() => visits.length).toBe(2);
  await changeQuery(page, "/bookmarks?q=secret-search");
  await page.waitForTimeout(3000);

  expect(visits).toEqual([
    { path: "/", scope: "public" },
    { path: "/bookmarks", scope: "public" },
  ]);
});

test("공유 링크의 ref·source는 첫 요청에만 붙는다", async ({ page }) => {
  const visits = await captureVisits(page);
  await page.goto("/submit?ref=share&source=list");
  await expect.poll(() => visits.length).toBe(1);
  await page.getByRole("link", { name: "저장", exact: true }).click();
  await expect.poll(() => visits.length).toBe(2);

  expect(visits).toEqual([
    { path: "/submit", scope: "public", ref: "share", source: "list" },
    { path: "/bookmarks", scope: "public" },
  ]);
});

test("허용하지 않는 source는 빼고, 운영 화면은 scope admin으로 보낸다", async ({ page }) => {
  const visits = await captureVisits(page);
  await page.goto("/admin?ref=share&source=nope");
  await expect.poll(() => visits.length).toBe(1);

  expect(visits[0]).toEqual({ path: "/admin", scope: "admin", ref: "share" });
});

for (const [name, fail] of [["503", 503], ["오프라인", null]] as const) {
  test(`전송이 실패해도(${name}) 화면은 그대로다`, async ({ page }) => {
    const errors: string[] = [];
    let attempts = 0;
    page.on("pageerror", (error) => errors.push(error.message));
    await page.route("**/api/telemetry/visit", (route) => {
      attempts += 1;
      return fail ? route.fulfill({ status: fail, json: {} }) : route.abort("internetdisconnected");
    });
    await page.goto("/submit");
    await expect.poll(() => attempts).toBe(1);

    await expect(page.getByTestId("place-submit-form")).toBeVisible();
    await expect(page.getByRole("alert")).toHaveCount(0);
    expect(errors).toEqual([]);
  });
}

test("429를 받으면 더 보내지 않는다", async ({ page }) => {
  let attempts = 0;
  await page.route("**/api/telemetry/visit", (route) => {
    attempts += 1;
    return route.fulfill({ status: 429, json: {} });
  });
  await page.goto("/submit");
  await expect.poll(() => attempts).toBe(1);
  await page.getByRole("link", { name: "저장", exact: true }).click();
  await page.waitForTimeout(3000);

  expect(attempts).toBe(1);
});

test("방문 기록 안내를 펼칠 수 있다", async ({ page }) => {
  await page.goto("/submit");
  await page.getByText("방문 기록 안내").click();

  await expect(page.getByTestId("visit-notice")).toContainText("검색어는 저장하지 않습니다");
  await expect(page.getByTestId("visit-notice")).toContainText("마지막 방문부터 1년간 유지");
});

test("방문하면 관리자 대시보드의 방문 수가 0이 아니다", async ({ page }) => {
  const sent = page.waitForResponse("**/api/telemetry/visit");
  await page.goto("/submit");
  await sent;
  await loginWithCredentials(page, { callbackUrl: "/admin", email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
  await page.goto("/admin");

  await expect(page.getByTestId("admin-metric-today-visits")).toContainText(/[1-9]/);
  await expect(page.getByTestId("admin-metric-today-visits")).not.toContainText("방문자 0명");
});
