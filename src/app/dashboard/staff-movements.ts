import "server-only";
import es from "../../../messages/es.json";
import en from "../../../messages/en.json";
import { agendaSearch } from "./agenda-search";
import { groupDetail, guestTotal } from "./guest-total";
import { getAllowedPropertyIds } from "@/lib/auth/scope";
import { createAdminClient } from "@/lib/supabase/admin";
import { staffNotes } from "./staff-notes";
import { agendaEvents, shiftDay } from "./agenda";

export async function staffMovements(profileId: string, today: string, role: "admin" | "gestor" | "mantenimiento" = "mantenimiento") {
  const ids = await getAllowedPropertyIds({id: profileId, role});
  if (ids !== null && !ids.length) return [];
  const db = createAdminClient();
  const properties = db.from("properties").select("id,name").eq("is_rental", true);
  const {data: houses} = await (ids === null ? properties : properties.in("id", ids)).throwOnError();
  if (!houses.length) return [];
  const rentals = houses.map(h => h.id);
  const [reservations, internal] = await Promise.all([
    db.from("reservations").select("property_id,guest_name,guest_photo_url,guest_count,guest_adults,guest_children,guest_infants,check_in,check_out,check_in_time,check_out_time,notes")
      .in("property_id", rentals).in("status", ["confirmed", "altered"])
      .gte("check_out", today).order("check_in").order("id").throwOnError(),
    db.from("internal_stay_labels").select("property_id,label,first_night,last_night,check_in_time,check_out_time,notes,guest_adults,guest_children,guest_infants,photo_path,stay_type")
      .in("property_id", rentals).gte("last_night", shiftDay(today, -1)).order("first_night").order("agenda_id").throwOnError(),
  ]);
  const stays = await Promise.all(internal.data.map(async s => ({
    guest_count: null, guest_adults: s.guest_adults, guest_children: s.guest_children, guest_infants: s.guest_infants,
    guest_photo_url: s.photo_path ? (await db.storage.from("internal-stay-photos").createSignedUrl(s.photo_path,3600)).data?.signedUrl ?? null : null, guest_name: s.label, property_id: s.property_id, check_in: s.first_night, check_out: shiftDay(s.last_night, 1),
    check_in_time: s.check_in_time, check_out_time: s.check_out_time, notes: s.notes,
  })));
  return agendaEvents(houses, [...reservations.data, ...stays], [], today).flatMap(event =>
    "reservation" in event ? [{
      house: event.property.name, date: event.date, time: event.time,
      guest: event.reservation.guest_name?.trim().replace(/^[?—–-]+$/, "") || null,
      photo: event.reservation.guest_photo_url,
      adults: event.reservation.guest_adults, children: event.reservation.guest_children,
      infants: event.reservation.guest_infants,
      total: guestTotal(event.reservation),
      kind: event.dateField, notes: staffNotes(event.reservation.notes),
    }] : []);
}

export function visibleStaffAgenda(rows: Awaited<ReturnType<typeof staffMovements>>,
  query: string, today: string, filter: string, locale: string) {
  const messages = locale === "es" ? es : en;
  const matches = agendaSearch(query, today);
  return rows.filter(row => filter === "all" || row.kind === filter)
    .map(row => ({
      ...row,
      label: row.kind === "check_in" ? messages.dashboard.checkInLabel : messages.dashboard.checkOutLabel,
      detail: groupDetail(row, messages),
    }))
    .filter(row => !query || matches(row.date, row.house, [row.guest, row.label, row.detail], row.notes));
}
