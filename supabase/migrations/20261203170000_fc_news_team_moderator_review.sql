-- Extend editorial review only; retain existing role assignments and self-review restriction.
CREATE OR REPLACE FUNCTION public.review_fc_news(news_id uuid, approve_news boolean, review_comments text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  news_record public.fc_news%rowtype;
  normalized_comments text;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  if not (public.has_platform_role(array['senior_moderator', 'admin']) OR (public.has_platform_role(array['moderator']) AND public.is_fc_team_member(auth.uid()))) then
    raise exception 'Only an administrator, senior moderator or active FC Team moderator may review FC News';
  end if;

  select *
  into news_record
  from public.fc_news
  where id = news_id
  for update;

  if news_record.id is null then
    raise exception 'FC News item not found';
  end if;

  if news_record.status <> 'submitted_for_review' then
    raise exception 'Only submitted FC News may be reviewed';
  end if;

  if news_record.author_id = auth.uid() then
    raise exception 'An FC News author cannot approve or review their own submission';
  end if;

  normalized_comments :=
    nullif(trim(coalesce(review_comments, '')), '');

  if not approve_news and normalized_comments is null then
    raise exception 'Review comments are required when changes are requested';
  end if;

  if normalized_comments is not null
     and char_length(normalized_comments) > 5000 then
    raise exception 'Review comments may not exceed 5000 characters';
  end if;

  if approve_news then
    update public.fc_news
    set
      status = 'approved',
      reviewer_id = auth.uid(),
      reviewer_comments = normalized_comments,
      reviewed_at = now(),
      approved_at = now()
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
    values (
      news_record.author_id,
      auth.uid(),
      'fc_news_approved',
      'fc_news',
      news_id,
      'FC News approved',
      'Your FC News item has been approved and is ready to post.'
    );

    insert into public.admin_audit_logs (
      actor_id,
      action,
      target_type,
      target_id,
      metadata
    )
    values (
      auth.uid(),
      'fc_news_approved',
      'fc_news',
      news_id,
      jsonb_build_object(
        'author_id',
        news_record.author_id
      )
    );
  else
    update public.fc_news
    set
      status = 'changes_requested',
      reviewer_id = auth.uid(),
      reviewer_comments = normalized_comments,
      reviewed_at = now(),
      approved_at = null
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
    values (
      news_record.author_id,
      auth.uid(),
      'fc_news_changes_requested',
      'fc_news',
      news_id,
      'FC News changes requested',
      normalized_comments
    );

    insert into public.admin_audit_logs (
      actor_id,
      action,
      target_type,
      target_id,
      metadata
    )
    values (
      auth.uid(),
      'fc_news_changes_requested',
      'fc_news',
      news_id,
      jsonb_build_object(
        'author_id',
        news_record.author_id,
        'review_comments',
        normalized_comments
      )
    );
  end if;
end;
$function$;
CREATE OR REPLACE FUNCTION public.submit_fc_news_for_review(news_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  news_record public.fc_news%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  if not public.is_fc_team_member(auth.uid()) then
    raise exception 'Only an active FC Team member may submit FC News';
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
    raise exception 'Only the FC News author may submit this item';
  end if;

  if news_record.status not in ('draft', 'changes_requested') then
    raise exception 'This FC News item cannot currently be submitted for review';
  end if;

  update public.fc_news
  set
    status = 'submitted_for_review',
    submitted_at = now(),
    reviewer_id = null,
    reviewer_comments = null,
    reviewed_at = null,
    approved_at = null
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
  select distinct
    role_record.user_id,
    auth.uid(),
    'fc_news_review_requested',
    'fc_news',
    news_id,
    'FC News review requested',
    'An FC News item has been submitted for review.'
  from public.platform_roles role_record
  where (role_record.role in ('senior_moderator', 'admin')
      or (role_record.role = 'moderator' and public.is_fc_team_member(role_record.user_id)))
    and role_record.revoked_at is null
    and role_record.user_id is distinct from auth.uid();

  insert into public.admin_audit_logs (
    actor_id,
    action,
    target_type,
    target_id,
    metadata
  )
  values (
    auth.uid(),
    'fc_news_submitted_for_review',
    'fc_news',
    news_id,
    jsonb_build_object(
      'status',
      'submitted_for_review'
    )
  );
end;
$function$;

alter policy fc_news_internal_read on public.fc_news
  using (author_id = (select auth.uid()) or public.has_platform_role(array['senior_moderator','admin'])
    or (status = 'submitted_for_review' and public.has_platform_role(array['moderator']) and public.is_fc_team_member((select auth.uid()))));

alter policy fc_news_images_read_editorial on storage.objects
  using (bucket_id = 'timeline-images' and exists (
    select 1 from public.fc_news n where n.image_path = objects.name and (
      n.author_id = (select auth.uid()) or public.has_platform_role(array['senior_moderator','admin'])
      or (n.status = 'submitted_for_review' and public.has_platform_role(array['moderator']) and public.is_fc_team_member((select auth.uid())))
    )
  ));

-- Send missing review requests for existing submitted items to eligible FC Team moderators.
insert into public.notifications (recipient_id, actor_id, notification_type, entity_type, entity_id, title, body)
select distinct role_record.user_id, n.author_id, 'fc_news_review_requested', 'fc_news', n.id, 'FC News review requested', 'An FC News item has been submitted for review.'
from public.fc_news n
join public.platform_roles role_record on role_record.role = 'moderator' and role_record.revoked_at is null
where n.status = 'submitted_for_review' and role_record.user_id <> n.author_id
  and public.is_fc_team_member(role_record.user_id)
  and not exists (select 1 from public.notifications existing where existing.recipient_id = role_record.user_id and existing.entity_id = n.id
    and existing.notification_type = 'fc_news_review_requested' and existing.created_at >= n.submitted_at);
