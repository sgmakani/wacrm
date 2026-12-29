-- Fictional uniform load, database only. Always roll back.
begin;
do $$
declare person uuid:=gen_random_uuid(); acct uuid; cfg uuid; batch jsonb; n int; started timestamptz:=clock_timestamp();
begin
insert into auth.users(id,email) values(person,person::text||'@fixture.invalid');
select account_id into strict acct from public.profiles where user_id=person;
set local role service_role;
cfg:=public.wa_coex_begin(acct,person,'100000000000009','200000000000009','fixture','fixture');
insert into public.wa_coex_jobs(config_id,digest,payload,field) values(cfg,'large','fixture','history');
for n in 0..12 loop
 select jsonb_agg(jsonb_build_object('number','120255501'||lpad((i%20)::text,2,'0'),'uid','','ts',1738796547-i,'id','wamid.demo.'||i,'sender',case when i%3=0 then 'agent' else 'customer' end,'kind','text','content','Example '||i,'status','read')) into batch from generate_series(1+n*100,least(1205,100+n*100)) i;
 if not public.wa_coex_apply(cfg,'large',n*100,batch,n=12,100,false,0) then raise exception 'unexpected retry';end if;
end loop;
if (select count(*) from public.messages m join public.conversations v on m.conversation_id=v.id where v.account_id=acct) <> 1205 then raise exception 'incorrect count';end if;
if (select count(*) from public.conversations where account_id=acct and last_inbound_at is null and unread_count=0)<>20 then raise exception 'incorrect thread state';end if;
perform set_config('test.wa_duration',round(extract(epoch from clock_timestamp()-started)*1000)::text,true);
reset role;
end $$;
select current_setting('test.wa_duration') as elapsed_ms,'1205 messages, 20 conversations' as passed;
rollback;
