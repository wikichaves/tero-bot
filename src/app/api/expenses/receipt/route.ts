import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { accessibleExpense } from "@/lib/expenses/receipts";
import { RECEIPT_BUCKET } from "@/lib/expenses/receipt-validation";

/** Resolve through the expense so a storage key alone never grants access. */
export async function GET(req: NextRequest) {
  const profile = await requireRole(["admin", "gestor"]);
  let id = req.nextUrl.searchParams.get("id");
  const legacyPath = req.nextUrl.searchParams.get("path") ?? "";
  if (!id && /^[0-9a-f-]+\/telegram--?\d+-\d+$/.test(legacyPath)) {
    // Existing Telegram URLs remain valid without changing the bot integration.
    const { data } = await createAdminClient().from("expenses").select("id")
      .eq("receipt_url", `/api/expenses/receipt?path=${encodeURIComponent(legacyPath)}`).maybeSingle();
    id = data?.id ?? null;
  }
  if (!id || !z.uuid().safeParse(id).success) return new NextResponse("Invalid receipt", { status: 400 });
  const expense = await accessibleExpense(id, profile);
  if (!expense) return new NextResponse("Receipt unavailable", { status: 404 });
  // Only a legacy URL stored on this exact row can resolve its legacy key.
  const expectedLegacyUrl = `/api/expenses/receipt?path=${encodeURIComponent(legacyPath)}`;
  const path = expense.receipt_path || (expense.receipt_url === expectedLegacyUrl ? legacyPath : "");
  if (!path) return new NextResponse("Receipt unavailable", { status: 404 });
  const { data, error } = await createAdminClient().storage.from(RECEIPT_BUCKET).createSignedUrl(path, 60);
  if (error || !data) return new NextResponse("Receipt unavailable", { status: 404 });
  const response = NextResponse.redirect(data.signedUrl);
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
