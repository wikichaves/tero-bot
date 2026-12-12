export type Season = { start: string; end: string; nightlyRate: number };
export type Stay = { checkIn: string; checkOut: string };

function utcDate(value: string) { return new Date(`${value}T00:00:00Z`); }
export function nights(stay: Stay) {
  const n = Math.round((utcDate(stay.checkOut).getTime() - utcDate(stay.checkIn).getTime()) / 86400000);
  return n;
}
export function overlaps(a: Stay, b: Stay) { return a.checkIn < b.checkOut && a.checkOut > b.checkIn; }
export function splitSeasonNights(stay: Stay, seasons: Season[]) {
  const result = seasons.map((season) => ({ ...season, nights: 0 }));
  for (let cursor = utcDate(stay.checkIn), end = utcDate(stay.checkOut); cursor < end; cursor = new Date(cursor.getTime() + 86400000)) {
    const day = cursor.toISOString().slice(0, 10);
    const match = result.find((season) => day >= season.start && day < season.end);
    if (match) match.nights += 1;
  }
  return result;
}
export function quote(stay: Stay, seasons: Season[], agencyRate = 0.155) {
  const breakdown = splitSeasonNights(stay, seasons);
  const total = breakdown.reduce((sum, part) => sum + part.nights * part.nightlyRate, 0);
  return { nights: nights(stay), total, agencyCommission: total * agencyRate, ownerNet: total * (1 - agencyRate), breakdown };
}
