begin;
create table public.market_preview_members (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.market_preview_members enable row level security;
revoke all on public.market_preview_members from anon, authenticated;
grant select on public.market_preview_members to authenticated;
create policy market_members_read_self on public.market_preview_members for select to authenticated using (profile_id = (select auth.uid()));
insert into public.market_preview_members(profile_id)
select id from public.profiles where display_name in ('Kevin Masindi', 'Anton Mas') and deleted_at is null;
do $$ begin
  if (select count(*) from public.market_preview_members) <> 2 or
     (select count(distinct p.display_name) from public.market_preview_members m join public.profiles p on p.id=m.profile_id) <> 2
  then raise exception 'Expected exactly the two designated Market preview members'; end if;
end $$;

create table public.market_listings (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  skill_id uuid references public.skills(id) on delete set null,
  kind text not null check (kind in ('service','product')),
  title text not null check (length(btrim(title)) > 0 and length(title) <= 160),
  description text not null default '',
  price_minor bigint check (price_minor >= 0),
  image_path text check (image_path is null or split_part(image_path,'/',1)=owner_id::text),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index market_listings_owner_idx on public.market_listings(owner_id);
create index market_listings_skill_idx on public.market_listings(skill_id);
create index market_listings_created_idx on public.market_listings(created_at desc);
alter table public.market_listings enable row level security;
revoke all on public.market_listings from anon,authenticated;
grant select, insert, update, delete on public.market_listings to authenticated;
create policy market_listings_read on public.market_listings for select to authenticated using (
 exists (select 1 from public.market_preview_members m where m.profile_id=(select auth.uid()))
);
create policy market_listings_insert on public.market_listings for insert to authenticated with check (
 owner_id=(select auth.uid()) and exists (select 1 from public.market_preview_members m where m.profile_id=(select auth.uid()))
 and (skill_id is null or exists(select 1 from public.skills s where s.id=skill_id and s.profile_id=(select auth.uid()) and s.deleted_at is null))
);
create policy market_listings_update on public.market_listings for update to authenticated using (
 owner_id=(select auth.uid()) and exists (select 1 from public.market_preview_members m where m.profile_id=(select auth.uid()))
) with check (
 owner_id=(select auth.uid()) and exists (select 1 from public.market_preview_members m where m.profile_id=(select auth.uid()))
 and (skill_id is null or exists(select 1 from public.skills s where s.id=skill_id and s.profile_id=(select auth.uid()) and s.deleted_at is null))
);
create policy market_listings_delete on public.market_listings for delete to authenticated using (
 owner_id=(select auth.uid()) and exists (select 1 from public.market_preview_members m where m.profile_id=(select auth.uid()))
);

insert into storage.buckets(id,name,public,allowed_mime_types,file_size_limit)
values ('market-listing-images','market-listing-images',false,array['image/jpeg','image/png','image/webp'],10485760);
create policy market_images_read on storage.objects for select to authenticated using (
 bucket_id='market-listing-images' and exists (select 1 from public.market_preview_members m where m.profile_id=(select auth.uid()))
);
create policy market_images_insert on storage.objects for insert to authenticated with check (
 bucket_id='market-listing-images' and (storage.foldername(name))[1]=(select auth.uid())::text
 and exists (select 1 from public.market_preview_members m where m.profile_id=(select auth.uid()))
);
create policy market_images_delete on storage.objects for delete to authenticated using (
 bucket_id='market-listing-images' and (storage.foldername(name))[1]=(select auth.uid())::text
 and exists (select 1 from public.market_preview_members m where m.profile_id=(select auth.uid()))
);
commit;