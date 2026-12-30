import { syncSummary } from './sync-summary';
import { syncStatus } from './sync-targets';
import { availabilityViewer } from '@/lib/availability/data';
import { getLocale, getTranslations } from 'next-intl/server';
import { AvailabilityViews } from './views';
import { AvailabilityRefresh } from './filters';
import type { AvailabilityParams, AvailabilityView } from './view-query';

export async function AvailabilityHeader({ params, active, selected = null }: {
  selected?: string | null; params: AvailabilityParams; active: AvailabilityView;
}) {
  const [t, locale, viewer, states] = await Promise.all([
    getTranslations('availability'), getLocale(), availabilityViewer(), syncStatus(selected).catch(() => null),
  ]);
  const format = new Intl.DateTimeFormat(locale, {
    day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'America/Montevideo',
  });
  const { latest, incomplete } = syncSummary(states ?? []);
  const summary = latest ? t('syncLatest', { time: format.format(latest) }) : t('syncNever');
  return <header className="grid grid-cols-1 gap-3 border-b border-border pb-4 md:grid-cols-[minmax(0,1fr)_auto] md:items-start">
    <div>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold leading-tight">{t('title')}</h1>
        <AvailabilityRefresh key={selected ?? states?.map(s => s.name).join('|')} selected={selected}
          canSync={viewer.canSeeNames} disabled={states?.length === 0} />
      </div>
      {states?.length ? <details className="mt-2 text-xs text-muted-foreground">
        <summary className="cursor-pointer">
          {summary}{incomplete && <span className="text-status-warning"> · {t('syncIncomplete')}</span>}
        </summary>
        <ul className="mt-2 space-y-1">
          {states.map(s => <li key={s.name}>
            {s.name} · {s.last ? format.format(new Date(s.last)) : t('syncNever')}
            {s.failed && <span className="text-status-warning"> · {t('syncFailed')}</span>}
          </li>)}
        </ul>
      </details> : <p className="mt-2 text-xs text-muted-foreground">{t(states ? 'syncNoFeed' : 'syncUnavailable')}</p>}
      <p className="mt-1 text-sm text-muted-foreground">{t('description')}</p>
    </div>
    <div className="row-start-1 flex items-center gap-2 justify-self-end md:col-start-2">
      <AvailabilityViews params={params} active={active} />
    </div>
  </header>;
}
