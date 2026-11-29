-- Reduce portfolio image slots to six; retain all existing ownership checks.
alter policy skill_portfolio_media_insert on storage.objects with check (bucket_id='skill-portfolios' and split_part(name,'/',1)=(select auth.uid())::text
and not public.is_account_suspended((select auth.uid()))
and name=(select auth.uid())::text||'/'||split_part(name,'/',2)||'/'||split_part(name,'/',3)
and split_part(name,'/',3) ~ '^photo-0[1-6][.]jpg$'
and exists (select 1 from public.skills s where s.id::text=split_part(storage.objects.name,'/',2) and s.profile_id=(select auth.uid()) and s.deleted_at is null));
alter policy skill_portfolio_media_update on storage.objects with check (bucket_id='skill-portfolios' and split_part(name,'/',1)=(select auth.uid())::text
and not public.is_account_suspended((select auth.uid()))
and name=(select auth.uid())::text||'/'||split_part(name,'/',2)||'/'||split_part(name,'/',3)
and split_part(name,'/',3) ~ '^photo-0[1-6][.]jpg$'
and exists (select 1 from public.skills s where s.id::text=split_part(storage.objects.name,'/',2) and s.profile_id=(select auth.uid()) and s.deleted_at is null));
