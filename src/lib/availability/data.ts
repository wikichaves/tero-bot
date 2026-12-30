import "server-only";
import { cache } from "react";
import { createHash } from "node:crypto";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { monthDays, type Busy } from "./core";

export const availabilityViewer = cache(async function availabilityViewer() {
  const user = await requireUser();
  const db = await createClient();
  const { data: profile, error } = await db.from("profiles").select("id,role").eq("id", user.id).single();
  if (error || !profile) throw new Error("Unable to verify access");
  if (profile.role === "admin") return { admin: true, canSeeNames: true, ids: null };
  const service = createAdminClient();
  if (profile.role === "gestor") {
    const {data, error: scopeError} = await service.from("profile_properties").select("property_id").eq("profile_id",user.id);
    if (scopeError) throw new Error("Unable to verify access");
    return {admin:false, canSeeNames:true, ids:(data ?? []).map(p=>p.property_id as string)};
  }
  if (profile.role !== "agency") redirect("/dashboard");
  const { data: agency, error: ae } = await service.from("agencies").select("active").eq("profile_id", user.id).maybeSingle();
  if (ae) throw new Error("Unable to verify access");
  if (!agency?.active) return { admin: false, canSeeNames: false, ids: [] as string[] };
  const { data, error: pe } = await service.from("agency_properties").select("property_id").eq("profile_id", user.id);
  if (pe) throw new Error("Unable to verify access");
  return { admin: false, canSeeNames: false, ids: (data ?? []).map(p => p.property_id as string) };
});
export async function loadAvailability(month: string) {
  const viewer = await availabilityViewer();
  const days = monthDays(month);
  const end = new Date(`${days.at(-1)}T00:00:00Z`); end.setUTCDate(end.getUTCDate() + 1);
  const until = end.toISOString().slice(0,10);
  const db = createAdminClient();
  let query = db.from("properties").select("id,name,country,bedrooms,max_guests,pets_allowed,floors,airbnb_ical_url,booking_ical_url").eq("is_rental",true).order("sort_order");
  if (viewer.ids !== null) query = query.in("id",viewer.ids);
  const { data: properties, error } = await query;
  if (error) throw new Error("Availability unavailable");
  const ids = (properties ?? []).map(p => p.id);
  const [manual, blocks, imported, rates, sync] = await Promise.all([
    db.from("reservations").select("id,property_id,check_in,check_out").in("property_id",ids).neq("status","cancelled").lt("check_in",until).gt("check_out",days[0]),
    db.from("effective_availability_blocks").select("id,property_id,start_date,end_date").in("property_id",ids).lt("start_date",until).gt("end_date",days[0]),
    db.from("availability_imports").select("uid,property_id,start_date,end_date,kind").in("property_id",ids).lt("start_date",until).gt("end_date",days[0]),
    db.from("seasonal_rates").select("id,property_id,start_date,end_date,amount,currency").in("property_id",ids).lt("start_date",until).gt("end_date",days[0]),
    db.from("availability_sync").select("property_id,last_success_at,failed,source_hash").in("property_id",ids),
  ]);
  if ([manual, blocks, imported, rates, sync].some(r => r.error || (r.data?.length ?? 0) >= 1000)) throw new Error("Availability unavailable");
  // Use the same rate seasons as the quote and PDF for Casa Bosque.
  const bosque = (properties ?? []).filter(p => /^Casa Bosque [1-4]$/.test(p.name)).map(p => p.id);
  const policies = new Map<string, { weeklyDiscountPct: number; fortnightDiscountPct: number }>();
  const calendarRates = (rates.data ?? []).filter(r => !bosque.includes(r.property_id));
  if (bosque.length) {
    const listings = await db.from("rental_listings")
      .select("property_id,weekly_discount_pct,fortnight_discount_pct,rental_rate_seasons(id,start_date,end_date,nightly_rate,currency)")
      .in("property_id", bosque).eq("active", true).eq("demo_only", false);
    if (listings.error) throw new Error("Rates unavailable");
    for (const listing of listings.data ?? []) {
      policies.set(listing.property_id, { weeklyDiscountPct: Number(listing.weekly_discount_pct), fortnightDiscountPct: Number(listing.fortnight_discount_pct) });
      for (const rate of listing.rental_rate_seasons) {
        if (rate.start_date < until && rate.end_date > days[0]) {
          calendarRates.push({ ...rate, property_id: listing.property_id, amount: rate.nightly_rate });
        }
      }
    }
  }
  const busy: Busy[] = [
    ...(manual.data ?? []).map(r => ({ id:r.id, property_id:r.property_id, start_date:r.check_in, end_date:r.check_out, kind:"reservation" as const })),
    ...(blocks.data ?? []).map(r => ({ ...r, kind:"block" as const })),
    ...(imported.data ?? []).map(r => ({ id:r.uid, property_id:r.property_id, start_date:r.start_date,end_date:r.end_date,kind:r.kind as Busy["kind"] })),
  ];
  return { viewer, days, busy, rates: calendarRates, properties: (properties ?? []).map(p => {
    const state = sync.data?.find(s => s.property_id===p.id);
    const fresh = !!state?.last_success_at && Date.now()-Date.parse(state.last_success_at)<6*3600000;
    const hashMatches = p.airbnb_ical_url && state?.source_hash === createHash("sha256").update(p.airbnb_ical_url).digest("hex");
    return { policy: policies.get(p.id), id:p.id as string, name:p.name as string, country:p.country as string, bedrooms:p.bedrooms as number | null, max_guests:p.max_guests as number | null, pets_allowed:p.pets_allowed as boolean | null, floors:p.floors as 1 | 2 | null, lastSync:state?.last_success_at as string | null, known: !p.booking_ical_url && !!p.airbnb_ical_url && !!fresh && !!hashMatches && !state?.failed };
  }) };
}
