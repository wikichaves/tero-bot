import { createHash } from "node:crypto";
import { z } from "zod";
import { CASA_BOSQUE_PROPERTIES, MODULES, TIME_ZONE } from "./config";

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value => {
  const parsed = new Date(value + "T00:00:00Z");
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
});
const time = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);
const rowSchema = z.object({
  id: z.string().uuid(),
  property_id: z.string().uuid(),
  check_in: day,
  check_out: day,
  status: z.enum(["confirmed", "altered"]),
  source: z.enum(["airbnb", "booking", "manual"]),
  check_in_time: time.nullish(),
  check_out_time: time.nullish(),
  // Actual DB reservations have no kind. Reject calendar/owner block wrappers.
  kind: z.literal("reservation").optional(),
});
const policySchema = z.object({ checkIn: time, checkOut: time }).strict();
export type AccessSchedule = z.infer<typeof policySchema>;
const formatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});
function wallTime(ms: number) {
  const parts = Object.fromEntries(formatter.formatToParts(new Date(ms)).map(part => [part.type, part.value]));
  return parts.year + "-" + parts.month + "-" + parts.day + "T" + parts.hour + ":" + parts.minute;
}
function toInstant(date: string, clock: string): number | null {
  const desired = date + "T" + clock;
  const target = Date.parse(desired + ":00Z");
  let candidate = target;
  for (let attempt = 0; attempt < 4; attempt++) {
    const rendered = wallTime(candidate);
    if (rendered === desired) return candidate;
    candidate += target - Date.parse(rendered + ":00Z");
  }
  return null;
}
function refused(reason: string) {
  return { eligible: false as const, mode: "preview_only" as const, readyForGuest: false as const, reason };
}

/** Pure simulation: consumes public.reservations rows, never availability/owner blocks. */
export function previewReservationAccess(input: unknown, schedule?: AccessSchedule) {
  const parsed = rowSchema.safeParse(input);
  if (!parsed.success) return refused("INVALID_OR_EXCLUDED_RESERVATION");
  const row = parsed.data;
  if (!Object.hasOwn(CASA_BOSQUE_PROPERTIES, row.property_id)) return refused("UNMAPPED_PROPERTY");
  if (row.check_out <= row.check_in) return refused("INVALID_DATES");
  let fallback: AccessSchedule | undefined;
  if (schedule !== undefined) {
    const policy = policySchema.safeParse(schedule);
    if (!policy.success) return refused("INVALID_SCHEDULE");
    fallback = policy.data;
  }
  const checkIn = row.check_in_time ?? fallback?.checkIn;
  const checkOut = row.check_out_time ?? fallback?.checkOut;
  if (!checkIn || !checkOut) return refused("SCHEDULE_NOT_CONFIGURED");
  const start = toInstant(row.check_in, checkIn);
  const end = toInstant(row.check_out, checkOut);
  if (start === null || end === null || end <= start) return refused("INVALID_TIME_WINDOW");
  const identity = createHash("sha256").update(JSON.stringify([
    "ttlock-preview-v1", row.id, row.property_id, start, end, MODULES.map(item => item.lockId),
  ])).digest("hex");
  return {
    eligible: true as const, mode: "preview_only" as const, readyForGuest: false as const,
    reservationId: row.id, propertyId: row.property_id, timeZone: TIME_ZONE,
    previewId: "ttlock-preview:" + identity,
    startAt: new Date(start).toISOString(), endAtExclusive: new Date(end).toISOString(),
    modules: MODULES.map(item => ({ ...item, state: "not_programmed" as const })),
    requiresSameCodeOnBothModules: true as const,
    capabilities: { unlock: false, generatePin: false, writePin: false, sendGuestMessage: false },
  };
}
