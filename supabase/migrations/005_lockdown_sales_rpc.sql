-- VaultLink Security Audit Batch 2: Lock down increment_vault_link_sales RPC
-- Revokes default PUBLIC EXECUTE privilege in addition to anon/authenticated
-- and grants EXECUTE strictly to service_role. Also pins search_path with pg_temp.

alter function public.increment_vault_link_sales(uuid)
  set search_path = public, pg_temp;

revoke all on function public.increment_vault_link_sales(uuid)
  from public, anon, authenticated;

grant execute on function public.increment_vault_link_sales(uuid)
  to service_role;
