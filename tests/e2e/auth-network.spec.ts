import { expect, test, type Page } from "@playwright/test";

async function submitSignup(page: Page) {
  await page.goto("/signup");
  await page.getByTestId("signup-nickname").fill("닉");
  await page.getByTestId("signup-email").fill("a@example.test");
  await page.getByTestId("signup-password").fill("password-1234");
  await page.getByTestId("signup-password-confirm").fill("password-1234");
  await page.getByTestId("signup-submit").click();
}

test("로그인 네트워크 오류는 문구를 보이고 입력을 유지한다", async ({ page }) => {
  await page.route("**/api/auth/callback/credentials", (route) => route.abort());
  await page.goto("/login");
  await page.getByTestId("login-email").fill("a@example.test");
  await page.getByTestId("login-password").fill("password-1234");
  await page.getByTestId("login-submit").click();

  await expect(page.getByTestId("login-form")).toContainText("네트워크 연결을 확인");
  await expect(page.getByTestId("login-email")).toHaveValue("a@example.test");
});

test("가입 네트워크 오류는 문구를 보이고 입력을 유지한다", async ({ page }) => {
  await page.route("**/api/auth/signup", (route) => route.abort());
  await submitSignup(page);

  await expect(page.getByTestId("signup-form")).toContainText("네트워크 연결을 확인");
  await expect(page.getByTestId("signup-email")).toHaveValue("a@example.test");
});

test("가입 뒤 자동 로그인만 실패하면 가입됐다고 알린다", async ({ page }) => {
  await page.route("**/api/auth/signup", (route) => route.fulfill({ status: 201, json: { ok: true, message: "ok" } }));
  await page.route("**/api/auth/csrf", (route) => route.abort());
  await submitSignup(page);

  await expect(page.getByTestId("signup-form")).toContainText("회원가입은 완료");
});
