-- Run only in an isolated test database. No external delivery. All records roll back.
begin;
do $$
declare
  boss uuid:=gen_random_uuid(); rep uuid:=gen_random_uuid(); reader uuid:=gen_random_uuid(); outsider uuid:=gen_random_uuid();
  team uuid; customer uuid:=gen_random_uuid(); thread uuid:=gen_random_uuid(); pipe uuid:=gen_random_uuid(); stage uuid:=gen_random_uuid();
  changed integer;
begin
  insert into auth.users(id,email) select x,x::text||'@example.invalid' from unnest(array[boss,rep,reader,outsider]) x;
  select account_id into strict team from public.profiles where user_id=boss;
  update public.profiles set account_id=team,account_role='agent' where user_id=rep;
  update public.profiles set account_id=team,account_role='viewer' where user_id=reader;
  insert into public.contacts(id,user_id,account_id,phone) values(customer,boss,team,'12025550192');
  insert into public.conversations(id,user_id,account_id,contact_id) values(thread,boss,team,customer);
  insert into public.pipelines(id,user_id,account_id,name) values(pipe,boss,team,'Fictional sales');
  insert into public.pipeline_stages(id,pipeline_id,name) values(stage,pipe,'Quote');
  perform set_config('request.jwt.claims',json_build_object('sub',rep,'role','authenticated')::text,true);
  set local role authenticated;
  if not exists(select 1 from public.conversations where id=thread) then raise exception 'agent missing shared chat'; end if;
  insert into public.messages(conversation_id,sender_type,sender_id,content_text) values(thread,'agent',rep,'Fictional quote');
  insert into public.deals(user_id,account_id,pipeline_id,stage_id,contact_id,title,value,status) values(rep,team,pipe,stage,customer,'Example quote',100,'open');
  if public.is_account_member(team,'admin') then raise exception 'agent admin'; end if;
  if has_column_privilege('authenticated','public.whatsapp_config','access_token','select') then raise exception 'credentials exposed'; end if;
  perform set_config('request.jwt.claims',json_build_object('sub',reader,'role','authenticated')::text,true);
  if not exists(select 1 from public.messages where conversation_id=thread) then raise exception 'viewer missing chat'; end if;
  begin
    insert into public.messages(conversation_id,sender_type,sender_id,content_text) values(thread,'agent',reader,'should not write');
    raise exception 'viewer wrote message';
  exception when insufficient_privilege then null;
  end;
  update public.deals set value=1 where account_id=team;
  get diagnostics changed=row_count;
  if changed<>0 then raise exception 'viewer edited deal'; end if;
  perform set_config('request.jwt.claims',json_build_object('sub',outsider,'role','authenticated')::text,true);
  if exists(select 1 from public.conversations where id=thread) or exists(select 1 from public.deals where account_id=team) then raise exception 'cross account'; end if;
  reset role;
end $$;
select 'Shared inbox, agent reply and deal, admin boundary, credentials, read-only viewer and tenant isolation passed' as result;
rollback;
