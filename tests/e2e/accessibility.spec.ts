import "dotenv/config";

import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

import {
  ADMIN_EMAIL,
  ADMIN_PASSWORD,
  loginWithCredentials,
} from "./helpers/auth";

const PUBLIC_ROUTES = ["/", "/login", "/signup", "/submit", "/place/goodprice-10671"] as const;

for (const route of PUBLIC_ROUTES) {
  test(`접근성 자동 검사: ${route}`, async ({ page }) => {
    await page.goto(route, { waitUntil: "domcontentloaded" });
    await expect(page.locator("body")).toBeVisible();

    const axeBuilder = new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]);

    if (route === "/") {
      axeBuilder
        .include("header")
        .include('[data-testid="map-search-controls"]');
    } else {
      axeBuilder.include("main");
    }

    const results = await axeBuilder.analyze();

    expect(
      results.violations,
      results.violations
        .map(
          (violation) =>
            `${violation.id}: ${violation.nodes.map((node) => node.html).join(" | ")}`,
        )
        .join("\n"),
    ).toEqual([]);
  });
}

test("접근성 자동 검사: 운영 화면과 소셜 로그인 버튼", async ({ page }) => {
  await page.route("**/api/auth/providers", (route) =>
    route.fulfill({ json: { kakao: {}, naver: {} } }),
  );
  await page.goto("/login");
  await expect(page.getByTestId("social-login")).toBeVisible();
  expect((await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze()).violations).toEqual([]);

  await loginWithCredentials(page, {
    callbackUrl: "/admin",
    email: ADMIN_EMAIL,
    password: ADMIN_PASSWORD,
  });

  for (const path of ["/admin", "/admin/places", "/admin/prices", "/admin/reports"]) {
    await page.goto(path);
    await expect(page.getByRole("navigation", { name: "운영 메뉴" })).toBeVisible();
    const { violations } = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa"])
      .analyze();
    expect(violations, path).toEqual([]);
  }
});
