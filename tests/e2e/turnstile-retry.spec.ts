import { expect, test, type Page } from "@playwright/test";

async function leaveAndReturnToSubmit(page: Page) {
  await page.getByRole("link", { name: "저장", exact: true }).click();
  await page.getByRole("link", { name: "새 가게 알리기" }).click();
}

const fakeTurnstile = `window.turnstile = { render(el) { el.textContent = "turnstile-ready"; return "w"; }, remove() {}, reset() {} };`;

test("보안 확인 설정·스크립트 로드 실패는 다음 시도에서 다시 불러온다", async ({ page }) => {
  let configCalls = 0;
  let scriptCalls = 0;
  await page.route("**/api/config/public", (route) =>
    ++configCalls === 1 ? route.abort() : route.fulfill({ json: { turnstileSiteKey: "test-key" } }),
  );
  await page.route("https://challenges.cloudflare.com/**", (route) =>
    ++scriptCalls === 1 ? route.abort() : route.fulfill({ contentType: "application/javascript", body: fakeTurnstile }),
  );
  await page.goto("/submit");
  await expect.poll(() => configCalls).toBe(1);
  await leaveAndReturnToSubmit(page);
  await expect(page.getByTestId("submit-turnstile")).toContainText("보안 확인을 불러오지 못했습니다");
  await leaveAndReturnToSubmit(page);

  await expect(page.getByTestId("submit-turnstile")).toContainText("turnstile-ready");
});
