# Web expense receipts

The expenses page supports a single private PDF, JPEG or PNG (maximum 10 MiB) per expense. New expenses upload before saving; existing expenses have a separate attach/replace form that only changes `receipt_url`. The existing `receipt_url` stores a durable internal link (the same pattern as Telegram); external URLs remain supported. If an older installation has `receipt_path`, it is read as a fallback without requiring that column.

## Storage and authorization

- Reuses the private `expense-receipts` bucket and its 10 MiB MIME allowlist.
- The browser uploads directly with a signed, non-upsert token; file bytes never traverse a Vercel Server Action request.
- Each web upload uses a random `web/<authenticated-profile-id>/<uuid>.<extension>` key.
- Issuance and attachment require admin/gestor. Existing expense access and property assignments are checked again on completion. Scoped managers cannot access unassigned expenses.
- Completion validates path ownership, stored MIME/size and file signature. A compare-and-set guards concurrent replacement or reassignment. Retrying the same attached path is idempotent.
- `/api/expenses/receipt?path=<storage-key>` authorizes access before returning a one-minute signed redirect with `private, no-store`. Existing Telegram links resolve through their expense row. No bot changes.
- New expense submissions carry a stable client UUID, stored in the existing UNIQUE `source_message_id` as `web:<profile>:<submission>`. Both sequential and concurrent retries return the existing submission instead of inserting twice.
- Failed uploads/saves leave the previous receipt intact. Replaced and abandoned objects are retained (no automatic garbage collection in this change).

## Deploy

No database migration is needed. Reuses `receipt_url` and the existing private bucket from the `Telegram expense receipts` schema section. Do not apply unrelated local schema changes.

## Checks

```
npx tsx --test scripts/test-expense-receipts.ts
npm run lint
npm run build
```

Authenticated smoke: attach a multipage PDF to an existing expense; reload; open the receipt and confirm its pages. Verify the expense amount, date, property and review status remain unchanged. Test unsupported/empty/oversized files, retry after a failed save, and confirm scoped users cannot attach/read another property's receipt. Do not create duplicate real expenses as test fixtures.
