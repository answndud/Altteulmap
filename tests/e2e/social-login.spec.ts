import { expect, test } from "@playwright/test";

test("활성 소셜 제공자만 버튼으로 보이고 callbackUrl을 유지한다", async ({ page }) => {
  await page.route("**/api/auth/providers", (route) =>
    route.fulfill({ json: { credentials: { id: "credentials", type: "credentials" }, kakao: { id: "kakao", name: "Kakao", type: "oauth" } } }),
  );
  await page.goto("/login?callbackUrl=%2Fbookmarks");

  await expect(page.getByRole("link", { name: "Kakao로 로그인" })).toHaveAttribute(
    "href", "/api/auth/signin/kakao?callbackUrl=%2Fbookmarks",
  );
  await expect(page.getByRole("link", { name: /Naver/ })).toHaveCount(0);
});

test("활성 소셜 제공자가 없으면 소셜 로그인 안내를 숨긴다", async ({ page }) => {
  await page.route("**/api/auth/providers", (route) => route.fulfill({ json: { credentials: { id: "credentials", type: "credentials" } } }));
  await page.goto("/login");
  await expect(page.getByTestId("login-form")).toBeVisible();

  await expect(page.getByTestId("login-form")).not.toContainText("소셜 로그인");
});
