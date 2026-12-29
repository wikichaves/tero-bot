import test from "node:test";
import assert from "node:assert/strict";
import { staffBeds } from "../src/app/dashboard/staff-beds";
import { agendaEvents } from "../src/app/dashboard/agenda";

test("only fixed bed instructions leave private notes", () => {
  assert.equal(staffBeds("3 adultos. Camas separadas. USD 450"), "separate");
  assert.equal(staffBeds("Habría que unir las dos camas."), "together");
  assert.equal(staffBeds("Segudo cuarto, separar en dos camas"), "secondSeparate");
  assert.equal(staffBeds("Segundo dormitorio: juntar camas"), "secondTogether");
  for (const note of [null, "USD 300", "No separar camas", "¿Unir camas?", "Unir camas o separar camas"]) {
    assert.equal(staffBeds(note), "confirm");
  }
});

test("agenda rejects unassigned properties and keeps only upcoming events", () => {
  const row = {property_id:"a", check_in:"2026-12-27", check_out:"2027-01-03", check_in_time:"16:00", check_out_time:"10:00"};
  const events = agendaEvents([{id:"a", name:"Casa"}], [row,{...row, property_id:"b"}], [], "2026-12-28");
  assert.deepEqual(events.map(e => [e.dateField, e.time]), [["check_out","10:00"]]);
  assert.deepEqual(agendaEvents([], [row], [], "2026-12-28"), []);
});
