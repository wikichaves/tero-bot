import { AvailabilityHeader } from '../availability/header';
import { createHash } from 'node:crypto';
import { getTranslations } from 'next-intl/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { quote, validDate, type Season } from '@/lib/inmobiliaria/pricing';
import { rentalOptions, type QuotedListing, type RentalOption } from '@/lib/inmobiliaria/options';
import { availabilityConfirmed, occupiedPropertyIds } from '@/lib/inmobiliaria/availability';
import SearchForm from './search-form';
import ProjectDetails from './project-details';
import { parseQuoteSearch } from '@/lib/inmobiliaria/search';
import { PropertyGallery } from './property-gallery';
import { availabilityViewer } from '@/lib/availability/data';
import { getActiveCountry } from '@/lib/country';
import { loadSearchCalendar } from './search-calendar';
import type { SearchCalendar } from '@/lib/inmobiliaria/calendar';

export const dynamic = 'force-dynamic';

type RateRow = { start_date: string; end_date: string; nightly_rate: number; currency: string };
type Property = { pets_allowed: boolean | null; airbnb_ical_url: string | null; booking_ical_url: string | null };
type Listing = {
  id: string; property_id: string; display_name: string; max_guests: number;
  floors: 1 | 2 | null; demo_only: boolean; orientation: string | null;
  weekly_discount_pct: number; fortnight_discount_pct: number; pet_nightly_fee_usd: number | null;
  rental_rate_seasons: RateRow[]; properties: Property | Property[] | null;
};
type ListingPreview = { id: string; name: string; max_guests: number | null; floors: 1 | 2 | null };

export default async function InmobiliariaPage({
  searchParams,
}: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const t = await getTranslations('rentalQuote');
  const p = await searchParams;
  const initial = parseQuoteSearch(p);
  const { checkIn, checkOut, guests, infants, commission, pet } = initial;
  const valid = validDate(checkIn) && validDate(checkOut) && checkIn < checkOut;
  const viewer = await availabilityViewer();
  const country = await getActiveCountry(viewer.ids);
  const calendarPromise: Promise<SearchCalendar | null> = loadSearchCalendar(viewer.ids, country).catch(() => null);
  let options: RentalOption[] | null = null;
  let houses: ListingPreview[] = [];
  let error: string | undefined;
  let warning = 0;


  if ((checkIn || checkOut) && !valid) error = t('invalidDates');
  if (!checkIn && !checkOut) {
    try {
      let query = createAdminClient().from('properties')
        .select('id,name,max_guests,floors').eq('is_rental', true).order('sort_order');
      if (viewer.ids !== null) query = query.in('id', viewer.ids);
      if (country !== 'ALL') query = query.eq('country', country);
      const { data, error: listingError } = await query;
      if (listingError) throw listingError;
      houses = (data ?? []) as ListingPreview[];
    } catch {
      error = t('loadError');
    }
  }
  if (valid) {
    try {
      const db = createAdminClient();
      let listingQuery = db.from('rental_listings').select(
        'id,property_id,display_name,max_guests,floors,demo_only,orientation,weekly_discount_pct,fortnight_discount_pct,pet_nightly_fee_usd,rental_rate_seasons(start_date,end_date,nightly_rate,currency),properties!inner(pets_allowed,airbnb_ical_url,booking_ical_url,country)',
      ).eq('active', true).order('display_name');
      if (viewer.ids !== null) listingQuery = listingQuery.in('property_id', viewer.ids);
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
          db.from('availability_blocks').select('property_id').in('property_id', ids)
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
              id: l.id, property_id: l.property_id, display_name: l.display_name,
              max_guests: l.max_guests, floors: l.floors, demo_only: l.demo_only,
              orientation: l.orientation, pets_allowed: property?.pets_allowed ?? null,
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
    } catch {
      error = t('loadError');
    }
  }

  const calendar = await calendarPromise;
  if (!calendar && !error) error = t('loadError');
  return (
    <main className="mx-auto w-full max-w-6xl min-w-0 flex-1 p-4 sm:p-6">
      <AvailabilityHeader params={p} active="search" />
      <SearchForm key={`${checkIn}-${checkOut}-${guests}-${initial.children ?? 0}-${infants}-${commission}-${pet}`}
        initial={initial} calendar={calendar}
        results={options} error={error} warning={warning} />
      {!checkIn && !checkOut && houses.length > 0 && <section className="mt-8" aria-labelledby="all-houses-title">
        <div className="mb-4">
          <h2 id="all-houses-title" className="text-xl font-semibold">{t('allHouses', { count: houses.length })}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{t('chooseDatesForQuote')}</p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {houses.map((house, index) => <article key={house.id} className="rounded-xl border bg-card p-4">
            <PropertyGallery propertyId={house.id} name={house.name} eager={index === 0} />
            <h3 className="mt-3 text-lg font-semibold">{house.name}</h3>
            {house.max_guests != null && <p className="mt-1 text-sm text-muted-foreground">{t('capacity', { guests: house.max_guests })}</p>}
            <p className="mt-1 text-sm text-muted-foreground">{t(house.name === 'Casa Merced' ? 'oneFloorPool' : house.name === '14 de Julio' ? 'twoFloorsTerrace' : house.floors === 1 ? 'oneFloor' : house.floors === 2 ? 'twoFloors' : 'unknownFloors')}</p>
          </article>)}
        </div>
      </section>}
      <ProjectDetails />
    </main>
  );
}
