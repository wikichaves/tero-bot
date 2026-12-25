import { getLocale, getTranslations } from "next-intl/server";
import { requireRole } from "@/lib/auth";
import { getAllowedPropertyIds } from "@/lib/auth/scope";
import { getActiveCountry, getCountryPropertyIds } from "@/lib/country";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { propertyThumbnailUrl } from "@/lib/properties/thumbnails";
import { agendaEvents, formatGuestGroup, shiftDay } from "../agenda";
import { renderAgenda } from "./render";

export async function GET() {
  const profile = await requireRole(["admin", "gestor"]);
  const allowed = await getAllowedPropertyIds(profile);
  const ids = await getCountryPropertyIds(await getActiveCountry(allowed), allowed);
  const db = await createClient();
  const admin = createAdminClient();
  const locale = await getLocale();
  const t = await getTranslations("dashboard");
  const internal = await getTranslations("reservationsPage");
  const start = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Montevideo", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(new Date());
  const end = shiftDay(start, 4);
  const [properties, reservations, stays] = await Promise.all([
    db.from("properties").select("id,name").in("id", ids).eq("is_rental", true).throwOnError(),
    db.from("reservations").select("property_id,check_in,check_out,check_in_time,check_out_time,guest_name,guest_photo_url,guest_location,guest_count,guest_adults,guest_children,guest_infants,notes")
      .in("property_id", ids).neq("status", "cancelled").gte("check_out", start).lte("check_in", end).throwOnError(),
    admin.from("internal_stay_labels").select("agenda_id,property_id,label,first_night,last_night,check_in_time,check_out_time,notes")
      .in("property_id", ids).gte("last_night", shiftDay(start, -1)).lte("first_night", end).throwOnError(),
  ]);
  const events = agendaEvents(properties.data, reservations.data, stays.data, start).filter(e => e.date <= end);
  const rows = await Promise.all(events.map(async event => {
    const arrival = event.dateField === "check_in";
    const base = {
      arrival, date: event.date, kind: t(arrival ? "checkInLabel" : "checkOutLabel"),
      time: event.time?.slice(0, 5) || (arrival ? "16:00" : "—"),
      property: event.property.name, thumbnail: propertyThumbnailUrl(event.property.id),
    };
    if ("stay" in event) {
      const s = event.stay;
      const { data } = await admin.storage.from("internal-stay-photos")
        .createSignedUrl(`${s.property_id}/${s.first_night}_${s.last_night}`, 120);
      return { ...base, guest: s.label, photo: data?.signedUrl, detail: internal("internal"), notes: s.notes };
    }
    const r = event.reservation;
    return { ...base, guest: r.guest_name || t("guest"), photo: r.guest_photo_url,
      detail: [await formatGuestGroup(r), r.guest_location].filter(Boolean).join(" · "),
      notes: r.notes?.replace(/^Airbnb reservation: H[A-Z0-9]{6,12}$/, "") };
  }));
  const bytes = await renderAgenda(rows, { locale, start, end, title: t("agendaHeading"), empty: t("agendaEmpty") });
  return new Response(new Uint8Array(bytes), { headers: {
    "Content-Type": "application/pdf",
    "Content-Disposition": `attachment; filename="tero-${start}_${end}.pdf"`,
    "Cache-Control": "private, no-store",
  } });
}
