-- Run against the database after the Market policy migration.
-- No rows are written and no payment is initiated.
do $$
declare s record;
begin
 for s in select * from public.calculate_market_payment_split_v1(10000) loop
  if s.platform_fee_minor <> 800 or s.seller_amount_minor <> 9200 or s.paystack_transaction_charge <> 800 or s.paystack_bearer <> 'account' then raise exception '100 ZAR split incorrect'; end if;
 end loop;
 if not exists(select 1 from public.calculate_market_payment_split_v1(50000) where platform_fee_minor=4000 and seller_amount_minor=46000) then raise exception '500 ZAR split incorrect'; end if;
 if not exists(select 1 from public.calculate_market_payment_split_v1(12345) where platform_fee_minor=988 and seller_amount_minor=11357 and platform_fee_minor+seller_amount_minor=amount_minor) then raise exception 'Rounding incorrect'; end if;
 if exists(select 1 from public.calculate_market_payment_split_v1(-1)) then raise exception 'Negative amount accepted'; end if;
 if not exists(select 1 from public.mentorship_payment_policies where is_active and platform_fee_bps=1500 and processor_fee_bearer='platform') then raise exception 'Mentorship policy changed'; end if;
end $$;
