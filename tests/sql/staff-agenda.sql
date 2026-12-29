-- Run after agency_isolation.sql on a disposable Supabase database.
\set ON_ERROR_STOP on
begin;
insert into auth.users(id,email) values ('00000000-0000-0000-0000-0000000000c2','staff-agenda@test.invalid');
set local role service_role;
set local request.jwt.claim.sub='00000000-0000-0000-0000-0000000000c2';
set local request.jwt.claim.role='authenticated';
select update_user_profile_admin(auth.uid(),'{"role":"mantenimiento"}',array['00000000-0000-0000-0000-0000000000f1'::uuid]);
set local role authenticated;
do $$ begin
  if public.current_role()::text is distinct from 'mantenimiento' then raise exception 'staff role missing'; end if;
  if exists(select from reservations) then raise exception 'raw reservation data leaked'; end if;
end $$;
set local role service_role;
select update_user_profile_admin(auth.uid(),'{"role":"gestor"}',null);
set local role authenticated;
do $$ begin
  if not exists(select from reservations) then raise exception 'manager access lost'; end if;
end $$;
rollback;
