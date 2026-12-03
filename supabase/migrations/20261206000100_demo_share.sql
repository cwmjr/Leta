-- LETA phase 5: the demo agency's public links, and copying its modules into other agencies.
--
--   public_share_links    a link anyone can open without signing in, to one module or lesson
--   public_share_events   what visitors did with a link, for its stats and limits
--
-- Only the demo agency's content can ever be shared: a trigger refuses a link for any other agency, for
-- the server's secret key too, and a link stops working if its agency stops being the demo agency.
--
-- Visitors (the anon role) can't read a single table. They get get_shared_content(token), which returns
-- published titles and blocks. Answers are in lesson_keys, which it never reads.

-- ---------------------------------------------------------------------------------------------
-- Links
-- ---------------------------------------------------------------------------------------------
create type public.share_target as enum ('module', 'lesson');

create table public.public_share_links (
  id                   uuid primary key default gen_random_uuid(),
  agency_id            uuid not null references public.agencies (id) on delete cascade,
  target               public.share_target not null,
  module_id            uuid,
  lesson_id            uuid,
  -- 244 random bits, safe in a web address. Always made here, never chosen.
  token                text not null unique
                         default rtrim(translate(encode(uuid_send(gen_random_uuid()) || uuid_send(gen_random_uuid()), 'base64'), '+/', '-_'), '=')
                         check (token ~ '^[A-Za-z0-9_-]{43}$'),
  label                text not null default '' check (length(label) <= 120),
  -- AI feedback on writing costs money and anyone with the link can ask for it, so it's off unless chosen.
  practice_ai_enabled  boolean not null default false,
  ai_daily_limit       integer not null default 5 check (ai_daily_limit between 1 and 25),
  expires_at           timestamptz,
  revoked_at           timestamptz,
  created_by           uuid references public.profiles (id) on delete set null,
  created_at           timestamptz not null default now(),
  check ((target = 'module' and module_id is not null and lesson_id is null)
      or (target = 'lesson' and lesson_id is not null and module_id is null)),
  foreign key (agency_id, module_id) references public.modules (agency_id, id) on delete cascade,
  foreign key (agency_id, lesson_id) references public.lessons (agency_id, id) on delete cascade
);
create index public_share_links_agency_module_idx on public.public_share_links (agency_id, module_id);
create index public_share_links_agency_lesson_idx on public.public_share_links (agency_id, lesson_id);
create index public_share_links_created_by_idx on public.public_share_links (created_by);

create function private.public_share_links_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.agencies a where a.id = new.agency_id and a.is_demo) then
    raise exception 'Only the demo agency''s content can be shared publicly' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' then
    if new.agency_id <> old.agency_id or new.target <> old.target or new.token <> old.token
       or new.module_id is distinct from old.module_id or new.lesson_id is distinct from old.lesson_id then
      raise exception 'A link can''t be pointed at something else. Make a new one' using errcode = '42501';
    end if;
    if old.revoked_at is not null and new.revoked_at is distinct from old.revoked_at then
      raise exception 'A link that''s been turned off stays off. Make a new one' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;
create trigger public_share_links_guard before insert or update on public.public_share_links
  for each row execute function private.public_share_links_guard();

-- ---------------------------------------------------------------------------------------------
-- What visitors did
-- ---------------------------------------------------------------------------------------------
create type public.share_event_kind as enum ('view', 'exercise', 'practice_ai', 'lesson_complete');

-- Nothing here identifies a person. visitor_hash is a hash of a random cookie; network_hash is a hash of
-- the visitor's address that changes every day, so it can't be followed from one day to the next.
create table public.public_share_events (
  id            bigint generated always as identity primary key,
  link_id       uuid not null references public.public_share_links (id) on delete cascade,
  lesson_id     uuid references public.lessons (id) on delete set null,
  kind          public.share_event_kind not null,
  visitor_hash  text not null check (length(visitor_hash) between 16 and 64),
  network_hash  text not null check (length(network_hash) between 16 and 64),
  created_at    timestamptz not null default now()
);
create index public_share_events_link_idx on public.public_share_events (link_id, kind, created_at);
create index public_share_events_network_idx on public.public_share_events (network_hash, kind, created_at);
create index public_share_events_lesson_idx on public.public_share_events (lesson_id);

