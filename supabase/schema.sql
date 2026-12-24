-- Drop: database and storage setup.
-- Paste all of this into the Supabase SQL Editor and press Run. It is safe to run again.

create table if not exists public.drops (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind        text not null check (kind in ('note', 'file')),
  body        text check (char_length(body) <= 100000),
  file_path   text,
  thumb_path  text,
  file_name   text check (char_length(file_name) <= 300),
  mime        text,
  size        bigint,
  source      text check (source in ('phone', 'computer')),
  pinned      boolean not null default false,
  created_at  timestamptz not null default now(),
  check ((kind = 'note' and body is not null) or (kind = 'file' and file_path is not null))
);

create index if not exists drops_user_created on public.drops (user_id, created_at desc);

-- Each account can only ever see and change its own rows. Signed-out visitors get nothing.
alter table public.drops enable row level security;
revoke all on public.drops from anon;
grant select, insert, update, delete on public.drops to authenticated;

drop policy if exists "own drops: read" on public.drops;
drop policy if exists "own drops: add" on public.drops;
drop policy if exists "own drops: change" on public.drops;
drop policy if exists "own drops: delete" on public.drops;
create policy "own drops: read" on public.drops for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "own drops: add" on public.drops for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "own drops: change" on public.drops for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "own drops: delete" on public.drops for delete to authenticated
  using ((select auth.uid()) = user_id);

-- Private file storage, 50 MB per file. Files live in a folder named after the account's id.
insert into storage.buckets (id, name, public, file_size_limit)
values ('drops', 'drops', false, 52428800)
on conflict (id) do update set public = false, file_size_limit = 52428800;

drop policy if exists "own drop files: read" on storage.objects;
drop policy if exists "own drop files: add" on storage.objects;
drop policy if exists "own drop files: delete" on storage.objects;
create policy "own drop files: read" on storage.objects for select to authenticated
  using (bucket_id = 'drops' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "own drop files: add" on storage.objects for insert to authenticated
  with check (bucket_id = 'drops' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "own drop files: delete" on storage.objects for delete to authenticated
  using (bucket_id = 'drops' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- Live updates, so new items appear without refreshing.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'drops'
  ) then
    alter publication supabase_realtime add table public.drops;
  end if;
end $$;
