import test from "node:test";
import assert from "node:assert/strict";
import { supplierRecipients } from "../src/lib/sensors/supplier";

const users = [{id:"a",role:"proveedor"}, {id:"b",role:"proveedor"}];
const grants = [{profile_id:"a",property_id:"4"}, {profile_id:"c",property_id:"4"}];
test("only selected supplier with matching house", () => {
  assert.deepEqual(supplierRecipients(users,"power_outage","4",grants),[users[0]]);
});
test("no access to other houses or metrics", () => {
  assert.deepEqual(supplierRecipients(users,"power_outage","1",grants),[]);
  assert.deepEqual(supplierRecipients(users,"humidity_pct","4",grants),[]);
});
test("no delivery on failed grant lookup", () => {
  assert.deepEqual(supplierRecipients(users,"power_outage","4",null),[]);
});
