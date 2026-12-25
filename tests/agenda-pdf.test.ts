import test from "node:test";
import assert from "node:assert/strict";
import { PDFDocument } from "pdf-lib";
import { agendaEvents, shiftDay } from "../src/app/dashboard/agenda";
import { renderAgenda } from "../src/app/dashboard/agenda.pdf/render";

const options = { locale: "es", start: "2026-12-30", end: "2027-01-03", title: "Agenda", empty: "Sin movimientos" };

test("five calendar days include internal departures and all matching rows across years", () => {
  const times = { property_id: "p", check_in_time: "16:00", check_out_time: "10:00" };
  const booking = { ...times, check_in: options.end, check_out: "2027-01-04" };
  const events = agendaEvents([{ id: "p", name: "Casa" }], [
    ...Array(6).fill(booking), { ...booking, property_id: "other" },
  ], [{ ...times, agenda_id: "a", first_night: "2026-12-29", last_night: "2027-01-02", label: "Test", notes: null }], options.start)
    .filter(e => e.date <= shiftDay(options.start, 4));
  assert.equal(events.length, 7);
  assert.equal(events[0].dateField, "check_out");
  assert.equal(events[0].date, options.end);
});

test("PDF prints empty periods and continues long notes without a photo", async () => {
  const empty = await PDFDocument.load(await renderAgenda([], options));
  assert.equal(empty.getPageCount(), 1);
  const pdf = await PDFDocument.load(await renderAgenda([{
    date: options.start, time: "10:00", kind: "Check-out", arrival: false, guest: "José",
    property: "Casa", thumbnail: null, detail: "Uso interno", notes: "línea\n".repeat(120),
  }], options));
  assert.ok(pdf.getPageCount() >= 3);
  assert.ok(Math.abs(pdf.getPage(0).getWidth() - 595) < 1);
});
