-- Only trusted checkout/fulfilment code may record completed transactions.
-- No transaction is created by this migration.
create table public.market_completed_transactions (
 transaction_id uuid primary key,
 listing_id uuid not null references public.market_listings(id) on delete cascade,
 buyer_id uuid not null references public.profiles(id) on delete cascade,
 completed_at timestamptz not null,
 unique(transaction_id,listing_id,buyer_id)
);
create index market_completed_buyer_listing_idx on public.market_completed_transactions(buyer_id,listing_id);
alter table public.market_completed_transactions enable row level security;
revoke all on public.market_completed_transactions from anon, authenticated;
grant select on public.market_completed_transactions to authenticated;
grant select,insert,update,delete on public.market_completed_transactions to service_role;
create policy market_completed_read_own on public.market_completed_transactions for select to authenticated using (
 buyer_id=(select auth.uid()) and exists(select 1 from public.market_preview_members where profile_id=(select auth.uid()))
);

create table public.market_reviews (
 id uuid primary key default gen_random_uuid(),
 transaction_id uuid not null unique,
 listing_id uuid not null references public.market_listings(id) on delete cascade,
 reviewer_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
 rating smallint not null check(rating between 1 and 5),
 review_text text,
 created_at timestamptz not null default now(),
 foreign key(transaction_id,listing_id,reviewer_id) references public.market_completed_transactions(transaction_id,listing_id,buyer_id) on delete cascade
);
create index market_reviews_listing_idx on public.market_reviews(listing_id,created_at desc);
alter table public.market_reviews enable row level security;
revoke all on public.market_reviews from anon,authenticated;
grant select on public.market_reviews to authenticated;
grant insert(transaction_id,listing_id,rating,review_text) on public.market_reviews to authenticated;
grant select,insert,update,delete on public.market_reviews to service_role;
create policy market_reviews_read on public.market_reviews for select to authenticated using (
 exists(select 1 from public.market_preview_members where profile_id=(select auth.uid()))
);
create policy market_reviews_insert on public.market_reviews for insert to authenticated with check (
 reviewer_id=(select auth.uid()) and exists(select 1 from public.market_preview_members where profile_id=(select auth.uid()))
 and exists(select 1 from public.market_completed_transactions c where c.transaction_id=market_reviews.transaction_id and c.listing_id=market_reviews.listing_id and c.buyer_id=(select auth.uid()))
 and exists(select 1 from public.market_listings l where l.id=market_reviews.listing_id and l.owner_id<>(select auth.uid()))
);

create view public.market_listing_ratings with (security_invoker=true) as
select listing_id, round(avg(rating),1) as average_rating,count(*) as review_count from public.market_reviews group by listing_id;
create view public.market_reviewable_transactions with (security_invoker=true) as
select c.transaction_id,c.listing_id,c.completed_at from public.market_completed_transactions c
join public.market_listings l on l.id=c.listing_id
where c.buyer_id=(select auth.uid()) and l.owner_id<>(select auth.uid())
and not exists(select 1 from public.market_reviews r where r.transaction_id=c.transaction_id);
revoke all on public.market_listing_ratings,public.market_reviewable_transactions from public,anon,authenticated;
grant select on public.market_listing_ratings,public.market_reviewable_transactions to authenticated,service_role;
