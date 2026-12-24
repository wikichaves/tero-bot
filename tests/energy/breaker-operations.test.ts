import test from "node:test";
import assert from "node:assert/strict";
import {
  timeline,
  operation,
  correlate,
} from "../../src/lib/energy/breaker-operations";
test("pair connection events independently from relay reports", () => {
  const rows = timeline("a", [
    [1, "op:offline", ""],
    [2, "switch", "false"],
    [3, "switch", "false"],
    [4, "op:online", ""],
  ]);
  assert.equal(rows.length, 3);
  assert.equal(rows[0].duration, 3);
  assert.equal(rows[1].duration, undefined);
  assert.equal(
    correlate([
      ...rows,
      { time: 15001, device: "b", kind: "offline", detail: "" },
    ])[0].nearby?.[0],
    "a",
  );
});
test("discard unknown payloads", () => {
  assert.equal(operation({ event_time: 1, event_id: 7 }), null);
  assert.equal(
    operation({
      event_time: 1,
      event_id: 5,
      code: "switch",
      value: "private",
    })?.[2],
    "switch",
  );
  assert.equal(
    operation({ event_time: 1, event_id: 8, event_value: "-87" })?.[2],
    "-87",
  );
});
