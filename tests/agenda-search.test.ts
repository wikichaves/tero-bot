import { agendaUrl } from "../src/app/dashboard/agenda-url";
import test from "node:test";
import assert from "node:assert/strict";
import { agendaSearch, highlightParts } from "../src/app/dashboard/agenda-search";

const matches = (q: string) => agendaSearch(q, "2026-12-31")("2027-01-02", "Casa 4", ["José Fernández", "Camas separadas", "entrada checkin"]);

test("agenda accepts combined terms, accents, reordered names and typos", () => {
  for (const q of ["FERNANDEZ jose", "Jsoe", "Fernandes", "casa 4 camas", "jose sabado", "check-in 2/1"]) assert.ok(matches(q), q);
  for (const q of ["Casa 2", "4 de enero", "Casa 3", "domingo", "Juan", "2026", "checkout"]) assert.ok(!matches(q), q);
});

test("agenda dates use the movement day across year boundaries", () => {
  for (const q of ["02/01/27", "2-1-2027", "2027-01-02", "2.1", "2 de enero", "sab 2 ene", "pasado mañana", "Saturday", "sbaado"]) assert.ok(matches(q), q);
  for (const q of ["mañana", "hoy", "02/01/26", "1/2", "12/1"]) assert.ok(!matches(q), q);
});

test("similar calendar months remain distinct", () => {
  assert.ok(!agendaSearch("junio", "2027-01-01")("2027-07-01", "Casa", []));
});

test("live searches retain movement kind and reset paging unless loading more", () => {
  assert.equal(agendaUrl("check_in", "3/1"), "/dashboard?kind=check_in&q=3%2F1");
  assert.equal(agendaUrl("check_out", ""), "/dashboard?kind=check_out");
  assert.equal(agendaUrl("all", ""), "/dashboard");
  assert.equal(agendaUrl("all", "Ana & Juan", 20), "/dashboard?q=Ana+%26+Juan&movements=20");
});

test("guest typos match but unrelated short note words do not", () => {
  const search = agendaSearch("pedro", "2027-01-01");
  assert.ok(!search("2027-01-02", "Casa", ["Ana"], "Sí, pero más tarde"));
  assert.ok(search("2027-01-02", "Casa", ["Pedro"]));
  assert.deepEqual(highlightParts("Pedro Díaz", "pedro"), [
    { text: "Pedro", hit: true }, { text: " Díaz", hit: false },
  ]);
  assert.equal(highlightParts("Díaz", "dia")[0].text, "Día");
  assert.ok(highlightParts("Pedro", "perdo")[0].hit);
  assert.ok(!highlightParts("pero", "pedro", true)[0].hit);
});
