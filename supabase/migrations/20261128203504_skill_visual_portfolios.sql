
create table public.skill_portfolios (
  skill_id uuid primary key references public.skills(id) on delete cascade,
  detailed_description text check (char_length(detailed_description) <= 10000),
  offers_mentorship boolean not null default false,
  offers_service boolean not null default false,
  offers_product boolean not null default false,
  service_pricing text not null default 'quote' check (service_pricing in ('fixed','hourly','quote')),
  service_price numeric(12,2) check (service_price > 0),
  product_pricing text not null default 'quote' check (product_pricing in ('fixed','quote')),
  product_price numeric(12,2) check (product_price > 0),
  updated_at timestamptz not null default now(),
  check ((service_pricing = 'quote' and service_price is null) or (service_pricing <> 'quote' and service_price is not null)),
  check ((product_pricing = 'quote' and product_price is null) or (product_pricing = 'fixed' and product_price is not null))
);
alter table public.skill_portfolios enable row level security;
revoke all on public.skill_portfolios from public, anon, authenticated;
grant select, insert, update on public.skill_portfolios to authenticated;
create policy skill_portfolio_read on public.skill_portfolios for select to authenticated
using (exists(select 1 from public.skills s where s.id = skill_id and (s.profile_id = (select auth.uid()) or not public.has_block_between((select auth.uid()),s.profile_id))));
create policy skill_portfolio_insert on public.skill_portfolios for insert to authenticated
with check (exists(select 1 from public.skills s where s.id = skill_id and s.profile_id = (select auth.uid()) and s.deleted_at is null));
create policy skill_portfolio_update on public.skill_portfolios for update to authenticated
using (exists(select 1 from public.skills s where s.id = skill_id and s.profile_id = (select auth.uid()) and s.deleted_at is null))
with check (exists(select 1 from public.skills s where s.id = skill_id and s.profile_id = (select auth.uid()) and s.deleted_at is null));

create schema if not exists skill_portfolio_private;
revoke all on schema skill_portfolio_private from public, anon, authenticated;
grant usage on schema skill_portfolio_private to authenticated;
create table skill_portfolio_private.daily_views (
  skill_id uuid not null references public.skills(id) on delete cascade,
  viewer_id uuid not null references auth.users(id) on delete cascade,
  viewed_on date not null,
  primary key (skill_id, viewer_id, viewed_on)
);
alter table skill_portfolio_private.daily_views enable row level security;
revoke all on skill_portfolio_private.daily_views from public, anon, authenticated;
create function skill_portfolio_private.record_view(target_skill_id uuid) returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  viewer uuid := auth.uid();
  owner_id uuid;
begin
  if viewer is null then raise exception 'Authentication required'; end if;
  select s.profile_id into owner_id from public.skills s
    join public.profiles p on p.id=s.profile_id
    where s.id=target_skill_id and s.deleted_at is null
      and (s.profile_id=viewer or (s.is_published and p.is_active and p.deleted_at is null
        and not public.has_block_between(viewer,s.profile_id)
        and (p.profile_visibility='public' or (p.profile_visibility in ('private','connections') and public.are_accepted_connections(viewer,p.id)))));
  if owner_id is null then raise exception 'Skill unavailable'; end if;
  if owner_id <> viewer then
    insert into skill_portfolio_private.daily_views(skill_id,viewer_id,viewed_on)
    values(target_skill_id,viewer,(now() at time zone 'Africa/Johannesburg')::date)
    on conflict do nothing;
  end if;
  return (select count(*) from skill_portfolio_private.daily_views v where v.skill_id=target_skill_id);
end;
$$;
revoke all on function skill_portfolio_private.record_view(uuid) from public, anon, authenticated;
grant execute on function skill_portfolio_private.record_view(uuid) to authenticated;
create function public.record_skill_portfolio_view(target_skill_id uuid) returns bigint
language sql security invoker set search_path = '' as $$
  select skill_portfolio_private.record_view(target_skill_id);
$$;
revoke all on function public.record_skill_portfolio_view(uuid) from public, anon, authenticated;
grant execute on function public.record_skill_portfolio_view(uuid) to authenticated;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('skill-portfolios','skill-portfolios',false,20971520,array['image/jpeg','image/png','image/webp','image/gif','video/mp4','video/webm','application/pdf']);
create policy skill_portfolio_media_read on storage.objects for select to authenticated
using (bucket_id='skill-portfolios' and exists (
  select 1 from public.skills s where s.id::text=split_part(name,'/',2) and s.profile_id::text=split_part(name,'/',1)
    and (s.profile_id=(select auth.uid()) or not public.has_block_between((select auth.uid()),s.profile_id))
));
create policy skill_portfolio_media_insert on storage.objects for insert to authenticated
with check (bucket_id='skill-portfolios' and split_part(name,'/',1)=(select auth.uid())::text
and split_part(name,'/',3)<>'' and split_part(name,'/',4)='' and exists (
  select 1 from public.skills s where s.id::text=split_part(name,'/',2) and s.profile_id=(select auth.uid()) and s.deleted_at is null
));
create policy skill_portfolio_media_delete on storage.objects for delete to authenticated
using (bucket_id='skill-portfolios' and split_part(name,'/',1)=(select auth.uid())::text);

