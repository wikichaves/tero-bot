import { BOSQUE_OPENING } from '@/lib/inmobiliaria/bosque';
import 'server-only';
import { createAdminClient } from '@/lib/supabase/admin';
import { quote, type Season } from '@/lib/inmobiliaria/pricing';
import { availableWindows, type DateWindow, type SearchCalendar } from '@/lib/inmobiliaria/calendar';

// Called by the page after resolving the viewer and country. Only free date
// ranges leave the server; guest details, feed URLs and rates stay private.
export async function loadSearchCalendar(ids: string[] | null, country: string): Promise<SearchCalendar> {
  const db = createAdminClient();
  let query = db.from('rental_listings').select(
    'display_name,property_id,max_guests,demo_only,pet_nightly_fee_usd,rental_rate_seasons(start_date,end_date,nightly_rate,currency),properties!inner(pets_allowed,country)',
  ).eq('active', true);
  if (ids !== null) query = query.in('property_id', ids);
  if (country !== 'ALL') query = query.eq('properties.country', country);
  const { data, error } = await query;
  if (error || (data?.length ?? 0) >= 1000) throw new Error('Calendar unavailable');
  const houses: SearchCalendar['houses'] = [];
  for (const listing of data ?? []) {
    const seasons = listing.rental_rate_seasons;
    if (!seasons.length || seasons.length >= 1000 || new Set(seasons.map(s => s.currency)).size !== 1) continue;
    const bosque = !listing.demo_only && /^Casa Bosque [1-4]$/.test(listing.display_name);
    const rates = seasons.map((s): Season => ({ start: bosque && s.start_date < BOSQUE_OPENING ? BOSQUE_OPENING : s.start_date, end: s.end_date, nightlyRate: Number(s.nightly_rate), currency: s.currency })).filter(rate => rate.start < rate.end);
    if (!rates.length) continue;
    const first = [...rates].sort((a, b) => a.start.localeCompare(b.start))[0];
    try {
      const next = new Date(`${first.start}T00:00:00Z`);
      next.setUTCDate(next.getUTCDate() + 1);
      // Reuse pricing validation, including overlapping/malformed seasons.
      quote({ checkIn: first.start, checkOut: next.toISOString().slice(0, 10) }, rates);
    } catch { continue; }
    const property = Array.isArray(listing.properties) ? listing.properties[0] : listing.properties;
    const fee = listing.pet_nightly_fee_usd;
    houses.push({
      id: listing.property_id, minNights: !listing.demo_only && /^Casa Bosque [1-4]$/.test(listing.display_name) ? 3 : 1, maxGuests: listing.max_guests,
      petAllowed: property?.pets_allowed === true && seasons[0].currency === 'USD' && fee != null && Number.isFinite(Number(fee)) && Number(fee) >= 0,
      currency: seasons[0].currency, demo: listing.demo_only,
      windows: rates.map(({ start, end }) => ({ start, end })),
    });
  }
  const windows = houses.flatMap(h => h.windows);
  if (!windows.length) return { houses: [] };
  const start = windows.reduce((min, w) => w.start < min ? w.start : min, windows[0].start);
  const end = windows.reduce((max, w) => w.end > max ? w.end : max, windows[0].end);
  const propertyIds = houses.map(h => h.id);
  const [booked, blocks, imports] = await Promise.all([
    db.from('reservations').select('property_id,check_in,check_out').in('property_id', propertyIds)
      .neq('status', 'cancelled').lt('check_in', end).gt('check_out', start),
    db.from('effective_availability_blocks').select('property_id,start_date,end_date').in('property_id', propertyIds)
      .lt('start_date', end).gt('end_date', start),
    db.from('availability_imports').select('property_id,start_date,end_date').in('property_id', propertyIds)
      .lt('start_date', end).gt('end_date', start),
  ]);
  if ([booked, blocks, imports].some(r => r.error || (r.data?.length ?? 0) >= 1000)) throw new Error('Calendar unavailable');
  const busy = new Map<string, DateWindow[]>();
  for (const b of [
    ...(booked.data ?? []).map(r => ({ property_id: r.property_id, start: r.check_in, end: r.check_out })),
    ...[...(blocks.data ?? []), ...(imports.data ?? [])].map(r => ({ property_id: r.property_id, start: r.start_date, end: r.end_date })),
  ]) {
    const ranges = busy.get(b.property_id) ?? [];
    ranges.push({ start: b.start, end: b.end });
    busy.set(b.property_id, ranges);
  }
  return { houses: houses.map(h => ({ ...h, windows: availableWindows(h.windows, busy.get(h.id) ?? []) })) };
}
