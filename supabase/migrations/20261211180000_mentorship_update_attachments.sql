-- Private mentorship status-update attachments, maximum 5 MiB.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('mentorship-attachments','mentorship-attachments',false,5242880,
array['application/pdf','image/jpeg','image/png','image/webp','text/plain','application/msword',
'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
'application/vnd.ms-excel','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
'application/vnd.ms-powerpoint','application/vnd.openxmlformats-officedocument.presentationml.presentation'])
on conflict (id) do update set public=false,file_size_limit=5242880,allowed_mime_types=excluded.allowed_mime_types;

alter table public.mentorship_updates
 add column if not exists attachment_path text,
 add column if not exists attachment_name text;

create or replace function public.validate_mentorship_attachment()
returns trigger language plpgsql set search_path = public as $$
begin
 if new.attachment_path is distinct from old.attachment_path then
   if old.attachment_path is not null then raise exception 'Attachment cannot be replaced'; end if;
   if new.attachment_path is not null and (
     split_part(new.attachment_path,'/',1) <> new.mentorship_id::text or
     split_part(new.attachment_path,'/',2) <> new.id::text or
     split_part(new.attachment_path,'/',3) = '' or
     new.attachment_name is null or length(new.attachment_name)>255
   ) then raise exception 'Invalid mentorship attachment'; end if;
 end if;
 return new;
end $$;
drop trigger if exists mentorship_attachment_validate on public.mentorship_updates;
create trigger mentorship_attachment_validate before update on public.mentorship_updates
for each row execute function public.validate_mentorship_attachment();

drop policy if exists "mentorship_attachment_upload" on storage.objects;
create policy "mentorship_attachment_upload" on storage.objects for insert to authenticated
with check (
 bucket_id='mentorship-attachments'
 and exists (
   select 1 from public.mentorship_updates u
   where u.id::text=split_part(name,'/',2)
   and u.mentorship_id::text=split_part(name,'/',1)
   and u.author_id=auth.uid()
   and u.attachment_path is null
   and public.is_mentorship_participant(u.mentorship_id)
 )
);
drop policy if exists "mentorship_attachment_download" on storage.objects;
create policy "mentorship_attachment_download" on storage.objects for select to authenticated
using (
 bucket_id='mentorship-attachments'
 and exists (
   select 1 from public.mentorship_updates u
   where u.id::text=split_part(name,'/',2)
   and u.mentorship_id::text=split_part(name,'/',1)
   and u.attachment_path=name
   and public.is_mentorship_participant(u.mentorship_id)
 )
);
drop policy if exists "mentorship_attachment_cleanup" on storage.objects;
create policy "mentorship_attachment_cleanup" on storage.objects for delete to authenticated
using (
 bucket_id='mentorship-attachments'
 and exists (
   select 1 from public.mentorship_updates u
   where u.id::text=split_part(name,'/',2)
   and u.mentorship_id::text=split_part(name,'/',1)
   and u.author_id=auth.uid()
   and public.is_mentorship_participant(u.mentorship_id)
 )
);
