-- LETA: requests for a demo, from the homepage and the public demo links.
--
--   demo_requests   who asked, for which agency, and from where, for a platform admin to follow up
--
-- Visitors aren't signed in, so the server writes each request with its secret key once it has checked the form
-- and the visitor. Platform admins read them all and mark how each is going. Nobody else can see them.

create table public.demo_requests (
  id            uuid primary key default gen_random_uuid(),
  created_at    timestamptz not null default now(),
  name          text not null check (length(name) between 1 and 120),
  email         text not null check (length(email) between 3 and 254 and email like '%_@_%'),
  phone         text check (phone is null or length(phone) <= 40),
  agency        text not null check (length(agency) between 1 and 160),
  -- Their title or rank.
  title         text check (title is null or length(title) <= 120),
  state         text check (state is null or state ~ '^[A-Z]{2}$'),
  officers      text check (officers is null or officers in ('up_to_25', '26_to_100', '101_to_500', 'over_500')),
  message       text check (message is null or length(message) <= 4000),
  -- Where they asked from, and what the public link showed them.
  source        text not null default 'direct' check (source in ('home', 'share', 'direct')),
  source_title  text check (source_title is null or length(source_title) <= 200),
  -- Vercel BotID took it for a bot. It's kept, so a real request is never lost, but nobody is emailed about it.
  likely_bot    boolean not null default false,
  -- A hash of the visitor's network that changes every day, to limit how many one network sends.
  network_hash  text not null check (length(network_hash) between 8 and 64),
  status        text not null default 'new' check (status in ('new', 'contacted', 'closed')),
  handled_by    uuid references public.profiles (id) on delete set null,
  handled_at    timestamptz
);
create index demo_requests_created_idx on public.demo_requests (created_at desc);
create index demo_requests_network_idx on public.demo_requests (network_hash, created_at desc);

alter table public.demo_requests enable row level security;
-- Hosted Supabase gives signed-in users every right on new tables. Platform admins only read requests and mark how
-- each is going; the server writes them.
revoke all on public.demo_requests from anon, authenticated;
grant select on public.demo_requests to authenticated;
grant update (status, handled_by, handled_at) on public.demo_requests to authenticated;

create policy demo_requests_select_platform on public.demo_requests for select to authenticated
  using (private.is_platform_admin());
create policy demo_requests_update_platform on public.demo_requests for update to authenticated
  using (private.is_platform_admin())
  with check (private.is_platform_admin() and (handled_by is null or handled_by = (select auth.uid())));
