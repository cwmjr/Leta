-- LETA phase 6: the Test half.
--
--   report_types            kinds of report the agency writes: sections, and what each is graded on
--   scenarios               a situation to work through, in an optional category
--     scenario_plans        what the scenario should cover and test. Staff only
--     scenario_events       events in it (arrest, tow), which policy rules turn into required forms
--     scenario_objectives   what it tests (lessons teach the same objectives)
--     scenario_versions     its facts, exhibits, video and tasks: draft -> published -> retired
--       scenario_keys       answers, model report, transcript and timeline. Staff only
--       scenario_sources    the law, cases, documents, forms and procedures a version relies on
--   video_assets            footage an agency uploaded, in the private storage bucket `footage`
--     video_access_log      everyone who was given a link to play it
--   assignments             work given to trainees, with its rules
--     assignment_items      modules, lessons and scenarios in it
--     assignment_categories categories whose new scenarios are added as they're published
--     assignment_recipients who has to do it
--   submissions             one attempt at a scenario, and its unfinished work
--     submission_versions   what was handed in. Never changes
--       submission_grades   its total
--       submission_scores   one row for each thing that was checked
--
-- Trainees can't read a scenario's facts until they start it, and never its answers. They start, save and
-- hand in through functions that check the assignment's rules and the clock. Scores are written by the
-- server (secret key). Trainees see them right away or once staff show them, depending on the assignment.

-- ---------------------------------------------------------------------------------------------
-- Types
-- ---------------------------------------------------------------------------------------------
create type public.scenario_pool as enum ('practice', 'test');
create type public.scenario_difficulty as enum ('basic', 'intermediate', 'advanced');
create type public.scenario_version_status as enum ('draft', 'published', 'retired');
create type public.forms_mode as enum ('shown', 'identify');
create type public.results_mode as enum ('immediate', 'after_review');
create type public.submission_status as enum ('in_progress', 'submitted');
create type public.score_status as enum ('correct', 'partial', 'incorrect', 'review');
create type public.scored_by as enum ('auto', 'ai', 'reviewer');

