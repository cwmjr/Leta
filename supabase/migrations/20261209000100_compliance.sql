-- LETA phase 8: checking lessons and scenarios against the law, cases and the agency's policy.
--
--   content_checks     one check of one exact text of a lesson or scenario
--     content_findings what it found, each with the words it's about and the words of the source
--
-- A check belongs to the text it looked at (content_hash), so any edit makes it out of date. So does a change
-- to a statute, case, document, procedure or form the text relies on: triggers here mark the checks of every
-- dependent, in every agency when the source is shared.
--
-- Publishing is refused while a serious finding is open, unless whoever publishes gives a reason, which stays
-- with the version. So are new public links. Findings come from the server; staff who may publish decide.

create type public.check_status as enum ('running', 'done', 'failed');
create type public.finding_severity as enum ('high', 'medium', 'low');
create type public.finding_status as enum ('open', 'dismissed', 'legal_review');

create table public.content_checks (
  id                   uuid primary key default gen_random_uuid(),
  agency_id            uuid not null,
  lesson_id            uuid,
  lesson_version_id    uuid,
  scenario_id          uuid,
  scenario_version_id  uuid,
  content_hash         text not null check (length(content_hash) = 32),
  status               public.check_status not null default 'running',
  reason               text not null check (reason in ('written', 'publish', 'asked', 'source_changed')),
  -- How many passages of law, cases and policy it was held against, and what was left out.
  sources_checked      integer not null default 0 check (sources_checked >= 0),
  note                 text not null default '' check (length(note) <= 2000),
  error                text check (length(error) <= 1000),
  -- A source that changed since. Null: nothing has.
  outdated_by          text check (length(outdated_by) <= 400),
  outdated_at          timestamptz,
  started_by           uuid references public.profiles (id) on delete set null, -- null: the server
  started_at           timestamptz not null default now(),
  finished_at          timestamptz,
  unique (agency_id, id),
  foreign key (agency_id, lesson_id) references public.lessons (agency_id, id) on delete cascade,
  foreign key (agency_id, lesson_version_id) references public.lesson_versions (agency_id, id) on delete cascade,
  foreign key (agency_id, scenario_id) references public.scenarios (agency_id, id) on delete cascade,
  foreign key (agency_id, scenario_version_id) references public.scenario_versions (agency_id, id) on delete cascade,
  check ((lesson_id is null) = (lesson_version_id is null) and (scenario_id is null) = (scenario_version_id is null)),
  check (num_nonnulls(lesson_id, scenario_id) = 1),
  check ((status = 'running') = (finished_at is null)),
  check ((outdated_by is null) = (outdated_at is null))
);
create index content_checks_lesson_idx on public.content_checks (agency_id, lesson_id, content_hash);
create index content_checks_lesson_version_idx on public.content_checks (agency_id, lesson_version_id);
create index content_checks_scenario_idx on public.content_checks (agency_id, scenario_id, content_hash);
create index content_checks_scenario_version_idx on public.content_checks (agency_id, scenario_version_id);
create index content_checks_started_by_idx on public.content_checks (started_by);
create index content_checks_outdated_idx on public.content_checks (outdated_at) where outdated_at is not null;

create table public.content_findings (
  id              uuid primary key default gen_random_uuid(),
  agency_id       uuid not null,
  check_id        uuid not null,
  kind            text not null check (kind in (
                    'statute_conflict', 'case_law_conflict', 'policy_conflict', 'internal_inconsistency',
                    'outdated_source', 'missing_authority', 'outside_training_set', 'unverified_suggestion')),
  severity        public.finding_severity not null,
  -- The block or task it's in.
  part_id         text not null check (length(part_id) <= 60),
  part_label      text not null default '' check (length(part_label) <= 200),
  -- The content's own words. Empty when something is missing.
  quote           text not null default '' check (length(quote) <= 4000),
  problem         text not null check (length(btrim(problem)) between 1 and 4000),
  suggestion      text not null default '' check (length(suggestion) <= 4000),
  -- What to put in place of the quote, when that's all it takes.
  replacement     text check (length(replacement) <= 8000),
  source_label    text not null default '' check (length(source_label) <= 400),
  source_quote    text not null default '' check (length(source_quote) <= 4000),
  law_section_id  uuid references public.law_sections (id) on delete set null,
  case_id         uuid references public.case_law (id) on delete set null,
  document_id     uuid,
  procedure_id    uuid,
  sort_order      integer not null default 0,
  status          public.finding_status not null default 'open',
  note            text not null default '' check (length(note) <= 2000),
  resolved_by     uuid references public.profiles (id) on delete set null,
  resolved_at     timestamptz,
  foreign key (agency_id, check_id) references public.content_checks (agency_id, id) on delete cascade,
  foreign key (agency_id, document_id)
    references public.standards_documents (agency_id, id) on delete set null (document_id),
  foreign key (agency_id, procedure_id)
    references public.procedures (agency_id, id) on delete set null (procedure_id),
  check ((status = 'open') = (resolved_at is null)),
  check (status = 'open' or btrim(note) <> '')
);
create index content_findings_check_idx on public.content_findings (agency_id, check_id);
create index content_findings_law_idx on public.content_findings (law_section_id);
create index content_findings_case_idx on public.content_findings (case_id);
create index content_findings_document_idx on public.content_findings (agency_id, document_id);
create index content_findings_procedure_idx on public.content_findings (agency_id, procedure_id);
create index content_findings_resolved_by_idx on public.content_findings (resolved_by);

