-- Private ledger. All writes come through the authenticated server route.
create table public.cycle_video_orders (
  reference text primary key,
  cycle uuid not null references public.mentorships(id),
  payer uuid not null,
  cents integer not null check (cents > 0),
  mode text not null check (mode in ('test','live')),
  created_at timestamptz not null default now(),
  paid_at timestamptz
);
create table public.cycle_video_sessions (
  id uuid primary key default gen_random_uuid(),
  cycle uuid not null references public.mentorships(id),
  issued boolean not null default false,
  started timestamptz not null,
  expires timestamptz not null,
  payment text unique references public.cycle_video_orders(reference),
  check (expires = started + interval '30 minutes')
);
create index on public.cycle_video_sessions(cycle, started desc);
create index on public.cycle_video_sessions(started);
create index on public.cycle_video_orders(cycle, created_at desc);
alter table public.cycle_video_sessions enable row level security;
alter table public.cycle_video_orders enable row level security;
revoke all on public.cycle_video_sessions,public.cycle_video_orders from public,anon,authenticated;
grant select,insert,update on public.cycle_video_orders,public.cycle_video_sessions to service_role;

create function public.cycle_video_state(p_cycle uuid,p_actor uuid,p_action text,p_mode text)
returns jsonb language plpgsql set search_path = public, pg_temp as $$
declare
  t timestamptz;
  boundary timestamptz;
  room cycle_video_sessions%rowtype;
  credit text;
  available boolean;
begin
  -- Serialise the global last slot and simultaneous joins. No network I/O under lock.
  perform pg_advisory_xact_lock(920261219);
  t := clock_timestamp();
  boundary := date_trunc('month',t at time zone 'UTC') at time zone 'UTC';
  if not exists (select 1 from mentorships where id=p_cycle and status='active'
    and p_actor in (mentor_id,mentee_id)
    and (start_date is null or start_date <= (t at time zone 'Africa/Johannesburg')::date)
    and (expected_end_date is null or expected_end_date >= (t at time zone 'Africa/Johannesburg')::date)
    for share) then return jsonb_build_object('state','denied'); end if;
  -- No token can leave the server before issued=true. Reclaim failed setup
  -- attempts, including paid credits, without ever reclaiming a usable room.
  delete from cycle_video_sessions where not issued and started<t-interval '90 seconds';
  select * into room from cycle_video_sessions where cycle=p_cycle and expires>t;
  if room.id is null then
    -- Count straddling sessions in both months, never reset on reconnect.
    available := (select count(*) from cycle_video_sessions where payment is null and expires>boundary) < 150
      and not exists (select from cycle_video_sessions where cycle=p_cycle and payment is null
        and started>t-interval '168 hours');
    if not available then
      select o.reference into credit from cycle_video_orders o where o.cycle=p_cycle
        and o.mode=p_mode and o.paid_at is not null
        and not exists(select from cycle_video_sessions s where s.payment=o.reference)
        order by o.paid_at limit 1;
    end if;
    if not ((available and p_action='start') or
            (not available and credit is not null and p_action='redeem')) then
        return jsonb_build_object('state',case when available then 'free'
          when credit is not null then 'credit' else 'payment' end);
    end if;
    insert into cycle_video_sessions(cycle,started,expires,payment)
      values(p_cycle,t,t+interval '30 minutes',credit) returning * into room;
  end if;
  return jsonb_build_object('state','active','id',room.id,'expires',floor(extract(epoch from room.expires)),
    'paid',room.payment is not null);
end $$;
revoke all on function public.cycle_video_state(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.cycle_video_state(uuid,uuid,text,text) to service_role;

create function public.cycle_video_usage() returns jsonb language sql stable security definer
set search_path = public, pg_temp as $$
  select case when public.has_dad_access() then
    (select jsonb_build_object('reserved',60*count(*) filter(where payment is null),
      'paid',count(*) filter(where payment is not null),'active',count(*) filter(where expires>now()))
     from cycle_video_sessions where expires > date_trunc('month',now() at time zone 'UTC') at time zone 'UTC')
  end
$$;
revoke all on function public.cycle_video_usage() from public,anon;
grant execute on function public.cycle_video_usage() to authenticated;

-- A shared checkout lock excludes a second payer while a checkout is in flight.
alter table public.cycle_video_orders add column checkout text, add column pending boolean not null default true;
create unique index cycle_video_checkout on public.cycle_video_orders(cycle,mode) where pending;