-- ---------------------------------------------------------------------------------------------
-- Report types
-- ---------------------------------------------------------------------------------------------
-- sections: [{ "id", "title", "guidance", "required" }]
-- criteria: [{ "id", "title", "description", "points" }]
-- A scenario keeps its own copy, so changing a report type never changes a published test.
create table public.report_types (
  id           uuid primary key default gen_random_uuid(),
  agency_id    uuid not null references public.agencies (id) on delete cascade,
  name         text not null check (length(btrim(name)) between 1 and 120),
  description  text not null default '' check (length(description) <= 2000),
  sections     jsonb not null default '[]' check (jsonb_typeof(sections) = 'array' and jsonb_array_length(sections) <= 20),
  criteria     jsonb not null default '[]' check (jsonb_typeof(criteria) = 'array' and jsonb_array_length(criteria) <= 20),
  archived_at  timestamptz,
  created_by   uuid references public.profiles (id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (agency_id, id),
  check (octet_length(sections::text) <= 60000 and octet_length(criteria::text) <= 60000)
);
create unique index report_types_agency_name_key on public.report_types (agency_id, lower(name));
create index report_types_created_by_idx on public.report_types (created_by);

-- ---------------------------------------------------------------------------------------------
-- Footage
-- ---------------------------------------------------------------------------------------------
create table public.video_assets (
  id                     uuid primary key default gen_random_uuid(),
  agency_id              uuid not null references public.agencies (id) on delete cascade,
  title                  text not null check (length(btrim(title)) between 1 and 160),
  description            text not null default '' check (length(description) <= 2000),
  storage_path           text not null unique check (storage_path like agency_id::text || '/%'),
  file_name              text not null check (length(file_name) between 1 and 255),
  mime_type              text not null check (mime_type like 'video/%' and length(mime_type) <= 120),
  size_bytes             bigint not null check (size_bytes > 0),
  duration_seconds       numeric(10, 2) check (duration_seconds >= 0),
  -- Whoever uploads it confirms it's cleared for training: redacted, approved and not evidence in an
  -- open case. Set by the trigger below, so nobody can attest for someone else.
  attested_by            uuid references public.profiles (id) on delete set null,
  attested_at            timestamptz not null default now(),
  -- Whether its transcript and notes may be sent to AI to draft tasks and answers.
  ai_processing_allowed  boolean not null default false,
  delete_after           date,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  unique (agency_id, id)
);
create index video_assets_attested_by_idx on public.video_assets (attested_by);

-- No foreign keys to the video or the work: the log outlives both.
create table public.video_access_log (
  id             uuid primary key default gen_random_uuid(),
  agency_id      uuid not null references public.agencies (id) on delete cascade,
  video_id       uuid not null,
  video_title    text not null,
  user_id        uuid references public.profiles (id) on delete set null,
  submission_id  uuid,
  purpose        text not null check (purpose in ('library', 'studio', 'test', 'review')),
  created_at     timestamptz not null default now()
);
create index video_access_log_agency_video_idx on public.video_access_log (agency_id, video_id, created_at desc);
create index video_access_log_user_idx on public.video_access_log (user_id);

-- ---------------------------------------------------------------------------------------------
-- Scenarios
-- ---------------------------------------------------------------------------------------------
create table public.scenarios (
  id                  uuid primary key default gen_random_uuid(),
  agency_id           uuid not null references public.agencies (id) on delete cascade,
  category_id         uuid,
  -- Trainees see the title before they start, so it mustn't give anything away.
  title               text not null check (length(btrim(title)) between 1 and 160),
  pool                public.scenario_pool not null default 'test',
  difficulty          public.scenario_difficulty not null default 'basic',
  current_version_id  uuid, -- the published version; foreign key added below
  archived_at         timestamptz,
  created_by          uuid references public.profiles (id) on delete set null,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (agency_id, id),
  foreign key (agency_id, category_id)
    references public.categories (agency_id, id) on delete set null (category_id)
);
create index scenarios_agency_idx on public.scenarios (agency_id, pool);
create index scenarios_category_idx on public.scenarios (agency_id, category_id);
create index scenarios_created_by_idx on public.scenarios (created_by);

create table public.scenario_plans (
  scenario_id     uuid primary key,
  agency_id       uuid not null,
  -- What should happen in it and what it should test. Read by the AI writer.
  brief           text not null default '' check (length(brief) <= 6000),
  tasks           text[] not null default '{report,forms}'
                    check (tasks <@ array['report', 'forms', 'procedure', 'legal', 'questions']),
  report_type_id  uuid,
  updated_at      timestamptz not null default now(),
  foreign key (agency_id, scenario_id) references public.scenarios (agency_id, id) on delete cascade,
  foreign key (agency_id, report_type_id)
    references public.report_types (agency_id, id) on delete set null (report_type_id)
);
create index scenario_plans_agency_idx on public.scenario_plans (agency_id, scenario_id);
create index scenario_plans_report_type_idx on public.scenario_plans (agency_id, report_type_id);

create table public.scenario_events (
  agency_id     uuid not null,
  scenario_id   uuid not null,
  event_tag_id  uuid not null,
  primary key (scenario_id, event_tag_id),
  foreign key (agency_id, scenario_id) references public.scenarios (agency_id, id) on delete cascade,
  foreign key (agency_id, event_tag_id) references public.event_tags (agency_id, id) on delete cascade
);
create index scenario_events_agency_idx on public.scenario_events (agency_id, scenario_id);
create index scenario_events_tag_idx on public.scenario_events (agency_id, event_tag_id);

create table public.scenario_objectives (
  agency_id     uuid not null,
  scenario_id   uuid not null,
  objective_id  uuid not null,
  primary key (scenario_id, objective_id),
  foreign key (agency_id, scenario_id) references public.scenarios (agency_id, id) on delete cascade,
  foreign key (agency_id, objective_id) references public.objectives (agency_id, id) on delete cascade
);
create index scenario_objectives_agency_idx on public.scenario_objectives (agency_id, scenario_id);
create index scenario_objectives_objective_idx on public.scenario_objectives (agency_id, objective_id);

-- content: { "briefing", "media", "narrative", "exhibits", "tasks" }, checked in detail by
-- src/lib/test/scenario.ts. Nothing in here gives an answer away; that's in scenario_keys.
create table public.scenario_versions (
  id            uuid primary key default gen_random_uuid(),
  agency_id     uuid not null,
  scenario_id   uuid not null,
  version_no    integer not null check (version_no > 0),
  status        public.scenario_version_status not null default 'draft',
  content       jsonb not null default '{}'
                  check (jsonb_typeof(content) = 'object' and octet_length(content::text) <= 1000000),
  -- The agency's own footage it plays, if any. Kept in step with the content by save_scenario_draft.
  video_id      uuid,
  ai_generated  boolean not null default false,
  published_at  timestamptz,
  published_by  uuid references public.profiles (id) on delete set null,
  created_by    uuid references public.profiles (id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (scenario_id, version_no),
  unique (agency_id, id),
  foreign key (agency_id, scenario_id) references public.scenarios (agency_id, id) on delete cascade,
  foreign key (agency_id, video_id) references public.video_assets (agency_id, id) on delete set null (video_id),
  check ((status = 'draft') = (published_at is null))
);
create unique index scenario_versions_one_draft on public.scenario_versions (scenario_id) where status = 'draft';
create unique index scenario_versions_one_published on public.scenario_versions (scenario_id) where status = 'published';
create index scenario_versions_agency_scenario_idx on public.scenario_versions (agency_id, scenario_id);
create index scenario_versions_video_idx on public.scenario_versions (agency_id, video_id);
create index scenario_versions_published_by_idx on public.scenario_versions (published_by);
create index scenario_versions_created_by_idx on public.scenario_versions (created_by);

alter table public.scenarios
  add foreign key (agency_id, current_version_id)
    references public.scenario_versions (agency_id, id) on delete set null (current_version_id);
create index scenarios_current_version_idx on public.scenarios (agency_id, current_version_id);

-- keys: { "transcript", "timeline", "guide", "tasks": { "<task id>": { ... } } }
create table public.scenario_keys (
  version_id    uuid primary key,
  agency_id     uuid not null,
  keys          jsonb not null default '{}'
                  check (jsonb_typeof(keys) = 'object' and octet_length(keys::text) <= 1000000),
  review_notes  text[] not null default '{}' check (cardinality(review_notes) <= 60),
  updated_at    timestamptz not null default now(),
  foreign key (agency_id, version_id) references public.scenario_versions (agency_id, id) on delete cascade
);
create index scenario_keys_agency_idx on public.scenario_keys (agency_id, version_id);

-- The same shape as lesson_sources.
create table public.scenario_sources (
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
  body_hash       text,
  unique (version_id, ref),
  foreign key (agency_id, version_id) references public.scenario_versions (agency_id, id) on delete cascade,
  foreign key (agency_id, document_id)
    references public.standards_documents (agency_id, id) on delete set null (document_id),
  foreign key (agency_id, form_id)
    references public.department_forms (agency_id, id) on delete set null (form_id),
  foreign key (agency_id, procedure_id)
    references public.procedures (agency_id, id) on delete set null (procedure_id)
);
create index scenario_sources_agency_version_idx on public.scenario_sources (agency_id, version_id);
create index scenario_sources_law_idx on public.scenario_sources (law_section_id);
create index scenario_sources_case_idx on public.scenario_sources (case_id);
create index scenario_sources_document_idx on public.scenario_sources (agency_id, document_id);
create index scenario_sources_form_idx on public.scenario_sources (agency_id, form_id);
create index scenario_sources_procedure_idx on public.scenario_sources (agency_id, procedure_id);

-- ---------------------------------------------------------------------------------------------
-- Assignments
-- ---------------------------------------------------------------------------------------------
create table public.assignments (
  id                  uuid primary key default gen_random_uuid(),
  agency_id           uuid not null references public.agencies (id) on delete cascade,
  title               text not null check (length(btrim(title)) between 1 and 160),
  instructions        text not null default '' check (length(instructions) <= 4000),
  -- identify: the trainee works out which forms the situation needs.
  forms_mode          public.forms_mode not null default 'identify',
  library_open        boolean not null default false,
  tutor_allowed       boolean not null default false,
  time_limit_minutes  integer check (time_limit_minutes between 5 and 600),
  max_attempts        integer check (max_attempts between 1 and 20),
  results             public.results_mode not null default 'after_review',
  -- The scenarios open once its modules and lessons are finished.
  lessons_first       boolean not null default false,
  opens_at            timestamptz,
  due_at              timestamptz,
  archived_at         timestamptz,
  created_by          uuid references public.profiles (id) on delete set null,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (agency_id, id),
  check (due_at is null or opens_at is null or due_at > opens_at),
  -- A closed book means no tutor either.
  check (library_open or not tutor_allowed)
);
create index assignments_agency_idx on public.assignments (agency_id, created_at desc);
create index assignments_created_by_idx on public.assignments (created_by);

create table public.assignment_items (
  id             uuid primary key default gen_random_uuid(),
  agency_id      uuid not null,
  assignment_id  uuid not null,
  module_id      uuid,
  lesson_id      uuid,
  scenario_id    uuid,
  sort_order     integer not null default 0,
  foreign key (agency_id, assignment_id) references public.assignments (agency_id, id) on delete cascade,
  foreign key (agency_id, module_id) references public.modules (agency_id, id) on delete cascade,
  foreign key (agency_id, lesson_id) references public.lessons (agency_id, id) on delete cascade,
  foreign key (agency_id, scenario_id) references public.scenarios (agency_id, id) on delete cascade,
  check (num_nonnulls(module_id, lesson_id, scenario_id) = 1),
  unique (assignment_id, module_id),
  unique (assignment_id, lesson_id),
  unique (assignment_id, scenario_id)
);
create index assignment_items_agency_assignment_idx on public.assignment_items (agency_id, assignment_id);
create index assignment_items_module_idx on public.assignment_items (agency_id, module_id);
create index assignment_items_lesson_idx on public.assignment_items (agency_id, lesson_id);
create index assignment_items_scenario_idx on public.assignment_items (agency_id, scenario_id);

create table public.assignment_categories (
  agency_id      uuid not null,
  assignment_id  uuid not null,
  category_id    uuid not null,
  primary key (assignment_id, category_id),
  foreign key (agency_id, assignment_id) references public.assignments (agency_id, id) on delete cascade,
  foreign key (agency_id, category_id) references public.categories (agency_id, id) on delete cascade
);
create index assignment_categories_agency_idx on public.assignment_categories (agency_id, assignment_id);
create index assignment_categories_category_idx on public.assignment_categories (agency_id, category_id);

create table public.assignment_recipients (
  agency_id      uuid not null,
  assignment_id  uuid not null,
  user_id        uuid not null references public.profiles (id) on delete cascade,
  assigned_by    uuid references public.profiles (id) on delete set null,
  created_at     timestamptz not null default now(),
  primary key (assignment_id, user_id),
  foreign key (agency_id, assignment_id) references public.assignments (agency_id, id) on delete cascade
);
create index assignment_recipients_agency_idx on public.assignment_recipients (agency_id, assignment_id);
create index assignment_recipients_user_idx on public.assignment_recipients (user_id);
create index assignment_recipients_assigned_by_idx on public.assignment_recipients (assigned_by);

-- ---------------------------------------------------------------------------------------------
-- Work
-- ---------------------------------------------------------------------------------------------
-- No cascade from scenarios or assignments: ones people have worked on are archived, not deleted.
-- The rules are copied from the assignment, so changing it doesn't change an attempt that's under way.
create table public.submissions (
  id             uuid primary key default gen_random_uuid(),
  agency_id      uuid not null references public.agencies (id) on delete cascade,
  user_id        uuid not null references public.profiles (id) on delete cascade,
  scenario_id    uuid not null,
  version_id     uuid not null,
  assignment_id  uuid, -- null: practice the trainee chose
  attempt_no     integer not null check (attempt_no > 0),
  status         public.submission_status not null default 'in_progress',
  forms_mode     public.forms_mode not null,
  library_open   boolean not null,
  tutor_allowed  boolean not null,
  results        public.results_mode not null,
  started_at     timestamptz not null default now(),
  deadline_at    timestamptz,
  submitted_at   timestamptz,
  -- { "tasks": { "<task id>": ... }, "notes": [...] }
  work           jsonb not null default '{}'
                   check (jsonb_typeof(work) = 'object' and octet_length(work::text) <= 1000000),
  -- Goes up with every save, so two open tabs can't overwrite each other.
  work_rev       integer not null default 0,
  released_at    timestamptz,
  released_by    uuid references public.profiles (id) on delete set null,
  updated_at     timestamptz not null default now(),
  unique (agency_id, id),
  foreign key (agency_id, scenario_id) references public.scenarios (agency_id, id),
  foreign key (agency_id, version_id) references public.scenario_versions (agency_id, id),
  foreign key (agency_id, assignment_id) references public.assignments (agency_id, id),
  check ((status = 'in_progress') = (submitted_at is null))
);
create unique index submissions_attempt_key
  on public.submissions (user_id, scenario_id, assignment_id, attempt_no) nulls not distinct;
create unique index submissions_one_open
  on public.submissions (user_id, scenario_id, assignment_id) nulls not distinct where status = 'in_progress';
create index submissions_agency_user_idx on public.submissions (agency_id, user_id);
create index submissions_agency_submitted_idx on public.submissions (agency_id, submitted_at desc);
create index submissions_scenario_idx on public.submissions (agency_id, scenario_id);
create index submissions_version_idx on public.submissions (agency_id, version_id);
create index submissions_assignment_idx on public.submissions (agency_id, assignment_id);
create index submissions_released_by_idx on public.submissions (released_by);

create table public.submission_versions (
  id             uuid primary key default gen_random_uuid(),
  agency_id      uuid not null,
  submission_id  uuid not null,
  user_id        uuid not null references public.profiles (id) on delete cascade,
  version_no     integer not null check (version_no > 0),
  responses      jsonb not null check (jsonb_typeof(responses) = 'object'),
  late           boolean not null default false,
  submitted_at   timestamptz not null default now(),
  unique (submission_id, version_no),
  unique (agency_id, id),
  foreign key (agency_id, submission_id) references public.submissions (agency_id, id) on delete cascade
);
create index submission_versions_agency_submission_idx on public.submission_versions (agency_id, submission_id);
create index submission_versions_user_idx on public.submission_versions (user_id);

create table public.submission_grades (
  submission_version_id  uuid primary key,
  agency_id              uuid not null,
  submission_id          uuid not null,
  -- Out of 100, over the tasks that have been scored so far. Null: nothing has.
  percent                numeric(5, 2) check (percent between 0 and 100),
  -- Things a person still has to score.
  waiting                integer not null default 0 check (waiting >= 0),
  -- AI's comments on a whole task, by task id: { "strength", "next" }
  feedback               jsonb not null default '{}' check (jsonb_typeof(feedback) = 'object' and octet_length(feedback::text) <= 40000),
  graded_at              timestamptz not null default now(),
  foreign key (agency_id, submission_version_id) references public.submission_versions (agency_id, id) on delete cascade,
  foreign key (agency_id, submission_id) references public.submissions (agency_id, id) on delete cascade
);
create index submission_grades_agency_version_idx on public.submission_grades (agency_id, submission_version_id);
create index submission_grades_agency_submission_idx on public.submission_grades (agency_id, submission_id);

-- item says what was checked: "form:<id>:<cell>", "offense:<id>", "question:<id>", "criterion:<id>"...
create table public.submission_scores (
  id                     uuid primary key default gen_random_uuid(),
  agency_id              uuid not null,
  submission_id          uuid not null,
  submission_version_id  uuid not null,
  task_id                text not null check (length(task_id) between 1 and 40),
  item                   text not null check (length(item) between 1 and 200),
  label                  text not null check (length(label) between 1 and 600),
  sort_order             integer not null default 0,
  status                 public.score_status not null,
  score                  numeric(8, 2) not null default 0 check (score >= 0),
  max_score              numeric(8, 2) not null check (max_score >= score),
  scored_by              public.scored_by, -- null while it waits for a person
  note                   text not null default '' check (length(note) <= 4000),
  updated_at             timestamptz not null default now(),
  unique (submission_version_id, task_id, item),
  foreign key (agency_id, submission_version_id) references public.submission_versions (agency_id, id) on delete cascade,
  foreign key (agency_id, submission_id) references public.submissions (agency_id, id) on delete cascade,
  check ((status = 'review') = (scored_by is null))
);
create index submission_scores_agency_version_idx on public.submission_scores (agency_id, submission_version_id);
create index submission_scores_agency_submission_idx on public.submission_scores (agency_id, submission_id);

-- ---------------------------------------------------------------------------------------------
-- Who may see what
-- ---------------------------------------------------------------------------------------------
-- SECURITY DEFINER, so policies can look across tables without setting off each other's policies.
create function private.is_assigned(p_assignment uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.assignment_recipients r
    where r.assignment_id = p_assignment and r.user_id = (select auth.uid())
  );
$$;

-- Admins manage every assignment; FTOs the ones they made.
create function private.manages_assignment(p_assignment uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.assignments a
    where a.id = p_assignment
      and (
        private.has_role(a.agency_id, array['admin']::public.member_role[])
        or (a.created_by = (select auth.uid())
            and private.has_role(a.agency_id, array['fto']::public.member_role[]))
      )
  );
$$;

create function private.has_scenario(p_scenario uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.assignment_items i
    join public.assignments a on a.id = i.assignment_id and a.archived_at is null
    join public.assignment_recipients r on r.assignment_id = i.assignment_id
    where i.scenario_id = p_scenario and r.user_id = (select auth.uid())
  ) or exists (
    select 1 from public.submissions s
    where s.scenario_id = p_scenario and s.user_id = (select auth.uid())
  );
$$;

-- Trainees read a version's facts only once they've started working on it.
create function private.has_started(p_version uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.submissions s
    where s.version_id = p_version and s.user_id = (select auth.uid())
  );
$$;

-- The trainee's own results, once they're meant to see them.
create function private.may_see_own_results(p_submission uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.submissions s
    where s.id = p_submission
      and s.user_id = (select auth.uid())
      and s.status = 'submitted'
      and (s.results = 'immediate' or s.released_at is not null)
      and private.is_member(s.agency_id)
  );
$$;

create function private.supervises_submission(p_submission uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.submissions s
    where s.id = p_submission
      and (private.has_role(s.agency_id, array['admin']::public.member_role[])
           or private.is_fto_of(s.agency_id, s.user_id))
  );
$$;

revoke all on function
  private.is_assigned(uuid), private.manages_assignment(uuid), private.has_scenario(uuid),
  private.has_started(uuid), private.may_see_own_results(uuid), private.supervises_submission(uuid)
from public;
grant execute on function
  private.is_assigned(uuid), private.manages_assignment(uuid), private.has_scenario(uuid),
  private.has_started(uuid), private.may_see_own_results(uuid), private.supervises_submission(uuid)
to authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['report_types', 'video_assets', 'scenarios', 'scenario_plans', 'scenario_versions',
                           'scenario_keys', 'assignments', 'submissions', 'submission_scores']
  loop
    execute format(
      'create trigger %I before update on public.%I for each row execute function private.set_updated_at()',
      t || '_updated_at', t);
  end loop;
end;
$$;

create function private.video_assets_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.attested_by := coalesce((select auth.uid()), new.attested_by);
    new.attested_at := now();
    return new;
  end if;
  if (new.agency_id, new.storage_path, new.file_name, new.mime_type, new.size_bytes, new.attested_at)
     is distinct from (old.agency_id, old.storage_path, old.file_name, old.mime_type, old.size_bytes, old.attested_at)
     or (new.attested_by is distinct from old.attested_by and new.attested_by is not null) then
    raise exception 'Upload the video again to change its file' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger video_assets_guard before insert or update on public.video_assets
  for each row execute function private.video_assets_guard();

-- What's published changes only with the right to publish, as with lessons.
create function private.scenarios_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if old.current_version_id is not null and current_user <> 'service_role'
       and not private.can_publish(old.agency_id)
       and exists (select 1 from public.agencies a where a.id = old.agency_id) then
      raise exception 'Only someone who can publish may delete a published scenario' using errcode = '42501';
    end if;
    return old;
  end if;
  if tg_op = 'UPDATE' then
    if new.agency_id <> old.agency_id then
      raise exception 'A scenario can''t move to another agency' using errcode = '42501';
    end if;
    if (old.current_version_id is not null or new.current_version_id is not null)
       and current_user <> 'service_role' and not private.can_publish(new.agency_id) then
      raise exception 'Only someone who can publish may change a published scenario' using errcode = '42501';
    end if;
  end if;
  if new.current_version_id is not null
     and new.current_version_id is distinct from (case when tg_op = 'UPDATE' then old.current_version_id end)
     and not exists (
       select 1 from public.scenario_versions v
       where v.id = new.current_version_id and v.scenario_id = new.id and v.status = 'published'
     ) then
    raise exception 'The current version must be a published version of this scenario' using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger scenarios_guard before insert or update or delete on public.scenarios
  for each row execute function private.scenarios_guard();

create function private.scenario_versions_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if old.status <> 'draft' and exists (select 1 from public.scenarios s where s.id = old.scenario_id) then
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
  if new.scenario_id <> old.scenario_id or new.agency_id <> old.agency_id then
    raise exception 'A version can''t move to another scenario' using errcode = '42501';
  end if;
  -- Deleting footage clears its link here, which is allowed at any time. So does deleting an account.
  if old.status <> 'draft' and new.status = old.status
     and (to_jsonb(new) - array['video_id', 'published_by', 'created_by', 'updated_at'])
         = (to_jsonb(old) - array['video_id', 'published_by', 'created_by', 'updated_at'])
     and (new.video_id is null or new.video_id = old.video_id)
     and (new.published_by is null or new.published_by = old.published_by)
     and (new.created_by is null or new.created_by = old.created_by) then
    return new;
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
create trigger scenario_versions_guard before insert or update or delete on public.scenario_versions
  for each row execute function private.scenario_versions_guard();

create function private.scenario_parts_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_status public.scenario_version_status;
begin
  select v.status into v_status
  from public.scenario_versions v
  where v.id = case when tg_op = 'DELETE' then old.version_id else new.version_id end;
  if tg_op = 'DELETE' then
    if v_status is not null and v_status <> 'draft' then
      raise exception 'A published scenario''s answers and sources can''t change' using errcode = '42501';
    end if;
    return old;
  end if;
  if tg_op = 'UPDATE' and tg_table_name = 'scenario_sources'
     and (to_jsonb(new) - array['law_section_id', 'case_id', 'document_id', 'form_id', 'procedure_id'])
         = (to_jsonb(old) - array['law_section_id', 'case_id', 'document_id', 'form_id', 'procedure_id']) then
    return new;
  end if;
  if v_status is distinct from 'draft' then
    raise exception 'A published scenario''s answers and sources can''t change' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger scenario_keys_guard before insert or update or delete on public.scenario_keys
  for each row execute function private.scenario_parts_guard();
create trigger scenario_sources_guard before insert or update or delete on public.scenario_sources
  for each row execute function private.scenario_parts_guard();

-- A scenario that's newly available in a category joins the assignments that asked for new ones. Not when
-- it's only edited, so one that someone took out of an assignment stays out.
create function private.scenarios_join_assignments()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.current_version_id is null or new.archived_at is not null or new.pool <> 'test' or new.category_id is null then
    return null;
  end if;
  if old.current_version_id is not null and old.archived_at is null and old.pool = 'test'
     and old.category_id is not distinct from new.category_id then
    return null;
  end if;
  insert into public.assignment_items (agency_id, assignment_id, scenario_id, sort_order)
  select a.agency_id, a.id, new.id,
         coalesce((select max(i.sort_order) + 1 from public.assignment_items i where i.assignment_id = a.id), 0)
  from public.assignment_categories c
  join public.assignments a on a.id = c.assignment_id
  where c.category_id = new.category_id and a.agency_id = new.agency_id
    and a.archived_at is null and (a.due_at is null or a.due_at > now())
  on conflict do nothing;
  return null;
end;
$$;
create trigger scenarios_join_assignments after update on public.scenarios
  for each row execute function private.scenarios_join_assignments();

create function private.assignments_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.agency_id <> old.agency_id or new.created_by is distinct from old.created_by and new.created_by is not null then
    raise exception 'An assignment stays with its agency and whoever made it' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger assignments_guard before update on public.assignments
  for each row execute function private.assignments_guard();

create function private.assignment_recipients_validate()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.memberships m
    where m.agency_id = new.agency_id and m.user_id = new.user_id and m.role = 'trainee' and m.status <> 'disabled'
  ) then
    raise exception 'Work can only be assigned to trainees of this agency' using errcode = '22023';
  end if;
  new.assigned_by := coalesce((select auth.uid()), new.assigned_by);
  return new;
end;
$$;
create trigger assignment_recipients_validate before insert on public.assignment_recipients
  for each row execute function private.assignment_recipients_validate();

-- ---------------------------------------------------------------------------------------------
-- Privileges and row-level security
-- ---------------------------------------------------------------------------------------------
grant select, insert, update, delete on
  public.report_types, public.video_assets, public.scenarios, public.scenario_plans, public.scenario_events,
  public.scenario_objectives, public.scenario_versions, public.scenario_keys, public.scenario_sources,
  public.assignments, public.assignment_items, public.assignment_categories
to authenticated;
grant select, insert, delete on public.assignment_recipients to authenticated;
grant select on
  public.video_access_log, public.submissions, public.submission_versions, public.submission_grades,
  public.submission_scores
to authenticated;

do $$
declare t text;
begin
  foreach t in array array[
    'report_types', 'video_assets', 'video_access_log', 'scenarios', 'scenario_plans', 'scenario_events',
    'scenario_objectives', 'scenario_versions', 'scenario_keys', 'scenario_sources', 'assignments',
    'assignment_items', 'assignment_categories', 'assignment_recipients', 'submissions', 'submission_versions',
    'submission_grades', 'submission_scores']
  loop
    execute format('grant all on public.%I to service_role', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('alter table public.%I enable row level security', t);
  end loop;
end;
$$;

-- Staff (admins, FTOs) read these; trainees never do.
do $$
declare t text;
begin
  foreach t in array array['report_types', 'video_assets', 'scenario_plans', 'scenario_events',
                           'scenario_objectives', 'scenario_keys', 'scenario_sources']
  loop
    execute format(
      'create policy %I on public.%I for select to authenticated '
      'using (private.has_role(agency_id, array[''admin'', ''fto'']::public.member_role[]))',
      t || '_select', t);
  end loop;
end;
$$;

-- Admins write report types and footage. Admins and FTOs write scenarios; the triggers protect what's
-- published.
do $$
declare
  t text;
  v_roles text;
begin
  foreach t in array array['report_types', 'video_assets', 'scenarios', 'scenario_plans', 'scenario_events',
                           'scenario_objectives', 'scenario_versions', 'scenario_keys', 'scenario_sources']
  loop
    v_roles := case when t in ('report_types', 'video_assets') then '{admin}' else '{admin,fto}' end;
    execute format(
      'create policy %I on public.%I for insert to authenticated '
      'with check (private.has_role(agency_id, %L::public.member_role[]))', t || '_insert', t, v_roles);
    execute format(
      'create policy %I on public.%I for update to authenticated '
      'using (private.has_role(agency_id, %L::public.member_role[])) '
      'with check (private.has_role(agency_id, %L::public.member_role[]))', t || '_update', t, v_roles, v_roles);
    execute format(
      'create policy %I on public.%I for delete to authenticated '
      'using (private.has_role(agency_id, %L::public.member_role[]))', t || '_delete', t, v_roles);
  end loop;
end;
$$;

create policy video_access_log_select on public.video_access_log for select to authenticated
  using (private.has_role(agency_id, array['admin']::public.member_role[]));

-- Trainees see that a scenario exists when it's published practice or they've been given it.
create policy scenarios_select on public.scenarios for select to authenticated
  using (
    private.has_role(agency_id, array['admin', 'fto']::public.member_role[])
    or (
      private.is_member(agency_id)
      and (
        (pool = 'practice' and current_version_id is not null and archived_at is null)
        or private.has_scenario(id)
      )
    )
  );
create policy scenario_versions_select on public.scenario_versions for select to authenticated
  using (
    private.has_role(agency_id, array['admin', 'fto']::public.member_role[])
    or (status <> 'draft' and private.is_member(agency_id) and private.has_started(id))
  );

create policy assignments_select on public.assignments for select to authenticated
  using (
    private.has_role(agency_id, array['admin', 'fto']::public.member_role[])
    or (archived_at is null and private.is_member(agency_id) and private.is_assigned(id))
  );
create policy assignments_insert on public.assignments for insert to authenticated
  with check (
    created_by = (select auth.uid())
    and private.has_role(agency_id, array['admin', 'fto']::public.member_role[])
  );
create policy assignments_update on public.assignments for update to authenticated
  using (
    private.has_role(agency_id, array['admin']::public.member_role[])
    or (created_by = (select auth.uid()) and private.has_role(agency_id, array['fto']::public.member_role[]))
  )
  with check (private.has_role(agency_id, array['admin', 'fto']::public.member_role[]));
create policy assignments_delete on public.assignments for delete to authenticated
  using (
    private.has_role(agency_id, array['admin']::public.member_role[])
    or (created_by = (select auth.uid()) and private.has_role(agency_id, array['fto']::public.member_role[]))
  );

do $$
declare t text;
begin
  foreach t in array array['assignment_items', 'assignment_categories']
  loop
    execute format(
      'create policy %I on public.%I for select to authenticated using ('
      'private.has_role(agency_id, array[''admin'', ''fto'']::public.member_role[]) '
      'or (private.is_member(agency_id) and private.is_assigned(assignment_id)))', t || '_select', t);
    execute format(
      'create policy %I on public.%I for insert to authenticated with check (private.manages_assignment(assignment_id))',
      t || '_insert', t);
    execute format(
      'create policy %I on public.%I for update to authenticated using (private.manages_assignment(assignment_id)) '
      'with check (private.manages_assignment(assignment_id))', t || '_update', t);
    execute format(
      'create policy %I on public.%I for delete to authenticated using (private.manages_assignment(assignment_id))',
      t || '_delete', t);
  end loop;
end;
$$;

-- FTOs assign to their own trainees only.
create policy assignment_recipients_select on public.assignment_recipients for select to authenticated
  using (
    (user_id = (select auth.uid()) and private.is_member(agency_id))
    or private.has_role(agency_id, array['admin']::public.member_role[])
    or private.is_fto_of(agency_id, user_id)
  );
create policy assignment_recipients_insert on public.assignment_recipients for insert to authenticated
  with check (
    private.manages_assignment(assignment_id)
    and (private.has_role(agency_id, array['admin']::public.member_role[]) or private.is_fto_of(agency_id, user_id))
  );
create policy assignment_recipients_delete on public.assignment_recipients for delete to authenticated
  using (
    private.manages_assignment(assignment_id)
    and (private.has_role(agency_id, array['admin']::public.member_role[]) or private.is_fto_of(agency_id, user_id))
  );

-- Work: the trainee, their agency's admins and their own FTO. No direct writes.
create policy submissions_select on public.submissions for select to authenticated
  using (
    (user_id = (select auth.uid()) and private.is_member(agency_id))
    or private.has_role(agency_id, array['admin']::public.member_role[])
    or private.is_fto_of(agency_id, user_id)
  );
create policy submission_versions_select on public.submission_versions for select to authenticated
  using (
    (user_id = (select auth.uid()) and private.is_member(agency_id))
    or private.has_role(agency_id, array['admin']::public.member_role[])
    or private.is_fto_of(agency_id, user_id)
  );
create policy submission_grades_select on public.submission_grades for select to authenticated
  using (private.supervises_submission(submission_id) or private.may_see_own_results(submission_id));
create policy submission_scores_select on public.submission_scores for select to authenticated
  using (private.supervises_submission(submission_id) or private.may_see_own_results(submission_id));

-- ---------------------------------------------------------------------------------------------
-- Editing scenarios (SECURITY INVOKER, so RLS and the triggers decide)
-- ---------------------------------------------------------------------------------------------
create function public.create_scenario_draft(p_scenario_id uuid)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_scenario public.scenarios;
  v_source public.scenario_versions;
  v_new_id uuid;
begin
  select id into v_new_id from public.scenario_versions where scenario_id = p_scenario_id and status = 'draft';
  if found then
    return v_new_id;
  end if;
  select * into v_scenario from public.scenarios where id = p_scenario_id;
  if not found then
    raise exception 'Scenario not found' using errcode = 'P0002';
  end if;
  select * into v_source from public.scenario_versions where scenario_id = p_scenario_id and status = 'published';

  insert into public.scenario_versions (agency_id, scenario_id, version_no, content, video_id, ai_generated, created_by)
  values (
    v_scenario.agency_id, v_scenario.id,
    coalesce((select max(version_no) from public.scenario_versions where scenario_id = p_scenario_id), 0) + 1,
    coalesce(v_source.content, '{}'), v_source.video_id, coalesce(v_source.ai_generated, false), (select auth.uid()))
  returning id into v_new_id;
  insert into public.scenario_keys (version_id, agency_id, keys)
  values (
    v_new_id, v_scenario.agency_id,
    coalesce((select k.keys from public.scenario_keys k where k.version_id = v_source.id), '{}'));
  insert into public.scenario_sources (
    agency_id, version_id, kind, ref, label, excerpt, law_section_id, case_id, document_id, form_id,
    procedure_id, body_hash)
  select agency_id, v_new_id, kind, ref, label, excerpt, law_section_id, case_id, document_id, form_id,
         procedure_id, body_hash
  from public.scenario_sources
  where version_id = v_source.id;
  return v_new_id;
end;
$$;

create function public.save_scenario_draft(
  p_version_id    uuid,
  p_content       jsonb,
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
  v_version public.scenario_versions;
begin
  select * into v_version from public.scenario_versions where id = p_version_id for update;
  if not found then
    raise exception 'Scenario version not found' using errcode = 'P0002';
  end if;
  if v_version.status <> 'draft' then
    raise exception 'Only a draft can be edited' using errcode = '42501';
  end if;
  update public.scenario_versions
     set content = p_content,
         video_id = case when p_content #>> '{media,type}' = 'footage' then nullif(p_content #>> '{media,videoId}', '')::uuid end,
         ai_generated = coalesce(p_ai_generated, ai_generated)
   where id = p_version_id;
  insert into public.scenario_keys (version_id, agency_id, keys, review_notes)
  values (p_version_id, v_version.agency_id, p_keys, coalesce(p_review_notes, '{}'))
  on conflict (version_id) do update
    set keys = excluded.keys,
        review_notes = coalesce(p_review_notes, scenario_keys.review_notes);
  delete from public.scenario_sources where version_id = p_version_id;
  insert into public.scenario_sources (
    agency_id, version_id, kind, ref, label, excerpt, law_section_id, case_id, document_id, form_id,
    procedure_id, body_hash)
  select v_version.agency_id, p_version_id, s.kind, s.ref, s.label, coalesce(s.excerpt, ''),
         s.law_section_id, s.case_id, s.document_id, s.form_id, s.procedure_id, s.body_hash
  from jsonb_to_recordset(p_sources) as s(
    kind public.lesson_source_kind, ref text, label text, excerpt text, law_section_id uuid,
    case_id uuid, document_id uuid, form_id uuid, procedure_id uuid, body_hash text);
end;
$$;

-- Publishes a draft. Anyone already working on the version before it finishes on that one.
create function public.publish_scenario(p_version_id uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_version public.scenario_versions;
begin
  select * into v_version from public.scenario_versions where id = p_version_id for update;
  if not found then
    raise exception 'Scenario version not found' using errcode = 'P0002';
  end if;
  if v_version.status <> 'draft' then
    raise exception 'Only a draft can be published' using errcode = '22023';
  end if;
  if coalesce(jsonb_array_length(v_version.content -> 'tasks'), 0) = 0 then
    raise exception 'Add a task before publishing' using errcode = '22023';
  end if;
  update public.scenario_versions set status = 'retired'
   where scenario_id = v_version.scenario_id and status = 'published';
  update public.scenario_versions
     set status = 'published', published_at = now(), published_by = (select auth.uid())
   where id = p_version_id;
  update public.scenarios set current_version_id = p_version_id where id = v_version.scenario_id;
end;
$$;

-- Creates or changes an assignment with everything in it, in one transaction. Null id: a new one. Someone
-- else's trainees that an FTO can't see stay as they are.
create function public.save_assignment(
  p_assignment_id uuid, p_agency_id uuid, p_details jsonb, p_items jsonb, p_category_ids uuid[], p_recipient_ids uuid[])
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id uuid := p_assignment_id;
begin
  if v_id is null then
    insert into public.assignments (
      agency_id, title, instructions, forms_mode, library_open, tutor_allowed, time_limit_minutes, max_attempts,
      results, lessons_first, opens_at, due_at, created_by)
    select p_agency_id, d.title, d.instructions, d.forms_mode, d.library_open, d.tutor_allowed, d.time_limit_minutes,
           d.max_attempts, d.results, d.lessons_first, d.opens_at, d.due_at, (select auth.uid())
    from jsonb_to_record(p_details) as d(
      title text, instructions text, forms_mode public.forms_mode, library_open boolean, tutor_allowed boolean,
      time_limit_minutes integer, max_attempts integer, results public.results_mode, lessons_first boolean,
      opens_at timestamptz, due_at timestamptz)
    returning id into v_id;
  else
    update public.assignments a
       set title = d.title, instructions = d.instructions, forms_mode = d.forms_mode, library_open = d.library_open,
           tutor_allowed = d.tutor_allowed, time_limit_minutes = d.time_limit_minutes, max_attempts = d.max_attempts,
           results = d.results, lessons_first = d.lessons_first, opens_at = d.opens_at, due_at = d.due_at
      from jsonb_to_record(p_details) as d(
        title text, instructions text, forms_mode public.forms_mode, library_open boolean, tutor_allowed boolean,
        time_limit_minutes integer, max_attempts integer, results public.results_mode, lessons_first boolean,
        opens_at timestamptz, due_at timestamptz)
     where a.id = p_assignment_id and a.agency_id = p_agency_id
    returning a.id into v_id;
    if v_id is null then
      raise exception 'Only an admin or whoever made this assignment can change it' using errcode = '42501';
    end if;
  end if;

  delete from public.assignment_items where assignment_id = v_id;
  insert into public.assignment_items (agency_id, assignment_id, module_id, lesson_id, scenario_id, sort_order)
  select p_agency_id, v_id, i.module_id, i.lesson_id, i.scenario_id, i.sort_order
  from jsonb_to_recordset(p_items) as i(module_id uuid, lesson_id uuid, scenario_id uuid, sort_order integer);
  delete from public.assignment_categories where assignment_id = v_id;
  insert into public.assignment_categories (agency_id, assignment_id, category_id)
  select p_agency_id, v_id, c from unnest(p_category_ids) as c;
  delete from public.assignment_recipients where assignment_id = v_id and user_id <> all (p_recipient_ids);
  insert into public.assignment_recipients (agency_id, assignment_id, user_id)
  select p_agency_id, v_id, r from unnest(p_recipient_ids) as r
  where not exists (select 1 from public.assignment_recipients x where x.assignment_id = v_id and x.user_id = r);
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Doing the work (SECURITY DEFINER: trainees have no write access, these check everything)
-- ---------------------------------------------------------------------------------------------
-- Lessons of an assignment the trainee hasn't finished. Ones that were unpublished don't count.
create function private.lessons_left(p_assignment uuid, p_user uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer
  from public.lessons l
  join public.modules m on m.id = l.module_id
  where l.current_version_id is not null and l.archived_at is null and m.status = 'published'
    and exists (
      select 1 from public.assignment_items i
      where i.assignment_id = p_assignment and (i.lesson_id = l.id or i.module_id = l.module_id)
    )
    and not exists (
      select 1 from public.lesson_progress p where p.user_id = p_user and p.lesson_id = l.id
    );
$$;
revoke all on function private.lessons_left(uuid, uuid) from public;

-- Starts an attempt, or returns the one that's already open. Without an assignment: practice.
create function public.start_submission(p_scenario_id uuid, p_assignment_id uuid default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_scenario public.scenarios;
  v_assignment public.assignments;
  v_open uuid;
  v_tries integer;
  v_id uuid;
begin
  select * into v_scenario from public.scenarios where id = p_scenario_id;
  if v_user is null or not found or not private.is_member(v_scenario.agency_id) then
    raise exception 'Scenario not found' using errcode = 'P0002';
  end if;
  -- One start at a time, so a double click can't open two attempts.
  perform pg_advisory_xact_lock(hashtextextended(v_user::text || p_scenario_id::text, 0));

  if p_assignment_id is not null then
    select * into v_assignment from public.assignments
     where id = p_assignment_id and agency_id = v_scenario.agency_id and archived_at is null;
    if not found or not private.is_assigned(p_assignment_id)
       or not exists (select 1 from public.assignment_items i
                      where i.assignment_id = p_assignment_id and i.scenario_id = p_scenario_id) then
      raise exception 'That isn''t assigned to you any more' using errcode = 'P0002';
    end if;
  end if;

  select s.id into v_open from public.submissions s
   where s.user_id = v_user and s.scenario_id = p_scenario_id
     and s.assignment_id is not distinct from p_assignment_id and s.status = 'in_progress';
  if found then
    return v_open;
  end if;

  if v_scenario.current_version_id is null or v_scenario.archived_at is not null then
    raise exception 'This scenario isn''t available any more' using errcode = '22023';
  end if;
  if p_assignment_id is null then
    if v_scenario.pool <> 'practice' then
      raise exception 'This scenario isn''t available for practice' using errcode = '22023';
    end if;
  else
    if v_assignment.opens_at > now() then
      raise exception 'This assignment isn''t open yet' using errcode = '22023';
    end if;
    if v_assignment.lessons_first and private.lessons_left(p_assignment_id, v_user) > 0 then
      raise exception 'Finish the assignment''s lessons first' using errcode = '22023';
    end if;
  end if;

  select count(*) into v_tries from public.submissions s
   where s.user_id = v_user and s.scenario_id = p_scenario_id and s.assignment_id is not distinct from p_assignment_id;
  if v_tries >= v_assignment.max_attempts then
    raise exception 'You''ve used all your attempts at this scenario' using errcode = '22023';
  end if;

  insert into public.submissions (
    agency_id, user_id, scenario_id, version_id, assignment_id, attempt_no, forms_mode, library_open,
    tutor_allowed, results, deadline_at)
  values (
    v_scenario.agency_id, v_user, p_scenario_id, v_scenario.current_version_id, p_assignment_id, v_tries + 1,
    coalesce(v_assignment.forms_mode, 'shown'), coalesce(v_assignment.library_open, true),
    coalesce(v_assignment.tutor_allowed, true), coalesce(v_assignment.results, 'immediate'),
    now() + make_interval(mins => v_assignment.time_limit_minutes))
  returning id into v_id;
  return v_id;
end;
$$;

-- Saves unfinished work. The last save can arrive a little after the clock runs out.
create function public.save_submission_work(p_submission_id uuid, p_work jsonb, p_rev integer)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_submission public.submissions;
begin
  select * into v_submission from public.submissions
   where id = p_submission_id and user_id = (select auth.uid()) for update;
  if not found or not private.is_member(v_submission.agency_id) then
    raise exception 'This work isn''t there any more' using errcode = 'P0002';
  end if;
  if v_submission.status <> 'in_progress' then
    raise exception 'This has already been handed in' using errcode = '22023';
  end if;
  if now() > v_submission.deadline_at + interval '30 seconds' then
    raise exception 'Time is up' using errcode = '22023';
  end if;
  if v_submission.work_rev <> p_rev then
    raise exception 'This was changed in another window. Reload the page to get the newest work' using errcode = '22023';
  end if;
  update public.submissions set work = p_work, work_rev = work_rev + 1 where id = p_submission_id;
  return p_rev + 1;
end;
$$;

-- Hands in what's saved. Staff can do it for a trainee whose time ran out.
create function public.hand_in_submission(p_submission_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_submission public.submissions;
  v_due timestamptz;
  v_id uuid;
begin
  select * into v_submission from public.submissions where id = p_submission_id for update;
  if not found or not (
    (v_submission.user_id = (select auth.uid()) and private.is_member(v_submission.agency_id))
    or (v_submission.deadline_at < now() and private.supervises_submission(p_submission_id))
  ) then
    raise exception 'This work isn''t there any more' using errcode = 'P0002';
  end if;
  if v_submission.status <> 'in_progress' then
    raise exception 'This has already been handed in' using errcode = '22023';
  end if;
  select a.due_at into v_due from public.assignments a where a.id = v_submission.assignment_id;
  insert into public.submission_versions (agency_id, submission_id, user_id, version_no, responses, late)
  values (
    v_submission.agency_id, v_submission.id, v_submission.user_id,
    coalesce((select max(version_no) from public.submission_versions where submission_id = p_submission_id), 0) + 1,
    v_submission.work,
    -- Work collected after its time ran out was finished at the deadline.
    coalesce(least(now(), v_submission.deadline_at) > v_due, false))
  returning id into v_id;
  update public.submissions set status = 'submitted', submitted_at = now() where id = p_submission_id;
  return v_id;
end;
$$;

-- Shows or hides a trainee's results.
create function public.release_results(p_submission_id uuid, p_release boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.supervises_submission(p_submission_id) then
    raise exception 'This work isn''t there any more' using errcode = 'P0002';
  end if;
  update public.submissions
     set released_at = case when p_release then coalesce(released_at, now()) end,
         released_by = case when p_release then coalesce(released_by, (select auth.uid())) end
   where id = p_submission_id and status = 'submitted';
  if not found then
    raise exception 'This hasn''t been handed in yet' using errcode = '22023';
  end if;
end;
$$;

-- Stores what the server worked out, all or nothing. Scores a person gave are kept.
create function public.save_submission_scores(
  p_submission_version_id uuid, p_scores jsonb, p_percent numeric, p_waiting integer, p_feedback jsonb default '{}')
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_version public.submission_versions;
begin
  select * into v_version from public.submission_versions where id = p_submission_version_id for update;
  if not found then
    raise exception 'Submission not found' using errcode = 'P0002';
  end if;
  delete from public.submission_scores
   where submission_version_id = p_submission_version_id and scored_by is distinct from 'reviewer';
  insert into public.submission_scores (
    agency_id, submission_id, submission_version_id, task_id, item, label, sort_order, status, score, max_score,
    scored_by, note)
  select v_version.agency_id, v_version.submission_id, v_version.id, s.task_id, s.item, s.label, s.sort_order,
         s.status, s.score, s.max_score, s.scored_by, coalesce(s.note, '')
  from jsonb_to_recordset(p_scores) as s(
    task_id text, item text, label text, sort_order integer, status public.score_status, score numeric,
    max_score numeric, scored_by public.scored_by, note text)
  on conflict (submission_version_id, task_id, item) do nothing;
  insert into public.submission_grades (submission_version_id, agency_id, submission_id, percent, waiting, feedback)
  values (p_submission_version_id, v_version.agency_id, v_version.submission_id, p_percent, p_waiting, p_feedback)
  on conflict (submission_version_id) do update
    set percent = excluded.percent, waiting = excluded.waiting, feedback = excluded.feedback, graded_at = now();
end;
$$;

revoke all on function
  public.create_scenario_draft(uuid),
  public.save_scenario_draft(uuid, jsonb, jsonb, jsonb, boolean, text[]),
  public.publish_scenario(uuid),
  public.save_assignment(uuid, uuid, jsonb, jsonb, uuid[], uuid[]),
  public.start_submission(uuid, uuid),
  public.save_submission_work(uuid, jsonb, integer),
  public.hand_in_submission(uuid),
  public.release_results(uuid, boolean),
  public.save_submission_scores(uuid, jsonb, numeric, integer, jsonb)
from public, anon, authenticated;
grant execute on function
  public.create_scenario_draft(uuid),
  public.save_scenario_draft(uuid, jsonb, jsonb, jsonb, boolean, text[]),
  public.publish_scenario(uuid),
  public.save_assignment(uuid, uuid, jsonb, jsonb, uuid[], uuid[]),
  public.start_submission(uuid, uuid),
  public.save_submission_work(uuid, jsonb, integer),
  public.hand_in_submission(uuid),
  public.release_results(uuid, boolean)
to authenticated;
grant execute on function public.save_submission_scores(uuid, jsonb, numeric, integer, jsonb) to service_role;

-- ---------------------------------------------------------------------------------------------
-- Storage: private bucket `footage`, one top-level folder per agency id
-- ---------------------------------------------------------------------------------------------
-- No size limit of its own: the project's limit applies (50 MB on Supabase's free plan). Only admins touch
-- the files. Everyone else plays them through links the server makes, which last a few hours and are logged.
insert into storage.buckets (id, name, public, allowed_mime_types)
values ('footage', 'footage', false, array['video/mp4', 'video/webm', 'video/quicktime'])
on conflict (id) do nothing;

create policy footage_objects_select on storage.objects for select to authenticated
  using (bucket_id = 'footage' and private.has_role(private.storage_agency(name), array['admin']::public.member_role[]));
create policy footage_objects_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'footage' and private.has_role(private.storage_agency(name), array['admin']::public.member_role[]));
create policy footage_objects_delete on storage.objects for delete to authenticated
  using (bucket_id = 'footage' and private.has_role(private.storage_agency(name), array['admin']::public.member_role[]));
