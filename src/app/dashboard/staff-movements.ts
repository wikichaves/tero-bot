import "server-only";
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
    db.from("reservations").select("property_id,check_in,check_out,check_in_time,check_out_time,notes")
      .in("property_id", rentals).in("status", ["confirmed", "altered"])
      .gte("check_out", today).order("check_in").throwOnError(),
    db.from("internal_stay_labels").select("property_id,first_night,last_night,check_in_time,check_out_time,notes")
      .in("property_id", rentals).gte("last_night", shiftDay(today, -1)).throwOnError(),
  ]);
  const stays = internal.data.map(s => ({
    property_id: s.property_id, check_in: s.first_night, check_out: shiftDay(s.last_night, 1),
    check_in_time: s.check_in_time, check_out_time: s.check_out_time, notes: s.notes,
  }));
  return agendaEvents(houses, [...reservations.data, ...stays], [], today).flatMap(event =>
    "reservation" in event ? [{
      house: event.property.name, date: event.date, time: event.time,
      kind: event.dateField, notes: staffNotes(event.reservation.notes),
    }] : []);
}
