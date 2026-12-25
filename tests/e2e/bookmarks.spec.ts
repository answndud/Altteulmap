import "dotenv/config";

import { expect, test } from "@playwright/test";

import {
  DEMO_EMAIL,
  DEMO_PASSWORD,
  loginWithCredentials,
} from "./helpers/auth";
import { pickSearchablePlace } from "./helpers/place";

test("로그인 사용자가 지도 목록에서 북마크를 저장하고 북마크 페이지에서 해제할 수 있다", async ({
  page,
}) => {
  await loginWithCredentials(page, {
    callbackUrl: "/",
    email: DEMO_EMAIL,
    password: DEMO_PASSWORD,
  });

  await expect(page).toHaveURL(/\/$/);
  const targetPlace = await pickSearchablePlace(page);

  await page.getByTestId("search-scope-global").check({ force: true });
  await page.getByTestId("place-search-input").fill(targetPlace.name);
  await page.getByTestId("place-search-submit").click();

  const listItem = page.getByTestId(`place-list-item-${targetPlace.id}`);
  await expect(listItem).toBeVisible();

  const toggle = listItem.getByTestId(`bookmark-toggle-${targetPlace.id}`);
  const currentLabel = (await toggle.textContent())?.trim();

  if (currentLabel === "저장됨") {
    await toggle.click();
    await expect(toggle).toHaveText("저장");
  }

  await toggle.click();
  await expect(toggle).toHaveText("저장됨");

  const placeDetailRequests: string[] = [];
  page.on("request", (request) => {
    if (/^\/api\/places\/(?!map)[^/]+$/.test(new URL(request.url()).pathname)) {
      placeDetailRequests.push(request.url());
    }
  });
  await page.goto("/bookmarks");

  const bookmarkItem = page.getByTestId(`bookmark-item-${targetPlace.id}`);
  await expect(bookmarkItem).toBeVisible();
  expect(placeDetailRequests).toEqual([]);
  await bookmarkItem.getByTestId(`bookmark-toggle-${targetPlace.id}`).click();
  await expect(page.getByTestId(`bookmark-item-${targetPlace.id}`)).toHaveCount(0);
});
