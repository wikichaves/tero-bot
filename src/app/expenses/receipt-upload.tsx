"use client";

import { useId, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { createClient } from "@/lib/supabase/client";
import { RECEIPT_BUCKET, receiptMatchesContent, validReceiptMetadata } from "@/lib/expenses/receipt-validation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { attachExpenseReceipt, prepareExpenseReceiptUpload } from "./receipt-actions";

type UploadResult = { path: string; error?: never } | { error: string; path?: never };

export async function uploadExpenseReceipt(file: File, expenseId?: string): Promise<UploadResult> {
  if (!validReceiptMetadata(file.type, file.size) || !receiptMatchesContent(file.type, new Uint8Array(await file.slice(0, 8).arrayBuffer()))) {
    return { error: "invalidFile" };
  }
  const ticket = await prepareExpenseReceiptUpload({ type: file.type, size: file.size, expenseId });
  if (ticket.error) return { error: ticket.error };
  const { error } = await createClient().storage.from(RECEIPT_BUCKET)
    .uploadToSignedUrl(ticket.path!, ticket.token!, file, { contentType: file.type });
  return error ? { error: "uploadFailed" } : { path: ticket.path! };
}

export function ReceiptFileInput({ disabled, onChange }: { disabled?: boolean; onChange?: () => void }) {
  const t = useTranslations("expenseReceipt");
  const id = useId();
  return <div className="grid gap-2">
    <Label htmlFor={id}>{t("label")}</Label>
    <Input id={id} name="receipt_file" type="file" accept="application/pdf,image/jpeg,image/png" disabled={disabled} onChange={onChange} aria-describedby={`${id}-help`} />
    <p id={`${id}-help`} className="text-xs text-muted-foreground">{t("help")}</p>
  </div>;
}

export function ExpenseReceiptUpload({ expenseId, receiptPath, hasReceipt }: { expenseId: string; receiptPath: string | null; hasReceipt: boolean }) {
  const t = useTranslations("expenseReceipt");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const uploaded = useRef<string | null>(null);
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const file = new FormData(form).get("receipt_file");
    if (!(file instanceof File) || !file.size) { setError("chooseFile"); return; }
    setBusy(true); setError(null); setSuccess(false);
    try {
      if (!uploaded.current) {
        const result = await uploadExpenseReceipt(file, expenseId);
        if (result.error) { setError(result.error); return; }
        uploaded.current = result.path!;
      }
      const result = await attachExpenseReceipt(expenseId, uploaded.current, receiptPath);
      if (result.error) { setError(result.error); return; }
      uploaded.current = null; form.reset(); setSuccess(true);
    } catch { setError("uploadFailed"); }
    finally { setBusy(false); }
  }
  return <details className="mt-3">
    <summary className="cursor-pointer text-sm text-muted-foreground hover:text-foreground">{t(hasReceipt ? "replace" : "attach")}</summary>
    <form onSubmit={submit} className="mt-3 grid max-w-md gap-3">
    <ReceiptFileInput disabled={busy} onChange={() => { uploaded.current = null; setError(null); setSuccess(false); }} />
    {error && <p role="alert" className="text-sm text-destructive">{t(error)}</p>}
    {success && <p role="status" className="text-sm text-muted-foreground">{t("saved")}</p>}
    <Button type="submit" size="sm" variant="outline" className="w-fit" disabled={busy}>{t(busy ? "uploading" : hasReceipt ? "replace" : "attach")}</Button>
  </form></details>;
}
