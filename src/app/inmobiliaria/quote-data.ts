import { BOSQUE_OPENING } from '@/lib/inmobiliaria/bosque';
import { hasPrivateGallery } from '@/lib/inmobiliaria/photos';
import 'server-only';
import { createHash } from 'node:crypto';
import { createAdminClient } from '@/lib/supabase/admin';
import { nights, quote, type Season } from '@/lib/inmobiliaria/pricing';
import { rentalOptions, type QuotedListing, type RentalOption } from '@/lib/inmobiliaria/options';
import { availabilityConfirmed, occupiedPropertyIds } from '@/lib/inmobiliaria/availability';
import type { QuoteSearch } from '@/lib/inmobiliaria/search';

type RateRow = { start_date: string; end_date: string; nightly_rate: number; currency: string };
type Property = { airbnb_listing_id: string | null; country: string; bedrooms: number | null; pets_allowed: boolean | null; airbnb_ical_url: string | null; booking_ical_url: string | null };
type Listing = {
  id: string; property_id: string; display_name: string; max_guests: number;
  floors: 1 | 2 | null; demo_only: boolean; orientation: string | null;
  weekly_discount_pct: number; fortnight_discount_pct: number; pet_nightly_fee_usd: number | null;
  rental_rate_seasons: RateRow[]; properties: Property | Property[] | null;
};
// The caller resolves authentication, property scope and active country first.
// Page results and PDF exports always use the same current prices and occupancy.
export async function loadQuoteOptions(search: QuoteSearch, allowedIds: string[] | null, country: string) {
  const { checkIn, checkOut, guests, commission, pet } = search;
  let options: RentalOption[] = [];
  let warning = 0;
  const db = createAdminClient();
  let listingQuery = db.from('rental_listings').select(
    'id,property_id,display_name,max_guests,floors,demo_only,orientation,weekly_discount_pct,fortnight_discount_pct,pet_nightly_fee_usd,rental_rate_seasons(start_date,end_date,nightly_rate,currency),properties!inner(airbnb_listing_id,pets_allowed,airbnb_ical_url,booking_ical_url,country,bedrooms)',
  ).eq('active', true).order('display_name');
  if (allowedIds !== null) listingQuery = listingQuery.in('property_id', allowedIds);
  if (country !== 'ALL') listingQuery = listingQuery.eq('properties.country', country);
  const listings = await listingQuery;
  if (listings.error || (listings.data?.length ?? 0) >= 1000) throw new Error('Listings unavailable');
  const rows = (listings.data ?? []) as unknown as Listing[];
  const ids = rows.map(l => l.property_id);
  if (!ids.length) {
    options = [];
  } else {
    const [booked, blocks, imports, sync] = await Promise.all([
      db.from('reservations').select('property_id').in('property_id', ids)
        .neq('status', 'cancelled').lt('check_in', checkOut).gt('check_out', checkIn),
      db.from('effective_availability_blocks').select('property_id').in('property_id', ids)
        .lt('start_date', checkOut).gt('end_date', checkIn),
      db.from('availability_imports').select('property_id').in('property_id', ids)
        .lt('start_date', checkOut).gt('end_date', checkIn),
      db.from('availability_sync').select('property_id,last_success_at,failed,source_hash').in('property_id', ids),
    ]);
    if ([booked, blocks, imports, sync].some(r => r.error || (r.data?.length ?? 0) >= 1000)) {
      throw new Error('Availability unavailable');
    }
    const busy = occupiedPropertyIds(booked.data ?? [], blocks.data ?? [], imports.data ?? []);
    const priced: QuotedListing[] = [];
    for (const l of rows) {
      if (busy.has(l.property_id)) continue;
      try {
        const bosque = !l.demo_only && /^Casa Bosque [1-4]$/.test(l.display_name);
        if (bosque && (checkIn < BOSQUE_OPENING || nights(search) < 3 || nights(search) > 365)) continue;
        const seasons = l.rental_rate_seasons ?? [];
        if (seasons.length >= 1000 || new Set(seasons.map(s => s.currency)).size !== 1) {
          throw new Error('Incomplete or mixed-currency rates');
        }
        const q = quote(
          { checkIn, checkOut },
          seasons.map((s): Season => ({ start: s.start_date, end: s.end_date, nightlyRate: Number(s.nightly_rate), currency: s.currency })),
          commission / 100,
          { weeklyDiscountPct: Number(l.weekly_discount_pct), fortnightDiscountPct: Number(l.fortnight_discount_pct) },
        );
        const property = Array.isArray(l.properties) ? l.properties[0] : l.properties;
        const sourceHash = property?.airbnb_ical_url
          ? createHash('sha256').update(property.airbnb_ical_url).digest('hex') : null;
        // Explicit public DTO: never serialize private iCal URLs or sync hashes.
        priced.push({
          airbnbListingId: (bosque || (!l.demo_only && hasPrivateGallery(l.property_id))) && property?.airbnb_listing_id && /^\d+$/.test(property.airbnb_listing_id)
            ? property.airbnb_listing_id : undefined,
          id: l.id, property_id: l.property_id, display_name: l.display_name,
          max_guests: l.max_guests, floors: l.floors, demo_only: l.demo_only,
          orientation: l.orientation, country: property?.country, bedrooms: property?.bedrooms, pets_allowed: property?.pets_allowed ?? null,
          pet_nightly_fee_usd: l.pet_nightly_fee_usd == null ? null : Number(l.pet_nightly_fee_usd),
          availabilityConfirmed: availabilityConfirmed(sourceHash, !!property?.booking_ical_url, sync.data?.find(s => s.property_id === l.property_id)),
          currency: seasons[0].currency, quote: q,
        });
      } catch {
        warning++;
      }
    }
    options = rentalOptions(priced, guests, pet, commission / 100);
  }
  return { options, warning };
}
