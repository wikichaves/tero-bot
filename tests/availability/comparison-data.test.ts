import test from "node:test";
import assert from "node:assert/strict";
import { localDay, guestTotal } from "../../src/app/availability/comparison-data";

test("today changes at Montevideo midnight across the year boundary", () => {
  assert.equal(localDay(new Date("2027-01-01T02:59:59Z")), "2026-12-31");
  assert.equal(localDay(new Date("2027-01-01T03:00:00Z")), "2027-01-01");
});

test("use recorded totals, then the breakdown, without inventing missing counts", () => {
  const group = {guest_count: null, guest_adults: 2, guest_children: 1, guest_infants: 1};
  assert.equal(guestTotal(group), 4);
  assert.equal(guestTotal({...group, guest_count: 5}), 5);
  assert.equal(guestTotal({...group, guest_adults: null}), null);
  assert.equal(guestTotal(), null);
});
