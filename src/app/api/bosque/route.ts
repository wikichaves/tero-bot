import { BOSQUE_OPENING } from '@/lib/inmobiliaria/bosque';
import { createHash } from 'node:crypto';
import { createAdminClient } from '@/lib/supabase/admin';
import { availabilityConfirmed, occupiedPropertyIds } from '@/lib/inmobiliaria/availability';
import { validDate, nights, quote } from '@/lib/inmobiliaria/pricing';

const listings = ['1824217507955797836', '1824222408068926525', '1824222877567065968', '1824223360511209608'];

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const checkIn = params.get('checkIn') ?? '';
  const checkOut = params.get('checkOut') ?? '';
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Montevideo' }).format(new Date());
  if (!validDate(checkIn) || !validDate(checkOut) || checkIn < today || checkIn < BOSQUE_OPENING ||
      checkOut <= checkIn || nights({ checkIn, checkOut }) < 3 ||
      Date.parse(checkOut) > Date.parse(today) + 366 * 86400000) {
    return Response.json({ error: 'dates' }, { status: 400 });
  }
  try {
    const db = createAdminClient();
    const result = await db.from('properties')
      .select('id,airbnb_listing_id,airbnb_ical_url,booking_ical_url,pets_allowed,max_guests')
      .in('airbnb_listing_id', listings).eq('is_rental', true).eq('country', 'UY');
    const houses = result.data ?? [];
    if (result.error || houses.length !== 4 || new Set(houses.map(h => h.airbnb_listing_id)).size !== 4) throw Error();
    const ids = houses.map(h => h.id);
    const [bookings, blocks, imports, sync, active] = await Promise.all([
      db.from('reservations').select('property_id').in('property_id', ids).neq('status','cancelled')
        .lt('check_in',checkOut).gt('check_out',checkIn),
      db.from('effective_availability_blocks').select('property_id').in('property_id', ids)
        .lt('start_date',checkOut).gt('end_date',checkIn),
      db.from('availability_imports').select('property_id').in('property_id', ids)
        .lt('start_date',checkOut).gt('end_date',checkIn),
      db.from('availability_sync').select('property_id,last_success_at,failed,source_hash').in('property_id',ids),
      db.from('rental_listings').select(
        'property_id,weekly_discount_pct,fortnight_discount_pct,pet_nightly_fee_usd,rental_rate_seasons(start_date,end_date,nightly_rate,currency)',
      ).in('property_id',ids).eq('active',true).eq('demo_only',false),
    ]);
    if ([bookings, blocks, imports, sync, active].some(r => r.error || !r.data || r.data.length >= 1000)) throw Error();
    const busy = occupiedPropertyIds(bookings.data!, blocks.data!, imports.data!);
    let partial = false;
    const available = houses.flatMap(h => {
      const listing = active.data!.find(a => a.property_id === h.id);
      if (!listing) return [];
      const feed = h.airbnb_ical_url;
      const hash = feed && feed.includes(h.airbnb_listing_id) ? createHash('sha256').update(feed).digest('hex') : null;
      if (!availabilityConfirmed(hash, !!h.booking_ical_url, sync.data!.find(s => s.property_id === h.id))) {
        partial = true;
        return [];
      }
      if (busy.has(h.id) || !h.max_guests) return [];
      // Keep availability visible even when a season has no published USD rate.
      let totalUsdCents: number | null = null;
      const rates = listing.rental_rate_seasons;
      if (rates?.length && rates.length < 1000 && rates.every(r => r.currency === 'USD' && Number(r.nightly_rate) > 0)) {
        try {
          const price = quote({ checkIn, checkOut }, rates.map(r => ({
            start: r.start_date, end: r.end_date, nightlyRate: Number(r.nightly_rate),
          })), 0, {
            weeklyDiscountPct: Number(listing.weekly_discount_pct),
            fortnightDiscountPct: Number(listing.fortnight_discount_pct),
          });
          if (price.total > 0) totalUsdCents = Math.round(price.total * 100);
        } catch {
          // Missing or overlapping rates cannot yield a reliable stay total.
        }
      }
      const fee = listing.pet_nightly_fee_usd;
      const petStayUsdCents = h.pets_allowed && fee != null && Number(fee) >= 0
        ? Math.round(Number(fee) * nights({ checkIn, checkOut }) * 100) : null;
      return [{ totalUsdCents, petStayUsdCents, listing: h.airbnb_listing_id, capacity: Math.min(4,h.max_guests), pets: h.pets_allowed === true }];
    });
    return Response.json({ available, partial }, { headers: { 'Cache-Control': 'public, max-age=0, s-maxage=60' } });
  } catch {
    return Response.json({ error: 'calendar' }, { status: 503 });
  }
}
