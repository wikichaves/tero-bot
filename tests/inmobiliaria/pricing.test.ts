import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nights, quote, overlaps } from '../../src/lib/inmobiliaria/pricing';
const seasons=[{start:'2026-12-20',end:'2027-01-11',nightlyRate:200},{start:'2027-01-11',end:'2027-12-20',nightlyRate:150}];
assert.equal(nights({checkIn:'2026-12-28',checkOut:'2027-01-28'}),31);
assert.throws(() => nights({checkIn:'2026-02-30',checkOut:'2026-03-02'}), /Invalid stay dates/);
assert.throws(() => quote({checkIn:'2027-02-01',checkOut:'2027-02-04'}, [{start:'2027-02-02',end:'2027-02-03',nightlyRate:100}]), /No rate/);
const q=quote({checkIn:'2026-12-28',checkOut:'2027-01-28'},seasons);
assert.equal(q.breakdown[0].nights,14); assert.equal(q.breakdown[1].nights,17); assert.equal(q.total,5350); assert.equal(q.agencyCommission,829.25); assert.equal(q.ownerNet,4520.75);
assert.equal(overlaps({checkIn:'2027-01-01',checkOut:'2027-01-05'},{checkIn:'2027-01-05',checkOut:'2027-01-07'}),false);
assert.equal(overlaps({checkIn:'2027-01-01',checkOut:'2027-01-05'},{checkIn:'2027-01-04',checkOut:'2027-01-07'}),true);
console.log('inmobiliaria pricing tests passed');

import { rentalOptions } from '../../src/lib/inmobiliaria/options';
const listing = (id:string, property_id:string, max_guests:number, currency='USD') => ({id, property_id, display_name:id, max_guests, floors:null as 1|2|null, demo_only:true, currency, quote:{nights:2,total:100,agencyCommission:15.5,ownerNet:84.5,breakdown:[]}});
test('returns singles for four guests and pairs for six when no single fits', () => {
  const singles = rentalOptions([listing('a','pa',4), listing('b','pb',6)], 4);
  assert.equal(singles.length, 2); assert.ok(singles.every(o => o.houses[0].max_guests >= 4));
  const pairs = rentalOptions([listing('a','pa',4), listing('b','pb',4)], 6);
  assert.equal(pairs.length, 1); assert.equal(pairs[0].houses.length, 2);
});
test('does not combine same property or incompatible currency/demo', () => {
  assert.equal(rentalOptions([listing('a','pa',4), listing('b','pa',4)], 6).length, 0);
  assert.equal(rentalOptions([listing('a','pa',4), listing('b','pb',4,'EUR')], 6).length, 0);
});

test('rejects mixed demo/live pairs and overlapping seasons', () => {
  assert.equal(rentalOptions([listing('a','pa',4), {...listing('b','pb',4),demo_only:false}],6).length,0);
  assert.throws(()=>quote({checkIn:'2027-01-02',checkOut:'2027-01-04'},[
    {start:'2027-01-01',end:'2027-01-04',nightlyRate:100},
    {start:'2027-01-03',end:'2027-01-05',nightlyRate:100}
  ]),/Overlapping/);
});
