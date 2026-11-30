-- Preserve existing payment history. Unclassified legacy records are never live by default.
alter table public.mentorship_payment_orders add column provider_mode text check (provider_mode in ('test','live'));
comment on column public.mentorship_payment_orders.provider_mode is 'Payment environment explicitly assigned by trusted checkout preparation. NULL denotes legacy/unclassified; never eligible for live fulfillment.';
alter table public.mentor_payment_accounts add column provider_mode text check (provider_mode in ('test','live'));
comment on column public.mentor_payment_accounts.provider_mode is 'Paystack environment of provider account. NULL denotes legacy/unclassified; never eligible for live checkout.';
