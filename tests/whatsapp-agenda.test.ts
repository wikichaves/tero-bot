import test from "node:test";
import assert from "node:assert/strict";
import { agendaReply, canReadAgenda, parseStaffAgenda } from "../src/app/api/whatsapp/staff-agenda";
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
  const row = {house:"Casa Bosque 2", date:"2027-01-01", time:"14:30", kind:"check_in" as const, notes:staffNotes("Camas juntas. Pago 300 USD.")};
  const reply = (q:string) => agendaReply([row, {...row, house:"Casa Merced", notes:""}],parseStaffAgenda(q)!,"2026-12-31","es");
  const text = reply("notas de casa 2 mañana");
  assert.match(text,/2:30pm/);
  assert.match(text,/Camas juntas/);
  assert.doesNotMatch(text,/Merced|300|USD/);
  assert.doesNotMatch(reply("salidas mañana"),/Bosque/);
  assert.doesNotMatch(reply("agenda hoy"),/Merced/);
  assert.match(reply("horario de checkin/out"),/Merced/);
});
