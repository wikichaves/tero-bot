import { guestTotal } from "../src/app/dashboard/guest-total";
import test from "node:test";
import assert from "node:assert/strict";
import { agendaCursor, wantsMoreAgenda, agendaReply, canReadAgenda, parseStaffAgenda } from "../src/app/api/whatsapp/staff-agenda";
import { staffNotes } from "../src/app/dashboard/staff-notes";

test("only operational roles have WhatsApp agenda access", () => {
  for (const role of ["admin", "gestor", "mantenimiento"]) assert.ok(canReadAgenda(role));
  for (const role of ["guest", "agency", "proveedor", ""]) assert.ok(!canReadAgenda(role));
});

test("recognizes arrivals, departures and combined requests", () => {
  for (const q of ["próximos checki-in", "checkins", "llegadas"]) assert.equal(parseStaffAgenda(q)?.kind, "check_in");
  for (const q of ["próximos check-out", "salidas", "checkouts"]) assert.equal(parseStaffAgenda(q)?.kind, "check_out");
  for (const q of ["horario de checkin/out", "agenda", "horarios de check-in y check-out"]) assert.equal(parseStaffAgenda(q)?.kind, null);
  for (const q of ["ayuda", "tarea preparar camas", "consumo"]) assert.equal(parseStaffAgenda(q), null);
});

test("filters dates and houses and renders only operational notes", () => {
  const row = {photo: null, adults: null, children: null, infants: null, total: null, guest: null, house:"Casa Bosque 2", date:"2027-01-01", time:"14:30", kind:"check_in" as const, notes:staffNotes("Camas juntas. Pago 300 USD.")};
  const reply = (q:string) => agendaReply([row, {...row, house:"Casa Merced", notes:""}],parseStaffAgenda(q)!,"2026-12-31","es").text;
  const text = reply("notas de casa 2 mañana");
  assert.match(text,/2:30pm/);
  assert.match(text,/Cantidad a confirmar/);
  assert.match(text,/Camas juntas/);
  assert.doesNotMatch(text,/Merced|300|USD/);
  assert.doesNotMatch(reply("salidas mañana"),/Bosque/);
  assert.doesNotMatch(reply("agenda hoy"),/Merced/);
  assert.match(reply("horario de checkin/out"),/Merced/);
});

test("WhatsApp shows readable local calendar days across New Year", () => {
  const row = {photo: null, adults: 2, children: 2, infants: null, total: 4, guest: " Ana Pérez ", house: "Casa Bosque 1", date: "2026-12-29", time: "16:00", kind: "check_in" as const, notes: ""};
  const query = parseStaffAgenda("agenda")!;
  const text = agendaReply([row, {...row, date: "2027-01-01"}], query, row.date, "es").text;
  assert.match(text, /Check-in · 4pm\nAna Pérez · 4 personas · 2 adultos y 2 niños/);
  assert.doesNotMatch(agendaReply([{...row, guest: "—"}], query, row.date, "es").text, /—/);
  assert.match(text, /Martes 29 de diciembre/);
  assert.match(text, /Viernes 1 de enero/);
  assert.match(agendaReply([row], query, row.date, "en").text, /Tuesday, December 29/);
});

test("five days inclusive, then continue with the same filters", () => {
  const row = {photo: null, adults: null, children: null, infants: null, total: null, guest: null, house:"Casa Bosque 2", date:"2027-01-02", time:"14:00", kind:"check_in" as const, notes:"Cuna"};
  const rows = [row, {...row, date:"2027-01-03", notes:"Camas"}, {...row, date:"2027-01-03", house:"Merced"}];
  const today = "2026-12-29";
  const first = agendaReply(rows, parseStaffAgenda("notas Casa 2")!, today, "es");
  assert.match(first.text, /Cuna/);
  assert.doesNotMatch(first.text, /Camas/);
  assert.match(first.text, /Ver más/);
  assert.ok(wantsMoreAgenda("Ver mas"));
  const c = agendaCursor.parse(first.intent);
  const next = agendaReply(rows, c.query, today, "es", c.start, c.offset);
  assert.match(next.text, /Camas/);
  assert.doesNotMatch(next.text, /Cuna|Merced/);
  assert.equal(next.intent, null);
  assert.equal(agendaReply(rows, parseStaffAgenda("hoy agenda")!, today, "es").intent, null);
});

test("guest totals count children and infants without double counting the stated total", () => {
  const row = {guest_count: 4, guest_adults: 2, guest_children: 1, guest_infants: 1};
  assert.equal(guestTotal(row), 4);
  assert.equal(guestTotal({...row, guest_count: null}), 4);
  assert.equal(guestTotal({...row, guest_count: 5}), 5);
  assert.equal(parseStaffAgenda("Busco casa para 4 personas"), null);
  assert.equal(parseStaffAgenda("¿Cuántas personas son en Casa 2?")?.house, "bosque 2");
});
