import { useLocale, useTranslations } from 'next-intl';
import { PropertyThumb } from '@/components/property-thumb';
import type { RentalOption } from '@/lib/inmobiliaria/options';

// Render the submitted quote independently of editable search fields.
export default function QuoteResults({
  results, commission,
}: { results: RentalOption[]; commission: number }) {
  const t = useTranslations('rentalQuote');
  const locale = useLocale();
  const formatter = new Intl.NumberFormat(locale.startsWith('es') ? 'es-UY' : 'en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const money = (value: number) => formatter.format(value);

  return (
    <section className="mt-10 grid gap-5 sm:grid-cols-2">
      {!results.length && <p>{t('empty')}</p>}
      {results.map(o => <article key={o.houses.map(h => h.id).join('-')} className="rounded-2xl border p-6">
        <h2 className="text-xl font-semibold">{o.houses.length === 1 ? o.houses[0].display_name : t('pair')}</h2>
        {o.houses.some(h => h.demo_only) && <p className="mt-2 text-xs uppercase text-muted-foreground">{t('demo')}</p>}
        {o.houses.map(h => <div key={h.id} className="mt-4">
          <PropertyThumb propertyId={h.property_id} size="cover" alt={h.display_name} />
          <p className="mt-3 font-medium">{h.display_name} · {t('capacity', { guests: h.max_guests })}</p>
          {h.orientation && ['north', 'east', 'west', 'south'].includes(h.orientation) &&
            <p className="text-sm text-muted-foreground">{t('orientation', { value: t(`directions.${h.orientation}`) })}</p>}
          <p className="text-sm text-muted-foreground">{t(h.floors === 1 ? 'oneFloor' : h.floors === 2 ? 'twoFloors' : 'unknownFloors')}</p>
        </div>)}
        <p className="mt-5 text-sm">{t('subtotal')}: {money(o.houses.reduce((n, h) => n + (h.quote.subtotal ?? h.quote.total + (h.quote.discount ?? 0)), 0))} {o.houses[0].currency}</p>
        <p className="text-sm">{t('discount')}: {money(o.houses.reduce((n, h) => n + (h.quote.discount ?? 0), 0))} {o.houses[0].currency} ({o.houses.map(h => h.quote.discountPct ?? 0).join(' / ')}%)</p>
        {o.petPropertyId && <p className="text-sm">{t('petFee', {
          house: o.houses.find(h => h.property_id === o.petPropertyId)!.display_name,
          nights: o.houses[0].quote.nights,
        })}: {money(o.petFee)} {o.houses[0].currency}</p>}
        <p className="text-2xl font-semibold">{t('total')}: {money(o.total)} {o.houses[0].currency}</p>
        {o.houses.map(h => <p key={h.id} className="mt-2 text-sm text-muted-foreground">
          {h.display_name} · {t('nights', { count: h.quote.nights })} · {h.quote.breakdown.filter(x => x.nights > 0).map(x => `${x.nights} × ${money(x.nightlyRate)} ${h.currency}`).join(' + ')}
        </p>)}
        <p className="mt-2 text-sm text-muted-foreground">{t('commission', { percent: commission })}: {money(o.agencyCommission)} {o.houses[0].currency}</p>
        <p className="text-sm text-muted-foreground">{t('net')}: {money(o.ownerNet)} {o.houses[0].currency}</p>
      </article>)}
    </section>
  );
}
