import assert from "node:assert/strict";
import test from "node:test";
import { category, budget } from "../../src/lib/util/tuya-budget";
import { inventoryStatus } from "../../src/lib/energy/breaker-state";
import { archiveQueries } from "../../src/lib/energy/breaker-queries";
test("meter excludes quota refusals and checks exact thresholds", () => {
  for (const [requests, level] of [
    [69, undefined],
    [70, 70],
    [84, 70],
    [85, 85],
    [94, 85],
    [95, 95],
    [101, 95],
  ] as const) {
    const row = {
      requests,
      category: "history",
      outcome: "ok",
      first_seen: "2026-12-01",
    };
    const result = budget(
      [row, { ...row, outcome: "quota", requests: 100 }],
      "100",
    );
    assert.equal(result.level, level);
    assert.equal(result.used, requests);
    assert.equal(result.rejected, 100);
  }
  assert.equal(budget([], "0").max, 26000);
  assert.equal(category("/devices/private/logs", "fault"), "faults");
  assert.equal(category("/devices/private/logs"), "history");
});
test("only reuse inventory containing both fault bitmap and relay", () => {
  const relay = { code: "switch", value: false };
  const fault = { code: "fault", value: 0 };
  assert.equal(inventoryStatus([relay]), undefined);
  assert.equal(inventoryStatus([fault]), undefined);
  assert.equal(
    inventoryStatus([relay, { code: "fault", value: "" }]),
    undefined,
  );
  assert.deepEqual(inventoryStatus([fault, relay]), [fault, relay]);
});
test("separate operations from filtered readings; full by default", () => {
  assert.equal(archiveQueries(false).length, 1);
  const [read, ops] = archiveQueries(true);
  assert.equal(ops.codes, undefined);
  assert.ok(ops.type.split(",").includes("9"));
  assert.ok(!ops.type.split(",").includes("7"));
  for (const code of ["fault", "switch", "phase_a", "leakage_current"])
    assert.ok(read.codes?.split(",").includes(code));
  assert.ok(!read.codes?.includes("alarm_set"));
});
