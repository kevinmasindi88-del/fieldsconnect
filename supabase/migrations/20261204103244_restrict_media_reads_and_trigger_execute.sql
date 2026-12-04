-- Align private media reads with existing profile and listing permissions.
alter policy profile_avatar_storage_select_authenticated on storage.objects to authenticated using (
  bucket_id = 'profile-avatars' and (
    (storage.foldername(name))[1] = (select auth.uid())::text
    or exists (select 1 from public.profiles p where p.avatar_url = objects.name and p.id::text = (storage.foldername(objects.name))[1] and p.is_active and p.deleted_at is null and not public.has_block_between((select auth.uid()),p.id))
  )
);
alter policy market_images_read on storage.objects to authenticated using (
  bucket_id = 'market-listing-images'
  and exists (select 1 from public.market_preview_members m where m.profile_id = (select auth.uid()))
  and ((storage.foldername(name))[1] = (select auth.uid())::text
    or exists (select 1 from public.market_listings l where l.image_path=objects.name and l.owner_id::text = (storage.foldername(objects.name))[1]))
);
revoke execute on function public.notify_comment_mentioned(), public.validate_comment_mention() from public, anon, authenticated;
