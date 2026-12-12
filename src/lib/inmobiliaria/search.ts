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
