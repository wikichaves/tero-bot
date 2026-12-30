import { getLocale, getTranslations } from "next-intl/server";
import { requireRole } from "@/lib/auth";
import { getAllowedPropertyIds } from "@/lib/auth/scope";
import { getActiveCountry, getCountryPropertyIds } from "@/lib/country";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { movementFilter, agendaPredicate, agendaLimit, agendaEvents, formatGuestGroup, shiftDay } from "../agenda";
import { staffMovements, visibleStaffAgenda } from "../staff-movements";
import { renderAgenda } from "./render";

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const filter = movementFilter(params.get("kind"));
  const query = params.get("q")?.trim().slice(0, 100) ?? "";
  const limit = agendaLimit(params.get("movements"));
  const profile = await requireRole(["admin", "gestor", "mantenimiento"]);
  const locale = await getLocale();
  const t = await getTranslations("dashboard");
  const internal = await getTranslations("reservationsPage");
  const start = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Montevideo", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(new Date());
  async function loadRows() {
    if (profile.role === "mantenimiento") {
      const movements = await staffMovements(profile.id, start);
      return visibleStaffAgenda(movements, query, start, filter, locale).slice(0, limit).map(row => ({
        arrival: row.kind === "check_in", date: row.date, kind: row.label,
        time: row.time?.slice(0, 5) || (row.kind === "check_in" ? "16:00" : "—"),
        property: row.house, guest: row.guest || t("guest"), photo: row.photo,
        detail: row.detail, notes: row.notes,
      }));
    }
    const allowed = await getAllowedPropertyIds(profile);
    const ids = await getCountryPropertyIds(await getActiveCountry(allowed), allowed);
    const db = await createClient();
    const admin = createAdminClient();
    const [properties, reservations, stays] = await Promise.all([
      db.from("properties").select("id,name").in("id", ids).eq("is_rental", true).throwOnError(),
      db.from("reservations").select("property_id,check_in,check_out,check_in_time,check_out_time,guest_name,guest_photo_url,guest_location,guest_count,guest_adults,guest_children,guest_infants,notes")
        .in("property_id", ids).neq("status", "cancelled").gte("check_out", start).order("check_in").order("id").throwOnError(),
      admin.from("internal_stay_labels").select("agenda_id,property_id,label,first_night,last_night,check_in_time,check_out_time,notes,guest_adults,guest_children,guest_infants,photo_path,stay_type")
        .in("property_id", ids).gte("last_night", shiftDay(start, -1)).order("first_night").order("agenda_id").throwOnError(),
    ]);
    const events = agendaEvents(properties.data, reservations.data, stays.data, start)
      .filter(agendaPredicate(query, start, filter)).slice(0, limit);
    return await Promise.all(events.map(async event => {
      const arrival = event.dateField === "check_in";
      const base = {
        arrival, date: event.date, kind: t(arrival ? "checkInLabel" : "checkOutLabel"),
        time: event.time?.slice(0, 5) || (arrival ? "16:00" : "—"),
        property: event.property.name,
      };
      if ("stay" in event) {
        const s = event.stay;
        const { data } = await admin.storage.from("internal-stay-photos")
          .createSignedUrl(s.photo_path ?? `${s.property_id}/${s.first_night}_${s.last_night}`, 120);
        return { ...base, guest: s.label, photo: data?.signedUrl, detail: await formatGuestGroup({guest_count:null,guest_adults:s.guest_adults ?? null,guest_children:s.guest_children ?? null,guest_infants:s.guest_infants ?? null}) || (s.stay_type==="direct" ? "" : internal("internal")), notes: s.notes };
      }
      const r = event.reservation;
      return { ...base, guest: r.guest_name || t("guest"), photo: r.guest_photo_url,
        detail: [await formatGuestGroup(r), r.guest_location].filter(Boolean).join(" · "),
        notes: r.notes?.replace(/^Airbnb reservation: H[A-Z0-9]{6,12}$/, "") };
    }));
  }
  const rows = await loadRows();
  const first = rows[0]?.date ?? start;
  const end = rows.at(-1)?.date ?? start;
  const bytes = await renderAgenda(rows, { locale, start: first, end, title: filter === "all" ? t("agendaHeading") : t(filter === "check_in" ? "checkInLabel" : "checkOutLabel"), empty: t("agendaEmpty") });
  return new Response(new Uint8Array(bytes), { headers: {
    "Content-Type": "application/pdf",
    "Content-Disposition": `attachment; filename="tero-${first}_${end}.pdf"`,
    "Cache-Control": "private, no-store",
  } });
}
