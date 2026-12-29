-- Only the server may provision a previously empty account after Embedded Signup.
create function public.wa_coex_begin(p_account uuid,p_user uuid,p_phone text,p_waba text,
  p_token text,p_verification text) returns uuid
language plpgsql security invoker set search_path='' as $$
declare cfg uuid;
begin
  if not exists(select 1 from public.accounts where id=p_account and owner_user_id=p_user)
     or p_phone !~ '^[0-9]{1,32}$' or p_waba !~ '^[0-9]{1,32}$' then
    raise exception 'Invalid binding';
  end if;
  -- Unique account and phone constraints reject replacement or concurrent adoption.
  insert into public.whatsapp_config(account_id,user_id,phone_number_id,waba_id,
    access_token,verify_token,status,registered_at,connected_at)
    values(p_account,p_user,p_phone,p_waba,p_token,p_verification,'connected',now(),now())
    returning id into cfg;
  insert into public.wa_coex_sessions(config_id,account_id,phone_id,waba)
    values(cfg,p_account,p_phone,p_waba);
  return cfg;
end $$;
revoke all on function public.wa_coex_begin(uuid,uuid,text,text,text,text) from public,anon,authenticated;
grant execute on function public.wa_coex_begin(uuid,uuid,text,text,text,text) to service_role;
