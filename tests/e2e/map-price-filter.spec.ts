import { expect, test } from "@playwright/test";

import { parseCount } from "./helpers/place";

test("preview fallback에서도 bootstrap fetch와 카테고리 탐색은 유지된다", async ({
  page,
}) => {
  const initialFetch = page.waitForResponse((response) =>
    response.url().includes("/api/places/map"),
  );

  await page.goto("/");

  const initialResponse = await initialFetch;
  const initialPayload = (await initialResponse.json()) as {
    count: number;
  };

  expect(initialPayload.count).toBeGreaterThan(0);

  const mapBadge = page.getByTestId("map-place-count");

  await expect.poll(async () => parseCount(await mapBadge.textContent())).toBe(
    initialPayload.count,
  );
  await expect(page.locator('[data-testid^="place-list-item-"]').first()).toBeVisible();

  const categoryFetch = page.waitForResponse(
    (response) =>
      response.url().includes("/api/places/map?") &&
      response.url().includes("category=korean"),
  );

  await page.locator("summary").filter({ hasText: "업종 필터" }).click();
  await page.getByRole("link", { name: "한식" }).click();

  await expect(page).toHaveURL(/category=korean/);

  const categoryResponse = await categoryFetch;
  const categoryPayload = (await categoryResponse.json()) as {
    count: number;
  };

  expect(categoryPayload.count).toBeGreaterThan(0);
  expect(categoryPayload.count).toBeLessThanOrEqual(initialPayload.count);

  await expect.poll(async () => parseCount(await mapBadge.textContent())).toBe(
    categoryPayload.count,
  );
  await expect(page.locator('[data-testid^="place-list-item-"]').first()).toBeVisible();
});
