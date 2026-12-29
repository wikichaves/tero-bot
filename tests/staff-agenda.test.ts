import test from "node:test";
import assert from "node:assert/strict";
import { staffNotes } from "../src/app/dashboard/staff-notes";
import { agendaEvents } from "../src/app/dashboard/agenda";

test("staff see original bed instructions and special requests", () => {
  const note = "No juntar las camas.\nPreparar cuna y dejar toallas extra.";
  assert.equal(staffNotes(note), note);
  assert.equal(staffNotes(null), "");
});

test("financial sentences and Airbnb references are removed before search", () => {
  assert.equal(staffNotes("Camas separadas. USD 450. Dejar cuna."), "Camas separadas. Dejar cuna.");
  assert.equal(staffNotes("Airbnb reservation: HMABC12345\nHabilitar cuarto de servicio.\nSaldo $900"), "Habilitar cuarto de servicio.");
  assert.equal(staffNotes("Ganancia 3000\nPaid 250 EUR"), "");
});

test("agenda rejects unassigned properties and keeps only upcoming events", () => {
  const row = {property_id:"a", check_in:"2026-12-27", check_out:"2027-01-03", check_in_time:"16:00", check_out_time:"10:00"};
  const events = agendaEvents([{id:"a", name:"Casa"}], [row,{...row, property_id:"b"}], [], "2026-12-28");
  assert.deepEqual(events.map(e => [e.dateField, e.time]), [["check_out","10:00"]]);
  assert.deepEqual(agendaEvents([], [row], [], "2026-12-28"), []);
});
