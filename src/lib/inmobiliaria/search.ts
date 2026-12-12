export type QuoteSearch = {
  checkIn: string;
  checkOut: string;
  guests: number;
  infants: number;
  commission: number;
  pet: boolean;
};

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
  return { checkIn, checkOut, guests, infants, commission, pet };
}

export function availabilityUrl(search: QuoteSearch, includeDates = true) {
  const params = new URLSearchParams({
    guests: String(search.guests),
    infants: String(infantCount(search.infants)),
    commission: String(search.commission),
    pet: search.pet ? '1' : '0',
  });
  if (includeDates) {
    params.set('checkIn', search.checkIn);
    params.set('checkOut', search.checkOut);
  }
  return `/availability?${params}`;
}
