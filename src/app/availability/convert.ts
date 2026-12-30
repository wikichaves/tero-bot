"use server";

import { revalidatePath } from "next/cache";
import sharp from "sharp";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { shiftDay } from "../dashboard/agenda";

const count = z.coerce.number().int().min(0).max(100);
const schema = z.object({
  label: z.string().trim().min(1).max(200),
  stay_type: z.enum(["internal", "direct"]),
  guest_adults: count.min(1), guest_children: count, guest_infants: count,
  check_in_time: z.iso.time({precision: -1}), check_out_time: z.iso.time({precision: -1}),
  notes: z.string().trim().max(4000),
  amount: z.coerce.number().min(0).max(9999999999.99).nullable(),
  currency: z.enum(["USD","UYU","ARS"]).nullable(),
  start: z.iso.date(), end: z.iso.date(),
});

export async function saveStay(property: string, id: string | null, form: FormData) {
  await requireRole(["admin"]);
  if (!z.uuid().safeParse(property).success || (id !== null && !z.uuid().safeParse(id).success)) return false;
  const db = createAdminClient();
  const table = db.from("internal_stay_labels");
  const old = id ? (await table.select("photo_path,first_night,last_night").eq("property_id",property).eq("agenda_id",id).single()).data : null;
  if (id && !old) return false;
  const photos = db.storage.from("internal-stay-photos");
  if (id && form.get("revert")==="yes") {
    const {error} = await table.delete().eq("property_id",property).eq("agenda_id",id).select("agenda_id").single();
    if (error) return false;
    if (old?.photo_path) await photos.remove([old.photo_path]);
  } else {
    const paid = form.get("stay_type")==="direct" && !!form.get("amount");
    const parsed = schema.safeParse({...Object.fromEntries(form),
      amount: paid ? form.get("amount") : null, currency: paid ? form.get("currency") : null});
    if (!parsed.success) return false;
    const {start,end,...values} = parsed.data;
    if (start>=end || (old && (old.first_night!==start || old.last_night!==shiftDay(end,-1)))) return false;
    const file = form.get("photo");
    let path: string | undefined;
    if (file instanceof File && file.size) {
      if (file.size>800000 || !["image/jpeg","image/png","image/webp"].includes(file.type)) return false;
      const bytes = await sharp(Buffer.from(await file.arrayBuffer()), {limitInputPixels: 25000000})
        .rotate().resize(400,400).jpeg().toBuffer().catch(()=>null);
      if (!bytes) return false;
      path = property + "/" + crypto.randomUUID() + ".jpg";
      if ((await photos.upload(path,bytes,{contentType:"image/jpeg"})).error) return false;
    }
    const row = {...values, ...(path ? {photo_path:path} : {})};
    const operation = id ? table.update(row).eq("property_id",property).eq("agenda_id",id)
      : table.insert({...row,property_id:property,first_night:start,last_night:shiftDay(end,-1)});
    const {error} = await operation.select("agenda_id").single();
    if (error) {
      if (path) await photos.remove([path]);
      return false;
    }
    if (path && old?.photo_path) await photos.remove([old.photo_path]);
  }
  for (const route of ["/availability","/dashboard","/reservations"]) revalidatePath(route);
  return true;
}
