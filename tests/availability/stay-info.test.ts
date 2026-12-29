import assert from "node:assert/strict";
import test from "node:test";
import { createTranslator } from "next-intl";
import es from "../../messages/es.json";
import en from "../../messages/en.json";

for (const [locale, messages, title, empty] of [
  ["es", es, "Notas", "Sin notas"],
  ["en", en, "Notes", "No notes"],
] as const) {
  test(`stay dialog labels resolve in ${locale}`, () => {
    const t = createTranslator({ locale, messages, namespace: "availability" });
    assert.equal(t("stayInfo.notes"), title);
    assert.equal(t("stayInfo.empty"), empty);
    for (const key of ["internal", "people", "unknown"] as const) {
      assert.ok(t.has(`stayInfo.${key}`));
    }
  });
}
