-- Full live mentorship release: remove pilot membership and R100 cap; preserve all other protections.
CREATE OR REPLACE FUNCTION public.can_use_paid_mentorship_pilot(target_peer_id uuid DEFAULT NULL::uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$ select auth.uid() is not null; $function$;

CREATE OR REPLACE FUNCTION private.guard_live_mentorship_offer_pilot()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if new.payment_mode='paid' and new.is_active then
    if new.currency <> 'ZAR' then
      raise exception 'Live mentorship pricing must use ZAR';
    end if;
    if not exists(select 1 from public.mentor_payment_accounts a where a.mentor_id=new.mentor_id
      and a.provider='paystack' and a.provider_mode='live' and a.status='active' and a.can_receive_payments) then
      raise exception 'A verified live payout account is required';
    end if;
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.pause_new_paid_mentorship_activity()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    if not exists(select 1 from public.mentor_payment_accounts a where a.mentor_id=NEW.mentor_id
      and a.provider='paystack' and a.provider_mode='live' and a.status='active' and a.can_receive_payments) then
      raise exception 'The mentor must have a verified live payout account';
    end if;
    if TG_TABLE_NAME = 'mentorship_payment_orders' then
      if NEW.currency <> 'ZAR' then
        raise exception 'Live mentorship payments must use ZAR';
      end if;
      NEW.provider_mode := 'live';
    end if;
  end if;
  return NEW;
end;
$function$;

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
      or target_order.payment_terms_version is distinct from '2026-11-30-live-pilot-v1'
      or target_order.payment_terms_accepted_at is null then
      raise exception 'Live payment authorization or terms acceptance required';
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
