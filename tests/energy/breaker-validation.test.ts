import { test } from "node:test";
import assert from "node:assert/strict";
import {
  compareMeter,
  recoveryStep,
} from "../../src/lib/energy/breaker-validation";
import { profileFor, type Page } from "../../src/lib/energy/breaker-report";
const profile = profileFor(
  "device",
  false,
  { online: null, model: "", product_name: "", at: 0 },
  [{ code: "total_forward_energy", values: '{"scale":2}' }],
);
const phase = Buffer.alloc(8);
phase.writeUInt16BE(2300);
phase.writeUIntBE(5000, 2, 3);
phase.writeUIntBE(1000, 5, 3);
const rows: Page["rows"] = Array.from({ length: 123 }, (_, i) => [
  1 + i * 30000,
  "phase_a",
  phase.toString("base64"),
]);
const counters: Page["rows"] = [
  [15000, "total_forward_energy", "0"],
  [1815000, "total_forward_energy", "50"],
  [3615000, "total_forward_energy", "100"],
];
const blocks = (data: Page["rows"]) => [
  { profile, pages: [{ rows: data, received: 3700000, next: null }] },
];
test("align both counter boundaries, handle duplicates and notify once per recovery", () => {
  const off = recoveryStep(undefined, false, 0, []);
  const on = recoveryStep(off.state, true, 1, []);
  assert.equal(on.notice, "reconnected");
  const sample = blocks([...rows, ...counters, ...counters].reverse());
  const result = recoveryStep(on.state, true, 3700000, sample);
  assert.equal(result.notice, "validated");
  assert.ok(result.state!.comparison!.errorPct < 0.001);
  assert.equal(
    recoveryStep(result.state, true, 4300000, sample).notice,
    undefined,
  );
  assert.equal(
    recoveryStep(result.state, false, 4400000, []).state?.comparison,
    undefined,
  );
});
test("reject gaps, stale samples, resets, multiple phases and low usage", () => {
  for (const data of [
    [...rows.slice(5), ...counters],
    [...rows, ...counters, [1000000, "total_forward_energy", "200"]],
    [...rows, ...counters, [2000, "phase_b", "0"]],
    [...rows, ...counters.slice(0, 2)],
  ]) {
    assert.equal(
      compareMeter(blocks(data as Page["rows"]), 0, 3700000),
      undefined,
    );
  }
  assert.equal(
    compareMeter(blocks([...rows, ...counters]), 0, 10000000),
    undefined,
  );
  const short = recoveryStep({ online: true, since: 0 }, true, 86400000, []);
  assert.equal(short.notice, "insufficient");
  assert.equal(recoveryStep(short.state, true, 86500000, []).notice, undefined);
  assert.equal(
    recoveryStep(
      { online: true, since: 0 },
      true,
      3700000,
      blocks([
        ...rows,
        ...counters.slice(0, 2),
        [3615000, "total_forward_energy", "150"],
      ]),
    ).notice,
    "mismatch",
  );
});
