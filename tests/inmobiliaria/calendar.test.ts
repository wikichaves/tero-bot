import assert from 'node:assert/strict';
import { test } from 'node:test';
import { availableWindows, searchDateAvailable, type SearchCalendar } from '../../src/lib/inmobiliaria/calendar';

const rates = [{ start: '2026-12-26', end: '2027-01-05' }, { start: '2027-01-05', end: '2027-02-01' }];
const house = { id: 'one', maxGuests: 4, petAllowed: true, currency: 'USD', demo: false, windows: rates };
const filters = { guests: 3, pet: false };

test('priced windows exclude occupied nights and merge adjacent rate seasons', () => {
  assert.deepEqual(availableWindows(rates, [
    { start: '2026-12-20', end: '2026-12-28' },
    { start: '2027-01-10', end: '2027-01-12' },
    { start: '2027-01-11', end: '2027-01-13' },
  ]), [
    { start: '2026-12-28', end: '2027-01-10' },
    { start: '2027-01-13', end: '2027-02-01' },
  ]);
});

test('dates before opening and outside priced seasons are unavailable', () => {
  const calendar = { houses: [{ ...house, windows: availableWindows(rates, []) }] };
  assert.equal(searchDateAvailable(calendar, '2026-12-25', filters, 'arrival'), false);
  assert.equal(searchDateAvailable(calendar, '2026-12-26', filters, 'arrival'), true);
  assert.equal(searchDateAvailable(calendar, '2027-02-01', filters, 'arrival'), false);
  assert.equal(searchDateAvailable(calendar, '2027-02-01', { ...filters, checkIn: '2027-01-30' }, 'departure'), true);
});

test('checkout may fall on the next booking start but cannot cross occupied nights', () => {
  const calendar = { houses: [{ ...house, windows: availableWindows(rates, [{ start: '2027-01-05', end: '2027-01-10' }]) }] };
  const stay = { ...filters, checkIn: '2026-12-26' };
  assert.equal(searchDateAvailable(calendar, '2027-01-05', stay, 'departure'), true);
  assert.equal(searchDateAvailable(calendar, '2027-01-06', stay, 'departure'), false);
  assert.equal(searchDateAvailable(calendar, '2027-01-11', stay, 'departure'), false);
  assert.equal(searchDateAvailable(calendar, '2027-01-10', filters, 'arrival'), true);
});

test('checkout requires the same house to cover the entire stay', () => {
  const calendar = { houses: [
    { ...house, windows: [{ start: '2026-12-26', end: '2027-01-02' }] },
    { ...house, id: 'two', windows: [{ start: '2027-01-02', end: '2027-02-01' }] },
  ] };
  assert.equal(searchDateAvailable(calendar, '2027-01-05', { ...filters, checkIn: '2026-12-26' }, 'departure'), false);
});

test('capacity, pet eligibility, pair compatibility and missing prices affect selectable dates', () => {
  const calendar: SearchCalendar = { houses: [
    { ...house, windows: availableWindows(rates, []) },
    { ...house, id: 'two', petAllowed: false, windows: availableWindows(rates, []) },
  ] };
  assert.equal(searchDateAvailable(calendar, '2026-12-26', { guests: 8, pet: true }, 'arrival'), true);
  assert.equal(searchDateAvailable(calendar, '2026-12-26', { guests: 9, pet: false }, 'arrival'), false);
  calendar.houses[0].petAllowed = false;
  assert.equal(searchDateAvailable(calendar, '2026-12-26', { guests: 3, pet: true }, 'arrival'), false);
  calendar.houses[1].currency = 'ARS';
  assert.equal(searchDateAvailable(calendar, '2026-12-26', { guests: 8, pet: false }, 'arrival'), false);
  assert.equal(searchDateAvailable({ houses: [] }, '2026-12-26', filters, 'arrival'), false);
});

test('the datepicker allows sixteen guests when the four houses cover the stay', () => {
  const calendar = { houses: ['1','2','3','4'].map(id => ({ ...house, id, windows: availableWindows(rates, []) })) };
  const stay = { guests: 16, pet: false, checkIn: '2027-01-20' };
  assert.equal(searchDateAvailable(calendar, '2027-01-23', stay, 'departure'), true);
  calendar.houses[3].windows = [];
  assert.equal(searchDateAvailable(calendar, '2027-01-23', stay, 'departure'), false);
});

test('minimum stays apply at both ends of a free window', () => {
  const calendar = { houses: [{ ...house, minNights: 3, windows: rates.slice(0, 1) }] };
  assert.equal(searchDateAvailable(calendar, '2027-01-03', filters, 'arrival'), false);
  assert.equal(searchDateAvailable(calendar, '2027-01-02', filters, 'arrival'), true);
  assert.equal(searchDateAvailable(calendar, '2027-01-04', { ...filters, checkIn: '2027-01-02' }, 'departure'), false);
  assert.equal(searchDateAvailable(calendar, '2027-01-05', { ...filters, checkIn: '2027-01-02' }, 'departure'), true);
});
