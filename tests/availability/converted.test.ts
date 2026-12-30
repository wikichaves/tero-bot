import assert from "node:assert/strict";
import { test } from "node:test";
import { occupancyRuns } from "../../src/app/availability/occupancy";

test("a direct stay splits a block without changing the imported dates", () => {
  const days = Array.from({length:8}, (_,i)=> "2027-01-"+(18+i));
  const block = {id:"feed", property_id:"4", kind:"block" as const, start_date:days[0], end_date:"2027-01-26"};
  const stay = {property_id:"4",first_night:days[1],last_night:days[5],label:"Familia",stay_type:"direct",photo:"photo"};
  const cells = occupancyRuns(days,[block],new Map(),[stay]);
  assert.equal(cells[0]?.event.end_date,days[1]);
  assert.equal(cells[1]?.displayKind,"reservation");
  assert.equal(cells[1]?.label,"Familia");
  assert.equal(cells[1]?.group?.photo,"photo");
  assert.equal(cells[1]?.span,5);
  assert.equal(cells[6]?.event.start_date,days[6]);
  assert.equal(cells[6]?.span,2);
  assert.equal(block.start_date,days[0]);
  assert.equal(block.end_date,"2027-01-26");
});
