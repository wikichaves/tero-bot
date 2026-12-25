import test from "node:test";
import assert from "node:assert/strict";
import {
  compareArchive,
  nextCheck,
  type Progress,
} from "../../src/lib/energy/filter-check";
const now = 3600000;
const m = {
  event_time: 1500000,
  event_id: 7,
  code: "phase_a",
  value: "sample",
};
const setting = { ...m, code: "alarm_set_1" };
const restart = { event_time: 1600000, event_id: 9 };
function compare(missing = false, events = true) {
  return compareArchive(now, async (q) => {
    assert.equal(q.start_time, 1200000);
    assert.equal(q.end_time, 2399999);
    if (q.codes) return { logs: missing ? [] : [m], has_next: false };
    if (!q.type.split(",").includes("7"))
      return { logs: events ? [restart] : [], has_next: false };
    if (!q.start_row_key)
      return { logs: [setting], has_next: true, next_row_key: "a" };
    if (q.start_row_key === "a")
      return { logs: [m], has_next: true, next_row_key: "b" };
    return { logs: events ? [restart] : [], has_next: false };
  });
}
test("compare the same window, retaining operations and requiring savings", async () => {
  assert.equal((await compare()).verdict, "verified");
  assert.equal((await compare(true)).verdict, "different");
  assert.equal((await compare(false, false)).verdict, "noEvents");
  assert.equal(
    (await compareArchive(now, async () => ({ logs: [], has_next: false })))
      .verdict,
    "noData",
  );
});
test("never pass a truncated comparison", async () => {
  await assert.rejects(() =>
    compareArchive(now, async () => ({
      logs: [m],
      has_next: true,
      current_row_key: "a",
    })),
  );
});
test("give every device a turn before a bounded retry", () => {
  const state: Progress = {
    one: {
      attempts: 1,
      verdict: "noEvents",
      measurements: 1,
      operations: 0,
      fullPages: 4,
      filteredPages: 2,
    },
  };
  assert.equal(nextCheck(["one", "two"], state), "two");
  assert.equal(nextCheck(["one"], state), "one");
  state.one.attempts = 2;
  assert.equal(nextCheck(["one"], state), undefined);
});