-- ---------------------------------------------------------------------------------------------
-- Privileges and row-level security
-- ---------------------------------------------------------------------------------------------
revoke all on public.public_share_links, public.public_share_events from anon, authenticated;
grant select on public.public_share_links to authenticated;
grant insert (agency_id, target, module_id, lesson_id, label, practice_ai_enabled, ai_daily_limit, expires_at, created_by)
  on public.public_share_links to authenticated;
grant update (label, practice_ai_enabled, ai_daily_limit, expires_at, revoked_at)
  on public.public_share_links to authenticated;
grant all on public.public_share_links, public.public_share_events to service_role;

alter table public.public_share_links  enable row level security;
alter table public.public_share_events enable row level security;

create policy public_share_links_select on public.public_share_links for select to authenticated
  using (private.is_platform_admin());
create policy public_share_links_insert on public.public_share_links for insert to authenticated
  with check (private.is_platform_admin());
create policy public_share_links_update on public.public_share_links for update to authenticated
  using (private.is_platform_admin()) with check (private.is_platform_admin());
-- public_share_events has no policies: the server writes it, and share_links_overview() counts it.

-- ---------------------------------------------------------------------------------------------
-- Reading a shared module or lesson
-- ---------------------------------------------------------------------------------------------
create function private.live_share_link(p_token text)
returns public.public_share_links
language sql
stable
security definer
set search_path = ''
as $$
  select l.*
  from public.public_share_links l
  join public.agencies a on a.id = l.agency_id
  where l.token = p_token
    and l.revoked_at is null
    and (l.expires_at is null or l.expires_at > now())
    and a.is_demo
    and a.status = 'active';
$$;
revoke all on function private.live_share_link(text) from public, anon, authenticated;

-- The lessons a link opens: published, in a published module, and not archived.
create function private.shared_lessons(p_agency uuid, p_module uuid, p_lesson uuid)
returns setof public.lessons
language sql
stable
security definer
set search_path = ''
as $$
  select l.*
  from public.lessons l
  join public.modules m on m.id = l.module_id
  where l.agency_id = p_agency
    and (l.module_id = p_module or l.id = p_lesson)
    and l.current_version_id is not null
    and l.archived_at is null
    and m.status = 'published';
$$;
revoke all on function private.shared_lessons(uuid, uuid, uuid) from public, anon, authenticated;

