import { expect, test, type Page } from "@playwright/test";

import { pickSearchablePlace } from "./helpers/place";

/**
 * 방문 기록도 익명 방문자 쿠키를 만든다. 그 응답이 첫 등록보다 늦게 오면 쿠키가 바뀌어
 * 등록 횟수와 메모 소유자가 어긋나므로, 응답을 받은 뒤에 등록한다.
 */
async function openPlace(page: Page, placeId: string) {
  const visitRecorded = page.waitForResponse("**/api/telemetry/visit");

  await page.goto(`/place/${placeId}`);
  await visitRecorded;
  await expect(page.getByTestId("place-comments-section")).toBeVisible();
}

async function postComment(page: Page, placeId: string, body: string) {
  await openPlace(page, placeId);
  await page.getByTestId("comment-body").fill(body);
  await page.getByTestId("comment-submit").click();
  await expect(page.getByText("메모를 등록했습니다.")).toBeVisible();

  return page.getByTestId("comment-item").filter({ hasText: body }).first();
}

test("로그인 없이 메모를 등록하고 같은 방문자 세션에서 삭제할 수 있다", async ({
  page,
}) => {
  test.setTimeout(60_000);

  const uniqueComment = `E2E 익명 메모 ${Date.now()}`;
  const place = await pickSearchablePlace(page);

  const createdComment = await postComment(page, place.id, uniqueComment);

  await expect(createdComment).toBeVisible();
  await createdComment.getByRole("button", { name: "삭제" }).click();
  await expect(page.getByText("메모를 삭제했습니다.")).toBeVisible();
  await expect(
    page.getByTestId("comment-item").filter({ hasText: uniqueComment }),
  ).toHaveCount(0);
});

test("다른 방문자는 메모를 삭제할 수 없다", async ({ browser, page }) => {
  test.setTimeout(60_000);

  const uniqueComment = `E2E 소유권 경계 ${Date.now()}`;
  const place = await pickSearchablePlace(page);

  const createdComment = await postComment(page, place.id, uniqueComment);
  const deleteTestId = await createdComment
    .getByRole("button", { name: "삭제" })
    .getAttribute("data-testid");
  const commentId = deleteTestId?.replace("comment-delete-", "");

  expect(commentId).toBeTruthy();

  const otherContext = await browser.newContext();
  try {
    const otherPage = await otherContext.newPage();
    const response = await otherPage.request.delete(
      `/api/places/${encodeURIComponent(place.id)}/comments/${encodeURIComponent(commentId!)}`,
    );

    expect(response.status()).toBe(403);
    await expect(createdComment).toBeVisible();
  } finally {
    await otherContext.close();
  }
});

test("댓글 저장 서버 오류에서도 입력 내용을 유지한다", async ({ page }) => {
  test.setTimeout(60_000);

  const place = await pickSearchablePlace(page);
  const commentBody = `E2E 장애 복구 ${Date.now()}`;

  await page.goto(`/place/${place.id}`);
  await expect(page.getByTestId("place-comments-section")).toBeVisible();
  await page.route(`**/api/places/${place.id}/comments`, async (route) => {
    await route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({ ok: false, message: "메모를 저장하지 못했습니다." }),
    });
  });

  await page.getByTestId("comment-body").fill(commentBody);
  await page.getByTestId("comment-submit").click();

  await expect(page.getByText("메모를 저장하지 못했습니다.")).toBeVisible();
  await expect(page.getByTestId("comment-body")).toHaveValue(commentBody);
});

test("메모 rate limit에 걸리면 남은 대기 시간을 안내한다", async ({
  page,
}) => {
  test.setTimeout(60_000);

  const place = await pickSearchablePlace(page);
  const seedPrefix = `E2E 메모 제한 ${Date.now()}`;

  await openPlace(page, place.id);

  const firstResponse = await page.request.post(
    `/api/places/${encodeURIComponent(place.id)}/comments`,
    {
      data: {
        body: `${seedPrefix}-0`,
      },
    },
  );

  expect(firstResponse.ok()).toBeTruthy();
  expect(firstResponse.headers()["x-ratelimit-policy"]).toBe(
    "place_comment_submission",
  );
  expect(firstResponse.headers()["x-ratelimit-window"]).toBe("600");

  const limitHeader = firstResponse.headers()["x-ratelimit-limit"];
  const limit = Number.parseInt(limitHeader ?? "", 10);

  expect(limit).toBeGreaterThan(1);

  for (let index = 1; index < limit; index += 1) {
    const response = await page.request.post(
      `/api/places/${encodeURIComponent(place.id)}/comments`,
      {
        data: {
          body: `${seedPrefix}-${index}`,
        },
      },
    );

    expect(response.ok()).toBeTruthy();
  }

  await page.getByTestId("comment-body").fill(`${seedPrefix}-final`);
  await page.getByTestId("comment-submit").click();

  await expect(
    page.getByText(/메모 등록 요청이 너무 빠릅니다\. 약 .* 후 다시 시도해주세요\./),
  ).toBeVisible();
});

test("메모가 한 페이지를 넘으면 더 보기로 이어 읽고, 실패하면 다시 시도한다", async ({ page }) => {
  const place = await pickSearchablePlace(page);
  const comment = (id: string) => ({ id, authorLabel: "익명", body: `${id} 메모`, createdAt: "2026-01-01" });
  let failNext = true;

  await page.route(`**/api/places/${place.id}`, async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    Object.assign(body.item, { comments: [comment("first")], commentCount: 2, commentsNextCursor: "c1" });
    await route.fulfill({ response, json: body });
  });
  await page.route(`**/api/places/${place.id}/comments?*`, async (route) => {
    if (failNext) {
      failNext = false;
      await route.fulfill({ status: 503, json: {} });
      return;
    }

    await route.fulfill({ json: { items: [comment("second")], nextCursor: null } });
  });

  await page.goto(`/place/${place.id}`);
  await expect(page.getByRole("heading", { name: "이용 메모 2" })).toBeVisible();
  await page.getByTestId("comments-more").click();
  await expect(page.getByText("다음 메모를 불러오지 못했습니다.")).toBeVisible();
  await page.getByTestId("comments-more").click();
  await expect(page.getByTestId("comment-item")).toHaveCount(2);
  await expect(page.getByTestId("comments-more")).toHaveCount(0);
});
