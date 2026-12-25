import assert from "node:assert/strict";
import test from "node:test";
import { parseAirbnbEmail } from "./parse-email";

for (const [text, start, end] of [
  ["Check-in Check-out\nmié, 29 dic 2027 mié, 5 ene 2028 4:00 p. m.", "2027-12-29", "2028-01-05"],
  ["Check-in mié, 29 dic 2027 Check-out mié, 5 ene 2028", "2027-12-29", "2028-01-05"],
  ["Check-in Check-out mié, 29 dic mié, 5 ene 2028", "2027-12-29", "2028-01-05"],
  ["Check-in Check-out 29 dic 2027 29 dic 2027", null, null],
  ["Check-in: 2027-05-10 Check-out: 2027-05-09", null, null],
  ["Check-in: 2027-05-10 Check-out: 2027-05-11", "2027-05-10", "2027-05-11"],
] as const) {
  test(text, () => {
    const result = parseAirbnbEmail({ subject: "Reserva confirmada HM12345678", text });
    assert.ok(result.kind === "confirmation");
    assert.deepEqual([result.check_in, result.check_out], [start, end]);
  });
}

test("yearless December to January crosses the calendar year", () => {
  const year = new Date().getFullYear();
  const result = parseAirbnbEmail({
    subject: "Reserva confirmada HM12345678",
    text: "Check-in Check-out mié, 29 dic mié, 5 ene",
  });
  assert.ok(result.kind === "confirmation");
  assert.equal(result.check_in, year + "-12-29");
  assert.equal(result.check_out, (year + 1) + "-01-05");
});

test("English date columns preserve explicit years", () => {
  const result = parseAirbnbEmail({
    subject: "Reservation confirmed HM12345678",
    text: "Check-in Check-out Wed, Dec 29, 2027 Wed, Jan 5, 2028",
  });
  assert.ok(result.kind === "confirmation");
  assert.deepEqual([result.check_in, result.check_out], ["2027-12-29", "2028-01-05"]);
});
