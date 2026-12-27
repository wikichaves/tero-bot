import { formatAgendaTime } from "../src/app/dashboard/agenda-time-format";
import test from "node:test";
import assert from "node:assert/strict";
import { PDFDocument } from "pdf-lib";
import { agendaEvents, agendaLimit, agendaPredicate } from "../src/app/dashboard/agenda";
import { renderAgenda } from "../src/app/dashboard/agenda.pdf/render";

const options = { locale: "es", start: "2026-12-30", end: "2027-01-05", title: "Agenda", empty: "Sin movimientos" };

test("agenda export follows visible rows, dates and filters across years", () => {
  const times = { property_id: "p", check_in_time: "16:00", check_out_time: "10:00" };
  const booking = { ...times, check_in: options.end, check_out: "2027-01-06" };
  const events = agendaEvents([{ id: "p", name: "Casa" }], [
    ...Array(6).fill(booking), { ...booking, property_id: "other" },
  ], [{ ...times, agenda_id: "a", first_night: "2026-12-29", last_night: "2027-01-04", label: "Test", notes: null }], options.start)
    .filter(agendaPredicate("", options.start, "all"));
  assert.equal(events.length, 13);
  assert.equal(events.slice(0, agendaLimit(null)).length, 10);
  assert.equal(events.slice(0, agendaLimit("20")).length, 13);
  assert.equal(events.filter(agendaPredicate("6 enero", options.start, "check_out")).length, 6);
  assert.equal(events.filter(agendaPredicate("Test", options.start, "check_out")).length, 1);
  assert.equal(events[0].dateField, "check_out");
  assert.equal(events[0].date, options.end);
});

test("PDF prints empty periods and continues long notes without a photo", async () => {
  const empty = await PDFDocument.load(await renderAgenda([], options));
  assert.equal(empty.getPageCount(), 1);
  const pdf = await PDFDocument.load(await renderAgenda([{
    date: options.start, time: "10:00", kind: "Check-out", arrival: false, guest: "José",
    property: "Casa", detail: "Uso interno", notes: "línea\n".repeat(120),
  }], options));
  assert.ok(pdf.getPageCount() >= 3);
  assert.ok(Math.abs(pdf.getPage(0).getWidth() - 595) < 1);
});

test("dashboard and print use compact local hours without losing minutes", () => {
  assert.deepEqual(["00:00","10:00","12:00","14:00","14:30","16:00:00","23:59","—"].map(formatAgendaTime),
    ["12am","10am","12pm","2pm","2:30pm","4pm","11:59pm","—"]);
});
