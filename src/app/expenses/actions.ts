"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { getActiveCountry } from "@/lib/country";
import { getAllowedPropertyIds } from "@/lib/auth/scope";
import { canAccessExpense, receiptUrlForPath } from "@/lib/expenses/receipt-validation";
import { accessibleExpense, verifiedReceiptPath } from "@/lib/expenses/receipts";
import { createAdminClient } from "@/lib/supabase/admin";

const optional = (value: FormDataEntryValue | null) => {
  const text = String(value ?? "").trim();
  return text || null;
};

function expenseValues(formData: FormData) {
  const amount = optional(formData.get("amount"));
  const parsed = z.coerce.number().nonnegative().safeParse(amount);
  if (amount && !parsed.success) throw new Error("El importe no es válido.");
  return {
    property_id: optional(formData.get("property_id")),
    expense_date: optional(formData.get("expense_date")) ?? new Date().toISOString().slice(0, 10),
    vendor: optional(formData.get("vendor")),
    amount: amount ? parsed.data : null,
    currency: (optional(formData.get("currency")) ?? "UYU").toUpperCase(),
    category: optional(formData.get("category")) ?? "otro",
    payment_method: optional(formData.get("payment_method")),
    description: optional(formData.get("description")),
    receipt_url: optional(formData.get("receipt_url")),
  };
}

async function countryForExpense(formData: FormData) {
  const activeCountry = await getActiveCountry();
  const propertyId = optional(formData.get("property_id"));
  if (propertyId) {
    const { data } = await createAdminClient().from("properties").select("country").eq("id", propertyId).maybeSingle();
    if (data?.country === "AR" || data?.country === "UY") return data.country;
  }
  if (activeCountry === "AR" || activeCountry === "UY") return activeCountry;
  throw new Error("Elegí una propiedad para poder asignar el país del gasto.");
}

export async function createExpense(formData: FormData) {
  const profile = await requireRole(["admin", "gestor"]);
  const submissionId = z.uuid().parse(formData.get("submission_id"));
  // source_message_id is already UNIQUE; this also arbitrates concurrent retries.
  const submissionKey = `web:${profile.id}:${submissionId}`;
  const db = createAdminClient();
  const allowed = await getAllowedPropertyIds(profile);
  async function previousSubmission() {
    const { data, error } = await db.from("expenses").select("id, property_id")
      .eq("source_message_id", submissionKey).maybeSingle();
    if (error) throw new Error("No se pudo verificar el gasto.");
    if (data && !canAccessExpense(data.property_id, allowed)) throw new Error("Expense unavailable");
    return data;
  }
  if (await previousSubmission()) { revalidatePath("/expenses"); return; }
  const values = expenseValues(formData);
  if (!canAccessExpense(values.property_id, allowed)) throw new Error("Unauthorized property");
  const receiptPath = optional(formData.get("receipt_path"));
  if (receiptPath && !await verifiedReceiptPath(receiptPath, profile.id)) throw new Error("Invalid receipt");
  const { error } = await db.from("expenses").insert({
    country: await countryForExpense(formData),
    ...values,
    ...(receiptPath ? { receipt_url: receiptUrlForPath(receiptPath) } : {}),
    source: "manual", source_message_id: submissionKey,
    recorded_by: profile.id, review_status: "pending_review",
  });
  if (error && !(error.code === "23505" && await previousSubmission())) throw new Error("No se pudo guardar el gasto.");
  revalidatePath("/expenses");
}

export async function updateExpense(id: string, formData: FormData) {
  const profile = await requireRole(["admin", "gestor"]);
  const expense = await accessibleExpense(id, profile);
  if (!expense) throw new Error("Expense unavailable");
  const values: Partial<ReturnType<typeof expenseValues>> = expenseValues(formData);
  // The inline edit form omits these fields; preserve their existing values.
  for (const key of ["receipt_url", "property_id", "payment_method"] as const) {
    if (!formData.has(key)) delete values[key];
  }
  if (values.property_id !== undefined && !canAccessExpense(values.property_id, await getAllowedPropertyIds(profile))) throw new Error("Unauthorized property");
  const { error } = await createAdminClient().from("expenses").update({ ...values, country: formData.has("property_id") ? await countryForExpense(formData) : expense.country }).eq("id", id);
  if (error) throw new Error("No se pudo actualizar el gasto.");
  revalidatePath("/expenses");
}

export async function deleteExpense(id: string) {
  await requireRole(["admin", "gestor"]);
  const { error } = await createAdminClient().from("expenses").delete().eq("id", id);
  if (error) throw new Error("No se pudo eliminar el gasto.");
  revalidatePath("/expenses");
}
