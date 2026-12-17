import assert from "node:assert/strict";
import test from "node:test";
import { requireCronSecret } from "../src/lib/util/cron-auth";
import { isPrivateSender } from "../src/lib/telegram/admin-chat";

test("private bot ignores groups, mismatched senders and callbacks without a chat", () => {
  assert.equal(isPrivateSender({type: "private", id: 1}, 1), true);
  assert.equal(isPrivateSender({type: "private", id: 2}, 1), false);
  assert.equal(isPrivateSender({type: "group", id: 1}, 1), false);
  assert.equal(isPrivateSender(undefined, 1), false);
});

test("cron authorization fails closed and preserves legacy error casing", async () => {
  const previous = process.env.CRON_SECRET;
  const request = (authorization: string) =>
    new Request("https://example.org", {headers: {authorization}});
  try {
    delete process.env.CRON_SECRET;
    assert.equal(requireCronSecret(request("Bearer test"))?.status, 401);
    process.env.CRON_SECRET = "test";
    assert.equal(requireCronSecret(request("Bearer test")), null);
    for (const value of ["", "test", "Bearer fail", "Bearer tests"]) {
      const result = requireCronSecret(request(value), "unauthorized");
      assert.equal(result?.status, 401);
      assert.deepEqual(await result?.json(), {error: "unauthorized"});
    }
  } finally {
    if (previous === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = previous;
  }
});
