import type { Reservation } from "@/lib/types";

export type GuestDetails = Pick<Reservation, "guest_count" | "guest_adults" | "guest_children" | "guest_infants" | "notes" | "check_in_time" | "check_out_time"> & { source?: string };

export function localDay(now: Date) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Montevideo", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(now);
}

export function guestTotal(guest?: Pick<GuestDetails, "guest_count" | "guest_adults" | "guest_children" | "guest_infants">) {
  if (guest?.guest_count) return guest.guest_count;
  if (!guest?.guest_adults) return null;
  return guest.guest_adults + (guest.guest_children ?? 0) + (guest.guest_infants ?? 0);
}
