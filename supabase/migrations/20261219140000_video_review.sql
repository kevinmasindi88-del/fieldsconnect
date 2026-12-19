create function public.video_review_allowed(p_cycle uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select exists (
    select 1 from public.video_pilot_access a
    join public.mentorships m on m.id=a.cycle
    where a.cycle=p_cycle and m.mentor_id=a.mentor and m.mentee_id=a.mentee
      and auth.uid() in (a.mentor,a.mentee) and m.status='active'
      and (m.start_date is null or m.start_date <= (now() at time zone 'Africa/Johannesburg')::date)
      and (m.expected_end_date is null or m.expected_end_date >= (now() at time zone 'Africa/Johannesburg')::date)
  )
$$;
revoke all on function public.video_review_allowed(uuid) from public,anon;
grant execute on function public.video_review_allowed(uuid) to authenticated;
