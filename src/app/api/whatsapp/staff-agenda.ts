import type { staffMovements } from "@/app/dashboard/staff-movements";
import type { Locale } from "@/i18n/locales";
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
  if (!arrival && !departure && !notes && !/\b(?:agenda|horarios?|schedule)\b/.test(q)) return null;
  const house = q.match(/\b(?:casa\s*(?:bosque\s*)?|bosque\s*)(\d+)\b/)?.[1];
  return {
    kind: arrival === departure ? null : arrival ? "check_in" : "check_out",
    day: /\b(?:manana|tomorrow)\b/.test(q) ? 1 : /\b(?:hoy|today)\b/.test(q) ? 0 : null,
    house: house ? "bosque " + house : /\bmerced\b/.test(q) ? "merced" : /\b14 de julio\b/.test(q) ? "14 de julio" : null,
    notes,
  };
}

export function agendaReply(rows: Awaited<ReturnType<typeof staffMovements>>,
  query: NonNullable<ReturnType<typeof parseStaffAgenda>>, today: string, locale: Locale) {
  const {dashboard: t, whatsapp} = locale === "es" ? es : en;
  const date = query.day === null ? null : shiftDay(today, query.day);
  let reply = "*" + t.agendaHeading + "*";
  let count = 0;
  for (const row of rows) {
    if ((query.kind && row.kind !== query.kind) || (date && row.date !== date) ||
        (query.house && !normalize(row.house).endsWith(query.house)) ||
        (query.notes && !row.notes)) continue;
    const arrival = row.kind === "check_in";
    const time = row.time ? formatAgendaTime(row.time) :
      arrival ? t.staffDefaultTime.replace("{time}", "4pm") : t.staffNoTime;
    const day = row.date.split("-").reverse().join("/");
    const notes = row.notes.length > 500 ? row.notes.slice(0, 500) + "…" : row.notes;
    const line = "\n\n*" + row.house + "* · " + day + "\n" +
      (arrival ? t.checkInLabel : t.checkOutLabel) + " · " + time + (notes ? "\n" + notes : "");
    if (count === 10 || reply.length + line.length > 3900) return reply + "\n\n" + whatsapp.agendaMore;
    reply += line;
    count++;
  }
  return count ? reply : t.agendaEmpty;
}
