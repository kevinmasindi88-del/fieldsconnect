-- Limit the dedicated portfolio bucket; other buckets are unchanged.
update storage.buckets set file_size_limit=1000000, allowed_mime_types=array['image/jpeg','image/png','image/webp'] where id='skill-portfolios';
-- Ten fixed object names per skill. Storage's unique bucket/name constraint enforces
-- the count even when multiple uploads happen concurrently.
alter policy skill_portfolio_media_insert on storage.objects with check (
 bucket_id='skill-portfolios' and split_part(name,'/',1)=(select auth.uid())::text
 and not public.is_account_suspended((select auth.uid()))
 and name=(select auth.uid())::text||'/'||split_part(name,'/',2)||'/'||split_part(name,'/',3)
 and split_part(name,'/',3) ~ '^photo-(0[1-9]|10)[.]jpg$'
 and exists (select 1 from public.skills s where s.id::text=split_part(storage.objects.name,'/',2) and s.profile_id=(select auth.uid()) and s.deleted_at is null)
);
create policy skill_portfolio_media_update on storage.objects for update to authenticated
using (
 bucket_id='skill-portfolios' and split_part(name,'/',1)=(select auth.uid())::text
 and not public.is_account_suspended((select auth.uid()))
 and exists (select 1 from public.skills s where s.id::text=split_part(storage.objects.name,'/',2) and s.profile_id=(select auth.uid()) and s.deleted_at is null)
)
with check (
 bucket_id='skill-portfolios' and split_part(name,'/',1)=(select auth.uid())::text
 and not public.is_account_suspended((select auth.uid()))
 and name=(select auth.uid())::text||'/'||split_part(name,'/',2)||'/'||split_part(name,'/',3)
 and split_part(name,'/',3) ~ '^photo-(0[1-9]|10)[.]jpg$'
 and exists (select 1 from public.skills s where s.id::text=split_part(storage.objects.name,'/',2) and s.profile_id=(select auth.uid()) and s.deleted_at is null)
);
