-- Isolated PostgreSQL fixture with minimal tables only.
begin;
do $$
declare p uuid:=gen_random_uuid(); a uuid:=gen_random_uuid(); i uuid:=gen_random_uuid();
  d date:='2030-01-10'; e date:='2030-01-13'; k text;
begin
 insert into properties(id) values(p);
 insert into profiles(id,role) values(a,'admin');
 assert not has_function_privilege('authenticated','cancel_local_stay(text,uuid,uuid,date,date,uuid)','execute');
 foreach k in array array['direct','internal'] loop
   i:=gen_random_uuid();
   insert into availability_imports values(p,d,e,'block');
   insert into internal_stay_labels(property_id,first_night,last_night,label,stay_type,agenda_id) values(p,d,e-1,'Test',k,i);
   if k='direct' then delete from availability_imports where property_id=p; end if;
   assert not cancel_local_stay('stay',i,p,d,e,gen_random_uuid());
   assert not cancel_local_stay('stay',i,gen_random_uuid(),d,e,a);
   assert not cancel_local_stay('stay',i,p,d,e+1,a);
   assert cancel_local_stay('stay',i,p,d,e,a);
   assert not cancel_local_stay('stay',i,p,d,e,a);
   assert not exists(select from effective_availability_blocks where property_id=p);
   assert exists(select from local_stay_cancellations where stay_id=i and snapshot->>'label'='Test');
 end loop;
 assert exists(select from availability_imports where property_id=p);
 foreach k in array array['airbnb','booking','manual'] loop
   i:=gen_random_uuid();
   insert into reservations values(i,p,k,'confirmed',d,e);
   assert cancel_local_stay('manual',i,p,d,e,a)=(k='manual');
   assert (select status='cancelled' from reservations where id=i)=(k='manual');
 end loop;
end $$;
rollback;
