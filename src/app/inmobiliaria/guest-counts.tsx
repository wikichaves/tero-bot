'use client';

import { useId, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Tooltip } from '@base-ui/react/tooltip';
import { Info, Minus, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { QuoteSearch } from '@/lib/inmobiliaria/search';

type GuestSelection = Pick<QuoteSearch, 'guests' | 'children' | 'infants' | 'pet'>;

function Counter({ label, description, help, value, min = 0, max, onChange }: {
  label: string; description: string; help?: string; value: number;
  min?: number; max: number; onChange: (value: number) => void;
}) {
  const t = useTranslations('rentalQuote.guestPicker');
  const [infoOpen, setInfoOpen] = useState(false);
  const infoId = useId();
  return <div className="flex min-w-0 items-center justify-between gap-3 py-1" role="group" aria-label={label}>
    <div className="min-w-0">
      <div className="flex items-center gap-1.5">
        <span className="font-medium">{label}</span>
        {help && <Tooltip.Provider>
          <Tooltip.Root triggerId={infoId} open={infoOpen} onOpenChange={setInfoOpen}>
            <Tooltip.Trigger id={infoId} type="button" closeOnClick={false} aria-label={help} onPointerDownCapture={() => setInfoOpen(true)} onClick={() => setInfoOpen(true)} className="inline-flex shrink-0 rounded-full text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring">
              <Info className="size-3.5" aria-hidden="true" />
            </Tooltip.Trigger>
            <Tooltip.Portal>
              <Tooltip.Positioner sideOffset={8} className="z-50">
                <Tooltip.Popup className="max-w-72 rounded-lg border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-md">{help}</Tooltip.Popup>
              </Tooltip.Positioner>
            </Tooltip.Portal>
          </Tooltip.Root>
        </Tooltip.Provider>}
      </div>
      <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>
    </div>
    <div className="flex shrink-0 items-center gap-1.5">
      <Button type="button" variant="outline" size="icon-xs" className="rounded-full" disabled={value <= min}
        aria-label={t('decrease', { label })} onClick={() => onChange(value - 1)}><Minus aria-hidden="true" /></Button>
      <span className="w-5 text-center tabular-nums" aria-live="polite" aria-atomic="true">{value}</span>
      <Button type="button" variant="outline" size="icon-xs" className="rounded-full" disabled={value >= max}
        aria-label={t('increase', { label })} onClick={() => onChange(value + 1)}><Plus aria-hidden="true" /></Button>
    </div>
  </div>;
}

export function GuestCounts({ value, onChange }: { value: GuestSelection; onChange: (value: GuestSelection) => void }) {
  const t = useTranslations('rentalQuote');
  const children = value.children ?? 0;
  const adults = value.guests - children;
  const selection = { guests: value.guests, children, infants: value.infants, pet: value.pet };
  return <div className="grid gap-x-6 gap-y-2 border-t pt-2 sm:grid-cols-2 lg:grid-cols-4">
    <Counter label={t('guestPicker.adults')} description={t('guestPicker.adultAges')} value={adults} min={1} max={16 - children}
      onChange={adults => onChange({ ...selection, guests: adults + children })} />
    <Counter label={t('guestPicker.children')} description={t('guestPicker.childAges')} value={children} max={16 - adults}
      onChange={children => onChange({ ...selection, children, guests: adults + children })} />
    <Counter label={t('guestPicker.babies')} description={t('infants')} help={t('infantsHelp')} value={value.infants} max={Number.MAX_SAFE_INTEGER}
      onChange={infants => onChange({ ...selection, infants })} />
    <Counter label={t('guestPicker.pets')} description={t('guestPicker.petLimit')} help={t('petHelp')} value={Number(value.pet)} max={1}
      onChange={pet => onChange({ ...selection, pet: pet === 1 })} />
  </div>;
}
