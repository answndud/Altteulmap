import { expect, test, type Page } from "@playwright/test";

const adminSession = (page: Page) =>
  page.route("**/api/auth/session", (route) =>
    route.fulfill({ json: { user: { email: "a@example.test", name: "a", role: "admin" } } }),
  );

const priceItem = (id: string, isRepresentative: boolean) => ({
  id, label: `항목 ${id}`, amount: 5000, verificationStatus: "unverified", verifiedReportCount: 0,
  reportedAt: "2026-01-01", isRepresentative, isActive: true,
});

test("확인된 항목이 있으면 확인 전 항목의 대표 지정은 비활성이다", async ({ page }) => {
  await adminSession(page);
  await page.route("**/api/admin/prices/places/x", (route) =>
    route.fulfill({ json: { source: "database", item: {
      id: "x", name: "장소", district: "구", representativePriceAmount: 5000, representativePriceLabel: "항목 a",
      verificationStatus: "verified",
      priceItems: [{ ...priceItem("a", true), verificationStatus: "verified" }, priceItem("b", false)],
    } } }),
  );
  await page.goto("/admin/prices/places/x");

  await expect(page.locator("article").nth(1).getByLabel("대표 가격")).toBeDisabled();
});
