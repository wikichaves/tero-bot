'use client';

import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Download, FileDown, LoaderCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { optionKey } from '@/lib/inmobiliaria/photos';
import type { RentalOption } from '@/lib/inmobiliaria/options';
import type { QuoteSearch } from '@/lib/inmobiliaria/search';

export default function ExportProposal({ results, search }: { results: RentalOption[]; search: QuoteSearch }) {
  const t = useTranslations('rentalQuote');
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState(results.slice(0, 20).map(optionKey));
  const availableKeys = new Set(results.map(optionKey));
  const chosen = selected.filter(key => availableKeys.has(key));
  const [agency, setAgency] = useState('');
  const [contact, setContact] = useState('');
  const [phone, setPhone] = useState('');
  const [recipient, setRecipient] = useState('');
  const [neutralNames, setNeutralNames] = useState(true);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const inputClass = 'mt-1 h-9 w-full rounded-md border bg-background px-3 text-sm';
  async function download() {
    setPending(true); setError('');
    try {
      const response = await fetch('/availability/pdf', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ search, selected: chosen, agency, contact, phone, recipient, neutralNames }),
      });
      if (!response.ok || !response.headers.get('content-type')?.includes('application/pdf')) {
        const body = await response.json().catch(() => null);
        throw new Error(body?.error || t('proposal.error'));
      }
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a');
      link.href = url; link.download = `propuesta-${search.checkIn}.pdf`;
      document.body.appendChild(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
      setOpen(false);
    } catch (error) { setError(error instanceof Error ? error.message : t('proposal.error')); }
    finally { setPending(false); }
  }
  return <Dialog open={open} onOpenChange={next => { if (!pending) setOpen(next); }}>
    <DialogTrigger render={<Button type="button" variant="outline" />}>
      <FileDown aria-hidden="true" className="size-4" />{t('proposal.export')}
    </DialogTrigger>
    <DialogContent className="sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>{t('proposal.dialogTitle')}</DialogTitle>
        <DialogDescription>{t('proposal.dialogDescription')}</DialogDescription>
      </DialogHeader>
      <fieldset disabled={pending} className="space-y-3">
        <label className="block text-xs">{t('proposal.agency')}<input className={inputClass} value={agency} maxLength={80} onChange={e => setAgency(e.target.value)} /></label>
        <label className="block text-xs">{t('proposal.contact')}<input className={inputClass} value={contact} maxLength={140} onChange={e => setContact(e.target.value)} /></label>
        <label className="block text-xs">{t('proposal.phone')}<input type="tel" autoComplete="tel" className={inputClass} value={phone} maxLength={40} onChange={e => setPhone(e.target.value)} /></label>
        <label className="block text-xs">{t('proposal.recipient')}<input className={inputClass} value={recipient} maxLength={80} onChange={e => setRecipient(e.target.value)} /></label>
        <div>
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={neutralNames} onChange={e => setNeutralNames(e.target.checked)} className="mt-1 accent-primary" />{t('proposal.neutralNames')}</label>
          <p className="mt-1 text-xs text-muted-foreground">{t('proposal.neutralHint')}</p>
        </div>
        <fieldset className="space-y-2">
          <legend className="mb-2 text-xs font-medium">{t('proposal.selectOptions')}</legend>
          {results.map((option, index) => {
            const key = optionKey(option);
            return <label key={key} className="flex cursor-pointer items-start gap-3 rounded-lg border p-3 text-sm has-checked:bg-muted/50">
              <input type="checkbox" className="mt-1 accent-primary" checked={chosen.includes(key)} disabled={!chosen.includes(key) && chosen.length >= 20}
                onChange={e => setSelected(current => {
                  const valid = current.filter(id => availableKeys.has(id));
                  return e.target.checked ? [...valid, key] : valid.filter(id => id !== key);
                })} />
              <span className="min-w-0 flex-1"><span className="flex flex-wrap justify-between gap-x-2 gap-y-1"><span className="font-medium">{t('proposal.option', { number: index + 1 })}</span><span>{new Intl.NumberFormat(locale, { style: 'currency', currency: option.houses[0].currency }).format(option.total)}</span></span><span className="mt-0.5 block text-xs text-muted-foreground">{option.houses.map(h => h.display_name).join(' + ')}</span></span>
            </label>;
          })}
        </fieldset>
      </fieldset>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <DialogFooter className="items-center">
        <p className="mr-auto text-xs text-muted-foreground" aria-live="polite">{t('proposal.selected', { count: chosen.length })}</p>
        <Button type="button" onClick={download} disabled={pending || !chosen.length}>
          {pending ? <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> : <Download className="size-4" aria-hidden="true" />}
          {t(pending ? 'proposal.generating' : 'proposal.download')}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
