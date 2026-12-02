-- FC News: optional single image; retain the existing editorial approval flow.
begin;

alter table public.fc_news add column if not exists image_path text;
alter table public.fc_news add constraint fc_news_image_path_check
  check (image_path is null or (image_path like author_id::text || '/%' and image_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}[.]jpg$'));
create unique index fc_news_image_path_unique on public.fc_news(image_path) where image_path is not null;

-- Private timeline bucket: existing owner/post policies remain unchanged.
-- Author and authorised reviewers can also read an attached editorial image.
create policy fc_news_images_read_editorial
on storage.objects for select to authenticated
using (bucket_id = 'timeline-images' and exists (
  select 1 from public.fc_news n where n.image_path = objects.name
  and (n.author_id = (select auth.uid()) or public.has_platform_role(array['senior_moderator','admin']))
));

-- Prevent changing/deleting a reviewed or draft attachment behind the editorial workflow.
create policy fc_news_images_keep_attached
on storage.objects as restrictive for delete to authenticated
using (bucket_id <> 'timeline-images' or not exists (
  select 1 from public.fc_news n where n.image_path = objects.name
));
create policy fc_news_images_no_overwrite
on storage.objects as restrictive for update to authenticated
using (bucket_id <> 'timeline-images' or not exists (
  select 1 from public.fc_news n where n.image_path = objects.name
))
with check (bucket_id <> 'timeline-images' or not exists (
  select 1 from public.fc_news n where n.image_path = objects.name
));

-- A draft attachment cannot be reused in an ordinary timeline post.
create policy fc_news_images_no_direct_post_insert
on public.posts as restrictive for insert to authenticated
with check (image_path is null or not exists (
  select 1 from public.fc_news n where n.image_path = posts.image_path
));
create policy fc_news_images_no_direct_post_update
on public.posts as restrictive for update to authenticated
with check (image_path is null or not exists (
  select 1 from public.fc_news n where n.image_path = posts.image_path
));

create or replace function private.validate_fc_news_image(news_image_path text)
returns void language plpgsql set search_path = '' as $function$
begin
  if news_image_path is null then return; end if;
  if auth.uid() is null
    or news_image_path !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}[.]jpg$'
    or split_part(news_image_path,'/',1) <> auth.uid()::text
    or not exists (select 1 from storage.objects o where o.bucket_id = 'timeline-images' and o.name = news_image_path)
    or exists (select 1 from public.posts p where p.image_path = news_image_path) then
      raise exception 'Invalid FC News image attachment';
  end if;
end;
$function$;
revoke all on function private.validate_fc_news_image(text) from public, anon, authenticated;

create or replace function public.create_fc_news_with_image(news_title text, news_body text, news_image_path text)
returns uuid language plpgsql security definer set search_path = '' as $function$
declare created_id uuid;
begin
  perform private.validate_fc_news_image(news_image_path);
  created_id := public.create_fc_news(news_title,news_body);
  update public.fc_news set image_path = news_image_path where id = created_id;
  return created_id;
end;
$function$;
revoke all on function public.create_fc_news_with_image(text,text,text) from public, anon, authenticated;
grant execute on function public.create_fc_news_with_image(text,text,text) to authenticated;

create or replace function public.update_fc_news_with_image(news_id uuid, news_title text, news_body text, news_image_path text)
returns void language plpgsql security definer set search_path = '' as $function$
begin
  perform private.validate_fc_news_image(news_image_path);
  perform public.update_fc_news(news_id,news_title,news_body);
  update public.fc_news set image_path = news_image_path where id = news_id;
end;
$function$;
revoke all on function public.update_fc_news_with_image(uuid,text,text,text) from public, anon, authenticated;
grant execute on function public.update_fc_news_with_image(uuid,text,text,text) to authenticated;

CREATE OR REPLACE FUNCTION public.publish_fc_news(news_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  news_record public.fc_news%rowtype;
  timeline_post_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  if not public.is_fc_team_member(auth.uid()) then
    raise exception 'Only an active FC Team member may publish FC News';
  end if;

  select *
  into news_record
  from public.fc_news
  where id = news_id
  for update;

  if news_record.id is null then
    raise exception 'FC News item not found';
  end if;

  if news_record.author_id <> auth.uid() then
    raise exception 'Only the original FC News author may publish this item';
  end if;

  if news_record.status <> 'approved' then
    raise exception 'Only approved FC News may be posted';
  end if;

  if news_record.published_post_id is not null then
    raise exception 'This FC News item has already been published';
  end if;

  insert into public.posts (
    author_id,
    body,
    visibility,
    image_path
  )
  values (
    news_record.author_id,
    news_record.body,
    'public',
    news_record.image_path
  )
  returning id into timeline_post_id;

  insert into public.fc_news_publications (
    post_id,
    fc_news_id,
    title,
    published_at
  )
  values (
    timeline_post_id,
    news_record.id,
    news_record.title,
    now()
  );

  update public.fc_news
  set
    status = 'published',
    published_post_id = timeline_post_id,
    published_at = now()
  where id = news_id;

  insert into public.notifications (
    recipient_id,
    actor_id,
    notification_type,
    entity_type,
    entity_id,
    title,
    body
  )
  select
    profile.id,
    null,
    'fc_news_published',
    'post',
    timeline_post_id,
    'FC News',
    'New FC News post'
  from public.profiles profile
  where profile.deleted_at is null;

  insert into public.admin_audit_logs (
    actor_id,
    action,
    target_type,
    target_id,
    metadata
  )
  values (
    auth.uid(),
    'fc_news_published',
    'fc_news',
    news_id,
    jsonb_build_object(
      'post_id',
      timeline_post_id
    )
  );

  return timeline_post_id;
end;
$function$;

commit;
