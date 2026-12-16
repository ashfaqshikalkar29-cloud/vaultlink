-- VaultLink v0.1 Initial Schema
-- Strict security posture: target_url is NEVER exposed via public/anon PostgREST queries.

create extension if not exists pgcrypto;

-- 1. Monetized short links created by sellers
create table if not exists public.vault_links (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,
  title text not null,
  description text null,
  target_url text not null check (target_url ~* '^https://'),
  destination_domain text not null,
  price_paise integer not null check (price_paise > 0),
  buyer_fee_enabled boolean not null default false,
  seller_avighnalink_id text not null,
  platform_fee_bps integer not null default 800 check (platform_fee_bps >= 0 and platform_fee_bps <= 5000),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create index if not exists idx_vault_links_created_at
  on public.vault_links (created_at desc);

-- 2. Payment & unlock orders for a vault link
create table if not exists public.vault_orders (
  id uuid primary key default gen_random_uuid(),
  order_code text unique not null,
  link_id uuid not null references public.vault_links(id) on delete cascade,
  amount_paise integer not null check (amount_paise > 0),
  buyer_fee_paise integer not null default 0 check (buyer_fee_paise >= 0),
  total_paid_paise integer not null check (total_paid_paise > 0),
  avighnalink_session_id text null,
  utr text null,
  status text not null default 'PENDING' check (status in ('PENDING', 'PAID', 'FAILED')),
  paid_at timestamptz null,
  created_at timestamptz not null default now()
);

create index if not exists idx_vault_orders_link_id
  on public.vault_orders (link_id);

create index if not exists idx_vault_orders_session_id
  on public.vault_orders (avighnalink_session_id)
  where avighnalink_session_id is not null;

create unique index if not exists idx_vault_orders_paid_utr_unique
  on public.vault_orders (utr)
  where utr is not null and status = 'PAID';

-- 3. Strict Server-Side Security:
-- Lock down direct anon/authenticated table reads so target_url can never be queried directly.
-- All reads/writes occur on the Next.js server via SUPABASE_SERVICE_ROLE_KEY.
alter table public.vault_links enable row level security;
alter table public.vault_orders enable row level security;

revoke all on table public.vault_links from anon, authenticated;
revoke all on table public.vault_orders from anon, authenticated;

drop policy if exists "deny_anon_vault_links" on public.vault_links;
create policy "deny_anon_vault_links"
  on public.vault_links
  for all
  to anon, authenticated
  using (false)
  with check (false);

drop policy if exists "deny_anon_vault_orders" on public.vault_orders;
create policy "deny_anon_vault_orders"
  on public.vault_orders
  for all
  to anon, authenticated
  using (false)
  with check (false);

-- Safe read-only projection function (explicitly omits target_url)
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
  platform_fee_bps integer,
  is_active boolean,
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
    vl.platform_fee_bps,
    vl.is_active,
    vl.created_at
  from public.vault_links vl
  where vl.slug = p_slug
    and vl.is_active = true
  limit 1;
$$;

grant execute on function public.get_public_vault_link(text) to anon, authenticated;
