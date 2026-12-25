import { expect, test } from "@playwright/test";

test("지도 chunk를 못 받아도 헤더와 새로고침 안내가 남는다", async ({ page }) => {
  await page.route("**/naver-map-panel*.js", (route) => route.abort());
  await page.goto("/");

  await expect(page.getByRole("button", { name: "새로고침" })).toBeVisible();
  await expect(page.getByRole("link", { name: "알뜰맵" })).toBeVisible();
});
