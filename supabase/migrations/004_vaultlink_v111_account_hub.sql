-- VaultLink v1.1.1 Account Hub, 1-Click Many-to-One Telegram Connect & Receipt Claiming (Idempotent)

-- 1. Link verified orders optionally to authenticated buyer accounts
alter table public.vault_orders
  add column if not exists buyer_user_id uuid null references auth.users(id) on delete set null;

create index if not exists idx_vault_orders_buyer_user_id
  on public.vault_orders (buyer_user_id)
  where buyer_user_id is not null;

-- 2. Ensure vault_links.is_active exists for Pause / Resume controls
alter table public.vault_links
  add column if not exists is_active boolean not null default true;

-- 3. Many-to-One Telegram Chat ID support on vault_sellers (drop any accidental uniqueness on telegram_chat_id)
do $$
declare
  v_con text;
  v_idx text;
begin
  for v_con in
    select con.conname
    from pg_constraint con
    join pg_class rel on rel.oid = con.conrelid
    join pg_namespace nsp on nsp.oid = rel.relnamespace
    where nsp.nspname = 'public'
      and rel.relname = 'vault_sellers'
      and con.contype = 'u'
      and array_length(con.conkey, 1) = 1
      and exists (
        select 1
        from pg_attribute att
        where att.attrelid = rel.oid
          and att.attnum = con.conkey[1]
          and att.attname = 'telegram_chat_id'
      )
  loop
    execute format('alter table public.vault_sellers drop constraint %I', v_con);
  end loop;

  for v_idx in
    select idx_cls.relname
    from pg_index ix
    join pg_class tbl on tbl.oid = ix.indrelid
    join pg_class idx_cls on idx_cls.oid = ix.indexrelid
    join pg_namespace nsp on nsp.oid = tbl.relnamespace
    where nsp.nspname = 'public'
      and tbl.relname = 'vault_sellers'
      and ix.indisunique = true
      and ix.indisprimary = false
      and array_length(ix.indkey::int2[], 1) = 1
      and exists (
        select 1
        from pg_attribute att
        where att.attrelid = tbl.oid
          and att.attnum = ix.indkey[0]
          and att.attname = 'telegram_chat_id'
      )
  loop
    execute format('drop index if exists public.%I', v_idx);
  end loop;
end $$;

create index if not exists idx_vault_sellers_telegram_chat_id
  on public.vault_sellers (telegram_chat_id)
  where telegram_chat_id is not null;

-- 4. Server-owned Telegram 1-Click bind sessions (prevents cross-seller bind session hijacking)
create table if not exists public.telegram_bind_sessions (
  session_id text primary key,
  seller_user_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'PENDING'
    check (status in ('PENDING', 'CONNECTED', 'EXPIRED', 'FAILED')),
  telegram_chat_id text null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_telegram_bind_sessions_seller_user_id
  on public.telegram_bind_sessions (seller_user_id);

alter table public.telegram_bind_sessions enable row level security;

revoke all on table public.telegram_bind_sessions from anon, authenticated;

drop policy if exists "deny_direct_telegram_bind_sessions" on public.telegram_bind_sessions;
create policy "deny_direct_telegram_bind_sessions"
  on public.telegram_bind_sessions
  for all
  to anon, authenticated
  using (false)
  with check (false);

-- 5. Update public.get_public_vault_link RPC: return is_active so paused links render a clean Paused state instead of 404.
-- Strictly excludes target_url and telegram_chat_id.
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
  limit 1;
$$;

grant execute on function public.get_public_vault_link(text) to anon, authenticated;
