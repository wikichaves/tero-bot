'use client';

import { useState } from 'react';
import Image from 'next/image';
import { useTranslations } from 'next-intl';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PropertyThumb } from '@/components/property-thumb';
import { bosqueCover, interiors, isBosqueHouse, surroundings } from '@/lib/inmobiliaria/photos';

export function PropertyGallery({ propertyId, name, eager = false }: { propertyId: string; name: string; eager?: boolean }) {
  const t = useTranslations('rentalQuote.gallery');
  const [index, setIndex] = useState(0);
  const cover = bosqueCover(propertyId);
  const slides = isBosqueHouse(name) || cover ? [...interiors(propertyId), ...surroundings] : [];
  const total = slides.length + 1;
  const photo = slides[index - 1];
  const src = photo?.src ?? cover;
  const move = (step: number) => setIndex(current => (current + step + total) % total);

  return <div className="group/gallery relative aspect-video min-w-0 overflow-hidden rounded-lg bg-muted" role="region" aria-label={t('label', { house: name })}
    onKeyDown={event => {
      if (total === 1) return;
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        event.preventDefault();
        move(event.key === 'ArrowLeft' ? -1 : 1);
      }
    }}>
    {src ? <Image src={src} alt={photo ? t(photo.caption) : name} loading={eager && !photo ? "eager" : "lazy"} fill sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 600px" className="object-cover" />
      : <PropertyThumb propertyId={propertyId} size="cover" alt={name} eager={eager} className="absolute inset-0 aspect-auto h-full w-full rounded-none" />}
    {total > 1 && <div className="absolute inset-0 transition-opacity [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover/gallery:opacity-100 [@media(hover:hover)]:group-focus-within/gallery:opacity-100">
      <Button type="button" variant="ghost" size="icon-sm" aria-label={t('previous')} onClick={() => move(-1)} className="absolute top-1/2 left-2 -translate-y-1/2 rounded-full bg-background/90 text-foreground shadow-sm backdrop-blur-sm hover:bg-background"><ChevronLeft aria-hidden="true" /></Button>
      <Button type="button" variant="ghost" size="icon-sm" aria-label={t('next')} onClick={() => move(1)} className="absolute top-1/2 right-2 -translate-y-1/2 rounded-full bg-background/90 text-foreground shadow-sm backdrop-blur-sm hover:bg-background"><ChevronRight aria-hidden="true" /></Button>
      {photo && <span className="absolute bottom-2 left-2 max-w-[70%] rounded-md bg-background/90 px-2 py-1 text-xs text-foreground backdrop-blur-sm">{t(photo.caption)}</span>}
      <span className="absolute right-2 bottom-2 rounded-md bg-background/90 px-2 py-1 text-xs tabular-nums text-foreground backdrop-blur-sm" aria-live="polite" aria-atomic="true" aria-label={t('position', { current: index + 1, total })}>{index + 1} / {total}</span>
    </div>}
  </div>;
}
