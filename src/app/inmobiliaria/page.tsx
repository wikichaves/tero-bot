import { createAdminClient } from '@/lib/supabase/admin';
import { quote, type Season } from '@/lib/inmobiliaria/pricing';
import SearchForm from './search-form';

export const dynamic = 'force-dynamic';
type RateRow = { start_date: string; end_date: string; nightly_rate: number };
type BookedRow = { property_id: string };
type Listing = { id: string; property_id: string; display_name: string; max_guests: number; demo_only: boolean; rental_rate_seasons?: RateRow[]; quote: ReturnType<typeof quote> };
export default async function InmobiliariaPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const checkIn = typeof params.checkIn === 'string' ? params.checkIn : '';
  const checkOut = typeof params.checkOut === 'string' ? params.checkOut : '';
  const guests = Number(typeof params.guests === 'string' ? params.guests : 0);
  const commission = Number(typeof params.commission === 'string' ? params.commission : 15.5);
  const agencyRate = Number.isFinite(commission) && commission >= 0 && commission <= 100 ? commission / 100 : 0.155;
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(checkIn) && /^\d{4}-\d{2}-\d{2}$/.test(checkOut) && guests >= 1 && guests <= 16 && checkIn < checkOut;
  let listings: Listing[] = [];
  if (valid) {
    const db = createAdminClient();
    const { data } = await db.from('rental_listings').select('id,property_id,display_name,max_guests,demo_only,rental_rate_seasons(id,label,start_date,end_date,nightly_rate,currency)').eq('active', true).gte('max_guests', guests);
    const { data: booked } = await db.from('reservations').select('property_id,check_in,check_out').neq('status', 'cancelled').lt('check_in', checkOut).gt('check_out', checkIn);
    const busy = new Set((booked ?? []).map((r: BookedRow) => r.property_id));
    listings = (data ?? []).filter((l) => !busy.has(l.property_id)).slice(0, 2).map((l) => ({ ...l, quote: quote({ checkIn, checkOut }, (l.rental_rate_seasons ?? []).map((s: RateRow): Season => ({ start: s.start_date, end: s.end_date, nightlyRate: Number(s.nightly_rate) })), agencyRate) })) as Listing[];
  }
  return <main className="mx-auto max-w-5xl px-6 py-16"><p className="text-sm uppercase tracking-widest text-muted-foreground">Alquiler para inmobiliarias</p><h1 className="mt-3 text-4xl font-semibold">Cotizá tu estadía</h1><p className="mt-3 text-muted-foreground">Elegí fechas, huéspedes y la comisión de la agencia para compartir una cotización.</p><SearchForm initial={{ checkIn, checkOut, guests: guests || 1, commission }} results={valid ? listings : null} /></main>;
}
