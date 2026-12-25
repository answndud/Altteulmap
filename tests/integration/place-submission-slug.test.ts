import assert from "node:assert/strict";
import { after, test } from "node:test";

import { like } from "drizzle-orm";

import { places } from "../../src/db/schema";
import { withWorkerDatabaseConnection } from "../../src/worker/db";
import { createDatabasePlaceSubmission } from "../../src/worker/places/places-write-submissions-repository";
import { createFixtures, db, env } from "./fixtures";

const fixtures = createFixtures();
const name = `동시등록 ${crypto.randomUUID().slice(0, 8)}`;

after(async () => {
  await db((database) => database.delete(places).where(like(places.name, name)));
  await fixtures.cleanup();
});

test("같은 이름의 동시 등록은 모두 서로 다른 slug로 접수된다", async () => {
  const submit = () =>
    withWorkerDatabaseConnection(env, () =>
      createDatabasePlaceSubmission(
        env,
        {
          name,
          businessName: "",
          note: "",
          categorySlug: "korean",
          roadAddress: "서울특별시 테스트구 테스트로 2",
          district: "테스트구",
          priceItems: [{ label: "백반", amount: 7000, unitLabel: "" }],
        },
        { user: null, visitorId: crypto.randomUUID(), visitorCookieValue: null, key: "slug-test" },
      ),
    );
  const results = await Promise.allSettled(Array.from({ length: 5 }, submit));
  const slugs = results.flatMap((result) => (result.status === "fulfilled" ? [result.value.preview.id] : []));

  assert.deepEqual([slugs.length, new Set(slugs).size], [5, 5]);
});
