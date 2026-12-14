import { airbnbUrl } from '@/lib/inmobiliaria/bosque';
import { hasPrivateGallery } from '@/lib/inmobiliaria/photos';
import { AvailabilityHeader } from '../availability/header';
import { getTranslations } from 'next-intl/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { validDate } from '@/lib/inmobiliaria/pricing';
import { type RentalOption } from '@/lib/inmobiliaria/options';
import { loadQuoteOptions } from './quote-data';
import SearchForm from './search-form';
import ProjectDetails from './project-details';
import { parseQuoteSearch } from '@/lib/inmobiliaria/search';
import { PropertyGallery } from './property-gallery';
import { availabilityViewer } from '@/lib/availability/data';
import { getActiveCountry } from '@/lib/country';
import { loadSearchCalendar } from './search-calendar';
import type { SearchCalendar } from '@/lib/inmobiliaria/calendar';

export const dynamic = 'force-dynamic';

type ListingPreview = { airbnb_listing_id: string | null; id: string; name: string; max_guests: number | null; floors: 1 | 2 | null };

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
        .select('id,name,max_guests,floors,airbnb_listing_id').eq('is_rental', true).order('sort_order');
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
      ({ options, warning } = await loadQuoteOptions(initial, viewer.ids, country));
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
            <p className="mt-1 text-sm text-muted-foreground">{/^Casa Bosque [1-4]$/.test(house.name) ? t(`bosque.${house.name.slice(-1)}`) : t(house.name === 'Casa Merced' ? 'oneFloorPool' : house.name === '14 de Julio' ? 'twoFloorsTerrace' : house.floors === 1 ? 'oneFloor' : house.floors === 2 ? 'twoFloors' : 'unknownFloors')}</p>
            {house.airbnb_listing_id && /^\d+$/.test(house.airbnb_listing_id) && (/^Casa Bosque [1-4]$/.test(house.name) || hasPrivateGallery(house.id)) &&
              <a className="inline-block py-1 text-sm underline underline-offset-4" target="_blank" rel="noopener noreferrer"
                href={airbnbUrl(house.airbnb_listing_id)}>Airbnb ↗</a>}
          </article>)}
        </div>
      </section>}
      <ProjectDetails />
    </main>
  );
}
