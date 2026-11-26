-- Supabase SQL Editorで実行してください。
create table if not exists public.cards (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  storage_path text not null unique,
  created_at timestamptz not null default now()
);
alter table public.cards enable row level security;

-- 一般利用者と管理者は一覧を読めます。書き込みはEdge Function（service role）のみ。
drop policy if exists "Public can read cards" on public.cards;
create policy "Public can read cards" on public.cards for select to anon, authenticated using (true);

insert into storage.buckets (id, name, public)
values ('deck-images', 'deck-images', true)
on conflict (id) do update set public = true;

drop policy if exists "Public can view deck images" on storage.objects;
create policy "Public can view deck images" on storage.objects
for select to anon, authenticated using (bucket_id = 'deck-images');

-- anon/authenticated向けのINSERT/UPDATE/DELETEポリシーは作成しません。