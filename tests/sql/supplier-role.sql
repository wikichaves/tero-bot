-- Run after agency_isolation.sql in a disposable local database.
\set ON_ERROR_STOP on
begin;
insert into auth.users(id,email) values ('00000000-0000-0000-0000-0000000000c1','supplier@test.invalid');
set local role service_role;
set local request.jwt.claim.sub='00000000-0000-0000-0000-0000000000c1';
set local request.jwt.claim.role='authenticated';
update profiles set telegram_chat_id=67891 where id=auth.uid();
insert into gate_links values (123,456,auth.uid());
insert into push_subscriptions(profile_id,endpoint,p256dh,auth) values(auth.uid(),'https://test.invalid','dummy','dummy');
set local role authenticated;
do $$ begin
  if not exists(select from reservations) then raise exception 'manager fixture missing'; end if;
end $$;
set local role service_role;
select update_user_profile_admin(auth.uid(),'{"role":"proveedor"}',array['00000000-0000-0000-0000-0000000000f1'::uuid]);
do $$ begin
  if not exists(select from gate_links where profile_id=auth.uid()) then raise exception 'lost gate link'; end if;
  if exists(select from push_subscriptions where profile_id=auth.uid()) then raise exception 'stale push'; end if;
  if not exists(select from profile_properties where profile_id=auth.uid()) then raise exception 'lost scope'; end if;
  if exists(select from profiles where id=auth.uid() and telegram_chat_id is not null) then raise exception 'stale Telegram'; end if;
end $$;
set local role authenticated;
do $$ begin
  if public.current_role()::text is distinct from 'proveedor' then raise exception 'role missing'; end if;
  if exists(select from reservations) or exists(select from properties) or exists(select from gate_links)
    or (select count(*) from profiles)<>1 then raise exception 'data leaked'; end if;
  begin
    update profiles set role='admin' where id=auth.uid();
    if found then raise exception 'self escalation'; end if;
  exception when insufficient_privilege then null; end;
end $$;
set local role service_role;
select update_user_profile_admin(auth.uid(),'{"role":"gestor"}',null);
set local role authenticated;
do $$ begin
  if not exists(select from reservations) then raise exception 'manager not restored'; end if;
end $$;
rollback;
