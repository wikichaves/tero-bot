import { validDate } from './pricing';
import { accommodationGroups } from './groups';

export type DateWindow = { start: string; end: string };
export type SearchCalendar = {
  houses: {
    id: string; minNights?: number; maxGuests: number; petAllowed: boolean;
    currency: string; demo: boolean; windows: DateWindow[];
  }[];
};

// Night ranges are half-open: a booking's departure is a possible arrival.
export function availableWindows(rates: DateWindow[], busy: DateWindow[]): DateWindow[] {
  const occupied = [...busy].sort((a, b) => a.start.localeCompare(b.start));
  const free: DateWindow[] = [];
  for (const rate of [...rates].sort((a, b) => a.start.localeCompare(b.start))) {
    let cursor = rate.start;
    for (const block of occupied) {
      if (block.end <= cursor) continue;
      if (block.start >= rate.end) break;
      if (block.start > cursor) free.push({ start: cursor, end: block.start });
      if (block.end > cursor) cursor = block.end;
      if (cursor >= rate.end) break;
    }
    if (cursor < rate.end) free.push({ start: cursor, end: rate.end });
  }
  const merged: DateWindow[] = [];
  for (const window of free) {
    const last = merged.at(-1);
    if (last && last.end >= window.start) last.end = last.end > window.end ? last.end : window.end;
    else merged.push({ ...window });
  }
  return merged;
}

function adjacentDay(day: string, delta: number) {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + delta);
  return date.toISOString().slice(0, 10);
}

export function searchDateAvailable(calendar: SearchCalendar, day: string, filters: {
  guests: number; pet: boolean; checkIn?: string;
}, kind: 'arrival' | 'departure'): boolean {
  if (!validDate(day) || !Number.isInteger(filters.guests) || filters.guests < 1 || filters.guests > 16) return false;
  const from = kind === 'arrival' ? day : filters.checkIn || adjacentDay(day, -1);
  const until = kind === 'arrival' ? adjacentDay(day, 1) : day;
  if (!validDate(from) || from >= until) return false;
  const houses = calendar.houses.filter(h => {
    const minimum = h.minNights ?? 1;
    const start = kind === 'departure' && !filters.checkIn ? adjacentDay(day, -minimum) : from;
    const end = kind === 'arrival' ? adjacentDay(day, minimum) : until;
    if (end < adjacentDay(start, minimum)) return false;
    return h.windows.some(w => w.start <= start && w.end >= end);
  });
  return accommodationGroups(houses, filters.guests, filters.pet).length > 0;
}
