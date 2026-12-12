-- Opt-in demo data; never run automatically in production.
insert into public.properties (name, currency) values ('Casa demo 4 huéspedes', 'USD'), ('Casa demo 6 huéspedes', 'USD') on conflict do nothing;
insert into public.rental_listings (property_id, display_name, max_guests, floors, demo_only)
select p.id, p.name, case when p.name like '%4%' then 4 else 6 end, 1, true from public.properties p where p.name in ('Casa demo 4 huéspedes','Casa demo 6 huéspedes') on conflict (property_id) do nothing;
insert into public.rental_rate_seasons (listing_id, label, start_date, end_date, nightly_rate, currency)
select l.id, 'Pico', '2026-12-20', '2027-01-11', case when l.max_guests=4 then 180 else 240 end, 'USD' from public.rental_listings l where l.demo_only and not exists (select 1 from public.rental_rate_seasons s where s.listing_id=l.id and s.start_date='2026-12-20');
insert into public.rental_rate_seasons (listing_id, label, start_date, end_date, nightly_rate, currency)
select l.id, 'Intermedia', '2027-01-11', '2027-12-20', case when l.max_guests=4 then 140 else 190 end, 'USD' from public.rental_listings l where l.demo_only and not exists (select 1 from public.rental_rate_seasons s where s.listing_id=l.id and s.start_date='2027-01-11');
