export type QuoteSearch = {
  checkIn: string;
  checkOut: string;
  guests: number;
  commission: number;
  pet: boolean;
};

export function availabilityUrl(search: QuoteSearch, includeDates = true) {
  const params = new URLSearchParams({
    guests: String(search.guests),
    commission: String(search.commission),
    pet: search.pet ? '1' : '0',
  });
  if (includeDates) {
    params.set('checkIn', search.checkIn);
    params.set('checkOut', search.checkOut);
  }
  return `/availability?${params}`;
}
