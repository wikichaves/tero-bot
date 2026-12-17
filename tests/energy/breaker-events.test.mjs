import { test } from "node:test";
import assert from "node:assert/strict";
import { planEvents } from "../../src/lib/energy/breaker-events.ts";
const baseline = { current: "closed", cursor: 1, pending: [] };
const logs = [
  { event_time: 1000, value: "8" },
  { event_time: 10000, value: "0" },
];
test("brief fault and clear survive a failed send without duplication", () => {
  const j = planEvents(baseline, logs, "closed", 600000);
  assert.deepEqual(
    j.pending.map((x) => x.state),
    ["fault:8", "clear"],
  );
  assert.deepEqual(planEvents(j, logs, "closed", 1200000).pending, j.pending);
});
test("remind only after an hour and keep the cursor on a failed read", () => {
  const j = planEvents(baseline, null, "fault:8", 100);
  assert.equal(j.cursor, 1);
  j.pending = [];
  assert.equal(planEvents(j, [], "fault:8", 3600099).pending.length, 0);
  assert.ok(planEvents(j, [], "fault:8", 3600100).pending[0].reminder);
  assert.equal(planEvents(j, [], null, 3600100).pending.length, 0);
});
