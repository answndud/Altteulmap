import { expect, test, type Page } from "@playwright/test";

// 한 쪽에 1건인 큐를 흉내 낸다.
async function mockQueue(page: Page) {
  const reports = ["첫째", "둘째"].map((name, index) => ({
    id: `r${index}`, placeId: "x", placeName: name, reasonType: "other", detail: name,
    status: "open", createdAt: "2026-01-01",
  }));
  await page.route("**/api/auth/session", (route) =>
    route.fulfill({ json: { user: { email: "a@example.test", name: "a", role: "admin" } } }),
  );
  await page.route(/\/api\/admin\/reports(\?|$)/, (route) => {
    const query = new URL(route.request().url()).searchParams;
    const current = Number(query.get("page") ?? "1");
    const matching = reports.filter((report) => !query.get("status") || report.status === query.get("status"));
    const items = matching.slice(current - 1, current);

    return route.fulfill({ json: {
      items, count: matching.length, returnedCount: items.length, truncated: items.length < matching.length,
      page: current, limit: 1, source: "database", mock: false,
      statusCounts: { open: reports.filter((r) => r.status === "open").length, reviewing: 0, resolved: reports.filter((r) => r.status === "resolved").length, dismissed: 0 },
    } });
  });
  await page.route("**/api/admin/reports/r1", (route) => {
    reports[1]!.status = "resolved";
    return route.fulfill({ json: { ok: true, message: "신고 상태를 업데이트했습니다.", item: reports[1] } });
  });
}

const card = (page: Page) => page.getByTestId("admin-report-card");

test("마지막 쪽의 신고를 처리하거나 범위를 벗어나면 남은 마지막 쪽으로 간다", async ({ page }) => {
  await mockQueue(page);
  await page.goto("/admin/reports?status=open");
  await page.getByRole("link", { name: "다음" }).click();
  await expect(card(page)).toContainText("둘째");
  await page.getByRole("link", { name: "이전" }).click();
  await expect(card(page)).toContainText("첫째");
  await page.getByRole("link", { name: "다음" }).click();
  await card(page).getByTestId("admin-report-status-resolved").click();

  await expect(page).toHaveURL(/status=open&page=1/);
  await expect(card(page)).toContainText("첫째");
  await expect(page.getByText("신고 상태를 업데이트했습니다.")).toBeVisible();

  await page.goto("/admin/reports?page=9");
  await expect(page).toHaveURL(/page=2/);
  await expect(card(page)).toContainText("둘째");
});
