import assert from 'node:assert/strict';
import { test } from 'node:test';
import { quote } from '../../src/lib/inmobiliaria/pricing';
import { rentalOptions, type QuotedListing } from '../../src/lib/inmobiliaria/options';
import { availabilityConfirmed, occupiedPropertyIds } from '../../src/lib/inmobiliaria/availability';
import { availabilityUrl, infantCount } from '../../src/lib/inmobiliaria/search';
const seasons = [{ start: '2026-12-01', end: '2027-02-01', nightlyRate: 750 }];
const policy = { weeklyDiscountPct: 10, fortnightDiscountPct: 20 };
function priced(n: number, rate = .15) {
  return quote({ checkIn: '2026-12-01', checkOut: `2026-12-${String(n + 1).padStart(2, '0')}` }, seasons, rate, policy);
}
function house(id: string, overrides: Partial<QuotedListing> = {}): QuotedListing {
  return { id, property_id: id, display_name: id, max_guests: 4, floors: null,
    demo_only: false, currency: 'USD', quote: priced(10), pets_allowed: true,
    pet_nightly_fee_usd: 10, ...overrides };
}
test('weekly and fortnight discounts have exact non-stacking boundaries', () => {
  for (const [n, pct] of [[6,0],[7,10],[13,10],[14,20],[21,20]]) {
    const q = priced(n); assert.equal(q.discountPct, pct);
    assert.equal(q.total, n * 750 * (1 - pct / 100));
  }
});
test('ten-night example uses discounted total for commission', () => {
  const q = priced(10);
  assert.deepEqual([q.subtotal,q.discount,q.total,q.agencyCommission,q.ownerNet], [7500,750,6750,1012.5,5737.5]);
});
test('invalid financial policies fail closed', () => {
  const stay = { checkIn:'2026-12-01', checkOut:'2026-12-11' };
  for (const pct of [-1,101,NaN,Infinity]) assert.throws(() => quote(stay,seasons,.15,{weeklyDiscountPct:pct}));
  for (const rate of [-1,1.1,NaN,Infinity]) assert.throws(() => rentalOptions([house('1')],4,true,rate));
});
test('pet surcharge is not discounted and commission includes it', () => {
  const [o] = rentalOptions([house('1')],4,true,.15);
  assert.deepEqual([o.petFee,o.total,o.agencyCommission,o.ownerNet,o.petPropertyId], [100,6850,1027.5,5822.5,'1']);
  assert.equal(rentalOptions([house('1')],4,false,.15)[0].total,6750);
});
test('one pet is charged once when two houses are needed', () => {
  const [o] = rentalOptions([house('1'),house('2')],6,true,.15);
  assert.equal(o.houses.length,2); assert.equal(o.petFee,100);
  assert.equal(o.total,13600); assert.equal(o.agencyCommission,2040);
});
test('sixteen guests get one four-house stay with combined totals', () => {
  const houses = ['1','2','3','4'].map(id => house(id));
  const options = rentalOptions(houses,16,false,.155);
  assert.equal(options.length,1);
  assert.equal(options[0].houses.length,4);
  assert.equal(options[0].total,27000);
  assert.equal(options[0].agencyCommission,4185);
  assert.equal(options[0].ownerNet,22815);
  assert.equal(rentalOptions(houses.slice(0,3),16).length,0);
});
test('three-house groups use the minimum number of houses and charge one pet only', () => {
  const options = rentalOptions(['1','2','3','4'].map(id => house(id)),10,true,0);
  assert.equal(options.length,4);
  assert.ok(options.every(o => o.houses.length === 3 && o.petFee === 100));
  assert.ok(options.every(o => o.total === 20350 && o.agencyCommission === 0 && o.ownerNet === 20350));
});
test('pet is allocated only to a configured eligible house', () => {
  assert.equal(rentalOptions([house('1',{pets_allowed:false})],4,true).length,0);
  for (const fee of [null,NaN,-1,Infinity]) assert.equal(rentalOptions([house('1',{pet_nightly_fee_usd:fee})],4,true).length,0);
  assert.equal(rentalOptions([house('1',{currency:'EUR'})],4,true).length,0);
  const [o] = rentalOptions([house('1',{pets_allowed:false}),house('2')],6,true);
  assert.equal(o.petPropertyId,'2');
});
test('commission preserves zero and exact requested rate, not a rounded ratio', () => {
  const h = house('1',{quote:{nights:1,total:1.01,agencyCommission:.16,ownerNet:.85,breakdown:[]}});
  assert.equal(rentalOptions([h],4,true,0)[0].agencyCommission,0);
  assert.equal(rentalOptions([h],4,true,.155)[0].agencyCommission,1.71);
});
test('all three occupancy sources suppress houses including Casa 4 blocks', () => {
  const busy=occupiedPropertyIds([{property_id:'1'}],[{property_id:'4'}],[{property_id:'2'}]);
  assert.deepEqual([...busy].sort(),['1','2','4']);
  assert.deepEqual(rentalOptions(['1','2','3','4'].filter(id=>!busy.has(id)).map(id=>house(id)),4).map(o=>o.houses[0].id),['3']);
});
test('freshness rejects stale, failed, changed, unknown and future sources', () => {
  const now=Date.parse('2026-12-11T15:00:00Z');
  const good={last_success_at:'2026-12-11T14:00:00Z',source_hash:'a',failed:false};
  assert.equal(availabilityConfirmed('a',false,good,now),true);
  assert.equal(availabilityConfirmed('a',true,good,now),false);
  assert.equal(availabilityConfirmed(null,false,good,now),false);
  assert.equal(availabilityConfirmed('a',false,undefined,now),false);
  for (const state of [{...good,failed:true},{...good,source_hash:'b'},{...good,last_success_at:null},
    {...good,last_success_at:'2026-12-11T09:00:00Z'},{...good,last_success_at:'2026-12-11T16:00:00Z'}]) {
    assert.equal(availabilityConfirmed('a',false,state,now),false);
  }
});
test('search, shared URL and clearing dates preserve pet and commission', () => {
  const search={checkIn:'2026-12-26',checkOut:'2027-01-05',guests:3,infants:2,commission:15.5,pet:true};
  for (const dates of [true,false]) {
    const u=new URL(availabilityUrl(search,dates),'https://tero.bot');
    assert.equal(u.searchParams.get('infants'),'2');
    assert.equal(u.pathname,'/availability'); assert.equal(u.searchParams.get('pet'),'1');
    assert.equal(u.searchParams.get('commission'),'15.5'); assert.equal(u.searchParams.get('guests'),'3');
    assert.equal(u.searchParams.has('checkIn'),dates); assert.equal(u.searchParams.has('checkOut'),dates);
  }
});

test('infants normalize independently of paying guests', () => {
  for (const value of [undefined, null, -1, '-1', '1.5', Infinity, 'bad', ['2'], Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal(infantCount(value), 0);
  }
  assert.equal(infantCount('2'), 2);
  assert.equal(infantCount(0), 0);
  const search = {checkIn:'2026-12-26',checkOut:'2027-01-05',guests:4,infants:2,commission:15,pet:false};
  const params = new URL(availabilityUrl(search), 'https://tero.bot').searchParams;
  const options = rentalOptions([house('1')], Number(params.get('guests')), false, .15);
  assert.equal(options.length, 1);
  assert.equal(options[0].houses.length, 1);
  assert.equal(options[0].total, 6750);
});
