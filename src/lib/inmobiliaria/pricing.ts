export type Season = { start: string; end: string; nightlyRate: number; currency?: string };
export type Stay = { checkIn: string; checkOut: string };
export type QuoteBreakdown = Season & { nights: number };
export type Quote = { nights: number; subtotal?: number; discountPct?: number; discount?: number; total: number; agencyCommission: number; ownerNet: number; breakdown: QuoteBreakdown[] };
export type DiscountPolicy = { weeklyDiscountPct?: number; fortnightDiscountPct?: number };

function utcDate(value: string) { return new Date(`${value}T00:00:00Z`); }
export function validDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = utcDate(value);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
export function nights(stay: Stay) {
  if (!validDate(stay.checkIn) || !validDate(stay.checkOut) || stay.checkIn >= stay.checkOut) throw new Error('Invalid stay dates');
  const n = Math.round((utcDate(stay.checkOut).getTime() - utcDate(stay.checkIn).getTime()) / 86400000);
  return n;
}
export function overlaps(a: Stay, b: Stay) { return a.checkIn < b.checkOut && a.checkOut > b.checkIn; }
export function splitSeasonNights(stay: Stay, seasons: Season[]) {
  const totalNights = nights(stay);
  if (seasons.some((season) => !validDate(season.start) || !validDate(season.end) || season.start >= season.end || !Number.isFinite(season.nightlyRate) || season.nightlyRate < 0)) throw new Error('Invalid rate season');
  if (seasons.some((a, i) => seasons.slice(i + 1).some((b) => overlaps({ checkIn: a.start, checkOut: a.end }, { checkIn: b.start, checkOut: b.end })))) throw new Error('Overlapping rate seasons');
  const result = seasons.map((season) => ({ ...season, nights: 0 }));
  for (let cursor = utcDate(stay.checkIn), end = utcDate(stay.checkOut); cursor < end; cursor = new Date(cursor.getTime() + 86400000)) {
    const day = cursor.toISOString().slice(0, 10);
    const match = result.find((season) => day >= season.start && day < season.end);
    if (match) match.nights += 1;
  }
  if (result.reduce((sum, part) => sum + part.nights, 0) !== totalNights) throw new Error('No rate for every night of stay');
  return result;
}
export function quote(stay: Stay, seasons: Season[], agencyRate = 0.155, policy: DiscountPolicy = {}) {
  if (!Number.isFinite(agencyRate) || agencyRate < 0 || agencyRate > 1) throw new Error('Invalid agency rate');
  const weekly = policy.weeklyDiscountPct ?? 0;
  const fortnight = policy.fortnightDiscountPct ?? 0;
  if ([weekly, fortnight].some(pct => !Number.isFinite(pct) || pct < 0 || pct > 100)) {
    throw new Error('Invalid discount policy');
  }
  const breakdown = splitSeasonNights(stay, seasons);
  const stayNights = nights(stay);
  const subtotal = Math.round(breakdown.reduce((sum, part) => sum + part.nights * part.nightlyRate, 0) * 100) / 100;
  const discountPct = stayNights >= 14 ? fortnight : stayNights >= 7 ? weekly : 0;
  const discount = Math.round(subtotal * discountPct) / 100;
  const total = Math.round((subtotal - discount) * 100) / 100;
  const agencyCommission = Math.round(total * agencyRate * 100) / 100;
  return {
    nights: stayNights, subtotal, discountPct, discount, total, agencyCommission,
    ownerNet: Math.round((total - agencyCommission) * 100) / 100, breakdown,
  } satisfies Quote;
}