-- Why it was published although a serious finding was open, or without a check.
alter table public.lesson_versions add column publish_note text not null default '' check (length(publish_note) <= 2000);
alter table public.scenario_versions add column publish_note text not null default '' check (length(publish_note) <= 2000);

-- ---------------------------------------------------------------------------------------------
-- Privileges and row-level security: staff read, the server and the functions below write
-- ---------------------------------------------------------------------------------------------
revoke all on public.content_checks, public.content_findings from anon, authenticated;
grant select on public.content_checks, public.content_findings to authenticated;
grant all on public.content_checks, public.content_findings to service_role;
alter table public.content_checks enable row level security;
alter table public.content_findings enable row level security;
create policy content_checks_select on public.content_checks for select to authenticated
  using (private.has_role(agency_id, array['admin', 'fto']::public.member_role[]));
create policy content_findings_select on public.content_findings for select to authenticated
  using (private.has_role(agency_id, array['admin', 'fto']::public.member_role[]));

-- ---------------------------------------------------------------------------------------------
-- What a check is about
-- ---------------------------------------------------------------------------------------------
create function private.lesson_hash(p_version uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select md5(v.blocks::text || coalesce(k.keys::text, ''))
  from public.lesson_versions v left join public.lesson_keys k on k.version_id = v.id
  where v.id = p_version;
$$;

create function private.scenario_hash(p_version uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select md5(v.content::text || coalesce(k.keys::text, ''))
  from public.scenario_versions v left join public.scenario_keys k on k.version_id = v.id
  where v.id = p_version;
$$;

-- Serious findings nobody has settled, in the latest check of this exact text. Something set aside for a legal
-- advisor isn't settled.
create function private.blocking_findings(p_lesson_version uuid, p_scenario_version uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer
  from public.content_findings f
  where f.severity = 'high' and f.status <> 'dismissed'
    and f.check_id = (
      select c.id
      from public.content_checks c
      where c.status = 'done'
        and case
          when p_lesson_version is not null then
            c.lesson_id = (select v.lesson_id from public.lesson_versions v where v.id = p_lesson_version)
            and c.content_hash = private.lesson_hash(p_lesson_version)
          else
            c.scenario_id = (select v.scenario_id from public.scenario_versions v where v.id = p_scenario_version)
            and c.content_hash = private.scenario_hash(p_scenario_version)
        end
      order by c.finished_at desc
      limit 1
    );
$$;
revoke all on function
  private.lesson_hash(uuid), private.scenario_hash(uuid), private.blocking_findings(uuid, uuid)
from public;
grant execute on function
  private.lesson_hash(uuid), private.scenario_hash(uuid), private.blocking_findings(uuid, uuid)
to authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- Running a check
-- ---------------------------------------------------------------------------------------------
-- Started by staff, or by the server when a source changed. Only one at a time for the same version; one that
-- never finished is given up after ten minutes.
create function public.start_content_check(p_lesson_version_id uuid, p_scenario_version_id uuid, p_reason text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_agency uuid;
  v_lesson uuid;
  v_scenario uuid;
  v_id uuid;
begin
  if num_nonnulls(p_lesson_version_id, p_scenario_version_id) <> 1 then
    raise exception 'Say what to check' using errcode = '22023';
  end if;
  if p_lesson_version_id is not null then
    select v.agency_id, v.lesson_id into v_agency, v_lesson from public.lesson_versions v
     where v.id = p_lesson_version_id for share;
  else
    select v.agency_id, v.scenario_id into v_agency, v_scenario from public.scenario_versions v
     where v.id = p_scenario_version_id for share;
  end if;
  if v_agency is null
     or (v_user is not null and not private.has_role(v_agency, array['admin', 'fto']::public.member_role[])) then
    raise exception 'This draft isn''t there any more' using errcode = 'P0002';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(coalesce(p_lesson_version_id, p_scenario_version_id)::text, 8));
  update public.content_checks
     set status = 'failed', finished_at = now(), error = 'It took too long.'
   where agency_id = v_agency and status = 'running' and started_at < now() - interval '10 minutes'
     and (lesson_version_id = p_lesson_version_id or scenario_version_id = p_scenario_version_id);
  if exists (
    select 1 from public.content_checks c
    where c.agency_id = v_agency and c.status = 'running'
      and (c.lesson_version_id = p_lesson_version_id or c.scenario_version_id = p_scenario_version_id)
  ) then
    raise exception 'This is being checked already. Give it a minute' using errcode = '22023';
  end if;
  insert into public.content_checks (
    agency_id, lesson_id, lesson_version_id, scenario_id, scenario_version_id, content_hash, reason, started_by)
  values (
    v_agency, v_lesson, p_lesson_version_id, v_scenario, p_scenario_version_id,
    case when v_lesson is not null then private.lesson_hash(p_lesson_version_id)
         else private.scenario_hash(p_scenario_version_id) end,
    p_reason, v_user)
  returning id into v_id;
  return v_id;
end;
$$;

-- Stores what was found, all or nothing.
create function public.finish_content_check(p_check_id uuid, p_findings jsonb, p_sources integer, p_note text)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_agency uuid;
begin
  update public.content_checks
     set status = 'done', finished_at = now(), sources_checked = p_sources, note = coalesce(p_note, '')
   where id = p_check_id and status = 'running'
  returning agency_id into v_agency;
  if v_agency is null then
    raise exception 'That check isn''t running any more' using errcode = 'P0002';
  end if;
  insert into public.content_findings (
    agency_id, check_id, kind, severity, part_id, part_label, quote, problem, suggestion, replacement, source_label,
    source_quote, law_section_id, case_id, document_id, procedure_id, sort_order, status, note, resolved_by, resolved_at)
  select v_agency, p_check_id, f.kind, f.severity, f.part_id, coalesce(f.part_label, ''), coalesce(f.quote, ''),
         f.problem, coalesce(f.suggestion, ''), f.replacement, coalesce(f.source_label, ''),
         coalesce(f.source_quote, ''), f.law_section_id, f.case_id, f.document_id, f.procedure_id, f.sort_order,
         coalesce(f.status, 'open'), coalesce(f.note, ''), f.resolved_by, f.resolved_at
  from jsonb_to_recordset(p_findings) as f(
    kind text, severity public.finding_severity, part_id text, part_label text, quote text, problem text,
    suggestion text, replacement text, source_label text, source_quote text, law_section_id uuid, case_id uuid,
    document_id uuid, procedure_id uuid, sort_order integer, status public.finding_status, note text,
    resolved_by uuid, resolved_at timestamptz);
end;
$$;

create function public.fail_content_check(p_check_id uuid, p_error text)
returns void
language sql
security invoker
set search_path = ''
as $$
  update public.content_checks set status = 'failed', finished_at = now(), error = left(p_error, 1000)
   where id = p_check_id and status = 'running';
$$;

-- Whoever may publish decides what a finding is worth. Always with a reason, except to open it again.
create function public.resolve_finding(p_finding_id uuid, p_status public.finding_status, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_agency uuid;
begin
  select f.agency_id into v_agency from public.content_findings f where f.id = p_finding_id for update;
  if v_agency is null or not private.has_role(v_agency, array['admin', 'fto']::public.member_role[]) then
    raise exception 'That finding isn''t there any more. Reload the page' using errcode = 'P0002';
  end if;
  if not private.can_publish(v_agency) then
    raise exception 'Only someone who can publish decides about findings' using errcode = '42501';
  end if;
  if p_status <> 'open' and length(btrim(coalesce(p_note, ''))) < 3 then
    raise exception 'Say why' using errcode = '22023';
  end if;
  update public.content_findings
     set status = p_status,
         note = case when p_status = 'open' then '' else btrim(p_note) end,
         resolved_by = case when p_status <> 'open' then (select auth.uid()) end,
         resolved_at = case when p_status <> 'open' then now() end
   where id = p_finding_id;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Publishing and sharing
-- ---------------------------------------------------------------------------------------------
create function private.publish_gate()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_open integer;
begin
  if old.status <> 'draft' or new.status <> 'published' or btrim(new.publish_note) <> '' then
    return new;
  end if;
  v_open := case tg_table_name
    when 'lesson_versions' then private.blocking_findings(new.id, null)
    else private.blocking_findings(null, new.id)
  end;
  if v_open > 0 then
    raise exception 'Serious findings are open: %. Settle them first, or publish with a reason', v_open using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger lesson_versions_publish_gate before update of status on public.lesson_versions
  for each row execute function private.publish_gate();
create trigger scenario_versions_publish_gate before update of status on public.scenario_versions
  for each row execute function private.publish_gate();

-- The same as before, with a reason for publishing in spite of a finding or without a check.
drop function public.publish_lesson(uuid);
create function public.publish_lesson(p_version_id uuid, p_note text default '')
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
     set status = 'published', published_at = now(), published_by = (select auth.uid()),
         publish_note = btrim(coalesce(p_note, ''))
   where id = p_version_id;
  update public.lessons set current_version_id = p_version_id where id = v_version.lesson_id;
end;
$$;

drop function public.publish_scenario(uuid);
create function public.publish_scenario(p_version_id uuid, p_note text default '')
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
     set status = 'published', published_at = now(), published_by = (select auth.uid()),
         publish_note = btrim(coalesce(p_note, ''))
   where id = p_version_id;
  update public.scenarios set current_version_id = p_version_id where id = v_version.scenario_id;
end;
$$;

-- A new public link also needs the lessons behind it to be free of serious findings.
create or replace function private.public_share_links_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.agencies a where a.id = new.agency_id and a.is_demo) then
    raise exception 'Only the demo agency''s content can be shared publicly' using errcode = '42501';
  end if;
  if tg_op = 'INSERT' and exists (
    select 1 from public.lessons l
    where l.current_version_id is not null and l.archived_at is null
      and (l.id = new.lesson_id or l.module_id = new.module_id)
      and private.blocking_findings(l.current_version_id, null) > 0
  ) then
    raise exception 'A lesson in this has serious findings open. Settle them before you share it' using errcode = '22023';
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

-- ---------------------------------------------------------------------------------------------
-- When a source changes
-- ---------------------------------------------------------------------------------------------
-- SECURITY DEFINER: whoever changes shared law can't see the agencies that rely on it. Nothing comes back.
create function private.mark_checks(p_lesson_versions uuid[], p_scenario_versions uuid[], p_checks uuid[], p_what text)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.content_checks c
     set outdated_by = left(p_what, 400), outdated_at = now()
   where c.status = 'done' and c.outdated_by is null
     and (c.lesson_version_id = any (p_lesson_versions) or c.scenario_version_id = any (p_scenario_versions)
          or c.id = any (p_checks));
$$;
revoke all on function private.mark_checks(uuid[], uuid[], uuid[], text) from public;

create function private.law_section_changed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.mark_checks(
    array(select s.version_id from public.lesson_sources s where s.law_section_id = old.id),
    array(select s.version_id from public.scenario_sources s where s.law_section_id = old.id),
    array(select f.check_id from public.content_findings f where f.law_section_id = old.id),
    old.citation || case when tg_op = 'DELETE' then ' is no longer in the library'
                         when new.removed_at is not null and old.removed_at is null then ' is no longer in the code'
                         else ' has changed' end);
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;
create trigger law_sections_changed after update of body, removed_at on public.law_sections
  for each row when (old.body is distinct from new.body or (old.removed_at is null) <> (new.removed_at is null))
  execute function private.law_section_changed();
create trigger law_sections_deleted before delete on public.law_sections
  for each row execute function private.law_section_changed();

create function private.case_changed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.mark_checks(
    array(select s.version_id from public.lesson_sources s where s.case_id = old.id),
    array(select s.version_id from public.scenario_sources s where s.case_id = old.id),
    array(select f.check_id from public.content_findings f where f.case_id = old.id),
    old.name || case when tg_op = 'DELETE' then ' is no longer in the library'
                     when new.treatment is distinct from old.treatment
                       then ' is now marked ' || replace(new.treatment::text, '_', ' ')
                     else ' has a new summary' end);
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;
create trigger case_law_changed after update of treatment, treatment_note, holding, rules on public.case_law
  for each row when (
    (old.treatment, old.treatment_note, old.holding, old.rules::text)
    is distinct from (new.treatment, new.treatment_note, new.holding, new.rules::text))
  execute function private.case_changed();
create trigger case_law_deleted before delete on public.case_law
  for each row execute function private.case_changed();

create function private.document_deleted()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.mark_checks(
    array(select s.version_id from public.lesson_sources s where s.agency_id = old.agency_id and s.document_id = old.id),
    array(select s.version_id from public.scenario_sources s where s.agency_id = old.agency_id and s.document_id = old.id),
    array(select f.check_id from public.content_findings f where f.agency_id = old.agency_id and f.document_id = old.id),
    old.title || ' is no longer in the library');
  return old;
end;
$$;
create trigger standards_documents_deleted before delete on public.standards_documents
  for each row execute function private.document_deleted();

create function private.procedure_changed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.mark_checks(
    array(select s.version_id from public.lesson_sources s where s.agency_id = old.agency_id and s.procedure_id = old.id),
    array(select s.version_id from public.scenario_sources s where s.agency_id = old.agency_id and s.procedure_id = old.id),
    array(select f.check_id from public.content_findings f where f.agency_id = old.agency_id and f.procedure_id = old.id),
    'The procedure ' || old.title || case when tg_op = 'DELETE' then ' is no longer in the library' else ' has changed' end);
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;
create trigger procedures_changed after update of steps, description on public.procedures
  for each row when ((old.steps::text, old.description) is distinct from (new.steps::text, new.description))
  execute function private.procedure_changed();
create trigger procedures_deleted before delete on public.procedures
  for each row execute function private.procedure_changed();

create function private.form_changed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.mark_checks(
    array(select s.version_id from public.lesson_sources s where s.agency_id = old.agency_id and s.form_id = old.id),
    array(select s.version_id from public.scenario_sources s where s.agency_id = old.agency_id and s.form_id = old.id),
    '{}',
    'The form ' || old.name || ' has a new version');
  return new;
end;
$$;
create trigger department_forms_changed after update of current_version_id on public.department_forms
  for each row when (old.current_version_id is not null and new.current_version_id is distinct from old.current_version_id)
  execute function private.form_changed();

-- ---------------------------------------------------------------------------------------------
-- Where everything stands
-- ---------------------------------------------------------------------------------------------
-- Every lesson and scenario with its draft and its published version, and the latest check of each. Runs as
-- the caller, so staff see their own agency's.
create function public.content_check_overview(p_agency_id uuid)
returns table (
  kind            text,
  content_id      uuid,
  title           text,
  module_id       uuid,
  module_title    text,
  version_id      uuid,
  version_status  text,
  check_id        uuid,     -- the latest check of this exact text; null when there is none
  checked_at      timestamptz,
  outdated_by     text,
  high            integer,  -- not settled yet
  medium          integer,
  low             integer,
  earlier_check   boolean,  -- an older text of it was checked
  running         boolean,
  last_error      text      -- why the latest try didn't work, if that's newer than the check
)
language sql
stable
security invoker
set search_path = ''
as $$
  with versions as (
    select 'lesson'::text as kind, l.id as content_id, l.title, m.id as module_id, m.title as module_title,
           v.id as version_id, v.status::text as version_status, md5(v.blocks::text || coalesce(k.keys::text, '')) as hash
    from public.lessons l
    join public.modules m on m.id = l.module_id and m.status <> 'archived'
    join public.lesson_versions v on v.lesson_id = l.id and v.status <> 'retired'
    left join public.lesson_keys k on k.version_id = v.id
    where l.agency_id = p_agency_id and l.archived_at is null and jsonb_array_length(v.blocks) > 0
    union all
    select 'scenario', s.id, s.title, null, null, v.id, v.status::text, md5(v.content::text || coalesce(k.keys::text, ''))
    from public.scenarios s
    join public.scenario_versions v on v.scenario_id = s.id and v.status <> 'retired'
    left join public.scenario_keys k on k.version_id = v.id
    where s.agency_id = p_agency_id and s.archived_at is null
      and coalesce(jsonb_array_length(v.content -> 'tasks'), 0) > 0
  )
  select v.kind, v.content_id, v.title, v.module_id, v.module_title, v.version_id, v.version_status,
         c.id, c.finished_at, c.outdated_by,
         coalesce(f.high, 0), coalesce(f.medium, 0), coalesce(f.low, 0),
         exists (select 1 from public.content_checks x
                 where x.agency_id = p_agency_id and x.status = 'done' and x.content_hash <> v.hash
                   and (x.lesson_id = v.content_id or x.scenario_id = v.content_id)),
         exists (select 1 from public.content_checks x
                 where x.agency_id = p_agency_id and x.status = 'running' and x.started_at > now() - interval '10 minutes'
                   and (x.lesson_version_id = v.version_id or x.scenario_version_id = v.version_id)),
         (select x.error from public.content_checks x
          where x.agency_id = p_agency_id and x.status = 'failed'
            and (x.lesson_version_id = v.version_id or x.scenario_version_id = v.version_id)
            and x.finished_at > coalesce(c.finished_at, '-infinity')
          order by x.finished_at desc limit 1)
  from versions v
  left join lateral (
    select x.id, x.finished_at, x.outdated_by
    from public.content_checks x
    where x.agency_id = p_agency_id and x.status = 'done' and x.content_hash = v.hash
      and (x.lesson_id = v.content_id or x.scenario_id = v.content_id)
    order by x.finished_at desc
    limit 1
  ) c on true
  left join lateral (
    select count(*) filter (where x.severity = 'high')::integer as high,
           count(*) filter (where x.severity = 'medium')::integer as medium,
           count(*) filter (where x.severity = 'low')::integer as low
    from public.content_findings x
    where x.agency_id = p_agency_id and x.check_id = c.id and x.status <> 'dismissed'
  ) f on true
  order by v.kind, v.module_title nulls last, v.title, v.version_status;
$$;

-- Published lessons and scenarios whose check went out of date because a source changed, longest first. For
-- the server. One that failed today waits until tomorrow.
create function public.outdated_content(p_limit integer, p_agency_id uuid default null)
returns table (agency_id uuid, lesson_version_id uuid, scenario_version_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  with live as (
    select l.agency_id, l.id as lesson_id, null::uuid as scenario_id, l.current_version_id as version_id
    from public.lessons l
    join public.modules m on m.id = l.module_id and m.status = 'published'
    where l.current_version_id is not null and l.archived_at is null
    union all
    select s.agency_id, null, s.id, s.current_version_id
    from public.scenarios s
    where s.current_version_id is not null and s.archived_at is null
  )
  select v.agency_id,
         case when v.lesson_id is not null then v.version_id end,
         case when v.scenario_id is not null then v.version_id end
  from live v
  join public.agencies a on a.id = v.agency_id and a.status = 'active'
  cross join lateral (
    select c.outdated_at
    from public.content_checks c
    where c.agency_id = v.agency_id and c.status = 'done'
      and (c.lesson_id = v.lesson_id or c.scenario_id = v.scenario_id)
      and c.content_hash = case when v.lesson_id is not null then private.lesson_hash(v.version_id)
                                else private.scenario_hash(v.version_id) end
    order by c.finished_at desc
    limit 1
  ) c
  where c.outdated_at is not null
    and (p_agency_id is null or v.agency_id = p_agency_id)
    and not exists (
      select 1 from public.content_checks x
      where x.agency_id = v.agency_id
        and (x.lesson_version_id = v.version_id or x.scenario_version_id = v.version_id)
        and ((x.status = 'running' and x.started_at > now() - interval '10 minutes')
             or (x.status = 'failed' and x.finished_at > now() - interval '20 hours'))
    )
  order by c.outdated_at
  limit least(greatest(p_limit, 1), 200);
$$;

revoke all on function
  public.start_content_check(uuid, uuid, text),
  public.finish_content_check(uuid, jsonb, integer, text),
  public.fail_content_check(uuid, text),
  public.resolve_finding(uuid, public.finding_status, text),
  public.publish_lesson(uuid, text),
  public.publish_scenario(uuid, text),
  public.content_check_overview(uuid),
  public.outdated_content(integer, uuid)
from public, anon, authenticated;
grant execute on function
  public.start_content_check(uuid, uuid, text),
  public.resolve_finding(uuid, public.finding_status, text),
  public.publish_lesson(uuid, text),
  public.publish_scenario(uuid, text),
  public.content_check_overview(uuid)
to authenticated;
grant execute on function
  public.start_content_check(uuid, uuid, text),
  public.finish_content_check(uuid, jsonb, integer, text),
  public.fail_content_check(uuid, text),
  public.outdated_content(integer, uuid)
to service_role;

-- ---------------------------------------------------------------------------------------------
-- Left over from phase 7
-- ---------------------------------------------------------------------------------------------
drop function public.save_submission_scores(uuid, jsonb, numeric, integer, jsonb);
drop function public.release_results(uuid, boolean);
