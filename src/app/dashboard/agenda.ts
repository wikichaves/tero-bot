import { agendaSearch } from "./agenda-search";
import { addDays, formatISO, parseISO } from "date-fns";
import type { Reservation } from "@/lib/types";
import { getTranslations } from "next-intl/server";

export type InternalStay = Pick<Reservation, "check_in_time" | "check_out_time" | "notes"> & { guest_adults?: number|null; guest_children?: number|null; guest_infants?: number|null; photo_path?: string|null; stay_type?: string; agenda_id: string; property_id: string; first_night: string; last_night: string; label: string };

export function shiftDay(day: string, amount: number) {
  return formatISO(addDays(parseISO(day), amount), { representation: "date" });
}

export const PAGE_SIZE = 10;

export function agendaLimit(value: unknown) {
  const count = typeof value === "string" ? Number(value) : 0;
  return Number.isSafeInteger(count) && count > 0 ? count : PAGE_SIZE;
}

export function agendaEvents<P extends {id: string; name: string}, R extends Pick<Reservation,
  "property_id" | "check_in" | "check_out" | "check_in_time" | "check_out_time">>(
  properties: P[], reservations: R[], stays: InternalStay[], today: string,
) {
  const byId = new Map(properties.map((p) => [p.id, p]));
  const internalEvents = stays.flatMap(stay => {
    const property = byId.get(stay.property_id);
    if (!property) return [];
    return (["check_in", "check_out"] as const).map(dateField => ({
      property, stay, dateField, time: dateField === "check_in" ? stay.check_in_time : stay.check_out_time,
      date: dateField === "check_in" ? stay.first_night : shiftDay(stay.last_night, 1),
    })).filter(event => event.date >= today);
  });
  return [...internalEvents, ...reservations.flatMap((reservation) => {
    const property = byId.get(reservation.property_id);
    if (!property) return [];
    return (["check_in", "check_out"] as const)
      .filter((field) => reservation[field] >= today)
      .map((dateField) => ({
        property, reservation, dateField, date: reservation[dateField],
        time: dateField === "check_in" ? reservation.check_in_time : reservation.check_out_time,
      }));
  })].sort((a, b) =>
    a.date.localeCompare(b.date) ||
    (a.time || (a.dateField === "check_in" ? "16:00" : "99:99")).localeCompare(
      b.time || (b.dateField === "check_in" ? "16:00" : "99:99")
    ) ||
    Number(a.dateField === "check_in") - Number(b.dateField === "check_in")
  );
}

/**
 * Build the guest group composition string in the active locale.
 * - adults=1 → "1 adulto" / "1 adult"
 * - adults=2, children=1 → "2 adultos y 1 niño" / "2 adults and 1 child"
 * Falls back to "N huésped(es)" / "N guest(s)" when only `guest_count`
 * is set.
 */
export async function formatGuestGroup(
  r: Pick<Reservation, "guest_adults" | "guest_children" | "guest_infants" | "guest_count">,
): Promise<string | null> {
  const t = await getTranslations("guests");
  const parts: string[] = [];
  if (r.guest_adults && r.guest_adults > 0) {
    parts.push(
      r.guest_adults === 1
        ? t("adultsOne", { n: 1 })
        : t("adultsOther", { n: r.guest_adults }),
    );
  }
  if (r.guest_children && r.guest_children > 0) {
    parts.push(
      r.guest_children === 1
        ? t("childrenOne", { n: 1 })
        : t("childrenOther", { n: r.guest_children }),
    );
  }
  if (r.guest_infants && r.guest_infants > 0) {
    parts.push(
      r.guest_infants === 1
        ? t("infantsOne", { n: 1 })
        : t("infantsOther", { n: r.guest_infants }),
    );
  }
  if (parts.length > 0) {
    if (parts.length === 1) return parts[0];
    const and = t("and");
    if (parts.length === 2) return `${parts[0]} ${and} ${parts[1]}`;
    return `${parts.slice(0, -1).join(", ")} ${and} ${parts[parts.length - 1]}`;
  }
  if (r.guest_count && r.guest_count > 0) {
    return r.guest_count === 1
      ? t("guestsOne", { n: 1 })
      : t("guestsOther", { n: r.guest_count });
  }
  return null;
}

export function movementFilter(value: unknown) {
  return value === "check_in" || value === "check_out" ? value : "all";
}

export function matchesMovement(event: { dateField: string }, filter: ReturnType<typeof movementFilter>) {
  return filter === "all" || event.dateField === filter;
}

type SearchEvent = { date: string; dateField: string; property: { name: string } } & (
  | { stay: Pick<InternalStay, "label" | "notes" | "stay_type"> }
  | { reservation: Pick<Reservation, "guest_name" | "guest_location" | "notes"> }
);

export function agendaPredicate(query: string, today: string, filter: ReturnType<typeof movementFilter>) {
  const matches = agendaSearch(query, today);
  return (event: SearchEvent) => {
    if (!matchesMovement(event, filter)) return false;
    if (!query) return true;
    const guest = "stay" in event
      ? [event.stay.label, event.stay.stay_type==="direct" ? "directa direct" : "uso interno internal"]
      : [event.reservation.guest_name, event.reservation.guest_location];
    return matches(event.date, event.property.name, [...guest,
      event.dateField === "check_in" ? "entrada llegada checkin" : "salida checkout"],
      "stay" in event ? event.stay.notes : event.reservation.notes);
  };
}
