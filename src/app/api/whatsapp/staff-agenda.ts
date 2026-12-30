import { z } from "zod";
import type { staffMovements } from "@/app/dashboard/staff-movements";
import type { Locale } from "@/i18n/locales";
import { groupDetail } from "@/app/dashboard/guest-total";
import { shiftDay } from "@/app/dashboard/agenda";
import { formatAgendaTime } from "@/app/dashboard/agenda-time-format";
import es from "../../../../messages/es.json";
import en from "../../../../messages/en.json";

export function canReadAgenda(role: string): role is "admin" | "gestor" | "mantenimiento" {
  return role === "admin" || role === "gestor" || role === "mantenimiento";
}

function normalize(text: string) {
  return text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "")
    .replace(/[^a-z0-9]+/g, " ").trim();
}

export function parseStaffAgenda(text: string) {
  const q = normalize(text);
  if (/^(?:tareas?|gasto|consumo|disponibilidad|crear|agregar|anotar|cambiar)\b/.test(q)) return null;
  const arrival = /\b(?:checki? ?ins?|in outs?|llegadas?|entradas?|arrivals?)\b/.test(q);
  const departure = /\b(?:check ?outs?|in outs?|salidas?|departures?|check ?ins? (?:y )?outs?)\b/.test(q);
  const notes = /\b(?:notas?|notes?|pedidos? especiales?|camas?)\b/.test(q);
  const size = /^(?:(?:cuantas?|cuantos?|cantidad de) )?(?:personas?|toallas?|huespedes?)\b/.test(q);
  if (!arrival && !departure && !notes && !size && !/\b(?:agenda|horarios?|schedule)\b/.test(q)) return null;
  const house = q.match(/\b(?:casa\s*(?:bosque\s*)?|bosque\s*)(\d+)\b/)?.[1];
  return {
    kind: arrival === departure ? null : arrival ? "check_in" : "check_out",
    day: /\b(?:manana|tomorrow)\b/.test(q) ? 1 : /\b(?:hoy|today)\b/.test(q) ? 0 : null,
    house: house ? "bosque " + house : /\bmerced\b/.test(q) ? "merced" : /\b14 de julio\b/.test(q) ? "14 de julio" : null,
    notes,
  };
}

export const agendaCursor = z.object({
  type: z.literal("agenda_more"),
  today: z.string(),
  query: z.object({
    kind: z.enum(["check_in", "check_out"]).nullable(),
    day: z.union([z.literal(0), z.literal(1)]).nullable(),
    house: z.string().nullable(),
    notes: z.boolean(),
  }),
  start: z.string().date(),
  offset: z.number().int().nonnegative(),
});

export function wantsMoreAgenda(text: string) {
  return /^(ver mas|mas|more|see more)$/.test(normalize(text));
}

export function agendaReply(rows: Awaited<ReturnType<typeof staffMovements>>,
  query: NonNullable<ReturnType<typeof parseStaffAgenda>>, today: string, locale: Locale, start = today, offset = 0) {
  const {dashboard: t, whatsapp} = locale === "es" ? es : en;
  const date = query.day === null ? null : shiftDay(today, query.day);
  const end = shiftDay(start, 5);
  const calendar = new Intl.DateTimeFormat(locale === "es" ? "es-UY" : "en-US", {
    weekday: "long", day: "numeric", month: "long", timeZone: "UTC",
  });
  let reply = "*" + t.agendaHeading + "*";
  let count = 0;
  function more(nextStart: string, nextOffset: number) {
    return {
      text: (count ? reply : whatsapp.agendaEmptyWindow) + "\n\n" + whatsapp.agendaMore,
      intent: { type: "agenda_more", today, query, start: nextStart, offset: nextOffset },
    };
  }
  let matched = 0;
  for (const row of rows) {
    if (row.date < start) continue;
    if ((query.kind && row.kind !== query.kind) || (date && row.date !== date) ||
        (query.house && !normalize(row.house).endsWith(query.house)) ||
        (query.notes && !row.notes)) continue;
    if (row.date >= end) return more(row.date, 0);
    if (matched++ < offset) continue;
    const arrival = row.kind === "check_in";
    const time = row.time ? formatAgendaTime(row.time) :
      arrival ? t.staffDefaultTime.replace("{time}", "4pm") : t.staffNoTime;
    const label = calendar.format(new Date(row.date + "T00:00:00Z"));
    const day = locale === "es"
      ? label.charAt(0).toUpperCase() + label.slice(1).replace(",", "")
      : label;
    const notes = row.notes.length > 500 ? row.notes.slice(0, 500) + "…" : row.notes;
    const guest = row.guest?.trim().replace(/\s+/g, " ").slice(0, 100);
    const name = guest && !/^[?—–-]+$/.test(guest) ? guest + " · " : "";
    const line = "\n\n*" + row.house + "* · " + day + "\n" +
      (arrival ? t.checkInLabel : t.checkOutLabel) + " · " + time + "\n" + name + groupDetail(row, locale === "es" ? es : en) + (notes ? "\n" + notes : "");
    if (reply.length + line.length > 3900) return more(start, offset + count);
    reply += line;
    count++;
  }
  return { text: count ? reply : t.agendaEmpty, intent: null };
}
