begin;

-- This capability is deliberately separate from platform_roles and FC Team.
-- A recorded guardian declaration is mandatory; no member is seeded.
create table public.junior_fc_mod_members (
  user_id uuid primary key references public.profiles(id) on delete cascade
    references public.fc_guardian_declarations(user_id) on delete cascade,
  supervisor_id uuid not null references public.profiles(id) on delete cascade,
  consent_reviewed boolean not null check (consent_reviewed),
  granted_at timestamptz not null default now(),
  revoked_at timestamptz,
  check (user_id <> supervisor_id)
);
create index junior_fc_mod_supervisor_idx on public.junior_fc_mod_members(supervisor_id);
alter table public.junior_fc_mod_members enable row level security;
revoke all on public.junior_fc_mod_members from public, anon, authenticated;
grant select on public.junior_fc_mod_members to authenticated;
grant insert (user_id, supervisor_id, consent_reviewed) on public.junior_fc_mod_members to authenticated;
grant update (revoked_at) on public.junior_fc_mod_members to authenticated;

create policy junior_member_read on public.junior_fc_mod_members
for select to authenticated using (
  (user_id = (select auth.uid()) and revoked_at is null and (select public.current_platform_role()) = 'user'
    and exists (select 1 from public.profiles p where p.id = (select auth.uid())
      and p.is_active and p.deleted_at is null and p.profile_visibility = 'private'))
  or (supervisor_id = (select auth.uid()) and (select public.current_platform_role()) = 'admin')
);
create policy junior_member_enrol on public.junior_fc_mod_members
for insert to authenticated with check (
  (select public.current_platform_role()) = 'admin'
  and supervisor_id = (select auth.uid()) and user_id <> (select auth.uid())
  and consent_reviewed and revoked_at is null
);
create policy junior_member_revoke on public.junior_fc_mod_members
for update to authenticated using (
  supervisor_id = (select auth.uid()) and (select public.current_platform_role()) = 'admin' and revoked_at is null
) with check (
  supervisor_id = (select auth.uid()) and (select public.current_platform_role()) = 'admin' and revoked_at is not null
);

-- Only the managing admin can enrol/revoke. The trigger additionally checks
-- live eligibility and writes the existing audit log in the same transaction.
-- It is not an API endpoint and cannot be executed by client roles.
create function private.audit_junior_fc_mod_membership()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
begin
  if actor is null or public.current_platform_role() is distinct from 'admin'
    or new.supervisor_id is distinct from actor then
    raise exception 'Supervising administrator access required' using errcode = '42501';
  end if;
  if tg_op = 'INSERT' then
    if new.user_id = actor or not new.consent_reviewed
       or not exists (select 1 from public.fc_guardian_declarations g where g.user_id = new.user_id and g.approval_declared)
       or not exists (select 1 from public.profiles p where p.id = new.user_id and p.is_active and p.deleted_at is null and p.profile_visibility = 'private')
       or exists (select 1 from public.platform_roles r where r.user_id = new.user_id and r.revoked_at is null and r.role <> 'user') then
      raise exception 'Junior enrolment requires a private, active standard account and a reviewed guardian declaration' using errcode = '42501';
    end if;
    new.granted_at := now();
    if new.revoked_at is not null then
      raise exception 'New junior membership must be active';
    end if;
    insert into public.admin_audit_logs(actor_id, action, target_type, target_id)
    values (actor, 'junior_fc_mod_enrolled', 'profile', new.user_id);
  else
    if old.revoked_at is not null or new.revoked_at is null
       or new.user_id is distinct from old.user_id or new.supervisor_id is distinct from old.supervisor_id
       or new.granted_at is distinct from old.granted_at or new.consent_reviewed is distinct from old.consent_reviewed then
      raise exception 'Only one-way revocation is permitted' using errcode = '42501';
    end if;
    new.revoked_at := now();
    insert into public.admin_audit_logs(actor_id, action, target_type, target_id)
    values (actor, 'junior_fc_mod_revoked', 'profile', new.user_id);
  end if;
  return new;
end
$$;
revoke all on function private.audit_junior_fc_mod_membership() from public, anon, authenticated;
create trigger junior_fc_mod_audit
before insert or update on public.junior_fc_mod_members
for each row execute function private.audit_junior_fc_mod_membership();

-- Only fictional activity keys are accepted. No links or attachments, no
-- moderation ticket references, no real user data retrieval or write access.
create table public.junior_fc_mod_feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.junior_fc_mod_members(user_id) on delete cascade,
  task_key text not null check (task_key in ('welcome','navigation','friendly_example','ideas')),
  outcome text not null check (outcome in ('works','improve','idea')),
  notes text not null default '' check (char_length(notes) <= 500),
  created_at timestamptz not null default now()
);
create index junior_fc_mod_feedback_user_idx on public.junior_fc_mod_feedback(user_id, created_at desc);
alter table public.junior_fc_mod_feedback enable row level security;
revoke all on public.junior_fc_mod_feedback from public, anon, authenticated;
grant select on public.junior_fc_mod_feedback to authenticated;
grant insert(task_key, outcome, notes) on public.junior_fc_mod_feedback to authenticated;
create policy junior_feedback_read on public.junior_fc_mod_feedback
for select to authenticated using (
  exists (select 1 from public.junior_fc_mod_members m where m.user_id = junior_fc_mod_feedback.user_id)
);
create policy junior_feedback_submit on public.junior_fc_mod_feedback
for insert to authenticated with check (
  user_id = (select auth.uid())
  and (select public.current_platform_role()) = 'user'
  and exists (select 1 from public.junior_fc_mod_members m
    where m.user_id = (select auth.uid()) and m.revoked_at is null)
);
commit;
