-- Test diagnostics only. Store no message text, phone numbers, contacts or secrets.
create table public.wa_cosend_test_receipts (
  -- The invitation guard checks whatsapp_config before an account can be
  -- removed. A receipt must have that same account's guarded parent.
  account_id uuid not null references public.whatsapp_config(account_id) on delete cascade,
  binding text not null check (length(binding) = 64),
  digest text not null check (length(digest) = 64),
  received_at timestamptz not null default now(),
  summary jsonb not null,
  primary key (account_id, binding, digest)
);
create index wa_cosend_test_latest on public.wa_cosend_test_receipts(account_id, binding, received_at desc);
alter table public.wa_cosend_test_receipts enable row level security;
revoke all on public.wa_cosend_test_receipts from public, anon, authenticated;
grant select, insert on public.wa_cosend_test_receipts to service_role;
