"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

const schema = z.object({
  kind: z.enum(["manual","stay"]), id: z.uuid(), property: z.uuid(),
  start: z.iso.date(), end: z.iso.date(),
}).strict().refine(v => v.start < v.end);
export type CancelTarget = z.infer<typeof schema>;

export async function cancelStay(input: CancelTarget) {
  const actor = await requireRole(["admin"]);
  const parsed = schema.safeParse(input);
  if (!parsed.success) return false;
  const {kind,id,property,start,end} = parsed.data;
  const {data,error} = await createAdminClient().rpc("cancel_local_stay", {
    p_kind: kind, p_id: id, p_property: property, p_start: start, p_end: end, p_actor: actor.id,
  });
  if (error || data !== true) return false;
  for (const path of ["/availability", "/dashboard", "/reservations", "/dashboard/reservations/" + id])
    revalidatePath(path);
  return true;
}
