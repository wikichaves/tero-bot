'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { PropertyThumb } from '@/components/property-thumb';
import type { RentalOption } from '@/lib/inmobiliaria/options';
import { availabilityUrl, type QuoteSearch } from '@/lib/inmobiliaria/search';

export default function SearchForm({
  initial, results, error, warning = 0,
}: { initial: QuoteSearch; results: RentalOption[] | null; error?: string; warning?: number }) {
  const t = useTranslations('rentalQuote');
  const locale = useLocale();
  const money = (value: number) => new Intl.NumberFormat(locale.startsWith('es') ? 'es-UY' : 'en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
  const [form, setForm] = useState(initial);
  const router = useRouter();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    router.push(availabilityUrl(form));
  };
  const clearDates = () => {
    setForm({ ...form, checkIn: '', checkOut: '' });
    router.push(availabilityUrl(form, false));
  };
  // Share the displayed quote, not unsaved form edits.
  const shareHref = availabilityUrl(initial);
  const inputClass = 'mt-2 block h-11 w-full min-w-0 rounded border p-2';
  const fieldClass = 'grid min-w-0 row-span-2 grid-rows-subgrid gap-y-0';

  return <>
    <form onSubmit={submit} className="mt-10 grid gap-4 rounded-2xl border p-6 sm:grid-cols-2 lg:grid-cols-5">
      <label className={fieldClass}><span>{t('checkIn')}</span><input required type="date" value={form.checkIn}
        onChange={e => setForm({ ...form, checkIn: e.target.value })} className={inputClass} /></label>
      <label className={fieldClass}><span>{t('checkOut')}</span><input required type="date" value={form.checkOut}
        onChange={e => setForm({ ...form, checkOut: e.target.value })} className={inputClass} /></label>
      <label className={fieldClass}><span>{t('guests')}</span><input required type="number" min="1" max="16" step="1" value={form.guests}
        onChange={e => setForm({ ...form, guests: Number(e.target.value) })} className={inputClass} /></label>
      <label className={fieldClass}><span>{t('infants')}</span><input required type="number" min="0" step="1" value={form.infants}
        onChange={e => setForm({ ...form, infants: Number(e.target.value) })} className={inputClass} /></label>
      <label className={fieldClass}><span>{t('commissionLabel')}</span><input required type="number" min="0" max="100" step="0.01" value={form.commission}
        onChange={e => setForm({ ...form, commission: Number(e.target.value) })} className={inputClass} /></label>
      <div className="col-span-full">
        <label className="flex items-center gap-2"><input type="checkbox" checked={form.pet}
          aria-describedby="pet-help" onChange={e => setForm({ ...form, pet: e.target.checked })} />{t('pet')}</label>
        <p id="pet-help" className="mt-1 text-sm text-muted-foreground">{t('petHelp')}</p>
      </div>
      <button className="rounded bg-primary px-4 py-2 text-primary-foreground col-span-full">{t('search')}</button>
      {(form.checkIn || form.checkOut) && <button type="button" onClick={clearDates} className="rounded border px-4 py-2 col-span-full">{t('clear')}</button>}
    </form>
    {results && initial.checkIn && initial.checkOut && <div className="mt-4 rounded-2xl border border-dashed p-4 text-sm">
      <p>{t('share')}</p><a className="break-all underline" href={shareHref}>{shareHref}</a>
    </div>}
    {error && <p role="alert" className="mt-6 rounded border border-destructive p-4 text-destructive">{error}</p>}
    {warning > 0 && <p className="mt-4 text-sm text-muted-foreground">{t('incomplete', { count: warning })}</p>}
    {results && <section className="mt-10 grid gap-5 sm:grid-cols-2">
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
        <p className="mt-2 text-sm text-muted-foreground">{t('commission', { percent: initial.commission })}: {money(o.agencyCommission)} {o.houses[0].currency}</p>
        <p className="text-sm text-muted-foreground">{t('net')}: {money(o.ownerNet)} {o.houses[0].currency}</p>
      </article>)}
    </section>}
  </>;
}
