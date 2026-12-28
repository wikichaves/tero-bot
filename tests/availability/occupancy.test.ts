import test from "node:test";
import assert from "node:assert/strict";
import { occupancyRuns } from "../../src/app/availability/occupancy";

const days = ["2026-12-31","2027-01-01","2027-01-02","2027-01-03","2027-01-04"];
const first = { property_id: "a", id: "1", start_date: days[0], end_date: days[3], kind: "reservation" as const };
const second = { ...first, id: "2", start_date: days[3], end_date: days[4] };

test("keep one guest label across month boundary and separate back-to-back stays", () => {
  const cells = occupancyRuns(days, [first,second], new Map([["1","Ana"],["2","Sol"]]), []);
  assert.deepEqual(cells.map(c => c && [c.label,c.span]), [["Ana",3],["Ana",0],["Ana",0],["Sol",1],null]);
});

test("internal group applies only to its occupied nights, including the last night", () => {
  const block = { ...first, kind: "block" as const };
  const group = {property_id:"a", first_night:days[0], last_night:days[3], label:"Familia", photo:"family.jpg"};
  const cells = occupancyRuns(days,[block],new Map(),[group]);
  assert.deepEqual(cells.map(c => c?.label),["Familia","Familia","Familia",undefined,undefined]);
  assert.equal(cells[0]?.span, 3);
  assert.equal(cells[0]?.group?.photo, "family.jpg");
  assert.equal(occupancyRuns(days,[block],new Map(),[])[1]?.label,"");
});

test("internal stays look reserved without changing the underlying block", () => {
  const block = { ...first, kind: "block" as const };
  const group = { property_id: "a", first_night: days[1], last_night: days[2], label: "Wiki" };
  const cells = occupancyRuns(days, [block], new Map(), [group]);
  assert.deepEqual(cells.slice(0, 3).map(c => c?.displayKind), ["block", "reservation", "reservation"]);
  assert.equal(cells[1]?.event.kind, "block");
  assert.equal(occupancyRuns(days, [block], new Map(), [])[1]?.displayKind, "block");
});
