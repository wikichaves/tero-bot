import { airbnbUrl } from '@/lib/inmobiliaria/bosque';
import { useLocale, useTranslations } from 'next-intl';
import { PropertyGallery } from './property-gallery';
import type { QuotedListing, RentalOption } from '@/lib/inmobiliaria/options';
import type { QuoteSearch } from '@/lib/inmobiliaria/search';
import ExportProposal from './export-proposal';

function HouseDetails({ house, title = false, compact = false }: { house: QuotedListing; title?: boolean; compact?: boolean }) {
  const t = useTranslations('rentalQuote');
  const orientation = house.orientation && ['north', 'east', 'west', 'south'].includes(house.orientation) ? house.orientation : null;
  const number = /^Casa Bosque ([1-4])$/.exec(house.display_name)?.[1];
  const description = number ? t(`bosque.${number}`) : t(house.display_name === 'Casa Merced' ? 'oneFloorPool' : house.display_name === '14 de Julio' ? 'twoFloorsTerrace' : house.floors === 1 ? 'oneFloor' : house.floors === 2 ? 'twoFloors' : 'unknownFloors');
  const airbnb = house.airbnbListingId && (
    <a className="inline-block py-1 text-sm underline underline-offset-4" target="_blank" rel="noopener noreferrer"
      href={airbnbUrl(house.airbnbListingId)}>Airbnb ↗</a>
  );
  if (compact) return <div className="space-y-0.5 text-xs">
    <div className="flex flex-wrap items-baseline gap-x-2">
      {title && <h3 className="font-sans text-sm font-semibold">{house.display_name}</h3>}
      <p className="text-muted-foreground">{t('capacityShort', { guests: house.max_guests })}{orientation && <> · {t(`directions.${orientation}`)}</>}</p>
    </div>
    <p className="text-muted-foreground">{description}</p>{airbnb}
  </div>;
  return <div className="space-y-0.5 text-sm">
    {title && <h3 className="font-sans text-sm font-semibold">{house.display_name}</h3>}
    <p className="font-medium">{t('capacity', { guests: house.max_guests })}</p>
    {orientation && <p className="text-muted-foreground">{t('orientation', { value: t(`directions.${orientation}`) })}</p>}
    <p className="text-muted-foreground">{description}</p>{airbnb}
  </div>;
}

function PriceSummary({ option: o, commission, money }: {
  option: RentalOption; commission: number; money: (amount: number) => string;
}) {
  const t = useTranslations('rentalQuote');
  const currency = o.houses[0].currency;
  const discountKey = o.houses.some(h => (h.quote.discountPct ?? 0) > 0)
    ? o.houses[0].quote.nights >= 14 ? 'fortnightlyDiscount' : 'weeklyDiscount' : 'discount';
  return <div className="grid gap-y-1 text-sm">
    <p>{t('subtotal')}: {money(o.houses.reduce((sum, h) => sum + (h.quote.subtotal ?? h.quote.total + (h.quote.discount ?? 0)), 0))} {currency}</p>
    {o.houses.some(h => (h.quote.discount ?? 0) > 0) && <p>{t(discountKey)}: {money(o.houses.reduce((sum, h) => sum + (h.quote.discount ?? 0), 0))} {currency} ({[...new Set(o.houses.map(h => h.quote.discountPct ?? 0))].join(' / ')}%)</p>}
    {o.petPropertyId && <p>{t('petFee', {
      house: o.houses.find(h => h.property_id === o.petPropertyId)!.display_name,
      nights: o.houses[0].quote.nights,
    })}: {money(o.petFee)} {currency}</p>}
    <p className="my-2 text-2xl font-semibold leading-tight">{t('total')}: {money(o.total)} {currency}</p>
    {commission === 0 ? <p className="text-muted-foreground">
      {t('agencyFee')}: <del>{money(Math.round(o.total * 15) / 100)} {currency} (15%)</del>{' '}
      <span className="font-medium text-foreground">{money(0)} {currency} (0%)</span>
    </p> : <p className="text-muted-foreground">{t('commission', { percent: commission })}: {money(o.agencyCommission)} {currency}</p>}
    <p className="text-muted-foreground">{t('net')}: {money(o.ownerNet)} {currency}</p>
  </div>;
}

export default function QuoteResults({ results, commission, search }: { results: RentalOption[]; commission: number; search: QuoteSearch }) {
  const t = useTranslations('rentalQuote');
  const locale = useLocale();
  const formatter = new Intl.NumberFormat(locale.startsWith('es') ? 'es-UY' : 'en-US', {
    minimumFractionDigits: 2, maximumFractionDigits: 2,
  });
  const money = (amount: number) => formatter.format(amount);

  return <section className="mt-6 space-y-4">
    {results.length > 0 && <div className="flex justify-end"><ExportProposal results={results} search={search} /></div>}
    {!results.length && <p>{t('empty')}</p>}
    {results.map((o, optionIndex) => o.houses.length === 1 ? <article key={o.houses[0].id} className="grid items-start gap-4 rounded-xl border bg-card p-4 md:grid-cols-2 md:gap-6">
      <PropertyGallery propertyId={o.houses[0].property_id} name={o.houses[0].display_name} eager={optionIndex === 0} />
      <div className="min-w-0">
        <h2 className="text-xl font-semibold">{o.houses[0].display_name}</h2>
        {o.houses[0].demo_only && <p className="mt-2 text-xs uppercase text-muted-foreground">{t('demo')}</p>}
        <div className="mt-2"><HouseDetails house={o.houses[0]} /></div>
        <div className="mt-4 border-t pt-3"><PriceSummary option={o} commission={commission} money={money} /></div>
      </div>
    </article> : <article key={o.houses.map(h => h.id).join('-')} className="space-y-4 rounded-xl border bg-card p-4">
      <header>
        <h2 className="text-xl font-semibold">{t('packageTitle', { count: o.houses.length })}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{t('groupCapacity', { count: o.houses.reduce((sum, h) => sum + h.max_guests, 0) })}</p>
        {o.houses.some(h => h.demo_only) && <p className="mt-2 text-xs uppercase text-muted-foreground">{t('demo')}</p>}
      </header>
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <div className="grid gap-4 sm:grid-cols-2">
          {o.houses.map((h, houseIndex) => <figure key={h.id} className="min-w-0 space-y-2">
            <PropertyGallery propertyId={h.property_id} name={h.display_name} eager={optionIndex === 0 && houseIndex === 0} />
            <figcaption><HouseDetails house={h} title compact /></figcaption>
          </figure>)}
        </div>
        <div className="min-w-0 rounded-lg border bg-background/50 p-4">
          <h3 className="mb-3 font-sans text-sm font-semibold">{t('groupPrice', { count: o.houses.length })}</h3>
          <PriceSummary option={o} commission={commission} money={money} />
        </div>
      </div>
    </article>)}
  </section>;
}
