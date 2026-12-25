import "dotenv/config";

import { expect, test } from "@playwright/test";

import {
  ADMIN_EMAIL,
  ADMIN_PASSWORD,
  DEMO_EMAIL,
  DEMO_PASSWORD,
  loginWithCredentials,
} from "./helpers/auth";

test("공개 장소 등록 폼은 텍스트 입력만 노출한다", async ({
  page,
}) => {
  await page.goto("/submit");
  await expect(page.getByTestId("place-submit-form")).toBeVisible();

  await expect(page.getByTestId("submit-address-lookup-button")).toHaveCount(0);
  await expect(page.getByTestId("submit-latitude")).toHaveCount(0);
  await expect(page.getByTestId("submit-longitude")).toHaveCount(0);

  // 가격 항목은 30개까지만 늘릴 수 있다.
  const addPrice = page.getByTestId("submit-add-price");

  for (let count = 1; count < 30; count += 1) {
    await addPrice.click();
  }

  await expect(addPrice).toBeDisabled();
  await expect(page.getByTestId("submit-price-label-29")).toBeVisible();
});

test("장소 등록 서버 오류에서도 입력 내용을 유지한다", async ({ page }) => {
  test.setTimeout(60_000);

  await page.goto("/submit");
  await expect(page.getByTestId("place-submit-form")).toBeVisible();
  await page.route("**/api/places", async (route) => {
    await route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({
        ok: false,
        message: "장소 등록 요청을 처리하지 못했습니다.",
      }),
    });
  });

  const values = {
    name: `장애 테스트 장소 ${Date.now()}`,
    district: "서울 테스트구",
    roadAddress: "서울 테스트구 테스트로 1",
    priceLabel: "테스트 메뉴",
    priceAmount: "7000",
    priceUnit: "1인분",
    note: "서버 오류 후에도 보존되어야 합니다.",
  };

  await page.getByTestId("submit-name").fill(values.name);
  await page.getByTestId("submit-category").selectOption("korean");
  await page.getByTestId("submit-district").fill(values.district);
  await page.getByTestId("submit-road-address").fill(values.roadAddress);
  await page.getByTestId("submit-price-label-0").fill(values.priceLabel);
  await page.getByTestId("submit-price-amount-0").fill(values.priceAmount);
  await page.getByTestId("submit-price-unit-0").fill(values.priceUnit);
  await page.getByTestId("submit-note").fill(values.note);
  await page.getByTestId("submit-place-button").click();

  await expect(page.getByTestId("submit-result-message")).toContainText(
    "장소 등록 요청을 처리하지 못했습니다.",
  );
  await expect(page.getByTestId("submit-name")).toHaveValue(values.name);
  await expect(page.getByTestId("submit-district")).toHaveValue(values.district);
  await expect(page.getByTestId("submit-road-address")).toHaveValue(values.roadAddress);
  await expect(page.getByTestId("submit-price-label-0")).toHaveValue(values.priceLabel);
  await expect(page.getByTestId("submit-price-amount-0")).toHaveValue(values.priceAmount);
  await expect(page.getByTestId("submit-price-unit-0")).toHaveValue(values.priceUnit);
  await expect(page.getByTestId("submit-note")).toHaveValue(values.note);
});

