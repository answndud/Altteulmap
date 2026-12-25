import { expect, test } from "@playwright/test";

function parseCount(text: string | null | undefined) {
  const value = Number((text ?? "").replace(/[^\d]/g, ""));
  return Number.isFinite(value) ? value : 0;
}

test("preview fallback에서도 bootstrap fetch와 품목 탐색이 이어진다", async ({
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

  const itemFetch = page.waitForResponse(
    (response) =>
      response.url().includes("/api/places/map?") &&
      response.url().includes("item=stew"),
  );

  await page.getByRole("link", { name: "찌개", exact: true }).click();

  await expect(page).toHaveURL(/item=stew/);

  const itemResponse = await itemFetch;
  const itemPayload = (await itemResponse.json()) as {
    count: number;
  };

  expect(itemPayload.count).toBeGreaterThan(0);
  expect(itemPayload.count).toBeLessThanOrEqual(initialPayload.count);

  await expect.poll(async () => parseCount(await mapBadge.textContent())).toBe(
    itemPayload.count,
  );
  await expect(page.locator('[data-testid^="place-list-item-"]').first()).toBeVisible();
});
