import assert from "node:assert/strict";
import { after, test } from "node:test";

import { eq } from "drizzle-orm";

import { bookmarks, users } from "../../src/db/schema";
import { createFixtures, db, request } from "./fixtures";

const fixtures = createFixtures();
after(() => fixtures.cleanup());

test("저장일과 가입일은 한국 날짜로 보인다", async () => {
  const user = await fixtures.user("admin");
  const place = await fixtures.place();
  await db((database) =>
    database.insert(bookmarks).values({ userId: user.id, placeId: place.id, createdAt: new Date("2026-01-01T20:00:00Z") }),
  );
  await db((database) =>
    database.update(users).set({ createdAt: new Date("2099-01-01T20:00:00Z") }).where(eq(users.id, user.id)),
  );
  const list = (await (await request("/api/bookmarks", user.cookie)).json()) as { items: Array<{ createdAt: string }> };
  const page = (await (await request("/api/bookmarks/places", user.cookie)).json()) as { items: Array<{ bookmarkCreatedAt: string }> };
  const stats = (await (await request("/api/admin/stats", user.cookie)).json()) as { users: { recent: Array<{ id: string; createdAt: string }> } };

  assert.deepEqual(
    [list.items[0]?.createdAt, page.items[0]?.bookmarkCreatedAt, stats.users.recent.find((row) => row.id === user.id)?.createdAt],
    ["2026-01-02", "2026-01-02", "2099-01-02"],
  );
});
