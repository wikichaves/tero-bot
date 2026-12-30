import assert from 'node:assert/strict';
import { test } from 'node:test';
import { availabilityView, availabilityViewUrl } from '../../src/app/availability/view-query';

const query = (url: string) => new URL(url, 'https://example.com').searchParams;

test('comparison is the default and legacy calendar links still resolve', () => {
  assert.equal(availabilityView({}), 'compare');
  assert.equal(availabilityView({ view: 'bad' }), 'compare');
  assert.equal(availabilityView({ view: ['compare'] }), 'compare');
  assert.equal(availabilityView({ view: 'compare' }), 'compare');
  assert.equal(availabilityView({ view: 'calendar', property: 'house' }), 'calendar');
});

test('comparison and calendar drop quote filters and start with all houses', () => {
  for (const view of ['compare', 'calendar'] as const) {
  const p = query(availabilityViewUrl({
    checkIn: '2026-12-26', checkOut: '2027-01-05',
    view: 'search', arrival: '2026-12-26', departure: '2027-01-05',
    guests: '3', children: '1', infants: '1', pet: '1', commission: '15.5', property: 'house',
  }, view));
  assert.equal(p.get('view'), view);
  assert.deepEqual([...p.keys()], ['view']);
  }
});

test('returning to search does not restore a legacy calendar stay', () => {
  const p = query(availabilityViewUrl({
    view: 'compare', arrival: '2027-02-01', departure: '2027-02-08',
    checkIn: '2026-12-26', checkOut: '2027-01-05',
  }, 'search'));
  assert.equal(p.has('checkIn'), false);
  assert.equal(p.has('checkOut'), false);
  assert.equal(p.has('arrival'), false);
  assert.equal(p.has('departure'), false);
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

test('search links explicitly select the second tab', () => {
  assert.equal(availabilityView({view:'search'}), 'search');
});
