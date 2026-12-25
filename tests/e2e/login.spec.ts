import "dotenv/config";

import { expect, test } from "@playwright/test";

test("로그인과 회원가입 진입면은 핵심 폼만 보여주고 서로 자연스럽게 이동한다", async ({
  page,
}) => {
  await page.goto("/login?callbackUrl=%2Fbookmarks");

  await expect(page.getByTestId("login-form")).toBeVisible();
  await expect(page.getByTestId("auth-readiness-panel")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "로그인" })).toBeVisible();

  await page.getByRole("link", { name: "회원가입" }).click();
  await expect(page).toHaveURL(/\/signup\?callbackUrl=%2Fbookmarks$/);

  await expect(page.getByTestId("signup-form")).toBeVisible();
  await expect(page.getByTestId("auth-readiness-panel")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "회원가입" })).toBeVisible();
});

test("비밀번호가 틀리면 무엇이 틀렸는지 알려주고 적은 이메일은 남긴다", async ({ page }) => {
  // 로컬 미리보기 서버는 POST의 401 응답을 500으로 바꾸므로 Worker의 응답을 그대로 넣는다.
  await page.route("**/api/auth/callback/credentials", (route) =>
    route.fulfill({
      status: 401,
      contentType: "application/json",
      body: JSON.stringify({
        url: "http://127.0.0.1:3107/api/auth/error?error=CredentialsSignin&provider=credentials",
      }),
    }),
  );
  await page.goto("/login");
  await page.getByTestId("login-email").fill("someone@example.com");
  await page.getByTestId("login-password").fill("wrong-password");
  await page.getByTestId("login-submit").click();

  await expect(page.getByRole("alert")).toHaveText("이메일 또는 비밀번호가 맞지 않습니다.");
  await expect(page.getByTestId("login-email")).toHaveValue("someone@example.com");
});

test("서버에 켜진 소셜 로그인만 버튼으로 보이고 돌아올 주소를 넘긴다", async ({ page }) => {
  await page.route("**/api/auth/providers", (route) =>
    route.fulfill({ json: { credentials: {}, kakao: {}, naver: {} } }),
  );

  for (const path of ["/login", "/signup"]) {
    await page.goto(`${path}?callbackUrl=%2Fbookmarks`);
    await expect(page.getByRole("link", { name: "카카오 로그인" })).toHaveAttribute(
      "href",
      "/api/auth/signin/kakao?callbackUrl=%2Fbookmarks",
    );
    await expect(page.getByRole("link", { name: "네이버 로그인" })).toHaveAttribute(
      "href",
      "/api/auth/signin/naver?callbackUrl=%2Fbookmarks",
    );
  }

  await page.unroute("**/api/auth/providers");
  await page.route("**/api/auth/providers", (route) =>
    route.fulfill({ json: { credentials: {} } }),
  );
  await page.goto("/login");
  await expect(page.getByTestId("login-form")).toBeVisible();
  await expect(page.getByTestId("social-login")).toHaveCount(0);
});

test("소셜 로그인을 취소하고 돌아오면 이유를 알려준다", async ({ page }) => {
  await page.goto("/login?error=OAuthCallback");
  await expect(page.getByRole("alert")).toHaveText(
    "카카오·네이버 로그인을 마치지 못했습니다. 다시 시도해 주세요.",
  );
});
