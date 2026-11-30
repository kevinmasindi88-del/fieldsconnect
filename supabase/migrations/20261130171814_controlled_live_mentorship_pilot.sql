-- Controlled live pilot. No participants are enrolled by this migration.
-- Keep existing functions, relationships, policies and historical records.
create table private.paid_mentorship_live_pilot_users (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  added_at timestamptz not null default now()
);
alter table private.paid_mentorship_live_pilot_users enable row level security;
revoke all on private.paid_mentorship_live_pilot_users from public, anon, authenticated, service_role;

create function private.is_paid_mentorship_pilot_member(target_user_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$ select exists(select 1 from private.paid_mentorship_live_pilot_users where profile_id=target_user_id); $$;
revoke all on function private.is_paid_mentorship_pilot_member(uuid) from public, anon, authenticated, service_role;

create function public.can_use_paid_mentorship_pilot(target_peer_id uuid default null)
returns boolean language sql stable security definer set search_path = ''
as $$ select auth.uid() is not null
  and private.is_paid_mentorship_pilot_member(auth.uid())
  and (target_peer_id is null or private.is_paid_mentorship_pilot_member(target_peer_id)); $$;
revoke all on function public.can_use_paid_mentorship_pilot(uuid) from public, anon, authenticated;
grant execute on function public.can_use_paid_mentorship_pilot(uuid) to authenticated;

-- Archive only the previous provider pointer if an existing test mentor
-- deliberately registers new live banking details. Never store full bank details.
create table private.mentor_payment_account_history (
  id uuid primary key default gen_random_uuid(),
  mentor_id uuid not null,
  archived_at timestamptz not null default now(),
  account_snapshot jsonb not null
);
alter table private.mentor_payment_account_history enable row level security;
revoke all on private.mentor_payment_account_history from public, anon, authenticated, service_role;
create function private.archive_legacy_mentor_payment_account()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if old.provider_mode is distinct from 'live' and new.provider_mode = 'live' then
    insert into private.mentor_payment_account_history(mentor_id,account_snapshot)
    values(old.mentor_id,to_jsonb(old));
  elsif old.provider_mode = 'live' and new.provider_mode is distinct from 'live' then
    raise exception 'Live payout account cannot revert to a test account';
  end if;
  return new;
end;
$$;
revoke all on function private.archive_legacy_mentor_payment_account() from public, anon, authenticated, service_role;
create trigger a_archive_legacy_mentor_payment_account before update on public.mentor_payment_accounts
for each row execute function private.archive_legacy_mentor_payment_account();

alter table public.mentorship_payment_orders
  add column payment_terms_version text,
  add column payment_terms_accepted_at timestamptz,
  add constraint live_payment_terms_pair_check check (
    (payment_terms_version is null and payment_terms_accepted_at is null)
    or (payment_terms_version is not null and payment_terms_accepted_at is not null)
  );
create function private.guard_mentorship_live_order_context()
returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  if new.provider_mode is distinct from old.provider_mode then
    raise exception 'Payment environment is immutable';
  end if;
  if old.payment_terms_accepted_at is not null and (
    new.payment_terms_accepted_at is distinct from old.payment_terms_accepted_at or
    new.payment_terms_version is distinct from old.payment_terms_version
  ) then
    raise exception 'Payment terms acceptance is immutable';
  end if;
  if new.provider_mode = 'live' and new.provider_reference is not null and
    new.provider_reference !~ '^FCM-LIVE-[0-9a-f]{32}$' then
    raise exception 'Live payment reference required';
  end if;
  return new;
end;
$$;
revoke all on function private.guard_mentorship_live_order_context() from public, anon, authenticated, service_role;
create trigger a_guard_mentorship_live_order_context before update on public.mentorship_payment_orders
for each row execute function private.guard_mentorship_live_order_context();

-- Retain the existing freeze triggers and relax them only for the enrolled pilot pair.
create or replace function public.pause_new_paid_mentorship_activity()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare paid_transition boolean := false;
begin
  if TG_TABLE_NAME = 'mentorship_payment_orders' then
    paid_transition := true;
  elsif TG_OP = 'INSERT' then
    paid_transition := NEW.requested_payment_mode = 'paid';
  elsif TG_OP = 'UPDATE' then
    paid_transition := (
      NEW.status = 'awaiting_payment' and NEW.status is distinct from OLD.status and
      (case when OLD.status = 'change_proposed' then coalesce(NEW.proposed_payment_mode,NEW.requested_payment_mode)
       else NEW.requested_payment_mode end) = 'paid'
    ) or (
      NEW.status = 'change_proposed' and NEW.proposed_payment_mode = 'paid'
      and (NEW.status is distinct from OLD.status or NEW.proposed_offer_id is distinct from OLD.proposed_offer_id
        or NEW.proposed_price_amount_minor is distinct from OLD.proposed_price_amount_minor)
    );
  end if;
  if paid_transition then
    if not private.is_paid_mentorship_pilot_member(NEW.mentor_id)
      or not private.is_paid_mentorship_pilot_member(NEW.mentee_id) then
      raise exception 'Paid mentorship is available only to the controlled live pilot';
    end if;
    if not exists(select 1 from public.mentor_payment_accounts a where a.mentor_id=NEW.mentor_id
      and a.provider='paystack' and a.provider_mode='live' and a.status='active' and a.can_receive_payments) then
      raise exception 'The mentor must have a verified live payout account';
    end if;
    if TG_TABLE_NAME = 'mentorship_payment_orders' then
      if NEW.gross_amount_minor > 10000 or NEW.currency <> 'ZAR' then
        raise exception 'Live pilot payments are limited to R100 per order';
      end if;
      NEW.provider_mode := 'live';
    end if;
  end if;
  return NEW;
end;
$$;
revoke all on function public.pause_new_paid_mentorship_activity() from public, anon, authenticated, service_role;

create function private.guard_live_mentorship_offer_pilot()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if new.payment_mode='paid' and new.is_active then
    if not private.is_paid_mentorship_pilot_member(new.mentor_id) then
      raise exception 'Paid offers are restricted to the live pilot';
    end if;
    if new.price_amount_minor > 10000 or new.currency <> 'ZAR' then
      raise exception 'Live pilot pricing is limited to R100';
    end if;
    if not exists(select 1 from public.mentor_payment_accounts a where a.mentor_id=new.mentor_id
      and a.provider='paystack' and a.provider_mode='live' and a.status='active' and a.can_receive_payments) then
      raise exception 'A verified live payout account is required';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function private.guard_live_mentorship_offer_pilot() from public, anon, authenticated, service_role;
create trigger a_guard_live_mentorship_offer_pilot before insert or update on public.mentorship_payment_offers
for each row execute function private.guard_live_mentorship_offer_pilot();

CREATE OR REPLACE FUNCTION public.prepare_mentorship_payment_initialization_v1(target_order_id uuid, target_payer_id uuid, target_provider_reference text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  target_order public.mentorship_payment_orders%rowtype;
  target_request public.mentorship_requests%rowtype;
  target_account public.mentor_payment_accounts%rowtype;
  cached_initialization
    public.mentorship_payment_initializations%rowtype;
  effective_reference text;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Service role required';
  end if;

  if target_payer_id is null then
    raise exception 'Payer is required';
  end if;

  if target_provider_reference is null
    or char_length(trim(target_provider_reference)) = 0
    or target_provider_reference !~ '^[A-Za-z0-9.=-]+$' then
    raise exception 'Invalid Paystack transaction reference';
  end if;

  select *
  into target_order
  from public.mentorship_payment_orders
  where id = target_order_id
  for update;

  if not found then
    raise exception 'Mentorship payment order not found';
  end if;

  if target_order.mentee_id <> target_payer_id then
    raise exception 'Only the mentee may initialize this payment';
  end if;

  if target_order.provider_mode = 'live' then
    if target_provider_reference !~ '^FCM-LIVE-[0-9a-f]{32}$'
      or not private.is_paid_mentorship_pilot_member(target_order.mentor_id)
      or not private.is_paid_mentorship_pilot_member(target_order.mentee_id)
      or target_order.payment_terms_version is distinct from '2026-11-30-live-pilot-v1'
      or target_order.payment_terms_accepted_at is null then
      raise exception 'Live pilot payment authorization or terms acceptance required';
    end if;
  elsif target_provider_reference ~ '^FCM-LIVE-' then
    raise exception 'Legacy or test order cannot initialize live payment';
  end if;

  if target_order.status = 'paid' then
    return jsonb_build_object(
      'state', 'paid',
      'order_id', target_order.id,
      'mentorship_id', target_order.mentorship_id
    );
  end if;

  if target_order.status <> 'awaiting_payment' then
    return jsonb_build_object(
      'state', target_order.status,
      'order_id', target_order.id
    );
  end if;

  select *
  into target_request
  from public.mentorship_requests
  where id = target_order.request_id
  for update;

  if not found then
    raise exception 'Mentorship request not found';
  end if;

  if target_request.status <> 'awaiting_payment' then
    raise exception
      'Mentorship request is not awaiting payment';
  end if;

  if now() >= target_order.payment_expires_at then
    update public.mentorship_payment_orders
    set status = 'expired'
    where id = target_order.id;

    update public.mentorship_requests
    set status = 'expired'
    where id = target_request.id
      and status = 'awaiting_payment';

    insert into public.mentorship_audit_events (
      request_id,
      actor_id,
      event_type,
      previous_status,
      new_status,
      notes,
      metadata
    )
    values (
      target_request.id,
      target_payer_id,
      'payment_window_expired',
      'awaiting_payment',
      'expired',
      'The mentorship payment window expired before checkout was initialized.',
      jsonb_build_object(
        'payment_order_id', target_order.id,
        'payment_due_at', target_order.payment_expires_at
      )
    );

    return jsonb_build_object(
      'state', 'expired',
      'order_id', target_order.id
    );
  end if;

  select *
  into target_account
  from public.mentor_payment_accounts
  where mentor_id = target_order.mentor_id
    and provider = 'paystack'
    and status = 'active'
    and can_receive_payments = true
    and (
      (target_order.provider_mode = 'live' and provider_mode = 'live')
      or (target_order.provider_mode is distinct from 'live' and provider_mode is distinct from 'live')
    );

  if not found then
    raise exception
      'The mentor is not ready to receive Paystack payments';
  end if;

  effective_reference :=
    coalesce(
      target_order.provider_reference,
      trim(target_provider_reference)
    );

  if target_order.provider_mode = 'live' and effective_reference !~ '^FCM-LIVE-[0-9a-f]{32}$' then
    raise exception 'Live payment reference mismatch';
  end if;

  if target_order.provider_reference is null then
    update public.mentorship_payment_orders
    set provider_reference = effective_reference
    where id = target_order.id;

    target_order.provider_reference := effective_reference;
  end if;

  insert into public.mentorship_payment_initializations (
    order_id,
    provider_reference
  )
  values (
    target_order.id,
    effective_reference
  )
  on conflict (order_id) do nothing;

  select *
  into cached_initialization
  from public.mentorship_payment_initializations
  where order_id = target_order.id;

  if cached_initialization.provider_reference <> effective_reference then
    raise exception
      'Payment initialization reference mismatch';
  end if;

  return jsonb_build_object(
    'state', 'ready',
    'order_id', target_order.id,
    'reference', effective_reference,
    'amount_minor', target_order.gross_amount_minor,
    'currency', target_order.currency,
    'platform_fee_amount_minor',
      target_order.platform_fee_amount_minor,
    'subaccount_code', target_account.provider_account_code,
    'payment_expires_at', target_order.payment_expires_at,
    'authorization_url',
      cached_initialization.authorization_url,
    'access_code', cached_initialization.access_code,
    'initialized_at', cached_initialization.initialized_at
  );
end;
$function$;
revoke all on function public.prepare_mentorship_payment_initialization_v1(uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.prepare_mentorship_payment_initialization_v1(uuid,uuid,text) to service_role;
