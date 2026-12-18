-- ============================================================================
-- ABBA Smart Meeting — skema Supabase (jalankan di SQL Editor, aman diulang)
-- Model akses:
--   * Pemilik (MASTER/OPERATOR) mengirim header `x-abba-namespace` berisi hash
--     token SHA-256 (64 hex). RLS mencocokkan header ini dengan kolom namespace.
--   * Mode Viewer memakai RPC `get_meeting_by_viewer_code`, yang hanya
--     mengembalikan SATU rapat berdasarkan kode 6–8 karakter dan tidak pernah
--     memberi hak tulis.
-- ============================================================================

create extension if not exists pgcrypto;

create table if not exists public.meetings (
  id               uuid primary key,
  namespace        text not null,
  title            text not null,
  description      text,
  meeting_date     timestamptz not null default now(),
  status           text not null default 'draft',
  transcript       text,
  executive_summary text,
  key_points       jsonb not null default '[]'::jsonb,
  action_items     jsonb not null default '[]'::jsonb,
  speakers         jsonb not null default '[]'::jsonb,
  viewer_code      text not null,
  audio_file_name  text,
  audio_mime_type  text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint meetings_viewer_code_format check (viewer_code ~ '^[A-Z0-9]{6,8}$')
);

-- Migrasi untuk instalasi lama yang belum punya kolom viewer_code.
alter table public.meetings add column if not exists viewer_code text;
update public.meetings
   set viewer_code = upper(substr(encode(gen_random_bytes(6), 'hex'), 1, 8))
 where viewer_code is null;
alter table public.meetings alter column viewer_code set not null;

create unique index if not exists meetings_viewer_code_key on public.meetings (viewer_code);
create index if not exists meetings_namespace_date_idx on public.meetings (namespace, meeting_date desc);

create or replace function public.abba_touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists meetings_touch_updated_at on public.meetings;
create trigger meetings_touch_updated_at
  before update on public.meetings
  for each row execute function public.abba_touch_updated_at();

-- ---------------------------------------------------------------------------
-- Namespace pemanggil, diambil dari header HTTP `x-abba-namespace`.
-- ---------------------------------------------------------------------------
create or replace function public.abba_request_namespace()
returns text
language sql
stable
as $$
  select nullif(
    coalesce(nullif(current_setting('request.headers', true), '')::jsonb, '{}'::jsonb) ->> 'x-abba-namespace',
    ''
  );
$$;

-- ---------------------------------------------------------------------------
-- Row Level Security: hanya rute baca/tulis berdasarkan namespace yang cocok.
-- Mode Viewer tidak mendapat policy apa pun pada tabel (hanya lewat RPC).
-- ---------------------------------------------------------------------------
alter table public.meetings enable row level security;
alter table public.meetings force row level security;

drop policy if exists "abba namespace select" on public.meetings;
create policy "abba namespace select"
  on public.meetings for select
  to anon, authenticated
  using (namespace = public.abba_request_namespace());

drop policy if exists "abba namespace insert" on public.meetings;
create policy "abba namespace insert"
  on public.meetings for insert
  to anon, authenticated
  with check (namespace = public.abba_request_namespace());

drop policy if exists "abba namespace update" on public.meetings;
create policy "abba namespace update"
  on public.meetings for update
  to anon, authenticated
  using (namespace = public.abba_request_namespace())
  with check (namespace = public.abba_request_namespace());

drop policy if exists "abba namespace delete" on public.meetings;
create policy "abba namespace delete"
  on public.meetings for delete
  to anon, authenticated
  using (namespace = public.abba_request_namespace());

revoke all on public.meetings from anon, authenticated;
grant select, insert, update, delete on public.meetings to anon, authenticated;

-- ---------------------------------------------------------------------------
-- RPC Mode Viewer: satu rapat, hanya baca, berdasarkan viewer_code.
-- SECURITY DEFINER agar tidak bergantung pada policy tabel; kolom yang
-- dikembalikan dibatasi dan namespace tidak pernah dikirim ke viewer.
-- ---------------------------------------------------------------------------
create or replace function public.get_meeting_by_viewer_code(p_code text)
returns table (
  id uuid,
  title text,
  description text,
  meeting_date timestamptz,
  status text,
  transcript text,
  executive_summary text,
  key_points jsonb,
  action_items jsonb,
  speakers jsonb,
  viewer_code text
)
language sql
security definer
set search_path = public
stable
as $$
  select m.id,
         m.title,
         m.description,
         m.meeting_date,
         m.status,
         m.transcript,
         m.executive_summary,
         m.key_points,
         m.action_items,
         m.speakers,
         m.viewer_code
    from public.meetings m
   where m.viewer_code = upper(btrim(p_code))
   limit 1;
$$;

revoke all on function public.get_meeting_by_viewer_code(text) from public;
grant execute on function public.get_meeting_by_viewer_code(text) to anon, authenticated;

-- RPC tidak boleh menulis: tidak ada fungsi insert/update/delete khusus viewer.

-- ---------------------------------------------------------------------------
-- Tabel pengaturan lintas perangkat (mis. daftar Gemini API Key dari Pengaturan
-- desktop agar Android tidak perlu mengetik ulang). Nilai disimpan terenkode.
-- RLS tetap mengisolasi per namespace token.
-- ---------------------------------------------------------------------------
create table if not exists public.app_settings (
  namespace  text not null,
  key        text not null,
  value      text not null,
  updated_at timestamptz not null default now(),
  primary key (namespace, key)
);

alter table public.app_settings enable row level security;
alter table public.app_settings force row level security;

drop policy if exists "abba settings select" on public.app_settings;
create policy "abba settings select"
  on public.app_settings for select
  to anon, authenticated
  using (namespace = public.abba_request_namespace());

drop policy if exists "abba settings insert" on public.app_settings;
create policy "abba settings insert"
  on public.app_settings for insert
  to anon, authenticated
  with check (namespace = public.abba_request_namespace());

drop policy if exists "abba settings update" on public.app_settings;
create policy "abba settings update"
  on public.app_settings for update
  to anon, authenticated
  using (namespace = public.abba_request_namespace())
  with check (namespace = public.abba_request_namespace());

drop policy if exists "abba settings delete" on public.app_settings;
create policy "abba settings delete"
  on public.app_settings for delete
  to anon, authenticated
  using (namespace = public.abba_request_namespace());

revoke all on public.app_settings from anon, authenticated;
grant select, insert, update, delete on public.app_settings to anon, authenticated;
