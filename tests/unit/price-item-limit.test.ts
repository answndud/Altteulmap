import assert from "node:assert/strict";
import { test } from "node:test";

import { placeSubmissionSchema } from "../../src/features/submission/schema";
import app from "../../src/worker/index";

const submission = (count: number) => ({
  name: "가격 많은 장소",
  categorySlug: "korean",
  roadAddress: "서울특별시 테스트구 테스트로 1",
  district: "테스트구",
  priceItems: Array.from({ length: count }, (_, index) => ({
    label: `메뉴 ${index}`,
    amount: 1000,
  })),
});

test("가격 항목은 30개까지만 받는다", () => {
  assert.equal(placeSubmissionSchema.safeParse(submission(30)).success, true);

  const over = placeSubmissionSchema.safeParse(submission(31));

  assert.equal(over.success, false);
  assert.equal(over.error?.issues[0]?.message, "가격 항목은 30개까지 입력할 수 있습니다.");
});

test("OpenAPI 문서에 가격 항목 상한이 드러난다", async () => {
  const response = await app.fetch(new Request("http://127.0.0.1/api/openapi.json"), {
    ASSETS: { fetch: () => new Response("ok") },
    AUTH_SECRET: "unit-test-secret",
    USE_MOCK_DATA: "true",
  });

  assert.match(await response.text(), /"maxItems":30/);
});
