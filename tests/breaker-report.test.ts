import test from "node:test";
import assert from "node:assert/strict";
import { decode, report, profileFor } from "../scripts/breaker-report";
const p = profileFor(
  "A",
  true,
  { model: "test", product_name: "test", online: false, at: 0 },
  [
    {
      code: "fault",
      values: JSON.stringify({ label: ["a", "b", "c", "leakagecurr_alarm"] }),
    },
  ],
);
test("phase layout requires opt in; unknown bits and unverified config remain explicit", () => {
  assert.deepEqual(decode("phase_a", "CL4AHCAABic=", p), {
    V: 223.8,
    A: 7.2,
    W: 1575,
  });
  assert.equal(
    decode("phase_a", "CL4AHCAABic=", { ...p, phaseVerified: false }),
    null,
  );
  assert.deepEqual(decode("fault", "24", p), [
    "leakagecurr_alarm",
    "unknown_bit_4",
  ]);
  assert.deepEqual(decode("alarm_set_1", "AwEADQQBAB4=", p), {
    unverifiedWords: [
      [3, 1, 13],
      [4, 1, 30],
    ],
  });
  assert.deepEqual(decode("alarm_set_2", "AQEAPwMBAQ4EAQCq", p), {
    unverifiedWords: [
      [1, 1, 63],
      [3, 1, 270],
      [4, 1, 170],
    ],
  });
});
test("out of order recovery, repeated sample, independent durations, missing telemetry and privacy", () => {
  const r = report(
    p,
    [
      {
        received: 40000,
        next: null,
        rows: [
          [9200, "fault", "0"],
          [9300, "switch", "true"],
          [100, "fault", "8"],
          [100, "fault", "8"],
          [90, "switch", "false"],
          [9500, "fault", "8"],
          [9999, "ip", "private"],
        ],
      },
    ],
    0,
    30000,
  );
  assert.equal(r.duplicates, 1);
  assert.equal(r.faultStates[0].ms, 9100);
  assert.equal(r.faultStates[1].ms, null);
  assert.equal(r.relayOff[0].ms, 9210);
  assert.equal(r.phaseAGapsOver20s.length, 1);
  assert.ok(!JSON.stringify(r).includes("private"));
});
