-- Proposed schema, intentionally not applied or registered as a migration.
-- This separate membership does not grant any platform_roles or FC Team privileges.
-- Existing guardian approval is required and removal cascades to pilot access.
create table public.junior_fc_mod_members (
  user_id uuid primary key references public.fc_guardian_declarations(user_id) on delete cascade,
  granted_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '30 days'),
  revoked_at timestamptz,
  constraint junior_fc_mod_expiry check (expires_at > granted_at and expires_at <= granted_at + interval '30 days')
);
alter table public.junior_fc_mod_members enable row level security;
revoke all on table public.junior_fc_mod_members from public, anon, authenticated;
grant select (user_id) on table public.junior_fc_mod_members to authenticated;
create policy junior_mod_read_own_active_membership on public.junior_fc_mod_members
  for select to authenticated
  using (
    user_id = (select auth.uid())
    and revoked_at is null
    and expires_at > now()
  );
-- No automatic assignments. An authorized operator must confirm the guardian declaration,
-- obtain pilot-specific approval and verify child account safeguards before inserting a grant.
