-- Proposed schema for an isolated, supervised Junior FC Mod pilot.
-- Deploy only after security tests on a non-production database.
create schema junior_mod_private;
revoke all on schema junior_mod_private from public, anon, authenticated;
grant usage on schema junior_mod_private to authenticated;

-- A trusted operator provisions a single reviewed guardian/learner pair privately.
-- Do not infer or establish a guardian relationship from an invitation or a name.
create table junior_mod_private.guardian_links (
  learner_id uuid primary key references public.profiles(id) on delete cascade,
  guardian_id uuid not null references public.profiles(id) on delete cascade,
  reviewed_at timestamptz not null default now(),
  check (learner_id <> guardian_id),
  unique (learner_id, guardian_id)
);
alter table junior_mod_private.guardian_links enable row level security;
revoke all on junior_mod_private.guardian_links from public, anon, authenticated;

create table public.junior_fc_mod_invites (
  learner_id uuid primary key references public.profiles(id) on delete cascade,
  guardian_id uuid not null references public.profiles(id) on delete cascade,
  status text not null check (status in ('pending','accepted','declined','revoked')),
  invited_at timestamptz not null default now(),
  expires_at timestamptz not null,
  responded_at timestamptz,
  foreign key (learner_id, guardian_id) references junior_mod_private.guardian_links(learner_id, guardian_id) on delete cascade
);
alter table public.junior_fc_mod_invites enable row level security;
revoke all on public.junior_fc_mod_invites from public, anon, authenticated;
grant select on public.junior_fc_mod_invites to authenticated;
create policy junior_invites_own on public.junior_fc_mod_invites for select to authenticated
  using ((select auth.uid()) in (learner_id, guardian_id));

create table public.junior_fc_mod_members (
  user_id uuid primary key references public.fc_guardian_declarations(user_id) on delete cascade,
  guardian_id uuid not null,
  granted_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '30 days'),
  revoked_at timestamptz,
  foreign key (user_id, guardian_id) references junior_mod_private.guardian_links(learner_id, guardian_id) on delete cascade,
  check (expires_at > granted_at and expires_at <= granted_at + interval '30 days')
);
alter table public.junior_fc_mod_members enable row level security;
revoke all on public.junior_fc_mod_members from public, anon, authenticated;
grant select (user_id) on public.junior_fc_mod_members to authenticated;
create policy junior_mod_read_own_active_membership on public.junior_fc_mod_members for select to authenticated
  using (user_id = (select auth.uid()) and revoked_at is null and expires_at > now());

