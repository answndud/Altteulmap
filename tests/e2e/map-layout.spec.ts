import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 1440, height: 900 } });

test("데스크톱 첫 화면은 검색 한 줄 아래에서 지도가 화면 대부분을 차지한다", async ({ page }) => {
  await page.goto("/");

  const shell = page.getByTestId("map-panel-shell");
  // lazy 로딩 fallback이 아니라 실제 지도 패널이 그려질 때까지 기다린다.
  await expect(page.getByTestId("map-panel")).toBeVisible();

  await expect
    .poll(() =>
      shell.evaluate((element) => {
        const box = element.getBoundingClientRect();

        return (Math.min(box.bottom, window.innerHeight) - box.top) / window.innerHeight;
      }),
    )
    .toBeGreaterThanOrEqual(0.7);
  // 지도 위에 소개 문구·제목 블록이 없다.
  await expect(page.getByText("가격이 보이는 동네 지도")).toHaveCount(0);
});

test("지도 화면은 창 높이를 넘지 않고 목록만 스크롤한다", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("place-list")).toBeVisible();

  const overflow = await page.evaluate(() => ({
    x: document.documentElement.scrollWidth - window.innerWidth,
    y: document.documentElement.scrollHeight - window.innerHeight,
  }));

  expect(overflow).toEqual({ x: 0, y: 0 });
});
