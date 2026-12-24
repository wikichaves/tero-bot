import { test } from "node:test";
import assert from "node:assert/strict";
import {
  pack,
  unpack,
  windowFor,
  step,
} from "../../src/lib/energy/breaker-block";
import { profileFor } from "../../src/lib/energy/breaker-report";
test("bounded catch-up with a lag for delayed logs", () => {
  assert.deepEqual(windowFor(10 * step + 240000, step), {
    from: step,
    to: 3 * step,
  });
  assert.deepEqual(windowFor(10 * step + 240000), {
    from: 9 * step,
    to: 10 * step,
  });
});
test("reject partial history, preserve raw without cursors and deduplicate alarm", () => {
  const p = profileFor(
    "a",
    true,
    { model: "test", online: null, at: 0, product_name: "test" },
    [],
  );
  assert.throws(() =>
    pack(p, [{ next: "cursor", received: 1, rows: [] }], 0, step),
  );
  const b = pack(
    p,
    [
      { next: "cursor", received: 1, rows: [[100, "fault", "8"]] },
      {
        next: null,
        received: 2,
        rows: [
          [100, "fault", "8"],
          [101, "ip", "private"],
          [9100, "fault", "0"],
        ],
      },
    ],
    0,
    step,
  );
  assert.equal(b.transitions.length, 2);
  assert.doesNotMatch(JSON.stringify(unpack(b.payload)), /cursor|private/);
});
