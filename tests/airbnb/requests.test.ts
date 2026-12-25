import assert from "node:assert/strict";
import test from "node:test";
import { parseAirbnbEmail } from "../../src/lib/airbnb/parse-email";

const text = "RESPONDÉ LA SOLICITUD DE ANA Aceptar o rechazar HM12345678 Check-in Check-out mié, 29 dic 2027 mié, 5 ene 2028";
const headers = (Value: string) => [{ Name: "X-Template", Value }];

test("pending requests retain audit details without creating bookings", () => {
  for (const input of [
    { subject: "Pendiente: Solicitud de reserva en Casa Test" },
    { subject: "Airbnb", headers: headers("BOOKING_RTB_TO_HOST") },
    { subject: "Airbnb" },
  ]) {
    const result = parseAirbnbEmail({ ...input, text });
    assert.equal(result.kind, "request");
    assert.equal(result.check_in, "2027-12-29");
    assert.equal(result.check_out, "2028-01-05");
    assert.equal(result.guest_first_name, "ANA");
  }
});

test("only explicit booking evidence promotes the same code", () => {
  const email = (subject: string, template?: string) =>
    parseAirbnbEmail({ subject, text: "HM12345678", headers: template ? headers(template) : [] }).kind;
  assert.equal(email("Booking request"), "request");
  assert.equal(email("Reminder", "BOOKING_RTB_REMINDER_TO_HOST"), "request");
  assert.equal(email("Reserva confirmada", "BOOKING_RESERVATION_REMINDER_TO_HOST"), "unknown");
  assert.equal(email("Airbnb"), "unknown");
  assert.equal(email("Airbnb", "reservation/alteration/alteration_requested"), "request");
  assert.equal(email("Airbnb", "reservation/alteration/alteration_accepted"), "modification");
  assert.equal(email("Booking request accepted"), "confirmation");
  assert.equal(email("Airbnb", "BOOKING_CONFIRMATION_TO_HOST"), "confirmation");
  assert.equal(email("Airbnb", "CANCELLATIONS_RESERVATION_CANCELED_BY_HOST_TO_HOST"), "cancellation");
});
