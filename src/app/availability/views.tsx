import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { availabilityViewUrl, type AvailabilityParams, type AvailabilityView } from './view-query';

export async function AvailabilityViews({ params, active }: {
  params: AvailabilityParams; active: AvailabilityView;
}) {
  const t = await getTranslations('availability');
  return <nav className="grid min-h-9 w-fit max-w-full grid-cols-3 gap-0.5 rounded-lg border border-border bg-muted p-0.5" aria-label={t('view')}>
    {(['search', 'compare', 'calendar'] as const).map(view => <Link
      key={view}
      scroll={false}
      aria-current={active === view ? 'page' : undefined}
      className={`flex min-h-8 items-center justify-center rounded-md border px-2 py-1 font-sans text-center text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:px-3 sm:text-sm ${active === view ? 'border-border bg-background text-foreground shadow-sm' : 'border-transparent text-muted-foreground hover:bg-background/60 hover:text-foreground'}`}
      href={availabilityViewUrl(params, view)}
    >{t(view)}</Link>)}
  </nav>;
}
