import test from "node:test";
import assert from "node:assert/strict";
import { expandLoginPhone } from "../src/app/login/phone";

test("Uruguayan mobile and landline prefixes can be combined independently", () => {
  for (const national of ["99123456", "91234567", "21234567", "42772169"]) {
    for (const plus of ["", "+"]) for (const country of ["", "598"]) for (const trunk of ["", "0"]) {
      const input = plus + country + trunk + national;
      assert.equal(expandLoginPhone(input), "+598" + national, input);
    }
  }
});

test("formatted local numbers match the international WhatsApp sender", () => {
  for (const value of ["099 123 456", "(099) 123-456", " 99.123.456 ", "+598 (0) 99-123-456", "00598 099 123 456"]) {
    assert.equal(expandLoginPhone(value), "+59899123456");
  }
});

test("other inputs pass through to existing login validation unchanged", () => {
  for (const value of ["+1 (415) 555-0123", "54 11 1234 5678", "099 123", "099x123456", "++59899123456"]) {
    assert.equal(expandLoginPhone(value), value);
  }
});
