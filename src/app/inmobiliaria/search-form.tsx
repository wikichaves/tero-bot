'use client';

import { useId, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { addDays, format, isValid, parseISO } from 'date-fns';
import { DatePicker } from '@/components/ui/date-picker';
import { Button } from '@/components/ui/button';
import { Search, Share2 } from 'lucide-react';
import { toast } from 'sonner';
import { Tooltip } from '@base-ui/react/tooltip';
import QuoteResults from './quote-results';
import { GuestCounts } from './guest-counts';
import type { RentalOption } from '@/lib/inmobiliaria/options';
import { availabilityUrl, parseQuoteSearch, searchIssues, type QuoteSearch } from '@/lib/inmobiliaria/search';
import { searchDateAvailable, type SearchCalendar } from '@/lib/inmobiliaria/calendar';

export default function SearchForm({
  initial, results, calendar, error, warning = 0,
}: { initial: QuoteSearch; results: RentalOption[] | null; calendar: SearchCalendar | null; error?: string; warning?: number }) {
  const t = useTranslations('rentalQuote');
  const [form, setForm] = useState(initial);
  const [searchHelpOpen, setSearchHelpOpen] = useState(false);
  const searchHelpId = useId();
  const disabledReason = searchIssues(form, calendar).map(issue => t(`searchHints.${issue}`)).join(' ');
  const router = useRouter();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (disabledReason) return;
    router.push(availabilityUrl(form));
  };
  const clearDates = () => {
    setForm(parseQuoteSearch({}));
    router.push('/availability?view=search', { scroll: false });
  };
  const defaults = parseQuoteSearch({});
  const hasFilters = !!(form.checkIn || form.checkOut || form.pet || (form.children ?? 0) ||
    form.guests !== defaults.guests || form.infants !== defaults.infants || form.commission !== defaults.commission);
  const shareHref = availabilityUrl(form, !!(form.checkIn || form.checkOut));
  const shareSearch = async () => {
    try {
      await navigator.clipboard.writeText(new URL(shareHref, window.location.origin).href);
      toast.success(t('shareCopied'));
    } catch {
      toast.error(t('shareError'));
    }
  };
  const arrival = parseISO(form.checkIn);
  const minimumCheckout = isValid(arrival) ? format(addDays(arrival, 1), 'yyyy-MM-dd') : undefined;
  const inputClass = 'mt-1 block h-9 w-full min-w-0 rounded border px-2 text-sm';
  const fieldClass = 'min-w-0 flex-1 basis-36 text-xs sm:w-44 sm:flex-none';

  return <>
    <form onSubmit={submit} className="mt-4 space-y-3 rounded-xl border bg-card p-4 text-sm">
      <div className="flex flex-wrap items-end gap-3">
      <div className={fieldClass}><label htmlFor="quote-check-in">{t('checkIn')}</label>
        <DatePicker id="quote-check-in" label={t('checkIn')} value={form.checkIn}
          unavailable={calendar ? date => !searchDateAvailable(calendar, format(date, 'yyyy-MM-dd'), form, 'arrival') : undefined}
          onChange={checkIn => setForm(current => ({ ...current, checkIn, checkOut: current.checkOut > checkIn ? current.checkOut : '' }))} /></div>
      <div className={fieldClass}><label htmlFor="quote-check-out">{t('checkOut')}</label>
        <DatePicker id="quote-check-out" label={t('checkOut')} value={form.checkOut}
          min={minimumCheckout}
          unavailable={calendar ? date => !searchDateAvailable(calendar, format(date, 'yyyy-MM-dd'), form, 'departure') : undefined}
          onChange={checkOut => setForm(current => ({ ...current, checkOut }))} /></div>
      <label className="min-w-0 flex-1 basis-36 text-xs sm:w-40 sm:flex-none"><span>{t('commissionLabel')}</span><input required type="number" min="0" max="100" step="0.01" value={form.commission}
        onChange={e => setForm({ ...form, commission: Number(e.target.value) })} className={inputClass} /></label>
      <div className="ml-auto flex w-full flex-wrap items-center justify-end gap-2 sm:w-auto">
        {hasFilters && <Button type="button" variant="outline" onClick={shareSearch}><Share2 className="size-4" aria-hidden="true" />{t('share')}</Button>}
        {hasFilters && <Button type="button" variant="outline" onClick={clearDates}>{t('clear')}</Button>}
        <Tooltip.Provider>
          <Tooltip.Root triggerId={searchHelpId} disabled={!disabledReason} open={!!disabledReason && searchHelpOpen} onOpenChange={setSearchHelpOpen}>
            <Tooltip.Trigger id={searchHelpId} render={<span className="inline-flex" tabIndex={disabledReason ? 0 : undefined} />} closeOnClick={false}
              onPointerDownCapture={() => { if (disabledReason) setSearchHelpOpen(true); }}
              onClick={() => { if (disabledReason) setSearchHelpOpen(true); }} aria-label={disabledReason || undefined}>
              <Button type="submit" disabled={!!disabledReason} aria-label={t('search')}>
                <Search className="size-4" aria-hidden="true" />{t('searchShort')}
              </Button>
            </Tooltip.Trigger>
            <Tooltip.Portal><Tooltip.Positioner sideOffset={8} className="z-50">
              <Tooltip.Popup className="max-w-72 rounded-lg border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-md">{disabledReason}</Tooltip.Popup>
            </Tooltip.Positioner></Tooltip.Portal>
          </Tooltip.Root>
        </Tooltip.Provider>
      </div>
      </div>
      <GuestCounts value={form} onChange={selection => setForm(current => ({ ...current, ...selection }))} />
    </form>
    {error && <p role="alert" className="mt-6 rounded border border-destructive p-4 text-destructive">{error}</p>}
    {warning > 0 && <p className="mt-4 text-sm text-muted-foreground">{t('incomplete', { count: warning })}</p>}
    {results && <QuoteResults results={results} commission={initial.commission} search={initial} />}
  </>;
}
