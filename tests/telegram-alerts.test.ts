import test from "node:test";
import assert from "node:assert/strict";
import { alertDestinations, canSelectTelegramAlerts } from "../src/lib/telegram/alert-preference";

test("Telegram alert checkbox requires an authorized role and a usable chat", () => {
  for (const value of ["", " ", "0", "1.2", "2e3", "9007199254740992"]) {
    assert.equal(canSelectTelegramAlerts("admin", value), false);
  }
  assert.equal(canSelectTelegramAlerts("proveedor", "123"), false);
  assert.equal(canSelectTelegramAlerts("gestor", "123"), true);
});
test("admin fallback cannot re-add muted chats or unauthorized roles", () => {
  const rows = [
    { role: "admin", telegram_chat_id: 12, telegram_alerts: false },
    { role: "gestor", telegram_chat_id: 13, telegram_alerts: true },
    { role: "guest", telegram_chat_id: 14, telegram_alerts: true },
  ];
  assert.deepEqual([...alertDestinations(rows, 12).ops.keys()], [13]);
  assert.equal(alertDestinations(rows, 12).admin, null);
  assert.equal(alertDestinations(rows, 14).admin, null);
  assert.equal(alertDestinations(rows, 15).admin, 15);
});
