import { test } from "node:test";
import assert from "node:assert/strict";
import {
  leakageSummary,
  tripChanges,
  wifiTrip,
} from "../../src/lib/energy/breaker-properties";
const on = "AwEADQQBAB4=",
  off = "AwEADQQAAAA=";
const input = [
  { code: "alarm_set_1", value: off, dp_id: 17, time: 100 },
  { code: "leakage_current", dp_id: 15, value: 4, time: 200 },
];
test("WiFi trip is independent of leakage measurement and unavailable on stale data", () => {
  assert.equal(wifiTrip(on), "ON");
  assert.equal(wifiTrip("BQEAVQQBADI="), null);
  assert.deepEqual(leakageSummary(input, 300, false), {
    setting: "OFF",
    configAt: 100,
    ma: 4,
    measuredAt: 200,
  });
  assert.equal(leakageSummary(input, 300, true).setting, null);
  assert.equal(leakageSummary(input, 1300000, false).ma, null);
  assert.equal(leakageSummary([], 300, false).setting, null);
});
test("only report known changes, not initial state", () => {
  assert.deepEqual(
    tripChanges(
      [on, on, off, off].map((raw, t) => ({ raw, t, code: "alarm_set_1" })),
    ),
    [{ t: 2, setting: "OFF" }],
  );
});
