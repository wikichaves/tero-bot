import { getTranslations } from 'next-intl/server';
import { AvailabilityViews } from './views';
import { AvailabilityRefresh } from './filters';
import type { AvailabilityParams, AvailabilityView } from './view-query';

export async function AvailabilityHeader({ params, active }: {
  params: AvailabilityParams; active: AvailabilityView;
}) {
  const t = await getTranslations('availability');
  return <header className="grid grid-cols-1 gap-3 border-b border-border pb-4 md:grid-cols-[minmax(0,1fr)_auto] md:items-start">
    <div>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold leading-tight">{t('title')}</h1>
        <AvailabilityRefresh />
      </div>
      <p className="mt-1 text-sm text-muted-foreground">{t('description')}</p>
    </div>
    <div className="row-start-1 flex items-center gap-2 justify-self-end md:col-start-2">
      <AvailabilityViews params={params} active={active} />
    </div>
  </header>;
}