-- Everything a visitor can read. Null for a link that doesn't exist, is off or has expired, whose content
-- isn't published, or that doesn't include the lesson asked for: all the same to the visitor.
create function public.get_shared_content(p_token text, p_lesson_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_link public.public_share_links;
  v_lesson_id uuid;
  v_module public.modules;
  v_lessons jsonb;
  v_lesson jsonb;
begin
  select * into v_link from private.live_share_link(p_token);
  if v_link.id is null then
    return null;
  end if;

  select jsonb_agg(
           jsonb_build_object(
             'id', l.id, 'title', l.title, 'summary', l.summary,
             'exercises', (select count(*) from jsonb_array_elements(v.blocks) b
                           where b ->> 'type' in ('knowledge_check', 'practice', 'fix_it', 'form_practice')))
           order by l.sort_order, l.title)
    into v_lessons
  from private.shared_lessons(v_link.agency_id, v_link.module_id, v_link.lesson_id) l
  join public.lesson_versions v on v.id = l.current_version_id;
  if v_lessons is null then
    return null;
  end if;

  v_lesson_id := coalesce(p_lesson_id, v_link.lesson_id);
  if v_lesson_id is not null then
    select jsonb_build_object(
             'id', l.id, 'title', l.title, 'summary', l.summary, 'version_id', v.id, 'blocks', v.blocks,
             'objectives', coalesce((select jsonb_agg(o.title order by o.code, o.title)
                                     from public.lesson_objectives lo
                                     join public.objectives o on o.id = lo.objective_id
                                     where lo.lesson_id = l.id), '[]'::jsonb),
             'sources', coalesce((select jsonb_agg(jsonb_build_object(
                                       'kind', s.kind, 'ref', s.ref, 'label', s.label, 'excerpt', s.excerpt,
                                       'law_section_id', s.law_section_id, 'case_id', s.case_id, 'body_hash', s.body_hash))
                                  from public.lesson_sources s
                                  where s.version_id = v.id and s.kind in ('law', 'case', 'policy')), '[]'::jsonb))
      into v_lesson
    from private.shared_lessons(v_link.agency_id, v_link.module_id, v_link.lesson_id) l
    join public.lesson_versions v on v.id = l.current_version_id
    where l.id = v_lesson_id;
    if v_lesson is null then
      return null;
    end if;
  end if;

  if v_link.target = 'module' then
    select * into v_module from public.modules m where m.id = v_link.module_id;
  end if;
  return jsonb_build_object(
    'target', v_link.target,
    'practice_ai', v_link.practice_ai_enabled,
    'module', case when v_link.target = 'module'
                   then jsonb_build_object('title', v_module.title, 'description', v_module.description) end,
    'lessons', v_lessons,
    'lesson', v_lesson);
end;
$$;
revoke all on function public.get_shared_content(text, uuid) from public;
grant execute on function public.get_shared_content(text, uuid) to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- Counting and limiting what visitors do (the server only)
-- ---------------------------------------------------------------------------------------------
-- Records what a visitor is about to do and says whether they may: 'ok', 'limit' (they, their network or
-- the link has done it too often today), 'off' (the link has no AI feedback) or 'gone' (no such link now).
create function public.record_share_event(
  p_token         text,
  p_lesson_id     uuid,
  p_kind          public.share_event_kind,
  p_visitor_hash  text,
  p_network_hash  text
)
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_link public.public_share_links;
  v_since timestamptz := now() - interval '24 hours';
begin
  select l.* into v_link
  from public.public_share_links l
  join public.agencies a on a.id = l.agency_id
  where l.token = p_token and l.revoked_at is null and (l.expires_at is null or l.expires_at > now())
    and a.is_demo and a.status = 'active';
  if v_link.id is null then
    return 'gone';
  end if;

  if p_kind = 'practice_ai' then
    if not v_link.practice_ai_enabled then
      return 'off';
    end if;
    -- One at a time per link, so requests sent together can't all pass the same count.
    perform pg_advisory_xact_lock(hashtextextended(v_link.id::text, 0));
    if (select count(*) from public.public_share_events e
        where e.link_id = v_link.id and e.kind = 'practice_ai' and e.visitor_hash = p_visitor_hash
          and e.created_at > v_since) >= v_link.ai_daily_limit
       -- A classroom shares one network, so it gets room for several people.
       or (select count(*) from public.public_share_events e
           where e.network_hash = p_network_hash and e.kind = 'practice_ai'
             and e.created_at > v_since) >= v_link.ai_daily_limit * 8
       or (select count(*) from public.public_share_events e
           where e.link_id = v_link.id and e.kind = 'practice_ai' and e.created_at > v_since) >= 250 then
      return 'limit';
    end if;
  elsif p_kind = 'view' then
    -- Reloading a page isn't another view.
    if exists (select 1 from public.public_share_events e
               where e.link_id = v_link.id and e.kind = 'view' and e.visitor_hash = p_visitor_hash
                 and e.lesson_id is not distinct from p_lesson_id and e.created_at > now() - interval '1 hour') then
      return 'ok';
    end if;
  end if;
  -- Far more than a class of people would do in a day.
  if p_kind <> 'practice_ai'
     and (select count(*) from public.public_share_events e
          where e.network_hash = p_network_hash and e.kind = p_kind and e.created_at > v_since) >= 2000 then
    return 'limit';
  end if;

  insert into public.public_share_events (link_id, lesson_id, kind, visitor_hash, network_hash)
  values (v_link.id, p_lesson_id, p_kind, p_visitor_hash, p_network_hash);
  return 'ok';
end;
$$;
revoke all on function public.record_share_event(text, uuid, public.share_event_kind, text, text) from public, anon, authenticated;
grant execute on function public.record_share_event(text, uuid, public.share_event_kind, text, text) to service_role;

-- Every link with its numbers, for platform admins. Anyone else gets nothing.
create function public.share_links_overview()
returns table (
  id                   uuid,
  agency_id            uuid,
  target               public.share_target,
  module_id            uuid,
  lesson_id            uuid,
  token                text,
  label                text,
  practice_ai_enabled  boolean,
  ai_daily_limit       integer,
  expires_at           timestamptz,
  revoked_at           timestamptz,
  created_at           timestamptz,
  title                text,
  published            boolean,
  visitors             bigint,
  views                bigint,
  exercises            bigint,
  ai_uses              bigint,
  completions          bigint,
  last_used_at         timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select l.id, l.agency_id, l.target, l.module_id, l.lesson_id, l.token, l.label, l.practice_ai_enabled,
         l.ai_daily_limit, l.expires_at, l.revoked_at, l.created_at,
         coalesce(m.title, s.title),
         exists (select 1 from private.shared_lessons(l.agency_id, l.module_id, l.lesson_id)),
         e.visitors, e.views, e.exercises, e.ai_uses, e.completions, e.last_used_at
  from public.public_share_links l
  left join public.modules m on m.id = l.module_id
  left join public.lessons s on s.id = l.lesson_id
  cross join lateral (
    select count(distinct x.visitor_hash) as visitors,
           count(*) filter (where x.kind = 'view') as views,
           count(*) filter (where x.kind = 'exercise') as exercises,
           count(*) filter (where x.kind = 'practice_ai') as ai_uses,
           count(*) filter (where x.kind = 'lesson_complete') as completions,
           max(x.created_at) as last_used_at
    from public.public_share_events x
    where x.link_id = l.id
  ) e
  where private.is_platform_admin()
  order by l.created_at desc;
$$;
revoke all on function public.share_links_overview() from public, anon;
grant execute on function public.share_links_overview() to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Copying a demo module into an agency
-- ---------------------------------------------------------------------------------------------
-- True for someone who writes lessons (an admin or FTO) in any active agency.
create function private.writes_lessons_somewhere()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.memberships m
    join public.agencies a on a.id = m.agency_id
    where m.user_id = (select auth.uid())
      and m.role in ('admin', 'fto')
      and m.status <> 'disabled'
      and a.status = 'active'
  );
$$;
revoke all on function private.writes_lessons_somewhere() from public, anon, authenticated;

-- The demo agency's published modules, for staff of any agency to start from.
create function public.list_demo_modules()
returns table (id uuid, title text, description text, lessons bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select m.id, m.title, m.description, count(l.id)
  from public.modules m
  join public.agencies a on a.id = m.agency_id and a.is_demo and a.status = 'active'
  join public.lessons l on l.module_id = m.id and l.current_version_id is not null and l.archived_at is null
  where m.status = 'published' and private.writes_lessons_somewhere()
  group by m.id
  order by m.sort_order, m.title;
$$;

-- One of them in full, with its answers, so it can be copied as drafts. The demo agency's content is made
-- up and meant to be reused; no other agency's module can be read this way.
create function public.get_demo_module(p_module_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'title', m.title,
    'description', m.description,
    'lessons', (
      select jsonb_agg(
               jsonb_build_object('title', l.title, 'summary', l.summary, 'brief', l.brief,
                                  'ai_generated', v.ai_generated, 'blocks', v.blocks, 'keys', coalesce(k.keys, '{}'::jsonb),
                                  'names', coalesce((select jsonb_object_agg(s.ref, s.label) from public.lesson_sources s
                                                     where s.version_id = v.id), '{}'::jsonb))
               order by l.sort_order, l.title)
      from public.lessons l
      join public.lesson_versions v on v.id = l.current_version_id
      left join public.lesson_keys k on k.version_id = v.id
      where l.module_id = m.id and l.archived_at is null))
  from public.modules m
  join public.agencies a on a.id = m.agency_id and a.is_demo and a.status = 'active'
  where m.id = p_module_id and m.status = 'published' and private.writes_lessons_somewhere();
$$;

revoke all on function public.list_demo_modules() from public, anon;
revoke all on function public.get_demo_module(uuid) from public, anon;
grant execute on function public.list_demo_modules() to authenticated;
grant execute on function public.get_demo_module(uuid) to authenticated;
