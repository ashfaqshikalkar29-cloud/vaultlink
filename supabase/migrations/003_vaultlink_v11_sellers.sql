-- VaultLink v1.1 External Sellers, Telegram 1-Tap Routing & Distinct Order States (Idempotent)

-- 1. External seller onboarding & payout profiles
create table if not exists public.vault_sellers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid unique not null,
  email text null,
  display_name text not null,
  upi_vpa text not null,
  telegram_chat_id text null,
  default_approval_mode text not null default 'MANUAL'
    check (default_approval_mode in ('MANUAL', 'AUTO')),
  avighnalink_app_id text null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_vault_sellers_user_id
  on public.vault_sellers (user_id);

alter table public.vault_sellers enable row level security;

revoke all on table public.vault_sellers from anon;
grant select, insert, update on table public.vault_sellers to authenticated;

drop policy if exists "vault_sellers_select_own" on public.vault_sellers;
create policy "vault_sellers_select_own"
  on public.vault_sellers
  for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "vault_sellers_insert_own" on public.vault_sellers;
create policy "vault_sellers_insert_own"
  on public.vault_sellers
  for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "vault_sellers_update_own" on public.vault_sellers;
create policy "vault_sellers_update_own"
  on public.vault_sellers
  for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- 2. Link vault_links to vault_sellers and per-link approval_mode
alter table public.vault_links
  add column if not exists seller_id uuid null references public.vault_sellers(id) on delete set null,
  add column if not exists approval_mode text not null default 'MANUAL';

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'vault_links_approval_mode_check'
  ) then
    alter table public.vault_links
      add constraint vault_links_approval_mode_check
      check (approval_mode in ('MANUAL', 'AUTO'));
  end if;
end $$;

create index if not exists idx_vault_links_seller_id
  on public.vault_links (seller_id)
  where seller_id is not null;

-- Preserve legacy v0.1/v1.0 links (created without an onboarded seller profile) on AUTO bank relay
update public.vault_links
set approval_mode = 'AUTO'
where seller_id is null
  and approval_mode = 'MANUAL';

-- 3. Extend vault_orders with distinct REJECTED / EXPIRED states and upstream diagnostics
alter table public.vault_orders
  add column if not exists raw_upstream_status text null,
  add column if not exists rejection_reason text null;

do $$
declare
  c_name text;
begin
  for c_name in
    select con.conname
    from pg_constraint con
    join pg_class rel on rel.oid = con.conrelid
    join pg_namespace nsp on nsp.oid = rel.relnamespace
    where nsp.nspname = 'public'
      and rel.relname = 'vault_orders'
      and con.contype = 'c'
      and pg_get_constraintdef(con.oid) ilike '%status%'
  loop
    execute format('alter table public.vault_orders drop constraint %I', c_name);
  end loop;

  alter table public.vault_orders
    add constraint vault_orders_status_check
    check (status in ('PENDING', 'PAID', 'REJECTED', 'EXPIRED', 'FAILED'));
end $$;

-- 4. Update public.get_public_vault_link RPC (strictly omits target_url and telegram_chat_id)
drop function if exists public.get_public_vault_link(text);

create function public.get_public_vault_link(p_slug text)
returns table (
  id uuid,
  slug text,
  title text,
  description text,
  destination_domain text,
  price_paise integer,
  buyer_fee_enabled boolean,
  seller_avighnalink_id text,
  seller_id uuid,
  approval_mode text,
  platform_fee_bps integer,
  is_active boolean,
  is_frozen boolean,
  freeze_reason text,
  verified_sales_count integer,
  positive_feedback_count integer,
  report_count integer,
  trust_score integer,
  url_verified_at timestamptz,
  created_at timestamptz
)
language sql
security definer
set search_path = public
as $$
  select
    vl.id,
    vl.slug,
    vl.title,
    vl.description,
    vl.destination_domain,
    vl.price_paise,
    vl.buyer_fee_enabled,
    vl.seller_avighnalink_id,
    vl.seller_id,
    vl.approval_mode,
    vl.platform_fee_bps,
    vl.is_active,
    vl.is_frozen,
    vl.freeze_reason,
    vl.verified_sales_count,
    vl.positive_feedback_count,
    vl.report_count,
    vl.trust_score,
    vl.url_verified_at,
    vl.created_at
  from public.vault_links vl
  where vl.slug = p_slug
    and vl.is_active = true
  limit 1;
$$;

grant execute on function public.get_public_vault_link(text) to anon, authenticated;
