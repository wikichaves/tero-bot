import assert from 'node:assert/strict';
import { nights, quote, overlaps } from '../../src/lib/inmobiliaria/pricing';
const seasons=[{start:'2026-12-20',end:'2027-01-11',nightlyRate:200},{start:'2027-01-11',end:'2027-12-20',nightlyRate:150}];
assert.equal(nights({checkIn:'2026-12-28',checkOut:'2027-01-28'}),31);
const q=quote({checkIn:'2026-12-28',checkOut:'2027-01-28'},seasons);
assert.equal(q.breakdown[0].nights,14); assert.equal(q.breakdown[1].nights,17); assert.equal(q.total,5350); assert.equal(q.agencyCommission,829.25); assert.equal(q.ownerNet,4520.75);
assert.equal(overlaps({checkIn:'2027-01-01',checkOut:'2027-01-05'},{checkIn:'2027-01-05',checkOut:'2027-01-07'}),false);
assert.equal(overlaps({checkIn:'2027-01-01',checkOut:'2027-01-05'},{checkIn:'2027-01-04',checkOut:'2027-01-07'}),true);
console.log('inmobiliaria pricing tests passed');
