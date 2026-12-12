-- Apply after the Rental quote policies schema section, inside a transaction.
-- This data operation intentionally changes only the four verified Casa Bosque listings.
do $$
declare changed integer;
begin
  with casa(id, name, orientation) as (values
    ('f0b44a3d-f305-4245-b3fb-d0f51a27d626'::uuid, 'Casa Bosque 1', 'north'),
    ('34fce1d1-77d9-4d56-855c-5974ae850e6d'::uuid, 'Casa Bosque 2', 'east'),
    ('6ce9b39c-e971-43f0-890c-73c64968b074'::uuid, 'Casa Bosque 3', 'west'),
    ('3be4b8e8-eefb-4832-9aa1-9e0f769dd947'::uuid, 'Casa Bosque 4', 'south'))
  update public.rental_listings l
  set orientation = c.orientation, weekly_discount_pct = 10,
      fortnight_discount_pct = 20, pet_nightly_fee_usd = 10
  from casa c where l.property_id = c.id and l.display_name = c.name and not l.demo_only;
  get diagnostics changed = row_count;
  if changed <> 4 then raise exception 'Expected exactly four Casa Bosque listings; found %', changed; end if;
end $$;
