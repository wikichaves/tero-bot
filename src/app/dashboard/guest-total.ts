import type { Reservation } from "@/lib/types";

export function guestTotal(row: Pick<Reservation, "guest_count" | "guest_adults" | "guest_children" | "guest_infants">) {
  const breakdown = (row.guest_adults ?? 0) + (row.guest_children ?? 0) + (row.guest_infants ?? 0);
  return Math.max(0, row.guest_count ?? 0, breakdown) || null;
}

function guestTotalLabel(total: number | null, labels: {
  peopleUnknown: string; peopleOne: string; peopleOther: string;
}) {
  if (!total) return labels.peopleUnknown;
  return (total === 1 ? labels.peopleOne : labels.peopleOther).replace("{n}", String(total));
}

type Group = {total: number | null; adults?: number | null; children?: number | null; infants?: number | null};

export function groupDetail(row: Group, messages: Pick<typeof import("../../../messages/es.json"), "guests" | "dashboard">) {
  const g = messages.guests;
  const parts: string[] = [];
  function add(n: number | null | undefined, one: string, other: string) {
    if (n && n > 0) parts.push((n === 1 ? one : other).replace("{n}", String(n)));
  }
  add(row.adults, g.adultsOne, g.adultsOther);
  add(row.children, g.childrenOne, g.childrenOther);
  add(row.infants, g.infantsOne, g.infantsOther);
  const total = guestTotalLabel(row.total, messages.dashboard);
  if (!parts.length) return total;
  if (parts.length === 1 && [row.adults, row.children, row.infants].includes(row.total)) return parts[0];
  const last = parts.pop();
  const breakdown = parts.length ? parts.join(", ") + " " + g.and + " " + last : last;
  return total + " · " + breakdown;
}
