import { test } from "node:test";
import assert from "node:assert/strict";
import { coversAdmin, batchCovered } from "../../src/lib/sensors/alarm-routing";
test("only the same private admin with a WhatsApp receipt suppresses the duplicate", () => {
  assert.equal(coversAdmin(12, 12, "receipt"), true);
  assert.equal(coversAdmin(12, 13, "receipt"), false);
  assert.equal(coversAdmin(12, 12), false);
  assert.equal(coversAdmin(null, null, "receipt"), false);
  assert.equal(coversAdmin(-1, -1, "receipt"), false);
});
test("partial or failed batches retain the admin fallback", () => {
  assert.equal(batchCovered([{adminAccepted:true},{adminAccepted:false}]), false);
  assert.equal(batchCovered([{adminAccepted:true},{adminAccepted:true}]), true);
});
