import assert from 'node:assert/strict';
import { test } from 'node:test';
import { availabilityView, availabilityViewUrl } from '../../src/app/availability/view-query';

const query = (url: string) => new URL(url, 'https://example.com').searchParams;

test('search stays the default and legacy calendar links still resolve', () => {
  assert.equal(availabilityView({}), 'search');
  assert.equal(availabilityView({ view: 'bad' }), 'search');
  assert.equal(availabilityView({ view: ['compare'] }), 'search');
  assert.equal(availabilityView({ view: 'compare' }), 'compare');
  assert.equal(availabilityView({ view: 'calendar', property: 'house' }), 'calendar');
});

test('comparison carries quote dates and inputs and shows all houses', () => {
  const p = query(availabilityViewUrl({
    checkIn: '2026-12-26', checkOut: '2027-01-05',
    guests: '3', infants: '1', pet: '1', commission: '15.5', property: 'house',
  }, 'compare'));
  assert.equal(p.get('view'), 'compare');
  assert.equal(p.get('arrival'), '2026-12-26');
  assert.equal(p.get('departure'), '2027-01-05');
  for (const [key, value] of Object.entries({ guests: '3', infants: '1', pet: '1', commission: '15.5' })) {
    assert.equal(p.get(key), value);
  }
  assert.equal(p.has('property'), false);
});

test('returning to search uses the updated stay instead of stale quote dates', () => {
  const p = query(availabilityViewUrl({
    view: 'compare', arrival: '2027-02-01', departure: '2027-02-08',
    checkIn: '2026-12-26', checkOut: '2027-01-05',
  }, 'search'));
  assert.equal(p.get('checkIn'), '2027-02-01');
  assert.equal(p.get('checkOut'), '2027-02-08');
});

test('cleared stay does not restore stale dates', () => {
  const p = query(availabilityViewUrl({
    view: 'compare', checkIn: '2026-12-26', checkOut: '2027-01-05',
  }, 'search'));
  assert.equal(p.has('checkIn'), false);
  assert.equal(p.has('checkOut'), false);
});

test('calendar selection and period are retained', () => {
  const p = query(availabilityViewUrl({
    view: 'compare', month: '2027-02', months: '3', property: 'house',
  }, 'calendar'));
  assert.equal(p.get('property'), 'house');
  assert.equal(p.get('month'), '2027-02');
  assert.equal(p.get('months'), '3');
});
