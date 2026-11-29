import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { getAllowedPropertyIds } from "@/lib/auth/scope";
import type { Profile } from "@/lib/types";
import { canAccessExpense, ownsReceiptPath, receiptMatchesContent, RECEIPT_BUCKET, RECEIPT_TYPES, validReceiptMetadata } from "./receipt-validation";

export async function accessibleExpense(id: string, profile: Profile) {
  const allowed = await getAllowedPropertyIds(profile);
  const { data, error } = await createAdminClient().from("expenses")
    .select("id, property_id, country, receipt_path, receipt_url")
    .eq("id", id).maybeSingle();
  if (error || !data || !canAccessExpense(data.property_id, allowed)) return null;
  return data;
}

/** Check the uploaded object, never trust a browser-supplied path or MIME alone. */
export async function verifiedReceiptPath(path: string, profileId: string): Promise<boolean> {
  if (!ownsReceiptPath(path, profileId)) return false;
  const bucket = createAdminClient().storage.from(RECEIPT_BUCKET);
  const { data: info, error: infoError } = await bucket.info(path);
  const size = Number(info?.metadata?.size);
  const type = String(info?.metadata?.mimetype ?? "");
  if (infoError || !validReceiptMetadata(type, size) || !path.endsWith(`.${RECEIPT_TYPES[type]}`)) return false;
  const { data, error } = await bucket.download(path);
  return !error && !!data && data.size === size && receiptMatchesContent(type, new Uint8Array(await data.slice(0, 8).arrayBuffer()));
}
