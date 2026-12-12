-- Public rental pricing is deliberately separate from reservations.payout_amount,
-- which is an Airbnb payout imported from the channel.
create table if not exists public.rental_listings (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties(id) on delete cascade,
  display_name text not null,
  max_guests integer not null check (max_guests between 1 and 16),
  active boolean not null default true,
  demo_only boolean not null default false,
  unique(property_id)
);
create table if not exists public.rental_rate_seasons (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.rental_listings(id) on delete cascade,
  label text not null,
  start_date date not null,
  end_date date not null,
  nightly_rate numeric not null check (nightly_rate >= 0),
  currency text not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  check (start_date < end_date)
);
-- Clearly identified demo fixtures. Replace/remove these rows with owner-approved data before publishing.
insert into public.properties (name, currency) values ('Casa demo 4 huéspedes', 'USD'), ('Casa demo 6 huéspedes', 'USD') on conflict do nothing;
insert into public.rental_listings (property_id, display_name, max_guests, demo_only)
select p.id, 'Casa demo 4 huéspedes', 4, true from public.properties p where p.name = 'Casa demo 4 huéspedes'
  on conflict (property_id) do nothing;
insert into public.rental_listings (property_id, display_name, max_guests, demo_only)
select p.id, 'Casa demo 6 huéspedes', 6, true from public.properties p where p.name = 'Casa demo 6 huéspedes'
  on conflict (property_id) do nothing;

insert into public.rental_rate_seasons (listing_id, label, start_date, end_date, nightly_rate, currency)
select l.id, 'Pico fin de diciembre / principio de enero', '2026-12-20', '2027-01-11', case when l.max_guests = 4 then 180 else 240 end, 'USD' from public.rental_listings l where l.demo_only and not exists (select 1 from public.rental_rate_seasons s where s.listing_id=l.id);
insert into public.rental_rate_seasons (listing_id, label, start_date, end_date, nightly_rate, currency)
select l.id, 'Intermedia desde el 11 de enero', '2027-01-11', '2027-12-20', case when l.max_guests = 4 then 140 else 190 end, 'USD' from public.rental_listings l where l.demo_only and not exists (select 1 from public.rental_rate_seasons s where s.listing_id=l.id);
