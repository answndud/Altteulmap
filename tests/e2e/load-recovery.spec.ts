import { expect, test, type Page } from "@playwright/test";

/** 배포 직후처럼, 파일 대신 200 HTML을 준다. */
async function serveHtmlInsteadOf(page: Page, url: RegExp, isStale = () => true) {
  await page.route(url, (route) =>
    isStale()
      ? route.fulfill({
          body: "<!doctype html>",
          contentType: "text/html",
          headers: { "x-content-type-options": "nosniff" },
        })
      : route.continue(),
  );
}

function countPageLoads(page: Page) {
  let count = 0;
  page.on("request", (request) => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) {
      count += 1;
    }
  });
  return () => count;
}

const heading = (page: Page) => page.getByRole("heading", { level: 1 });
const isStyled = (page: Page) =>
  page.evaluate(() => getComputedStyle(document.body).marginTop === "0px");

test("스타일 파일 대신 HTML을 받으면 새로고침해서 복구한다", async ({ page }) => {
  const loads = countPageLoads(page);
  await serveHtmlInsteadOf(page, /\/assets\/index-[^/]+\.css$/, () => loads() === 1);
  await page.goto("/login");

  await expect.poll(loads).toBe(2);
  await expect(heading(page)).toBeVisible();
  expect(await isStyled(page)).toBe(true);
});

test("JS 파일 대신 HTML을 받아 빈 화면이어도 새로고침해서 복구한다", async ({ page }) => {
  const loads = countPageLoads(page);
  await serveHtmlInsteadOf(page, /\/assets\/index-[^/]+\.js$/, () => loads() === 1);
  await page.goto("/login");

  await expect(heading(page)).toBeVisible();
  expect(loads()).toBe(2);
});

test("화면을 연 뒤 지도 chunk를 못 받아도 새로고침해서 복구한다", async ({ page }) => {
  const loads = countPageLoads(page);
  await serveHtmlInsteadOf(page, /\/assets\/naver-map-panel-[^/]+\.js$/, () => loads() === 1);
  await page.goto("/");

  await expect(page.getByTestId("map-panel-preview")).toBeVisible();
  expect(loads()).toBe(2);
});

test("계속 실패해도 한 번만 새로고침하고, 글꼴 실패로는 새로고침하지 않는다", async ({
  context,
  page,
}) => {
  const loads = countPageLoads(page);
  await serveHtmlInsteadOf(page, /\/assets\/index-[^/]+\.css$/);

  const fontPage = await context.newPage();
  const fontPageLoads = countPageLoads(fontPage);
  await serveHtmlInsteadOf(fontPage, /\/assets\/fonts-/);

  await Promise.all([page.goto("/login"), fontPage.goto("/login")]);
  await expect.poll(loads).toBe(2);
  // 새로고침 대기 시간(2초)보다 오래 기다려도 더 새로고침하지 않는다.
  await page.waitForTimeout(3_000);

  expect(loads()).toBe(2);
  expect(fontPageLoads()).toBe(1);
  await expect(heading(fontPage)).toBeVisible();
});
