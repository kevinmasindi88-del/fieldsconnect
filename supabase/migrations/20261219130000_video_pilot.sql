-- Pilot access needs a signed-in participant plus a dedicated server credential.
create table public.video_pilot_access (
 cycle uuid primary key references public.mentorships(id),
 mentor uuid not null,
 mentee uuid not null,
 fingerprint bytea not null,
 check (mentor <> mentee)
);
alter table public.video_pilot_access enable row level security;
revoke all on public.video_pilot_access from public,anon,authenticated;

create function public.video_pilot(p_cycle uuid,p_action text,p_key text,p_issue uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 actor uuid := auth.uid();
 result jsonb;
begin
 if p_action not in ('start','status','issue') or not exists (
   select from public.video_pilot_access a join public.mentorships m on m.id=a.cycle
   where a.cycle=p_cycle and a.mentor=m.mentor_id and a.mentee=m.mentee_id
    and actor in (a.mentor,a.mentee) and a.fingerprint=sha256(convert_to(p_key,'UTF8'))
 ) then return jsonb_build_object('state','denied'); end if;
 result:=public.cycle_video_state(p_cycle,actor,p_action,'disabled');
 if result->>'state'='payment' or result->>'paid'='true' then
   return jsonb_build_object('state','locked');
 end if;
 if p_action='issue' then
   if result->>'state'='active' and (result->>'id')::uuid=p_issue then
     update public.cycle_video_sessions set issued=true where id=p_issue and cycle=p_cycle and payment is null;
     if found then return jsonb_build_object('state','issued'); end if;
   end if;
   return jsonb_build_object('state','denied');
 end if;
 return result;
end $$;
revoke all on function public.video_pilot(uuid,text,text,uuid) from public,anon;
grant execute on function public.video_pilot(uuid,text,text,uuid) to authenticated;
