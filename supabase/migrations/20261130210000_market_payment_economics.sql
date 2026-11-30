create table public.market_payment_policies (
  version integer primary key,
  currency text not null check (currency='ZAR'),
  platform_fee_bps integer not null check (platform_fee_bps between 0 and 10000),
  processor_fee_bearer text not null check (processor_fee_bearer in ('platform','seller')),
  is_active boolean not null default false,
  created_at timestamptz not null default now()
);
create unique index market_one_active_payment_policy on public.market_payment_policies (is_active) where is_active;
alter table public.market_payment_policies enable row level security;
revoke all on public.market_payment_policies from anon, authenticated;
grant select on public.market_payment_policies to authenticated, service_role;
create policy market_payment_policy_preview_read on public.market_payment_policies for select to authenticated using (
 exists(select 1 from public.market_preview_members m where m.profile_id=(select auth.uid()))
);
insert into public.market_payment_policies(version,currency,platform_fee_bps,processor_fee_bearer,is_active)
values (1,'ZAR',800,'platform',true);

create function public.calculate_market_payment_split_v1(gross_amount_minor bigint)
returns table(policy_version integer, currency text, amount_minor bigint, platform_fee_minor bigint, seller_amount_minor bigint, processor_fee_bearer text, paystack_transaction_charge bigint, paystack_bearer text)
language sql stable security invoker set search_path=''
as $$
 select p.version,p.currency,gross_amount_minor,
 round(gross_amount_minor::numeric * p.platform_fee_bps / 10000)::bigint,
 gross_amount_minor-round(gross_amount_minor::numeric * p.platform_fee_bps / 10000)::bigint,
 p.processor_fee_bearer,
 round(gross_amount_minor::numeric * p.platform_fee_bps / 10000)::bigint,
 case when p.processor_fee_bearer='platform' then 'account' else 'subaccount' end
 from public.market_payment_policies p
 where p.is_active and gross_amount_minor >= 0;
$$;
revoke all on function public.calculate_market_payment_split_v1(bigint) from public, anon, authenticated;
grant execute on function public.calculate_market_payment_split_v1(bigint) to authenticated, service_role;
