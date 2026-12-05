-- LETA: email notices.
--
--   notice_settings   which emails each person wants. No row: all of them.
--   notice_log        what has been sent, so a retried run never sends the same email twice
--
-- The server sends the emails and writes the log with its secret key. People only see and change their own settings.

create table public.notice_settings (
  user_id     uuid primary key references public.profiles (id) on delete cascade,
  -- Trainees: new assignments, and reviews that come back to them.
  new_work    boolean not null default true,
  -- FTOs and admins: a morning list of tests waiting for them.
  reviews     boolean not null default true,
  -- Admins: a summary of the agency on Mondays.
  summary     boolean not null default true,
  updated_at  timestamptz not null default now()
);

alter table public.notice_settings enable row level security;
-- Hosted Supabase gives signed-in users every right on new tables; these need only their own row's switches.
revoke all on public.notice_settings from anon, authenticated;
grant select on public.notice_settings to authenticated;
grant insert (user_id, new_work, reviews, summary, updated_at) on public.notice_settings to authenticated;
grant update (new_work, reviews, summary, updated_at) on public.notice_settings to authenticated;

create policy notice_settings_select_own on public.notice_settings for select to authenticated
  using (user_id = (select auth.uid()));
create policy notice_settings_insert_own on public.notice_settings for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy notice_settings_update_own on public.notice_settings for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create table public.notice_log (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  agency_id   uuid references public.agencies (id) on delete cascade,
  kind        text not null check (kind in ('new_work', 'review_back', 'reviews', 'summary')),
  -- What it was about: an assignment, a hand-in, or the day or week of a digest.
  ref         text not null check (length(ref) between 1 and 200),
  sent_at     timestamptz not null default now(),
  unique (user_id, kind, ref)
);
create index notice_log_agency_idx on public.notice_log (agency_id, sent_at desc);

-- Only the server reads and writes it.
alter table public.notice_log enable row level security;
revoke all on public.notice_log from anon, authenticated;
