-- Run on an isolated test database only. No external calls, all records roll back.
begin;
do $$
declare
  owner_id uuid:=gen_random_uuid(); other_id uuid:=gen_random_uuid(); acct uuid; cfg uuid; conv uuid;
  echo jsonb:='{"number":"12025550123","uid":"","ts":1738796547,"id":"wamid.fixture","sender":"agent","kind":"text","content":"Phone reply","status":"sent"}';
  history jsonb:='{"number":"12025550123","uid":"","ts":1738796000,"id":"wamid.past","sender":"customer","kind":"text","content":"Past","status":"read"}';
  contact jsonb:='{"number":"12025550123","uid":"","ts":1738796540,"action":"add","name":"Example"}';
begin
  if has_table_privilege('anon','public.wa_coex_jobs','SELECT')
     or has_table_privilege('authenticated','public.wa_coex_sessions','UPDATE')
     or has_function_privilege('authenticated','public.wa_coex_apply(uuid,text,int,jsonb,boolean,int,boolean,int)','execute')
     or not has_function_privilege('service_role','public.wa_coex_apply(uuid,text,int,jsonb,boolean,int,boolean,int)','execute')
    then raise exception 'unsafe grants'; end if;
  insert into auth.users(id,email) values(owner_id,owner_id::text||'@fixture.invalid');
  select account_id into strict acct from public.profiles where user_id=owner_id;
  if has_function_privilege('authenticated','public.wa_coex_begin(uuid,uuid,text,text,text,text)','execute')
    then raise exception 'setup exposed'; end if;
  begin
    perform public.wa_coex_begin(acct,gen_random_uuid(),'100000000000009','200000000000009','fixture','fixture');
    raise exception 'wrong owner';
  exception when raise_exception then if sqlerrm<>'Invalid binding' then raise; end if; end;
  cfg:=public.wa_coex_begin(acct,owner_id,'100000000000009','200000000000009','fixture','fixture');
  if not exists(select 1 from pg_constraint where conrelid='public.wa_coex_sessions'::regclass
    and conname='wa_coex_same_account' and confrelid='public.whatsapp_config'::regclass
    and contype='f' and convalidated and array_length(conkey,1)=2)
    then raise exception 'missing account binding'; end if;
  insert into auth.users(id,email) values(other_id,other_id::text||'@fixture.invalid');
  begin
    update public.wa_coex_sessions set account_id=(select account_id from public.profiles where user_id=other_id)
      where config_id=cfg;
    raise exception 'cross-account session accepted';
  exception when foreign_key_violation then null; end;
  begin
    perform public.wa_coex_begin(acct,owner_id,'100000000000010','200000000000010','fixture','fixture');
    raise exception 'overwrote existing config';
  exception when unique_violation then null; end;
  insert into public.wa_coex_jobs(config_id,digest,payload,field)
    select cfg,k,'fixture',f from (values ('a','smb_app_state_sync'),('e','smb_message_echoes'),
      ('h','history'),('m','history'),('d','history'),('x','history')) t(k,f);
  perform public.wa_coex_apply(cfg,'a',0,jsonb_build_array(contact,contact||'{"action":"remove","ts":1738796542}',
    contact||'{"name":"Stale","ts":1738796541}'),true,-1,false,0);
  if (select count(*) from public.contacts where account_id=acct and name='Example')<>1 then raise exception 'contact order'; end if;
  perform public.wa_coex_apply(cfg,'e',0,jsonb_build_array(echo),true,-1,false,0);
  select id into strict conv from public.conversations where account_id=acct;
  update public.conversations set status='closed',unread_count=3 where id=conv;
  perform public.wa_coex_apply(cfg,'h',0,jsonb_build_array(history,echo),false,100,false,0);
  if public.wa_coex_apply(cfg,'h',0,'[]',true,100,false,0) then raise exception 'stale cursor'; end if;
  perform public.wa_coex_apply(cfg,'h',2,jsonb_build_array(history||'{"id":"wamid.photo","content":"[media_placeholder]"}'),true,100,false,0);
  perform public.wa_coex_apply(cfg,'m',0,jsonb_build_array(history||'{"id":"wamid.photo","media":"1234","kind":"image","content":"photo"}'),true,32,false,0);
  if public.wa_coex_apply(cfg,'m',1,'[]',true,100,false,0) then raise exception 'retry'; end if;
  if not exists(select 1 from public.messages where conversation_id=conv and media_url='/api/whatsapp/media/1234')
    then raise exception 'media reconciliation'; end if;
  if not exists(select 1 from public.conversations where id=conv and last_inbound_at is null and
      last_message_text='Phone reply' and status='closed' and unread_count=3) then raise exception 'conversation state'; end if;
  perform public.wa_coex_apply(cfg,'d',0,'[]',true,-1,true,0);
  perform public.wa_coex_apply(cfg,'x',0,jsonb_build_array(history||'{"id":"not-permitted"}'),true,0,false,0);
  if (select count(*) from public.messages where conversation_id=conv)<>3 then raise exception 'duplicates or declined history'; end if;
  if not exists(select 1 from public.wa_coex_sessions where config_id=cfg and progress=100 and declined)
    or exists(select 1 from public.wa_coex_jobs where config_id=cfg and payload is not null) then raise exception 'queue state'; end if;
  update public.wa_coex_sessions set waba='300000000000009' where config_id=cfg;
  begin
    perform public.wa_coex_apply(cfg,'h',0,'[]',true,0,false,0);
    raise exception 'mismatched binding accepted';
  exception when no_data_found then null; end;
end $$;
select 'coexistence checks passed' as result;
rollback;
