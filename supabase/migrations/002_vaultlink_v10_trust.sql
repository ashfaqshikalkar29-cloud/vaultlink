-- VaultLink v1.0 Trust & Safety Layer Migration (100% idempotent)

-- 1. Extend public.vault_links with freeze state, live URL verification, and trust metrics
alter table public.vault_links
  add column if not exists is_frozen boolean not null default false,
  add column if not exists freeze_reason text null,
  add column if not exists verified_sales_count integer not null default 0,
  add column if not exists positive_feedback_count integer not null default 0,
  add column if not exists report_count integer not null default 0,
  add column if not exists trust_score integer not null default 75,
  add column if not exists url_status_code integer null,
  add column if not exists url_verified_at timestamptz null;

-- 2. Extend public.vault_orders with immutable delivered URL snapshot and buyer feedback
alter table public.vault_orders
  add column if not exists delivered_target_url text null,
  add column if not exists feedback_rating text null,
  add column if not exists feedback_reason text null,
  add column if not exists feedback_submitted_at timestamptz null;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'vault_orders_feedback_rating_check'
  ) then
    alter table public.vault_orders
      add constraint vault_orders_feedback_rating_check
      check (feedback_rating in ('WORKED', 'REPORTED'));
  end if;
end $$;

-- 3. Update public.get_public_vault_link RPC with expanded safe public projection (never leaks target_url)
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

-- 4. Atomic counter increment helper for verified sales (server service_role only)
create or replace function public.increment_vault_link_sales(p_link_id uuid)
returns void
language sql
security definer
set search_path = public
as $$
  update public.vault_links
  set verified_sales_count = verified_sales_count + 1
  where id = p_link_id;
$$;

revoke all on function public.increment_vault_link_sales(uuid) from anon, authenticated;