test("장소를 등록하고 운영자가 승인하면 홈 검색에 노출된다", async ({
  browser,
}) => {
  test.setTimeout(60_000);

  const uniqueSuffix = Date.now().toString();
  const uniqueName = `E2E분식${uniqueSuffix}`;
  const roadAddress = `서울 성북구 보문로 ${uniqueSuffix.slice(-3)}`;
  const district = "서울 성북구";
  const latitude = "37.590100";
  const longitude = "127.015800";

  let userContext: Awaited<ReturnType<typeof browser.newContext>> | null = null;
  let adminContext: Awaited<ReturnType<typeof browser.newContext>> | null = null;

  try {
    userContext = await browser.newContext();
    const userPage = await userContext.newPage();

    await userPage.goto("/submit");

    if (/\/login\?/.test(userPage.url())) {
      await loginWithCredentials(userPage, {
        callbackUrl: "/submit",
        email: DEMO_EMAIL,
        password: DEMO_PASSWORD,
      });
    }

    await expect(userPage).toHaveURL(/\/submit$/);
    await expect(userPage.getByTestId("place-submit-form")).toBeVisible();

    await userPage.getByTestId("submit-name").fill(uniqueName);
    if ((await userPage.getByTestId("submit-business-name").count()) > 0) {
      await userPage
        .getByTestId("submit-business-name")
        .fill(`${uniqueName} 성북점`);
    }
    await userPage.getByTestId("submit-category").selectOption("bunsik");
    await userPage.getByTestId("submit-district").fill(district);
    await userPage.getByTestId("submit-road-address").fill(roadAddress);
    await userPage.getByTestId("submit-price-label-0").fill("라볶이");
    await userPage.getByTestId("submit-price-amount-0").fill("4800");
    await userPage.getByTestId("submit-price-unit-0").fill("1인분");
    await userPage
      .getByTestId("submit-note")
      .fill("E2E 승인 검증용 제출 데이터입니다.");
    await userPage.getByTestId("submit-place-button").click();

    await expect(userPage.getByTestId("submit-result")).toBeVisible();
    await expect(userPage.getByTestId("submit-result-message")).toContainText(
      /(?:제보|장소 등록 요청).*접수되었습니다\./,
    );
    await expect(userPage.getByTestId("submit-result-name")).toHaveText(
      uniqueName,
    );

    adminContext = await browser.newContext();
    const adminPage = await adminContext.newPage();

    await loginWithCredentials(adminPage, {
      callbackUrl: "/admin/places",
      email: ADMIN_EMAIL,
      password: ADMIN_PASSWORD,
    });

    await expect(adminPage).toHaveURL(/\/admin\/places$/);
    await expect(adminPage.getByTestId("admin-pending-place-list")).toBeVisible();

    const pendingCard = adminPage
      .getByTestId("admin-place-card")
      .filter({ hasText: uniqueName })
      .first();

    await expect(pendingCard).toBeVisible();
    await expect(pendingCard.getByTestId("admin-ai-review-panel")).toBeVisible();
    await expect(pendingCard.getByTestId("admin-ai-review-panel")).toContainText(
      "AI 1차 검수",
    );
    await pendingCard.getByTestId("admin-latitude").fill(latitude);
    await pendingCard.getByTestId("admin-longitude").fill(longitude);
    await pendingCard.getByTestId("admin-approve-button").click();

    await expect(
      adminPage.getByTestId("admin-place-card").filter({ hasText: uniqueName }),
    ).toHaveCount(0);

    await adminPage.goto("/");
    await adminPage.getByTestId("search-scope-global").check({ force: true });
    await adminPage.getByTestId("place-search-input").fill(uniqueName);
    await adminPage.getByTestId("place-search-submit").click();

    const approvedListItem = adminPage
      .locator("[data-testid^='place-list-item-']")
      .filter({ hasText: uniqueName })
      .first();

    await expect(approvedListItem).toBeVisible();
    await expect(approvedListItem).toContainText(uniqueName);

    const approvedPlaceTestId = await approvedListItem.getAttribute("data-testid");
    expect(approvedPlaceTestId).toBeTruthy();

    const approvedPlaceId = approvedPlaceTestId!.replace("place-list-item-", "");

    await adminPage.goto(`/place/${approvedPlaceId}`);
    await expect(
      adminPage.getByRole("heading", { name: uniqueName }),
    ).toBeVisible();
  } finally {
    if (userContext) {
      await userContext.close();
    }

    if (adminContext) {
      await adminContext.close();
    }
  }
});
