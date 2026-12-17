import test from "node:test";
import assert from "node:assert/strict";
import { gateRecipient, whatsappChat } from "../src/lib/ttlock/share";

const phone = "+12025550123";
const code = { keyboardPwdType: 3, startDate: 100, endDate: 200, status: 1 };
test("only support current or permanent gate credentials", () => {
  assert.equal(gateRecipient(code, phone, 99), undefined);
  assert.equal(gateRecipient(code, phone, 200), undefined);
  assert.equal(gateRecipient(code, phone, 100)?.until, 200);
  assert.equal(gateRecipient({ ...code, status: 0 }, phone, 100), undefined);
  assert.equal(gateRecipient({ keyboardPwdType: 2 }, phone, 100)?.until, null);
});
test("only open a single phone destination without message parameters", () => {
  assert.equal(whatsappChat(phone), "https://wa.me/12025550123");
  for (const value of ["", "123", phone + "?text=x"]) {
    assert.equal(gateRecipient(code, value, 101), undefined);
    assert.throws(() => whatsappChat(value));
  }
});
