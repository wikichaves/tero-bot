import test from "node:test";
import assert from "node:assert/strict";
import { gateCodes, summary, digits } from "../src/lib/ttlock/codes";
import { MODULES } from "../src/lib/ttlock/config";
const lockId = MODULES[0].lockId;
process.env.TTLOCK_CLIENT_ID = "fake";
process.env.TTLOCK_ACCESS_TOKEN = "test-only";
test("only gate modules and numeric PINs", () => {
  assert.throws(() => gateCodes(0));
  for (const v of ["abc123", "123", "1234567890"])
    assert.equal(digits.safeParse(v).success, false);
});
test("listing never includes PIN in summary or alias", async () => {
  let page = 0;
  const api = gateCodes(lockId, async (url, opts) => {
    assert.equal(new URL(String(url)).pathname, "/v3/lock/listKeyboardPwd");
    assert.equal(opts?.cache, "no-store");
    return Response.json({
      total: 2,
      list: [
        {
          keyboardPwdId: ++page,
          keyboardPwdType: 2,
          keyboardPwd: "123456",
          keyboardPwdName: "Test 123456",
        },
      ],
    });
  });
  const rows = await api.list();
  assert.equal(rows.length, 2);
  assert.ok(!JSON.stringify(rows.map(summary)).includes("123456"));
});
test("reject cross-module responses, duplicates and provider failures", async () => {
  for (const result of [
    { errcode: 10003 },
    { total: 1, list: [{ lockId: 1, keyboardPwdId: 2, keyboardPwdType: 2 }] },
    { total: 2, list: [{ keyboardPwdId: 2, keyboardPwdType: 2 }] },
  ]) {
    await assert.rejects(
      gateCodes(lockId, async () => Response.json(result)).list(),
    );
  }
});
test("only explicit gateway operations without an unlock endpoint", async () => {
  const paths: string[] = [];
  const api = gateCodes(lockId, async (url, opts) => {
    const fields = opts?.body as URLSearchParams;
    assert.equal(fields.get("lockId"), String(lockId));
    const path = new URL(String(url)).pathname.split("/").pop()!;
    paths.push(path);
    assert.equal(fields.get(path + "Type"), "2");
    return Response.json({ errcode: 0, keyboardPwdId: 123 });
  });
  await api.create("Test", "123456", { start: 1, end: 2 });
  await api.change(123, "123457");
  await api.remove(123);
  assert.deepEqual(paths, ["add", "change", "delete"]);
});
