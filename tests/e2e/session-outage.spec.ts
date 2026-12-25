import { expect, test } from "@playwright/test";

test("세션 확인이 503이면 로그아웃으로 표시하지 않는다", async ({ page }) => {
  await page.route("**/api/auth/session", (route) => route.fulfill({ status: 503, json: { ok: false } }));
  await page.goto("/login");

  await expect(page.getByTestId("session-unknown")).toBeVisible();
  await expect(page.getByTestId("session-login-link")).toHaveCount(0);
});
