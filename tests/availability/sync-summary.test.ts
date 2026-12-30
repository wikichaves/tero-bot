import test from "node:test";
import assert from "node:assert/strict";
import { syncSummary, syncSucceeded } from "../../src/app/availability/sync-summary";

test("the most recent calendar never hides a failed or missing sync", () => {
  const older = { last: "2026-12-30T11:20:00-03:00", failed: false };
  const newer = { last: "2026-12-30T14:37:00Z", failed: false };
  assert.deepEqual(syncSummary([newer, older]), { latest: Date.parse(newer.last), incomplete: false });
  assert.deepEqual(syncSummary([{...older, failed: true}]), { latest: Date.parse(older.last), incomplete: true });
  assert.equal(syncSummary([newer, {last: null, failed: false}]).incomplete, true);
  assert.equal(syncSummary([]).latest, null);
});

test("a partial or empty run is never reported as complete", () => {
  const ok = { status: "fulfilled" as const, value: { errors: [] } };
  assert.equal(syncSucceeded([ok, ok]), true);
  assert.equal(syncSucceeded([]), false);
  assert.equal(syncSucceeded([ok, {status: "rejected", reason: "timeout"}]), false);
  assert.equal(syncSucceeded([{status: "fulfilled", value: {errors: ["invalid calendar"]}}]), false);
});
