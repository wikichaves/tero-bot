import assert from "node:assert/strict";
import { test } from "node:test";
import { canAccessExpense, MAX_RECEIPT_BYTES, ownsReceiptPath, receiptMatchesContent, validReceiptMetadata } from "../src/lib/expenses/receipt-validation";

const owner = "11111111-1111-4111-8111-111111111111";
const other = "22222222-2222-4222-8222-222222222222";

test("only supported MIME types and nonempty bounded sizes", () => {
  for (const type of ["application/pdf", "image/jpeg", "image/png"]) {
    assert.equal(validReceiptMetadata(type, 1), true);
    assert.equal(validReceiptMetadata(type, MAX_RECEIPT_BYTES), true);
  }
  for (const size of [0, -1, NaN, Infinity, 1.5, MAX_RECEIPT_BYTES + 1]) assert.equal(validReceiptMetadata("application/pdf", size), false);
  for (const type of ["text/html", "image/svg+xml", "", "__proto__", "toString"]) assert.equal(validReceiptMetadata(type, 123), false);
});

test("declared type must match PDF/JPEG/PNG bytes", () => {
  const pdf = new TextEncoder().encode("%PDF-1.7");
  assert.equal(receiptMatchesContent("application/pdf", pdf), true);
  assert.equal(receiptMatchesContent("image/jpeg", Uint8Array.from([255, 216, 255, 224])), true);
  assert.equal(receiptMatchesContent("image/png", Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10])), true);
  for (const type of ["application/pdf", "image/jpeg", "image/png"]) {
    assert.equal(receiptMatchesContent(type, new TextEncoder().encode("<html>")), false);
    assert.equal(receiptMatchesContent(type, new Uint8Array()), false);
  }
  assert.equal(receiptMatchesContent("image/jpeg", pdf), false);
});

test("upload paths are owned, exact and cannot traverse or use legacy objects", () => {
  assert.equal(ownsReceiptPath(`web/${owner}/${other}.pdf`, owner), true);
  for (const path of [`web/${other}/${owner}.pdf`, `web/${owner}/../${other}.pdf`, `web/${owner}/${other}.svg`, `${owner}/telegram-1-2`, `web/${owner}/${other}.pdf/extra`]) {
    assert.equal(ownsReceiptPath(path, owner), false);
  }
});

test("admin sees unassigned expenses, scoped managers cannot attach across properties", () => {
  assert.equal(canAccessExpense(null, null), true);
  assert.equal(canAccessExpense(owner, null), true);
  assert.equal(canAccessExpense(owner, [owner]), true);
  assert.equal(canAccessExpense(null, [owner]), false);
  assert.equal(canAccessExpense(other, [owner]), false);
  assert.equal(canAccessExpense(owner, []), false);
});

test("internal receipt URLs round trip and reject arbitrary storage keys", async () => {
  const { receiptUrlForPath, receiptPathFromUrl } = await import("../src/lib/expenses/receipt-validation");
  for (const path of [`web/${owner}/${other}.pdf`, `${owner}/telegram--123-456`]) {
    assert.equal(receiptPathFromUrl(receiptUrlForPath(path)), path);
  }
  for (const url of [null, "https://evil.example/api/expenses/receipt?path=anything", "/api/expenses/receipt?path=../../secret", "/api/expenses/receipt?path=other-bucket/key", "/api/expenses/receipt?id=" + owner]) {
    assert.equal(receiptPathFromUrl(url), null);
  }
});

test("storage info V2 top-level fields are authoritative, with legacy metadata fallback", async () => {
  const { receiptObjectMetadata } = await import("../src/lib/expenses/receipt-validation");
  assert.deepEqual(receiptObjectMetadata({ size: 344797, contentType: "application/pdf", metadata: {} }), { size: 344797, type: "application/pdf" });
  assert.deepEqual(receiptObjectMetadata({ size: 99, contentType: "text/html", metadata: { size: 1, mimetype: "application/pdf" } }), { size: 99, type: "text/html" });
  assert.deepEqual(receiptObjectMetadata({ metadata: { size: 100, mimetype: "image/jpeg" } }), { size: 100, type: "image/jpeg" });
  const missing = receiptObjectMetadata(null);
  assert.equal(validReceiptMetadata(missing.type, missing.size), false);
});
