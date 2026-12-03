-- LETA phase 4: the Learn half.
--
--   modules                 a course on one subject, in an optional category
--     module_prerequisites  modules a trainee finishes first
--   lessons                 the lessons of a module, in order
--     lesson_objectives     what each lesson teaches (Test will test the same objectives)
--     lesson_versions       a lesson's content, as ordered blocks: draft -> published -> retired
--       lesson_keys         answers, rubrics and model answers for a version. Staff only
--       lesson_sources      the law, cases, documents, forms and procedures a version relies on
--   lesson_attempts         each answer a member submits, with its result
--   lesson_progress         lessons a member has completed
--
-- Agency admins and FTOs draft. Publishing needs private.can_publish: admins, and FTOs when the
-- agency's fto_can_publish setting is on. Members see published modules and lessons only.
-- Attempts and progress are written by the server (secret key) after it has checked the answer, so
-- nobody can record a score for themselves.

-- ---------------------------------------------------------------------------------------------
-- Types and helpers
-- ---------------------------------------------------------------------------------------------
create type public.module_status as enum ('draft', 'published', 'archived');
create type public.lesson_version_status as enum ('draft', 'published', 'retired');
create type public.lesson_source_kind as enum ('law', 'case', 'policy', 'form', 'procedure');

create function private.can_publish(p_agency uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.has_role(p_agency, array['admin']::public.member_role[])
      or (
        private.has_role(p_agency, array['fto']::public.member_role[])
        and exists (
          select 1 from public.agencies a
          where a.id = p_agency and a.settings -> 'fto_can_publish' = 'true'::jsonb
        )
      );
$$;
revoke all on function private.can_publish(uuid) from public;
grant execute on function private.can_publish(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- Modules and lessons
-- ---------------------------------------------------------------------------------------------
create table public.modules (
  id            uuid primary key default gen_random_uuid(),
  agency_id     uuid not null references public.agencies (id) on delete cascade,
  category_id   uuid,
  title         text not null check (length(btrim(title)) between 1 and 160),
  description   text not null default '' check (length(description) <= 2000),
  sort_order    integer not null default 0,
  status        public.module_status not null default 'draft',
  ai_generated  boolean not null default false,
  published_at  timestamptz,
  created_by    uuid references public.profiles (id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (agency_id, id),
  foreign key (agency_id, category_id)
    references public.categories (agency_id, id) on delete set null (category_id)
);
create unique index modules_agency_title_key on public.modules (agency_id, lower(title));
create index modules_category_idx on public.modules (category_id);
create index modules_created_by_idx on public.modules (created_by);

create table public.module_prerequisites (
  agency_id           uuid not null,
  module_id           uuid not null,
  requires_module_id  uuid not null,
  primary key (module_id, requires_module_id),
  foreign key (agency_id, module_id) references public.modules (agency_id, id) on delete cascade,
  foreign key (agency_id, requires_module_id) references public.modules (agency_id, id) on delete cascade,
  check (module_id <> requires_module_id)
);
create index module_prerequisites_agency_module_idx on public.module_prerequisites (agency_id, module_id);
create index module_prerequisites_requires_idx on public.module_prerequisites (agency_id, requires_module_id);

create table public.lessons (
  id                  uuid primary key default gen_random_uuid(),
  agency_id           uuid not null,
  module_id           uuid not null,
  title               text not null check (length(btrim(title)) between 1 and 160),
  summary             text not null default '' check (length(summary) <= 1000),
  -- What the lesson should cover. Written by the outline or by hand, read by the AI writer.
  brief               text not null default '' check (length(brief) <= 6000),
  sort_order          integer not null default 0,
  current_version_id  uuid, -- the published version; foreign key added below
  archived_at         timestamptz,
  created_by          uuid references public.profiles (id) on delete set null,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (agency_id, id),
  foreign key (agency_id, module_id) references public.modules (agency_id, id) on delete cascade
);
create index lessons_module_idx on public.lessons (agency_id, module_id, sort_order);
create index lessons_created_by_idx on public.lessons (created_by);

create table public.lesson_objectives (
  agency_id     uuid not null,
  lesson_id     uuid not null,
  objective_id  uuid not null,
  primary key (lesson_id, objective_id),
  foreign key (agency_id, lesson_id) references public.lessons (agency_id, id) on delete cascade,
  foreign key (agency_id, objective_id) references public.objectives (agency_id, id) on delete cascade
);
create index lesson_objectives_agency_lesson_idx on public.lesson_objectives (agency_id, lesson_id);
create index lesson_objectives_objective_idx on public.lesson_objectives (agency_id, objective_id);

-- blocks: [{ "id", "type", "title", ... }], checked in detail by src/lib/learn/blocks.ts. Nothing in
-- here gives an answer away; that's in lesson_keys.
create table public.lesson_versions (
  id            uuid primary key default gen_random_uuid(),
  agency_id     uuid not null,
  lesson_id     uuid not null,
  version_no    integer not null check (version_no > 0),
  status        public.lesson_version_status not null default 'draft',
  blocks        jsonb not null default '[]'
                  check (jsonb_typeof(blocks) = 'array' and jsonb_array_length(blocks) <= 60
                         and octet_length(blocks::text) <= 1000000),
  ai_generated  boolean not null default false,
  published_at  timestamptz,
  published_by  uuid references public.profiles (id) on delete set null,
  created_by    uuid references public.profiles (id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (lesson_id, version_no),
  unique (agency_id, id),
  foreign key (agency_id, lesson_id) references public.lessons (agency_id, id) on delete cascade,
  check ((status = 'draft') = (published_at is null))
);
create unique index lesson_versions_one_draft on public.lesson_versions (lesson_id) where status = 'draft';
create unique index lesson_versions_one_published on public.lesson_versions (lesson_id) where status = 'published';
create index lesson_versions_agency_lesson_idx on public.lesson_versions (agency_id, lesson_id);
create index lesson_versions_published_by_idx on public.lesson_versions (published_by);
create index lesson_versions_created_by_idx on public.lesson_versions (created_by);

alter table public.lessons
  add foreign key (agency_id, current_version_id)
    references public.lesson_versions (agency_id, id) on delete set null (current_version_id);
create index lessons_current_version_idx on public.lessons (agency_id, current_version_id);

-- keys: { "<block id>": { ... } }
-- review_notes: what the AI writer left out or changed, for whoever reviews the lesson.
create table public.lesson_keys (
  version_id    uuid primary key,
  agency_id     uuid not null,
  keys          jsonb not null default '{}'
                  check (jsonb_typeof(keys) = 'object' and octet_length(keys::text) <= 1000000),
  review_notes  text[] not null default '{}' check (cardinality(review_notes) <= 60),
  updated_at    timestamptz not null default now(),
  foreign key (agency_id, version_id) references public.lesson_versions (agency_id, id) on delete cascade
);
create index lesson_keys_agency_idx on public.lesson_keys (agency_id, version_id);

-- ref is how the lesson's text cites the source ("law:3f2a9c1b"); label and excerpt are kept so a
-- citation still reads properly if the source is later re-indexed or removed.
create table public.lesson_sources (
  id              uuid primary key default gen_random_uuid(),
  agency_id       uuid not null,
  version_id      uuid not null,
  kind            public.lesson_source_kind not null,
  ref             text not null check (length(ref) between 1 and 60),
  label           text not null check (length(label) between 1 and 400),
  excerpt         text not null default '' check (length(excerpt) <= 8000),
  law_section_id  uuid references public.law_sections (id) on delete set null,
  case_id         uuid references public.case_law (id) on delete set null,
  document_id     uuid,
  form_id         uuid,
  procedure_id    uuid,
  -- The statute's text when the lesson was written; differs from the section's once it changes.
  body_hash       text,
  unique (version_id, ref),
  foreign key (agency_id, version_id) references public.lesson_versions (agency_id, id) on delete cascade,
  foreign key (agency_id, document_id)
    references public.standards_documents (agency_id, id) on delete set null (document_id),
  foreign key (agency_id, form_id)
    references public.department_forms (agency_id, id) on delete set null (form_id),
  foreign key (agency_id, procedure_id)
    references public.procedures (agency_id, id) on delete set null (procedure_id)
);
create index lesson_sources_agency_version_idx on public.lesson_sources (agency_id, version_id);
create index lesson_sources_law_idx on public.lesson_sources (law_section_id);
create index lesson_sources_case_idx on public.lesson_sources (case_id);
create index lesson_sources_document_idx on public.lesson_sources (agency_id, document_id);
create index lesson_sources_form_idx on public.lesson_sources (agency_id, form_id);
create index lesson_sources_procedure_idx on public.lesson_sources (agency_id, procedure_id);

-- ---------------------------------------------------------------------------------------------
-- What members do
-- ---------------------------------------------------------------------------------------------
-- No cascade from lessons or versions: a lesson people have worked on is archived, not deleted.
create table public.lesson_attempts (
  id          uuid primary key default gen_random_uuid(),
  agency_id   uuid not null references public.agencies (id) on delete cascade,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  lesson_id   uuid not null,
  version_id  uuid not null,
  block_id    text not null check (length(block_id) between 1 and 40),
  block_type  text not null check (length(block_type) between 1 and 40),
  response    jsonb not null check (octet_length(response::text) <= 200000),
  result      jsonb not null check (octet_length(result::text) <= 400000),
  score       numeric(8, 2) not null default 0 check (score >= 0),
  max_score   numeric(8, 2) not null default 0 check (max_score >= score),
  -- Counts toward finishing the lesson: every question right, or the exercise handed in.
  passed      boolean not null default false,
  created_at  timestamptz not null default now(),
  foreign key (agency_id, lesson_id) references public.lessons (agency_id, id),
  foreign key (agency_id, version_id) references public.lesson_versions (agency_id, id)
);
create index lesson_attempts_user_lesson_idx on public.lesson_attempts (user_id, lesson_id, created_at desc);
create index lesson_attempts_agency_lesson_idx on public.lesson_attempts (agency_id, lesson_id);
create index lesson_attempts_agency_version_idx on public.lesson_attempts (agency_id, version_id);

create table public.lesson_progress (
  agency_id     uuid not null references public.agencies (id) on delete cascade,
  user_id       uuid not null references public.profiles (id) on delete cascade,
  lesson_id     uuid not null,
  version_id    uuid not null,
  completed_at  timestamptz not null default now(),
  primary key (user_id, lesson_id),
  foreign key (agency_id, lesson_id) references public.lessons (agency_id, id),
  foreign key (agency_id, version_id) references public.lesson_versions (agency_id, id)
);
create index lesson_progress_agency_lesson_idx on public.lesson_progress (agency_id, lesson_id);
create index lesson_progress_agency_version_idx on public.lesson_progress (agency_id, version_id);

-- ---------------------------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['modules', 'lessons', 'lesson_versions', 'lesson_keys']
  loop
    execute format(
      'create trigger %I before update on public.%I for each row execute function private.set_updated_at()',
      t || '_updated_at', t);
  end loop;
end;
$$;

-- Anything trainees can already see changes only with the right to publish. current_user is
-- service_role when the server acts with its secret key, which checks permissions itself.
create function private.modules_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if old.status = 'published' and current_user <> 'service_role'
       and not private.can_publish(old.agency_id)
       and exists (select 1 from public.agencies a where a.id = old.agency_id) then
      raise exception 'Only someone who can publish may delete a published module' using errcode = '42501';
    end if;
    return old;
  end if;
  if tg_op = 'UPDATE' and new.agency_id <> old.agency_id then
    raise exception 'A module can''t move to another agency' using errcode = '42501';
  end if;
  if (new.status = 'published' or (tg_op = 'UPDATE' and old.status = 'published'))
     and current_user <> 'service_role' and not private.can_publish(new.agency_id) then
    raise exception 'Only someone who can publish may change a published module' using errcode = '42501';
  end if;
  if new.status = 'published' and new.published_at is null then
    new.published_at := now();
  end if;
  return new;
end;
$$;
create trigger modules_guard before insert or update or delete on public.modules
  for each row execute function private.modules_guard();

create function private.lessons_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if old.current_version_id is not null and current_user <> 'service_role'
       and not private.can_publish(old.agency_id)
       and exists (select 1 from public.agencies a where a.id = old.agency_id) then
      raise exception 'Only someone who can publish may delete a published lesson' using errcode = '42501';
    end if;
    return old;
  end if;
  if tg_op = 'UPDATE' then
    if new.agency_id <> old.agency_id then
      raise exception 'A lesson can''t move to another agency' using errcode = '42501';
    end if;
    if (old.current_version_id is not null or new.current_version_id is not null)
       and current_user <> 'service_role' and not private.can_publish(new.agency_id) then
      raise exception 'Only someone who can publish may change a published lesson' using errcode = '42501';
    end if;
  end if;
  if new.current_version_id is not null
     and new.current_version_id is distinct from (case when tg_op = 'UPDATE' then old.current_version_id end)
     and not exists (
       select 1 from public.lesson_versions v
       where v.id = new.current_version_id and v.lesson_id = new.id and v.status = 'published'
     ) then
    raise exception 'The current version must be a published version of this lesson' using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger lessons_guard before insert or update or delete on public.lessons
  for each row execute function private.lessons_guard();

-- Versions start as drafts; only a draft's content changes; publishing needs the right to; a
-- published version can only be retired; only drafts are deleted.
create function private.lesson_versions_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if old.status <> 'draft' and exists (select 1 from public.lessons l where l.id = old.lesson_id) then
      raise exception 'Only a draft can be deleted' using errcode = '42501';
    end if;
    return old;
  end if;

  if tg_op = 'INSERT' then
    if new.status <> 'draft' then
      raise exception 'New versions start as drafts' using errcode = '22023';
    end if;
    return new;
  end if;

  if new.lesson_id <> old.lesson_id or new.agency_id <> old.agency_id then
    raise exception 'A version can''t move to another lesson' using errcode = '42501';
  end if;
  if old.status = 'retired' then
    raise exception 'A retired version can''t be changed' using errcode = '42501';
  end if;
  if new.status <> 'draft' and not private.can_publish(new.agency_id) then
    raise exception 'You don''t have permission to publish' using errcode = '42501';
  end if;
  if old.status = 'published'
     and (new.status <> 'retired'
          or (to_jsonb(new) - array['status', 'updated_at'])
             is distinct from (to_jsonb(old) - array['status', 'updated_at'])) then
    raise exception 'A published version can only be retired' using errcode = '42501';
  end if;
  if old.status = 'draft' and new.status = 'retired' then
    raise exception 'Publish a draft before retiring it' using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger lesson_versions_guard before insert or update or delete on public.lesson_versions
  for each row execute function private.lesson_versions_guard();

-- Keys and sources belong to a version and freeze with it.
create function private.lesson_parts_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_status public.lesson_version_status;
begin
  select v.status into v_status
  from public.lesson_versions v
  where v.id = case when tg_op = 'DELETE' then old.version_id else new.version_id end;
  if tg_op = 'DELETE' then
    if v_status is not null and v_status <> 'draft' then
      raise exception 'A published lesson''s answers and sources can''t change' using errcode = '42501';
    end if;
    return old;
  end if;
  -- A source being deleted elsewhere clears its link here, which is allowed at any time.
  if tg_op = 'UPDATE' and tg_table_name = 'lesson_sources'
     and (to_jsonb(new) - array['law_section_id', 'case_id', 'document_id', 'form_id', 'procedure_id'])
         = (to_jsonb(old) - array['law_section_id', 'case_id', 'document_id', 'form_id', 'procedure_id']) then
    return new;
  end if;
  if v_status is distinct from 'draft' then
    raise exception 'A published lesson''s answers and sources can''t change' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger lesson_keys_guard before insert or update or delete on public.lesson_keys
  for each row execute function private.lesson_parts_guard();
create trigger lesson_sources_guard before insert or update or delete on public.lesson_sources
  for each row execute function private.lesson_parts_guard();

-- Prerequisites can't go round in a circle: nobody could ever start those modules. On a published
-- module they change only with the right to publish.
create function private.module_prerequisites_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_module uuid := case when tg_op = 'DELETE' then old.module_id else new.module_id end;
begin
  if auth.uid() is not null
     and exists (select 1 from public.modules m
                 where m.id = v_module and m.status = 'published' and not private.can_publish(m.agency_id)) then
    raise exception 'Only someone who can publish may change a published module' using errcode = '42501';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  if exists (
    with recursive needs(id) as (
      select new.requires_module_id
      union
      select p.requires_module_id
      from public.module_prerequisites p
      join needs n on n.id = p.module_id
    )
    select 1 from needs where id = new.module_id
  ) then
    raise exception 'Those modules would each need the other first' using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger module_prerequisites_guard before insert or update or delete on public.module_prerequisites
  for each row execute function private.module_prerequisites_guard();

-- ---------------------------------------------------------------------------------------------
-- Privileges and row-level security
-- ---------------------------------------------------------------------------------------------
grant select, insert, update, delete on
  public.modules, public.module_prerequisites, public.lessons, public.lesson_objectives,
  public.lesson_versions, public.lesson_keys, public.lesson_sources
to authenticated;
grant select on public.lesson_attempts, public.lesson_progress to authenticated;
grant all on
  public.modules, public.module_prerequisites, public.lessons, public.lesson_objectives,
  public.lesson_versions, public.lesson_keys, public.lesson_sources,
  public.lesson_attempts, public.lesson_progress
to service_role;
revoke all on
  public.modules, public.module_prerequisites, public.lessons, public.lesson_objectives,
  public.lesson_versions, public.lesson_keys, public.lesson_sources,
  public.lesson_attempts, public.lesson_progress
from anon;

alter table public.modules              enable row level security;
alter table public.module_prerequisites enable row level security;
alter table public.lessons              enable row level security;
alter table public.lesson_objectives    enable row level security;
alter table public.lesson_versions      enable row level security;
alter table public.lesson_keys          enable row level security;
alter table public.lesson_sources       enable row level security;
alter table public.lesson_attempts      enable row level security;
alter table public.lesson_progress      enable row level security;

-- Staff (admins, FTOs) see everything; other members see what's published.
create policy modules_select on public.modules for select to authenticated
  using (
    private.has_role(agency_id, array['admin', 'fto']::public.member_role[])
    or private.has_support_grant(agency_id)
    or (status = 'published' and private.is_member(agency_id))
  );
create policy lessons_select on public.lessons for select to authenticated
  using (
    private.has_role(agency_id, array['admin', 'fto']::public.member_role[])
    or private.has_support_grant(agency_id)
    or (
      current_version_id is not null and archived_at is null
      and private.is_member(agency_id)
      and exists (select 1 from public.modules m where m.id = lessons.module_id and m.status = 'published')
    )
  );
-- Members read a lesson's published and retired versions while the lesson itself is available to them
-- (the inner query follows lessons_select), so they can look back at work done on an older one.
create policy lesson_versions_select on public.lesson_versions for select to authenticated
  using (
    private.has_role(agency_id, array['admin', 'fto']::public.member_role[])
    or private.has_support_grant(agency_id)
    or (
      status <> 'draft' and private.is_member(agency_id)
      and exists (select 1 from public.lessons l where l.id = lesson_versions.lesson_id)
    )
  );
create policy lesson_sources_select on public.lesson_sources for select to authenticated
  using (
    private.has_role(agency_id, array['admin', 'fto']::public.member_role[])
    or private.has_support_grant(agency_id)
    or (
      private.is_member(agency_id)
      and exists (
        select 1 from public.lesson_versions v
        where v.id = lesson_sources.version_id and v.status <> 'draft'
      )
    )
  );
create policy module_prerequisites_select on public.module_prerequisites for select to authenticated
  using (private.can_read_agency(agency_id));
create policy lesson_objectives_select on public.lesson_objectives for select to authenticated
  using (private.can_read_agency(agency_id));
-- Answers: admins and FTOs only. The server reads them with its secret key to check a trainee's work.
create policy lesson_keys_select on public.lesson_keys for select to authenticated
  using (private.has_role(agency_id, array['admin', 'fto']::public.member_role[]));

-- Admins and FTOs write; the triggers above protect what's published.
do $$
declare t text;
begin
  foreach t in array array['modules', 'module_prerequisites', 'lessons', 'lesson_objectives',
                           'lesson_versions', 'lesson_keys', 'lesson_sources']
  loop
    execute format(
      'create policy %I on public.%I for insert to authenticated '
      'with check (private.has_role(agency_id, array[''admin'', ''fto'']::public.member_role[]))',
      t || '_insert', t);
    execute format(
      'create policy %I on public.%I for update to authenticated '
      'using (private.has_role(agency_id, array[''admin'', ''fto'']::public.member_role[])) '
      'with check (private.has_role(agency_id, array[''admin'', ''fto'']::public.member_role[]))',
      t || '_update', t);
    execute format(
      'create policy %I on public.%I for delete to authenticated '
      'using (private.has_role(agency_id, array[''admin'', ''fto'']::public.member_role[]))',
      t || '_delete', t);
  end loop;
end;
$$;

-- Attempts and progress: the member, their agency's admins and their own FTO. No writes.
create policy lesson_attempts_select on public.lesson_attempts for select to authenticated
  using (
    (user_id = (select auth.uid()) and private.is_member(agency_id))
    or private.has_role(agency_id, array['admin']::public.member_role[])
    or private.is_fto_of(agency_id, user_id)
  );
create policy lesson_progress_select on public.lesson_progress for select to authenticated
  using (
    (user_id = (select auth.uid()) and private.is_member(agency_id))
    or private.has_role(agency_id, array['admin']::public.member_role[])
    or private.is_fto_of(agency_id, user_id)
  );

-- ---------------------------------------------------------------------------------------------
-- RPCs (SECURITY INVOKER: they run with the caller's rights, so RLS and the triggers decide)
-- ---------------------------------------------------------------------------------------------

-- Opens a lesson for editing: returns its draft, or creates one from the published version, or an
-- empty first version.
create function public.create_lesson_draft(p_lesson_id uuid)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_lesson public.lessons;
  v_source public.lesson_versions;
  v_new_id uuid;
begin
  select id into v_new_id from public.lesson_versions where lesson_id = p_lesson_id and status = 'draft';
  if found then
    return v_new_id;
  end if;
  select * into v_lesson from public.lessons where id = p_lesson_id;
  if not found then
    raise exception 'Lesson not found' using errcode = 'P0002';
  end if;
  select * into v_source from public.lesson_versions where lesson_id = p_lesson_id and status = 'published';

  insert into public.lesson_versions (agency_id, lesson_id, version_no, blocks, ai_generated, created_by)
  values (
    v_lesson.agency_id, v_lesson.id,
    coalesce((select max(version_no) from public.lesson_versions where lesson_id = p_lesson_id), 0) + 1,
    coalesce(v_source.blocks, '[]'), coalesce(v_source.ai_generated, false), (select auth.uid()))
  returning id into v_new_id;
  insert into public.lesson_keys (version_id, agency_id, keys)
  values (
    v_new_id, v_lesson.agency_id,
    coalesce((select k.keys from public.lesson_keys k where k.version_id = v_source.id), '{}'));
  insert into public.lesson_sources (
    agency_id, version_id, kind, ref, label, excerpt, law_section_id, case_id, document_id, form_id,
    procedure_id, body_hash)
  select agency_id, v_new_id, kind, ref, label, excerpt, law_section_id, case_id, document_id, form_id,
         procedure_id, body_hash
  from public.lesson_sources
  where version_id = v_source.id;
  return v_new_id;
end;
$$;

-- Replaces a draft's content, answers and sources in one transaction.
create function public.save_lesson_draft(
  p_version_id    uuid,
  p_blocks        jsonb,
  p_keys          jsonb,
  p_sources       jsonb,
  p_ai_generated  boolean default null, -- null keeps what it was
  p_review_notes  text[] default null   -- null keeps them
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_version public.lesson_versions;
begin
  select * into v_version from public.lesson_versions where id = p_version_id for update;
  if not found then
    raise exception 'Lesson version not found' using errcode = 'P0002';
  end if;
  if v_version.status <> 'draft' then
    raise exception 'Only a draft can be edited' using errcode = '42501';
  end if;
  update public.lesson_versions
     set blocks = p_blocks, ai_generated = coalesce(p_ai_generated, ai_generated)
   where id = p_version_id;
  insert into public.lesson_keys (version_id, agency_id, keys, review_notes)
  values (p_version_id, v_version.agency_id, p_keys, coalesce(p_review_notes, '{}'))
  on conflict (version_id) do update
    set keys = excluded.keys,
        review_notes = coalesce(p_review_notes, lesson_keys.review_notes);
  delete from public.lesson_sources where version_id = p_version_id;
  insert into public.lesson_sources (
    agency_id, version_id, kind, ref, label, excerpt, law_section_id, case_id, document_id, form_id,
    procedure_id, body_hash)
  select v_version.agency_id, p_version_id, s.kind, s.ref, s.label, coalesce(s.excerpt, ''),
         s.law_section_id, s.case_id, s.document_id, s.form_id, s.procedure_id, s.body_hash
  from jsonb_to_recordset(p_sources) as s(
    kind public.lesson_source_kind, ref text, label text, excerpt text, law_section_id uuid,
    case_id uuid, document_id uuid, form_id uuid, procedure_id uuid, body_hash text);
end;
$$;

-- Publishes a draft. The version trainees had is retired; people who finished it stay finished.
create function public.publish_lesson(p_version_id uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_version public.lesson_versions;
begin
  select * into v_version from public.lesson_versions where id = p_version_id for update;
  if not found then
    raise exception 'Lesson version not found' using errcode = 'P0002';
  end if;
  if v_version.status <> 'draft' then
    raise exception 'Only a draft can be published' using errcode = '22023';
  end if;
  if jsonb_array_length(v_version.blocks) = 0 then
    raise exception 'Add some content before publishing' using errcode = '22023';
  end if;
  update public.lesson_versions set status = 'retired'
   where lesson_id = v_version.lesson_id and status = 'published';
  update public.lesson_versions
     set status = 'published', published_at = now(), published_by = (select auth.uid())
   where id = p_version_id;
  update public.lessons set current_version_id = p_version_id where id = v_version.lesson_id;
end;
$$;

revoke all on function public.create_lesson_draft(uuid) from public, anon;
revoke all on function public.save_lesson_draft(uuid, jsonb, jsonb, jsonb, boolean, text[]) from public, anon;
revoke all on function public.publish_lesson(uuid) from public, anon;
grant execute on function public.create_lesson_draft(uuid) to authenticated;
grant execute on function public.save_lesson_draft(uuid, jsonb, jsonb, jsonb, boolean, text[]) to authenticated;
grant execute on function public.publish_lesson(uuid) to authenticated;
