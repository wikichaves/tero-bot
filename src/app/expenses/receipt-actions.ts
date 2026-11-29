"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { accessibleExpense, verifiedReceiptPath } from "@/lib/expenses/receipts";
import { RECEIPT_BUCKET, RECEIPT_TYPES, validReceiptMetadata } from "@/lib/expenses/receipt-validation";

export async function prepareExpenseReceiptUpload(input: { type: string; size: number; expenseId?: string }) {
  const profile = await requireRole(["admin", "gestor"]);
  if (!validReceiptMetadata(input.type, input.size)) return { error: "invalidFile" as const };
  if (input.expenseId && (!z.uuid().safeParse(input.expenseId).success || !await accessibleExpense(input.expenseId, profile))) {
    return { error: "unavailable" as const };
  }
  const path = `web/${profile.id}/${randomUUID()}.${RECEIPT_TYPES[input.type]}`;
  const { data, error } = await createAdminClient().storage.from(RECEIPT_BUCKET).createSignedUploadUrl(path);
  if (error || !data) return { error: "uploadFailed" as const };
  return { path: data.path, token: data.token };
}

export async function attachExpenseReceipt(id: string, path: string, previousPath: string | null) {
  const profile = await requireRole(["admin", "gestor"]);
  if (!z.uuid().safeParse(id).success) return { error: "unavailable" as const };
  const expense = await accessibleExpense(id, profile);
  if (!expense) return { error: "unavailable" as const };
  // A retry after a lost response is idempotent.
  if (expense.receipt_path === path) return { ok: true as const };
  if (expense.receipt_path !== previousPath) return { error: "changed" as const };
  if (!await verifiedReceiptPath(path, profile.id)) return { error: "invalidFile" as const };
  let query = createAdminClient().from("expenses").update({ receipt_path: path })
    .eq("id", id);
  query = previousPath === null ? query.is("receipt_path", null) : query.eq("receipt_path", previousPath);
  // Also reject a concurrent reassignment after the authorization check.
  query = expense.property_id === null ? query.is("property_id", null) : query.eq("property_id", expense.property_id);
  const { data, error } = await query.select("id").maybeSingle();
  if (error) return { error: "saveFailed" as const };
  if (!data) return { error: "changed" as const };
  // Never delete the prior receipt here: it may be used by another record or
  // an in-flight reader. An unattached upload can be removed by retention jobs.
  revalidatePath("/expenses");
  return { ok: true as const };
}
