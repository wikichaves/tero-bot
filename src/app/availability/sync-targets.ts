import "server-only";
import { createHash } from "node:crypto";
import { availabilityViewer } from "@/lib/availability/data";
import { getActiveCountry } from "@/lib/country";
import { createAdminClient } from "@/lib/supabase/admin";

export async function syncTargets(selected: string | null) {
  const viewer = await availabilityViewer();
  if (viewer.ids?.length === 0) return [];
  const country = await getActiveCountry(viewer.ids);
  let query = createAdminClient().from("properties").select("id,name,airbnb_ical_url")
    .eq("is_rental", true).not("airbnb_ical_url", "is", null).order("sort_order");
  if (viewer.ids !== null) query = query.in("id", viewer.ids);
  if (country !== "ALL") query = query.eq("country", country);
  if (selected) query = query.eq("id", selected);
  const { data } = await query.throwOnError();
  return data.filter(p => p.airbnb_ical_url);
}

export async function syncStatus(selected: string | null) {
  const targets = await syncTargets(selected);
  if (!targets.length) return [];
  const { data } = await createAdminClient().from("availability_sync")
    .select("property_id,last_success_at,failed,source_hash")
    .in("property_id", targets.map(p => p.id)).throwOnError();
  return targets.map(p => {
    const state = data.find(s => s.property_id === p.id);
    const current = state?.source_hash === createHash("sha256").update(p.airbnb_ical_url).digest("hex");
    return { name: String(p.name), failed: !!state?.failed,
      last: current && state?.last_success_at ? String(state.last_success_at) : null };
  });
}
