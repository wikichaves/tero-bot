import { validDate } from './pricing';
import { searchDateAvailable, type SearchCalendar } from './calendar';

export type QuoteSearch = {
  checkIn: string;
  checkOut: string;
  guests: number;
  children?: number;
  infants: number;
  commission: number;
  pet: boolean;
};

export type SearchIssue = 'dates' | 'checkIn' | 'checkOut' | 'invalidDates' | 'guests' | 'infants' | 'commission' | 'unavailable';
export function searchIssues(search: QuoteSearch, calendar: SearchCalendar | null = null): SearchIssue[] {
  const issues: SearchIssue[] = [];
  if (!search.checkIn && !search.checkOut) issues.push('dates');
  else if (!search.checkIn) issues.push('checkIn');
  else if (!search.checkOut) issues.push('checkOut');
  else if (!validDate(search.checkIn) || !validDate(search.checkOut) || search.checkIn >= search.checkOut) issues.push('invalidDates');
  const children = search.children ?? 0;
  if (!Number.isInteger(search.guests) || search.guests < 1 || search.guests > 16 ||
    !Number.isInteger(children) || children < 0 || children >= search.guests) issues.push('guests');
  if (!Number.isSafeInteger(search.infants) || search.infants < 0) issues.push('infants');
  if (!Number.isFinite(search.commission) || search.commission < 0 || search.commission > 100) issues.push('commission');
  if (!issues.length && calendar && !searchDateAvailable(calendar, search.checkOut, search, 'departure')) issues.push('unavailable');
  return issues;
}

export function infantCount(value: unknown): number {
  if (typeof value !== 'string' && typeof value !== 'number') return 0;
  const count = Number(value);
  return Number.isSafeInteger(count) && count >= 0 ? count : 0;
}

/** Normalize URL input while keeping dates intact for the page's validation. */
export function parseQuoteSearch(p: Record<string, string | string[] | undefined>): QuoteSearch {
  const checkIn = typeof p.checkIn === 'string' ? p.checkIn : '';
  const checkOut = typeof p.checkOut === 'string' ? p.checkOut : '';
  const rawGuests = Number(typeof p.guests === 'string' ? p.guests : 1);
  const guests = Number.isInteger(rawGuests) && rawGuests >= 1 && rawGuests <= 16 ? rawGuests : 1;
  const rawCommission = Number(typeof p.commission === 'string' ? p.commission : 15.5);
  const commission = Number.isFinite(rawCommission) && rawCommission >= 0 && rawCommission <= 100 ? rawCommission : 15.5;
  const pet = p.pet === '1';
  const infants = infantCount(p.infants);
  const children = Number(typeof p.children === 'string' ? p.children : 0);
  const base = { checkIn, checkOut, guests, infants, commission, pet };
  return Number.isInteger(children) && children > 0 && children < guests ? { ...base, children } : base;
}

export function availabilityUrl(search: QuoteSearch, includeDates = true) {
  const params = new URLSearchParams({
    view: 'search',
    guests: String(search.guests),
    infants: String(infantCount(search.infants)),
    commission: String(search.commission),
    pet: search.pet ? '1' : '0',
  });
  const children = search.children ?? 0;
  if (Number.isInteger(children) && children > 0 && children < search.guests) {
    params.set('children', String(children));
  }
  if (includeDates) {
    params.set('checkIn', search.checkIn);
    params.set('checkOut', search.checkOut);
  }
  return `/availability?${params}`;
}
