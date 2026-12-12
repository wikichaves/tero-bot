import { createHash } from 'node:crypto';
import { getTranslations } from 'next-intl/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { quote, validDate, type Season } from '@/lib/inmobiliaria/pricing';
import { rentalOptions, type QuotedListing, type RentalOption } from '@/lib/inmobiliaria/options';
import { availabilityConfirmed, occupiedPropertyIds } from '@/lib/inmobiliaria/availability';
import SearchForm from './search-form';
import ProjectDetails from './project-details';
import { infantCount } from '@/lib/inmobiliaria/search';

export const dynamic = 'force-dynamic';

type RateRow = { start_date: string; end_date: string; nightly_rate: number; currency: string };
type Property = { pets_allowed: boolean | null; airbnb_ical_url: string | null; booking_ical_url: string | null };
type Listing = {
  id: string; property_id: string; display_name: string; max_guests: number;
  floors: 1 | 2 | null; demo_only: boolean; orientation: string | null;
  weekly_discount_pct: number; fortnight_discount_pct: number; pet_nightly_fee_usd: number | null;
  rental_rate_seasons: RateRow[]; properties: Property | Property[] | null;
};

export default async function InmobiliariaPage({
  searchParams,
}: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const t = await getTranslations('rentalQuote');
  const p = await searchParams;
  const checkIn = typeof p.checkIn === 'string' ? p.checkIn : '';
  const checkOut = typeof p.checkOut === 'string' ? p.checkOut : '';
  const rawGuests = Number(typeof p.guests === 'string' ? p.guests : 1);
  const guests = Number.isInteger(rawGuests) && rawGuests >= 1 && rawGuests <= 16 ? rawGuests : 1;
  const rawCommission = Number(typeof p.commission === 'string' ? p.commission : 15.5);
  const commission = Number.isFinite(rawCommission) && rawCommission >= 0 && rawCommission <= 100 ? rawCommission : 15.5;
  const pet = p.pet === '1';
  const infants = infantCount(p.infants);
  const valid = validDate(checkIn) && validDate(checkOut) && checkIn < checkOut;
  let options: RentalOption[] | null = null;
  let error: string | undefined;
  let warning = 0;

  if ((checkIn || checkOut) && !valid) error = t('invalidDates');
  if (valid) {
    try {
      const db = createAdminClient();
      const listings = await db.from('rental_listings').select(
        'id,property_id,display_name,max_guests,floors,demo_only,orientation,weekly_discount_pct,fortnight_discount_pct,pet_nightly_fee_usd,rental_rate_seasons(start_date,end_date,nightly_rate,currency),properties(pets_allowed,airbnb_ical_url,booking_ical_url)',
      ).eq('active', true).order('display_name');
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

  return (
    <main className="mx-auto max-w-5xl px-6 py-16">
      <p className="text-sm uppercase tracking-widest text-muted-foreground">{t('eyebrow')}</p>
      <h1 className="mt-3 text-4xl font-semibold">{t('title')}</h1>
      <p className="mt-3 text-muted-foreground">{t('description')}</p>
      <SearchForm key={`${checkIn}-${checkOut}-${guests}-${infants}-${commission}-${pet}`}
        initial={{ checkIn, checkOut, guests, infants, commission, pet }}
        results={options} error={error} warning={warning} />
      <ProjectDetails />
    </main>
  );
}