create function junior_mod_private.is_guardian(guardian uuid, learner uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select guardian is not null and exists (
    select 1 from junior_mod_private.guardian_links l
    join public.platform_roles r on r.user_id=l.guardian_id and r.role='admin' and r.revoked_at is null
    join public.profiles p on p.id=l.learner_id and p.is_active and p.deleted_at is null
        and p.profile_visibility='private' and p.age_confirmed_at is null
    where l.guardian_id=guardian and l.learner_id=learner
      and not exists (select 1 from public.platform_roles x where x.user_id=learner and x.revoked_at is null and x.role <> 'user')
  );
$$;
revoke all on function junior_mod_private.is_guardian(uuid,uuid) from public, anon, authenticated;

create function junior_mod_private.candidates() returns table(learner_id uuid, display_name text, guardian_record boolean)
language sql stable security definer set search_path = '' as $$
  select l.learner_id, p.display_name, exists(select 1 from public.fc_guardian_declarations g where g.user_id=l.learner_id and g.approval_declared)
  from junior_mod_private.guardian_links l join public.profiles p on p.id=l.learner_id
  where l.guardian_id=auth.uid() and junior_mod_private.is_guardian(auth.uid(),l.learner_id);
$$;

create function junior_mod_private.send_invite(learner uuid, approved boolean, adult_name text, adult_dob date, adult_email text, adult_phone text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  clean_name text := btrim(coalesce(adult_name,''));
  clean_email text := nullif(lower(btrim(coalesce(adult_email,''))),'');
  clean_phone text := nullif(regexp_replace(btrim(coalesce(adult_phone,'')), '[[:space:]().-]', '', 'g'),'');
begin
  if approved is distinct from true or not junior_mod_private.is_guardian(actor,learner) then
    raise exception 'Guardian approval or eligible account required';
  end if;
  perform 1 from junior_mod_private.guardian_links l where l.learner_id=learner and l.guardian_id=actor for update;
  if not found then raise exception 'Guardian link unavailable'; end if;
  if exists(select 1 from public.junior_fc_mod_members m where m.user_id=learner and m.revoked_at is null and m.expires_at>now()) then
    raise exception 'Membership already active';
  end if;
  if exists(select 1 from public.junior_fc_mod_invites i where i.learner_id=learner and i.status='pending' and i.expires_at>now()) then
    raise exception 'An invitation is already pending';
  end if;
  if not exists (select 1 from public.fc_guardian_declarations g where g.user_id=learner and g.approval_declared) then
    if char_length(clean_name) not between 2 and 120 or adult_dob is null
       or adult_dob>(current_date - interval '18 years')::date
       or (clean_email is null and clean_phone is null)
       or (clean_email is not null and (char_length(clean_email) not between 5 and 254 or clean_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'))
       or (clean_phone is not null and clean_phone !~ '^([+][1-9][0-9]{6,14}|0[0-9]{9})$') then
      raise exception 'Complete valid guardian declaration details';
    end if;
    insert into public.fc_guardian_declarations(user_id,guardian_name,guardian_date_of_birth,guardian_email,guardian_phone,approval_declared,policy_version)
      values(learner,clean_name,adult_dob,clean_email,clean_phone,true,'2026-10-24-v1');
  end if;
  insert into public.junior_fc_mod_invites(learner_id,guardian_id,status,invited_at,expires_at,responded_at)
    values(learner,actor,'pending',now(),now()+interval '7 days',null)
    on conflict(learner_id) do update set guardian_id=excluded.guardian_id,status='pending',invited_at=now(),expires_at=excluded.expires_at,responded_at=null;
  insert into public.notifications(recipient_id,notification_type,entity_type,entity_id,title,body)
    values(learner,'junior_mod_invite','junior_mod_invite',learner,'New FieldsConnect invitation','Open your account to review.');
end;
$$;

create function junior_mod_private.respond(accept_invite boolean, acknowledge boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  invitation public.junior_fc_mod_invites%rowtype;
begin
  if actor is null or accept_invite is null then raise exception 'Invalid response'; end if;
  -- Use the same lock order as send/revoke.
  perform 1 from junior_mod_private.guardian_links l where l.learner_id=actor for update;
  if not found then raise exception 'Invitation unavailable'; end if;
  select * into invitation from public.junior_fc_mod_invites i where i.learner_id=actor for update;
  if not found or invitation.status<>'pending' or invitation.expires_at<=now() then raise exception 'Invitation unavailable'; end if;
  if accept_invite then
    if acknowledge is distinct from true or not junior_mod_private.is_guardian(invitation.guardian_id,actor)
       or not exists(select 1 from public.fc_guardian_declarations g where g.user_id=actor and g.approval_declared) then
      raise exception 'Guardian approval and acknowledgement required';
    end if;
    insert into public.junior_fc_mod_members(user_id,guardian_id,granted_at,expires_at,revoked_at)
      values(actor,invitation.guardian_id,now(),now()+interval '30 days',null)
      on conflict(user_id) do update set guardian_id=excluded.guardian_id,granted_at=excluded.granted_at,expires_at=excluded.expires_at,revoked_at=null;
  end if;
  update public.junior_fc_mod_invites set status=case when accept_invite then 'accepted' else 'declined' end,responded_at=now() where learner_id=actor;
  insert into public.notifications(recipient_id,notification_type,entity_type,entity_id,title,body)
    values(invitation.guardian_id,'junior_mod_response','junior_mod_invite',actor,'FieldsConnect invitation response','Open Admin Access to review.');
end;
$$;

create function junior_mod_private.revoke_access(learner uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare actor uuid := auth.uid();
begin
  if actor is null then raise exception 'Not authorized'; end if;
  perform 1 from junior_mod_private.guardian_links l where l.learner_id=learner and actor in(l.guardian_id,l.learner_id) for update;
  if not found then raise exception 'Not authorized'; end if;
  update public.junior_fc_mod_members set revoked_at=now() where user_id=learner and revoked_at is null;
  update public.junior_fc_mod_invites set status='revoked',responded_at=now() where learner_id=learner and status in('accepted','pending');
end;
$$;

-- Public RPC wrappers run with invoker rights; the private routines do the
-- authenticated, scoped operations with a fixed empty search_path.
create function public.junior_mod_candidates() returns table(learner_id uuid,display_name text,guardian_record boolean)
language sql stable security invoker set search_path='' as $$ select * from junior_mod_private.candidates(); $$;
create function public.junior_mod_send_invite(learner uuid,approved boolean,adult_name text,adult_dob date,adult_email text,adult_phone text)
returns void language sql security invoker set search_path='' as $$ select junior_mod_private.send_invite(learner,approved,adult_name,adult_dob,adult_email,adult_phone); $$;
create function public.junior_mod_respond(accept_invite boolean,acknowledge boolean)
returns void language sql security invoker set search_path='' as $$ select junior_mod_private.respond(accept_invite,acknowledge); $$;
create function public.junior_mod_revoke(learner uuid)
returns void language sql security invoker set search_path='' as $$ select junior_mod_private.revoke_access(learner); $$;

revoke all on function junior_mod_private.candidates(), junior_mod_private.send_invite(uuid,boolean,text,date,text,text), junior_mod_private.respond(boolean,boolean), junior_mod_private.revoke_access(uuid) from public,anon,authenticated;
grant execute on function junior_mod_private.candidates(), junior_mod_private.send_invite(uuid,boolean,text,date,text,text), junior_mod_private.respond(boolean,boolean), junior_mod_private.revoke_access(uuid) to authenticated;
revoke all on function public.junior_mod_candidates(), public.junior_mod_send_invite(uuid,boolean,text,date,text,text), public.junior_mod_respond(boolean,boolean), public.junior_mod_revoke(uuid) from public,anon,authenticated;
grant execute on function public.junior_mod_candidates(), public.junior_mod_send_invite(uuid,boolean,text,date,text,text), public.junior_mod_respond(boolean,boolean), public.junior_mod_revoke(uuid) to authenticated;
-- No seeded real accounts; no mutation of adult role/team/analytics/payment tables.
