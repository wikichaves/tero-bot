"use client";

import { useState, useRef, type InputHTMLAttributes } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ReceiptFileInput, uploadExpenseReceipt } from "./receipt-upload";
import { createExpense } from "./actions";

type Property = { id: string; name: string };

export function NewExpenseDialog({ properties, currency }: { properties: Property[]; currency: string }) {
  const t = useTranslations("newExpenseDialog");
  const [open, setOpen] = useState(false);
  const tr = useTranslations("expenseReceipt");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const uploaded = useRef<string | null>(null);
  const submissionId = useRef<string | null>(null);
  async function submit(formData: FormData) {
    if (busy) return;
    submissionId.current ??= crypto.randomUUID();
    formData.set("submission_id", submissionId.current);
    setBusy(true); setError(null);
    try {
      const file = formData.get("receipt_file");
      if (file instanceof File && file.size && !uploaded.current) {
        const result = await uploadExpenseReceipt(file);
        if (result.error) { setError(result.error); return; }
        uploaded.current = result.path!;
      }
      // The file goes directly to storage, not through the Vercel action body.
      formData.delete("receipt_file");
      if (uploaded.current) formData.set("receipt_path", uploaded.current);
      await createExpense(formData);
      uploaded.current = null; submissionId.current = null; setOpen(false);
    } catch { setError("saveFailed"); }
    finally { setBusy(false); }
  }
  return <Dialog open={open} onOpenChange={(value) => { if (!busy) { setOpen(value); setError(null); uploaded.current = null; submissionId.current = null; } }}>
    <DialogTrigger render={<Button />}>{t("title")}</DialogTrigger>
    <DialogContent mobileSheet className="sm:max-w-2xl">
      <form onSubmit={(event) => { event.preventDefault(); void submit(new FormData(event.currentTarget)); }} className="grid gap-4">
        <DialogHeader><DialogTitle>{t("title")}</DialogTitle><DialogDescription>{t("description")}</DialogDescription></DialogHeader>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3"><Field label={t("fields.date")} name="expense_date" type="date" /><Field label={t("fields.vendor")} name="vendor" placeholder={t("placeholders.vendor")} /><Field label={t("fields.amount")} name="amount" type="number" step="0.01" /></div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3"><Select label={t("fields.currency")} name="currency" options={[currency, "USD"]} values={[currency, "USD"]} /><Select label={t("fields.category")} name="category" options={[t("categoryOptions.combustible"), t("categoryOptions.ferreteria"), t("categoryOptions.materiales"), t("categoryOptions.herramientas"), t("categoryOptions.transporte"), t("categoryOptions.comidas"), t("categoryOptions.servicios"), t("categoryOptions.honorarios"), t("categoryOptions.otro")]} values={["combustible", "ferreteria", "materiales", "herramientas", "transporte", "comidas", "servicios", "honorarios", "otro"]} /><Select label={t("fields.property")} name="property_id" options={[t("unassignedProperty"), ...properties.map((p) => p.name)]} values={["", ...properties.map((p) => p.id)]} /></div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2"><Field label={t("fields.paymentMethod")} name="payment_method" placeholder={t("placeholders.paymentMethod")} /><Field label={t("fields.receiptUrl")} name="receipt_url" type="url" placeholder={t("placeholders.receiptUrl")} /></div>
        <div className="grid gap-2"><Label>{t("fields.description")}</Label><textarea name="description" className="min-h-20 rounded-md border border-input bg-transparent px-3 py-2 text-sm" placeholder={t("placeholders.description")} /></div>
        <ReceiptFileInput disabled={busy} onChange={() => { uploaded.current = null; setError(null); }} />
        {error && <p role="alert" className="text-sm text-destructive">{tr(error)}</p>}
        <DialogFooter><Button type="submit" disabled={busy}>{busy ? tr("uploading") : t("submit")}</Button></DialogFooter>
      </form>
    </DialogContent>
  </Dialog>;
}

function Field({ label, name, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string; name: string }) { return <div className="grid gap-2"><Label>{label}</Label><Input name={name} {...props} /></div>; }
function Select({ label, name, options, values }: { label: string; name: string; options: string[]; values?: string[] }) { return <div className="grid gap-2"><Label>{label}</Label><select name={name} className="h-9 rounded-md border border-input bg-transparent px-3 text-sm">{options.map((option, index) => <option key={option} value={values?.[index] ?? option}>{option}</option>)}</select></div>; }
