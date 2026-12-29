-- Every Business App session must belong to a WhatsApp configuration of
-- the SAME account. The parent is guarded by redeem_invitation in 047.
create unique index wa_config_coex_identity on public.whatsapp_config(id, account_id);
alter table public.wa_coex_sessions
  add constraint wa_coex_same_account foreign key (config_id, account_id)
  references public.whatsapp_config(id, account_id) on delete cascade;
