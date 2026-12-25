import { expect, test, type Page } from "@playwright/test";

const adminSession = (page: Page) =>
  page.route("**/api/auth/session", (route) =>
    route.fulfill({ json: { user: { email: "a@example.test", name: "a", role: "admin" } } }),
  );

const priceItem = (id: string, isRepresentative: boolean) => ({
  id, label: `항목 ${id}`, amount: 5000, verificationStatus: "unverified", verifiedReportCount: 0,
  reportedAt: "2026-01-01", isRepresentative, isActive: true,
});

test("한 가격 항목을 저장해도 다른 항목의 입력과 성공 문구가 남는다", async ({ page }) => {
  let representative = "b";
  await adminSession(page);
  await page.route("**/api/admin/prices/places/x", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 300));
    await route.fulfill({ json: { source: "database", item: {
      id: "x", name: "장소", district: "구", representativePriceAmount: 5000, representativePriceLabel: "항목",
      verificationStatus: "unverified",
      priceItems: [priceItem("a", representative === "a"), priceItem("b", representative === "b")],
    } } });
  });
  await page.route("**/api/admin/price-items/a", (route) => {
    representative = "a";
    return route.fulfill({ json: { ok: true, message: "가격 항목을 업데이트했습니다." } });
  });
  await page.goto("/admin/prices/places/x");
  const [first, second] = [page.locator("article").nth(0), page.locator("article").nth(1)];
  await second.getByLabel("단위").fill("저장 전 입력");
  await first.getByLabel("대표 가격").check();
  const reload = page.waitForResponse("**/api/admin/prices/places/x");
  await first.getByRole("button", { name: "저장" }).click();
  await reload;

  await expect(first).toContainText("가격 항목을 업데이트했습니다.");
  await expect(second.getByLabel("단위")).toHaveValue("저장 전 입력");
  await expect(second.getByLabel("대표 가격")).not.toBeChecked();
});

test("가격 검토 처리 결과는 항목이 큐에서 빠져도 보인다", async ({ page }) => {
  let handled = false;
  await adminSession(page);
  await page.route("**/api/admin/prices", (route) =>
    route.fulfill({ json: { source: "database", mock: false, count: handled ? 0 : 1, items: handled ? [] : [
      { id: "r1", placeId: "x", placeName: "장소", district: "구", label: "백반", amount: 7000, createdAt: "2026-01-01" },
    ] } }),
  );
  await page.route("**/api/admin/prices/r1", (route) => {
    handled = true;
    return route.fulfill({ json: { ok: true, message: "가격 정보를 반영했습니다." } });
  });
  await page.goto("/admin/prices");
  await page.getByRole("button", { name: "승인" }).click();

  await expect(page.getByText("현재 검토 대기 중인 가격 정보가 없습니다.")).toBeVisible();
  await expect(page.getByText("가격 정보를 반영했습니다.")).toBeVisible();
});
