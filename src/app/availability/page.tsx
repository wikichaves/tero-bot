import SearchPage from '../inmobiliaria/page';
import CalendarPage from './calendar-page';
import { availabilityView, type AvailabilityParams } from './view-query';

export const dynamic = 'force-dynamic';

export default async function AvailabilityPage({ searchParams }: {
  searchParams: Promise<AvailabilityParams>;
}) {
  const params = await searchParams;
  return availabilityView(params) === 'search'
    ? <SearchPage searchParams={Promise.resolve(params)} />
    : <CalendarPage searchParams={Promise.resolve(params)} />;
}
