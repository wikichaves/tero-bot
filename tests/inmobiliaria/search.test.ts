import assert from 'node:assert/strict';
import { test } from 'node:test';
import { availabilityUrl, parseQuoteSearch, searchIssues } from '../../src/lib/inmobiliaria/search';

const defaults = { checkIn: '', checkOut: '', guests: 1, infants: 0, commission: 15.5, pet: false };

test('missing and repeated query values retain existing defaults', () => {
  assert.deepEqual(parseQuoteSearch({}), defaults);
  assert.deepEqual(parseQuoteSearch({
    checkIn: ['2026-12-26'], checkOut: ['2027-01-05'],
    guests: ['3'], infants: ['2'], commission: ['0'], pet: ['1'],
  }), defaults);
});

test('all six search values survive sharing, including decimal commission and pet', () => {
  for (const pet of [false, true]) {
    for (const commission of [0, 15.5, 100]) {
      const search = { checkIn: '2026-12-26', checkOut: '2027-01-05', guests: 3, infants: 2, commission, pet };
      const url = new URL(availabilityUrl(search), 'https://tero.bot');
      assert.deepEqual(parseQuoteSearch(Object.fromEntries(url.searchParams)), search);
      const cleared = new URL(availabilityUrl(search, false), 'https://tero.bot');
      assert.deepEqual(parseQuoteSearch(Object.fromEntries(cleared.searchParams)), {
        ...search, checkIn: '', checkOut: '',
      });
    }
  }
});

test('out-of-range and non-finite numeric input keeps existing fallbacks', () => {
  for (const guests of ['0', '-1', '17', '1.5', 'Infinity', 'NaN', 'bad']) {
    assert.equal(parseQuoteSearch({ guests }).guests, 1);
  }
  for (const commission of ['-1', '101', 'Infinity', 'NaN', 'bad', '15,5']) {
    assert.equal(parseQuoteSearch({ commission }).commission, 15.5);
  }
  for (const infants of ['-1', '0.5', 'Infinity', 'NaN', 'bad']) {
    assert.equal(parseQuoteSearch({ infants }).infants, 0);
  }
});

test('numeric boundaries, empty commission and strict pet flag preserve behavior', () => {
  assert.equal(parseQuoteSearch({ guests: '16' }).guests, 16);
  assert.equal(parseQuoteSearch({ commission: '' }).commission, 0);
  assert.equal(parseQuoteSearch({ infants: '0' }).infants, 0);
  for (const pet of ['0', 'true', '', '2']) assert.equal(parseQuoteSearch({ pet }).pet, false);
  assert.equal(parseQuoteSearch({ pet: '1' }).pet, true);
});

test('invalid or partial dates reach page validation unchanged', () => {
  for (const checkIn of ['2026-02-30', 'not-a-date', '2026-12-26']) {
    assert.deepEqual(parseQuoteSearch({ checkIn }), { ...defaults, checkIn });
  }
});

test('guest age breakdown survives sharing and clearing dates without changing capacity', () => {
  const search = { ...defaults, guests: 5, children: 2, infants: 1, pet: true,
    checkIn: '2026-12-26', checkOut: '2027-01-05' };
  for (const includeDates of [true, false]) {
    const url = new URL(availabilityUrl(search, includeDates), 'https://tero.bot');
    assert.deepEqual(parseQuoteSearch(Object.fromEntries(url.searchParams)), {
      ...search, checkIn: includeDates ? search.checkIn : '', checkOut: includeDates ? search.checkOut : '',
    });
  }
});

test('invalid child counts cannot replace adults or increase the quoted guest count', () => {
  for (const children of ['-1', '1.5', '3', '4', 'NaN', 'Infinity', ['1']]) {
    assert.deepEqual(parseQuoteSearch({ guests: '3', children }), { ...defaults, guests: 3 });
  }
});

test('disabled search explains missing dates and invalid filters while zero commission is valid', () => {
  assert.deepEqual(searchIssues(defaults), ['dates']);
  assert.deepEqual(searchIssues({ ...defaults, checkIn:'2027-02-12' }), ['checkOut']);
  assert.deepEqual(searchIssues({ ...defaults, checkOut:'2027-02-15' }), ['checkIn']);
  const stay = { ...defaults, checkIn:'2027-02-12', checkOut:'2027-02-15', commission:0 };
  assert.deepEqual(searchIssues(stay), []);
  assert.deepEqual(searchIssues({ ...stay, guests:0, commission:101 }), ['guests','commission']);
  assert.deepEqual(searchIssues(stay, {houses:[]}), ['unavailable']);
});
