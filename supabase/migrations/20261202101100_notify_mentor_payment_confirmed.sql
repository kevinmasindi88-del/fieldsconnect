-- Notify the mentor only when a verified live payment activates a cycle.
-- Existing notification routing uses the mentorship entity ID.
begin;

create or replace function private.notify_mentor_payment_confirmed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if old.status is not distinct from new.status
     or new.status <> 'paid'
     or new.provider_mode is distinct from 'live'
     or new.mentorship_id is null
     or new.paid_at is null
     or new.mentor_id is null then
    return new;
  end if;

  insert into public.notifications (
    recipient_id, actor_id, notification_type, entity_type, entity_id, title, body
  )
  select new.mentor_id, new.mentee_id,
    'mentorship_payment_confirmed', 'mentorship', new.mentorship_id,
    'Mentorship payment confirmed',
    'Your mentee has successfully paid for your mentorship. Your mentorship cycle is now active.'
  where not exists (
    select 1 from public.notifications n
    where n.recipient_id = new.mentor_id
      and n.notification_type = 'mentorship_payment_confirmed'
      and n.entity_type = 'mentorship'
      and n.entity_id = new.mentorship_id
  );

  return new;
end;
$function$;

revoke all on function private.notify_mentor_payment_confirmed() from public, anon, authenticated;

drop trigger if exists mentorship_payment_orders_notify_mentor_paid
  on public.mentorship_payment_orders;

create trigger mentorship_payment_orders_notify_mentor_paid
after update of status on public.mentorship_payment_orders
for each row
when (
  old.status is distinct from new.status
  and new.status = 'paid'
  and new.provider_mode = 'live'
  and new.mentorship_id is not null
  and new.paid_at is not null
)
execute function private.notify_mentor_payment_confirmed();

commit;
