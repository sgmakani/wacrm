-- All bookkeeping is private to the service. No existing configuration is enrolled.
create table public.wa_coex_sessions (
  config_id uuid primary key references public.whatsapp_config(id) on delete cascade,
  account_id uuid not null references public.accounts(id) on delete cascade,
  phone_id text not null, waba text not null,
  started_at timestamptz not null default now(),
  contacts_claimed boolean not null default false, contacts_request text,
  history_claimed boolean not null default false, history_request text,
  progress int not null default -1, declined boolean not null default false,
  skipped bigint not null default 0
);
create table public.wa_coex_jobs (
  config_id uuid references public.wa_coex_sessions(config_id) on delete cascade,
  digest text not null, payload text, field text not null,
  created_at timestamptz not null default now(), completed_at timestamptz,
  cursor_pos int not null default 0,
  primary key(config_id,digest)
);
create index wa_coex_pending on public.wa_coex_jobs(config_id,created_at) where completed_at is null;
create table public.wa_coex_address_book (
  config_id uuid references public.wa_coex_sessions(config_id) on delete cascade,
  identity_key text not null, changed bigint not null, removed boolean not null, last_name text,
  primary key(config_id,identity_key)
);
alter table public.wa_coex_sessions enable row level security;
alter table public.wa_coex_jobs enable row level security;
alter table public.wa_coex_address_book enable row level security;
revoke all on public.wa_coex_sessions,public.wa_coex_jobs,public.wa_coex_address_book from public,anon,authenticated;
grant select,insert,update on public.wa_coex_sessions,public.wa_coex_jobs,public.wa_coex_address_book to service_role;

-- A single transaction advances the cursor and writes its batch, even on retries.
create function public.wa_coex_apply(p_config uuid,p_digest text,p_offset int,
  p_rows jsonb,p_done boolean,p_progress int,p_declined boolean,p_skipped int)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare
  s public.wa_coex_sessions%rowtype;
  j public.wa_coex_jobs%rowtype;
  u uuid; r jsonb; who uuid; thread uuid; num text; uid text; display text;
  old_name text; old_in timestamptz; event_time timestamptz; k text; misses int := 0;
  removed boolean; stamp bigint; prev public.wa_coex_address_book%rowtype;
begin
  select * into strict s from public.wa_coex_sessions where config_id=p_config for update;
  select user_id into strict u from public.whatsapp_config where id=p_config
    and account_id=s.account_id and phone_number_id=s.phone_id and waba_id=s.waba and status='connected' for share;
  select * into strict j from public.wa_coex_jobs where config_id=p_config and digest=p_digest for update;
  if j.completed_at is not null or j.cursor_pos<>p_offset then return false; end if;
  if jsonb_array_length(p_rows)>100 or p_offset<0 then raise exception 'invalid batch'; end if;
  if j.field='history' and (p_declined or s.declined) then p_rows:='[]'; p_done:=true; end if;
  for r in select value from jsonb_array_elements(p_rows) loop
    num:=coalesce(r->>'number',''); uid:=nullif(r->>'uid','');
    stamp:=(r->>'ts')::bigint; event_time:=to_timestamp(stamp);
    if (num='' and uid is null) or stamp is null then misses:=misses+1; continue; end if;
    -- A conflicting phone and scoped identity must never merge two customers.
    if (select count(*) from public.contacts where account_id=s.account_id and
      ((num<>'' and phone_normalized=num) or wa_user_id=uid))>1 then misses:=misses+1; continue; end if;
    select id,name into who,display from public.contacts where account_id=s.account_id and
      ((num<>'' and phone_normalized=num) or wa_user_id=uid) for update;
    if who is not null and exists(select 1 from public.contacts where id=who and
        ((uid is not null and wa_user_id is not null and wa_user_id<>uid) or
         (num<>'' and phone_normalized<>'' and phone_normalized<>num))) then
      misses:=misses+1; continue;
    end if;
    old_name:=null;
    if j.field='smb_app_state_sync' then
      k:=coalesce(nullif(num,''),uid); removed:=r->>'action'='remove';
      select * into prev from public.wa_coex_address_book where config_id=p_config and identity_key=k;
      if prev.changed>stamp or (prev.changed=stamp and (prev.removed or not removed)) then continue; end if;
      old_name:=prev.last_name;
      insert into public.wa_coex_address_book values(p_config,k,stamp,removed,nullif(r->>'name',''))
        on conflict (config_id,identity_key) do update set changed=excluded.changed,removed=excluded.removed,
          last_name=coalesce(excluded.last_name,wa_coex_address_book.last_name);
      -- A phone address book removal is never consent to erase CRM records.
      if removed then continue; end if;
    end if;
    if who is null then
      insert into public.contacts(account_id,user_id,phone,wa_user_id,name)
        values(s.account_id,u,num,uid,coalesce(nullif(r->>'name',''),nullif(num,''),uid))
        returning id into who;
    else
      update public.contacts set phone=case when phone='' then num else phone end,
        wa_user_id=coalesce(wa_user_id,uid),
        name=case when nullif(r->>'name','') is not null and
          (coalesce(display,'')='' or display in (num,uid,old_name)) then r->>'name' else name end
        where id=who and (wa_user_id is null and uid is not null or phone='' and num<>'' or nullif(r->>'name','') is not null);
    end if;
    if j.field='smb_app_state_sync' then continue; end if;
    insert into public.conversations(account_id,user_id,contact_id,status,unread_count)
      values(s.account_id,u,who,'open',0) on conflict(account_id,contact_id) do nothing;
    select id,last_inbound_at into strict thread,old_in from public.conversations
      where account_id=s.account_id and contact_id=who for update;
    insert into public.messages(conversation_id,sender_type,content_type,content_text,media_url,
      message_id,status,created_at)
      values(thread,r->>'sender',r->>'kind',r->>'content','/api/whatsapp/media/'||(r->>'media'),
        r->>'id',r->>'status',event_time)
      on conflict(conversation_id,message_id) do update set
        content_type=excluded.content_type,media_url=excluded.media_url,content_text=excluded.content_text
        where messages.content_text='[media_placeholder]' and messages.media_url is null
          and excluded.media_url is not null and messages.sender_type=excluded.sender_type;
    if found then
      -- History isn't a fresh customer-service window. Restore the pre-trigger
      -- clock while holding the row lock. Never reset unread, assignment or status.
      update public.conversations set
        last_inbound_at=case when j.field='history' then old_in else last_inbound_at end,
        last_message_text=case when last_message_at is null or event_time>last_message_at
          or (event_time=last_message_at and last_message_text='[media_placeholder]')
          then left(r->>'content',500) else last_message_text end,
        last_message_at=greatest(event_time,last_message_at)
        where id=thread;
    end if;
  end loop;
  update public.wa_coex_sessions set
    progress=greatest(progress,case when p_done then p_progress else -1 end),
    declined=declined or p_declined,
    skipped=skipped+misses+case when p_done then p_skipped else 0 end where config_id=p_config;
  update public.wa_coex_jobs set cursor_pos=p_offset+jsonb_array_length(p_rows),
    completed_at=case when p_done then now() end,
    payload=case when p_done then null else payload end where config_id=p_config and digest=p_digest;
  return true;
end $$;
revoke all on function public.wa_coex_apply(uuid,text,int,jsonb,boolean,int,boolean,int) from public,anon,authenticated;
grant execute on function public.wa_coex_apply(uuid,text,int,jsonb,boolean,int,boolean,int) to service_role;
