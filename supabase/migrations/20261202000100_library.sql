-- LETA phase 2a: the agency library.
--
--   categories, event_tags, objectives   how training is organised (Learn and Test both use them)
--   standards_documents                  the agency's report manual, policy and procedure files
--   department_forms                     a form the agency uses (LAVNS, Storage Form, ...)
--     form_versions                      one uploaded layout of it: page images + status
--       form_fields                      fillable cells placed over the page images
--   procedures                           ordered steps, optional Mermaid flowchart
--   policy_rules                         "category and/or events -> required forms & procedures"
--     policy_rule_triggers
--     policy_rule_requirements
--   storage bucket `library`             files live under <agency_id>/...
--
-- Every table is agency-owned (agency_id NOT NULL). Members read, agency admins write. Trainees
-- never see draft form versions. A published form version is frozen: changing a layout means a
-- new draft version, so past submissions keep the version they were filled on.

-- ---------------------------------------------------------------------------------------------
-- Types
-- ---------------------------------------------------------------------------------------------
create type public.objective_kind as enum
  ('report_writing', 'form', 'procedure', 'statute', 'case_law', 'policy');
create type public.standards_doc_type as enum ('report_manual', 'policy', 'procedure', 'other');
create type public.ingest_status as enum ('uploaded', 'processing', 'ready', 'failed');
create type public.form_version_status as enum ('draft', 'published', 'retired');
create type public.form_layout_source as enum ('acroform', 'ai_detected', 'manual');
create type public.form_field_type as enum
  ('text', 'multiline', 'number', 'date', 'time', 'datetime', 'checkbox', 'radio', 'select',
   'signature', 'initials');
create type public.grading_method as enum
  ('exact', 'one_of', 'numeric_tolerance', 'date_time_tolerance', 'keywords', 'ai_rubric',
   'manual', 'not_graded');

-- ---------------------------------------------------------------------------------------------
-- Organising: categories, event tags, objectives
-- ---------------------------------------------------------------------------------------------
create table public.categories (
  id           uuid primary key default gen_random_uuid(),
  agency_id    uuid not null references public.agencies (id) on delete cascade,
  name         text not null check (length(btrim(name)) between 1 and 80),
  description  text not null default '' check (length(description) <= 2000),
  sort_order   integer not null default 0,
  archived_at  timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (agency_id, id)
);
create unique index categories_agency_name_key on public.categories (agency_id, lower(name));

-- Events that happen in a scenario and can trigger policy ("arrest", "impound", "warrant").
create table public.event_tags (
  id           uuid primary key default gen_random_uuid(),
  agency_id    uuid not null references public.agencies (id) on delete cascade,
  key          text not null check (key ~ '^[a-z0-9]+(_[a-z0-9]+)*$' and length(key) <= 40),
  label        text not null check (length(btrim(label)) between 1 and 80),
  description  text not null default '' check (length(description) <= 1000),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (agency_id, key),
  unique (agency_id, id)
);

-- The Learn <-> Test backbone: lessons teach objectives, scenarios test them.
create table public.objectives (
  id           uuid primary key default gen_random_uuid(),
  agency_id    uuid not null references public.agencies (id) on delete cascade,
  category_id  uuid,
  code         text not null check (code ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,23}$'),
  title        text not null check (length(btrim(title)) between 1 and 200),
  description  text not null default '' check (length(description) <= 4000),
  kind         public.objective_kind not null,
  sort_order   integer not null default 0,
  archived_at  timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (agency_id, id),
  foreign key (agency_id, category_id)
    references public.categories (agency_id, id) on delete set null (category_id)
);
create unique index objectives_agency_code_key on public.objectives (agency_id, upper(code));
create index objectives_category_idx on public.objectives (category_id);

-- ---------------------------------------------------------------------------------------------
-- Agency documents (files in storage; text extraction and embeddings come with ingestion)
-- ---------------------------------------------------------------------------------------------
create table public.standards_documents (
  id             uuid primary key default gen_random_uuid(),
  agency_id      uuid not null references public.agencies (id) on delete cascade,
  title          text not null check (length(btrim(title)) between 1 and 200),
  doc_type       public.standards_doc_type not null,
  storage_path   text not null unique
                   check (storage_path like agency_id::text || '/standards/%'),
  file_name      text not null check (length(file_name) between 1 and 255),
  mime_type      text not null check (length(mime_type) <= 120),
  size_bytes     bigint not null check (size_bytes > 0),
  version_label  text not null default '' check (length(version_label) <= 60),
  effective_on   date,
  ingest_status  public.ingest_status not null default 'uploaded',
  ingest_error   text,
  uploaded_by    uuid references public.profiles (id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (agency_id, id)
);
create index standards_documents_agency_type_idx on public.standards_documents (agency_id, doc_type);
create index standards_documents_uploaded_by_idx on public.standards_documents (uploaded_by);

-- ---------------------------------------------------------------------------------------------
-- Forms
-- ---------------------------------------------------------------------------------------------
create table public.department_forms (
  id                  uuid primary key default gen_random_uuid(),
  agency_id           uuid not null references public.agencies (id) on delete cascade,
  name                text not null check (length(btrim(name)) between 1 and 120),
  code                text not null default '' check (length(code) <= 24),
  description         text not null default '' check (length(description) <= 2000),
  policy_document_id  uuid,
  current_version_id  uuid, -- the published version; foreign key added below
  archived_at         timestamptz,
  created_by          uuid references public.profiles (id) on delete set null,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (agency_id, id),
  foreign key (agency_id, policy_document_id)
    references public.standards_documents (agency_id, id) on delete set null (policy_document_id)
);
create unique index department_forms_agency_name_key on public.department_forms (agency_id, lower(name));
create index department_forms_policy_document_idx on public.department_forms (policy_document_id);
create index department_forms_created_by_idx on public.department_forms (created_by);

-- pages: [{ "path": "<agency>/forms/<form>/<upload>/page-1.png", "width": 1275, "height": 1650 }]
-- (pixels at render_dpi). Field boxes are stored as fractions of the page, so they scale.
create table public.form_versions (
  id                uuid primary key default gen_random_uuid(),
  agency_id         uuid not null,
  form_id           uuid not null,
  version_no        integer not null check (version_no > 0),
  status            public.form_version_status not null default 'draft',
  source_path       text not null check (source_path like agency_id::text || '/forms/%'),
  source_kind       text not null check (source_kind in ('pdf', 'image')),
  source_file_name  text not null check (length(source_file_name) between 1 and 255),
  pages             jsonb not null
                      check (jsonb_typeof(pages) = 'array' and jsonb_array_length(pages) between 1 and 50),
  render_dpi        integer not null default 150 check (render_dpi between 72 and 300),
  layout_source     public.form_layout_source not null default 'manual',
  published_at      timestamptz,
  published_by      uuid references public.profiles (id) on delete set null,
  created_by        uuid references public.profiles (id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (form_id, version_no),
  unique (agency_id, id),
  foreign key (agency_id, form_id)
    references public.department_forms (agency_id, id) on delete cascade,
  check ((status = 'draft') = (published_at is null))
);
create unique index form_versions_one_draft on public.form_versions (form_id) where status = 'draft';
create unique index form_versions_one_published on public.form_versions (form_id) where status = 'published';
create index form_versions_agency_idx on public.form_versions (agency_id);
create index form_versions_published_by_idx on public.form_versions (published_by);
create index form_versions_created_by_idx on public.form_versions (created_by);

alter table public.department_forms
  add foreign key (agency_id, current_version_id)
    references public.form_versions (agency_id, id) on delete set null (current_version_id);
create index department_forms_current_version_idx on public.department_forms (current_version_id);

-- options: select -> [{ "value", "label" }]
--          radio  -> [{ "value", "label", "box": { "page", "x", "y", "w", "h" } }]  (one box per choice)
create table public.form_fields (
  id               uuid primary key default gen_random_uuid(),
  agency_id        uuid not null,
  form_version_id  uuid not null,
  key              text not null check (key ~ '^[a-z][a-z0-9_]{0,62}$'),
  label            text not null check (length(btrim(label)) between 1 and 200),
  field_type       public.form_field_type not null default 'text',
  options          jsonb not null default '[]' check (jsonb_typeof(options) = 'array'),
  page             integer not null check (page >= 1),
  x                double precision not null check (x >= 0 and x < 1),
  y                double precision not null check (y >= 0 and y < 1),
  w                double precision not null check (w > 0 and x + w <= 1.000001),
  h                double precision not null check (h > 0 and y + h <= 1.000001),
  font_size        numeric(5, 2) check (font_size is null or font_size between 4 and 72),
  max_length       integer check (max_length is null or max_length between 1 and 10000),
  tab_order        integer not null default 0,
  required         boolean not null default false,
  guidance         text not null default '' check (length(guidance) <= 4000),
  grading_method   public.grading_method not null default 'exact',
  points           numeric(6, 2) not null default 1 check (points >= 0),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (form_version_id, key),
  foreign key (agency_id, form_version_id)
    references public.form_versions (agency_id, id) on delete cascade
);
create index form_fields_agency_idx on public.form_fields (agency_id);

-- ---------------------------------------------------------------------------------------------
-- Procedures and policy rules
-- ---------------------------------------------------------------------------------------------
-- steps: [{ "id": "s1", "text": "Separate the parties", "required": true, "note": "" }]
create table public.procedures (
  id                  uuid primary key default gen_random_uuid(),
  agency_id           uuid not null references public.agencies (id) on delete cascade,
  title               text not null check (length(btrim(title)) between 1 and 200),
  description         text not null default '' check (length(description) <= 4000),
  category_id         uuid,
  steps               jsonb not null default '[]'
                        check (jsonb_typeof(steps) = 'array' and jsonb_array_length(steps) <= 200),
  flowchart           text not null default '' check (length(flowchart) <= 20000),
  source_document_id  uuid,
  archived_at         timestamptz,
  created_by          uuid references public.profiles (id) on delete set null,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (agency_id, id),
  foreign key (agency_id, category_id)
    references public.categories (agency_id, id) on delete set null (category_id),
  foreign key (agency_id, source_document_id)
    references public.standards_documents (agency_id, id) on delete set null (source_document_id)
);
create unique index procedures_agency_title_key on public.procedures (agency_id, lower(title));
create index procedures_category_idx on public.procedures (category_id);
create index procedures_source_document_idx on public.procedures (source_document_id);
create index procedures_created_by_idx on public.procedures (created_by);

-- A rule applies to a scenario when (it has no category triggers, or the scenario's category is
-- one of them) AND the scenario has every event-tag trigger. It must have at least one trigger.
create table public.policy_rules (
  id                  uuid primary key default gen_random_uuid(),
  agency_id           uuid not null references public.agencies (id) on delete cascade,
  name                text not null check (length(btrim(name)) between 1 and 160),
  description         text not null default '' check (length(description) <= 2000),
  source_document_id  uuid,
  source_quote        text not null default '' check (length(source_quote) <= 4000),
  active              boolean not null default true,
  created_by          uuid references public.profiles (id) on delete set null,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (agency_id, id),
  foreign key (agency_id, source_document_id)
    references public.standards_documents (agency_id, id) on delete set null (source_document_id)
);
create unique index policy_rules_agency_name_key on public.policy_rules (agency_id, lower(name));
create index policy_rules_source_document_idx on public.policy_rules (source_document_id);
create index policy_rules_created_by_idx on public.policy_rules (created_by);

create table public.policy_rule_triggers (
  id            uuid primary key default gen_random_uuid(),
  agency_id     uuid not null,
  rule_id       uuid not null,
  category_id   uuid,
  event_tag_id  uuid,
  check (num_nonnulls(category_id, event_tag_id) = 1),
  foreign key (agency_id, rule_id) references public.policy_rules (agency_id, id) on delete cascade,
  foreign key (agency_id, category_id) references public.categories (agency_id, id) on delete cascade,
  foreign key (agency_id, event_tag_id) references public.event_tags (agency_id, id) on delete cascade
);
create index policy_rule_triggers_rule_idx on public.policy_rule_triggers (rule_id);
create unique index policy_rule_triggers_category_key
  on public.policy_rule_triggers (rule_id, category_id) where category_id is not null;
create unique index policy_rule_triggers_tag_key
  on public.policy_rule_triggers (rule_id, event_tag_id) where event_tag_id is not null;
create index policy_rule_triggers_category_idx on public.policy_rule_triggers (category_id);
create index policy_rule_triggers_tag_idx on public.policy_rule_triggers (event_tag_id);
create index policy_rule_triggers_agency_idx on public.policy_rule_triggers (agency_id);

create table public.policy_rule_requirements (
  id            uuid primary key default gen_random_uuid(),
  agency_id     uuid not null,
  rule_id       uuid not null,
  form_id       uuid,
  procedure_id  uuid,
  check (num_nonnulls(form_id, procedure_id) = 1),
  foreign key (agency_id, rule_id) references public.policy_rules (agency_id, id) on delete cascade,
  foreign key (agency_id, form_id) references public.department_forms (agency_id, id) on delete cascade,
  foreign key (agency_id, procedure_id) references public.procedures (agency_id, id) on delete cascade
);
create index policy_rule_requirements_rule_idx on public.policy_rule_requirements (rule_id);
create unique index policy_rule_requirements_form_key
  on public.policy_rule_requirements (rule_id, form_id) where form_id is not null;
create unique index policy_rule_requirements_procedure_key
  on public.policy_rule_requirements (rule_id, procedure_id) where procedure_id is not null;
create index policy_rule_requirements_form_idx on public.policy_rule_requirements (form_id);
create index policy_rule_requirements_procedure_idx on public.policy_rule_requirements (procedure_id);
create index policy_rule_requirements_agency_idx on public.policy_rule_requirements (agency_id);

-- ---------------------------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['categories', 'event_tags', 'objectives', 'standards_documents',
                           'department_forms', 'form_versions', 'form_fields', 'procedures',
                           'policy_rules']
  loop
    execute format(
      'create trigger %I before update on public.%I for each row execute function private.set_updated_at()',
      t || '_updated_at', t);
  end loop;
end;
$$;

-- Form versions: new rows start as drafts with page images inside the agency's folder; only a
-- draft may change (publish it, or edit it); a published version may only be retired; only
-- drafts may be deleted (unless the whole form is being deleted).
create function private.form_versions_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_page jsonb;
begin
  if tg_op = 'DELETE' then
    if old.status <> 'draft'
       and exists (select 1 from public.department_forms f where f.id = old.form_id) then
      raise exception 'Only a draft form version can be deleted' using errcode = '42501';
    end if;
    return old;
  end if;

  if tg_op = 'INSERT' then
    if new.status <> 'draft' then
      raise exception 'New form versions start as drafts' using errcode = '22023';
    end if;
  elsif old.status = 'published' then
    if new.status <> 'retired'
       or (to_jsonb(new) - array['status', 'updated_at'])
          is distinct from (to_jsonb(old) - array['status', 'updated_at']) then
      raise exception 'A published form version can only be retired' using errcode = '42501';
    end if;
    return new;
  elsif old.status = 'retired' then
    raise exception 'A retired form version can''t be changed' using errcode = '42501';
  elsif new.status = 'retired' then
    raise exception 'Publish a draft before retiring it' using errcode = '22023';
  end if;

  if tg_op = 'UPDATE' then
    if new.form_id <> old.form_id or new.agency_id <> old.agency_id then
      raise exception 'A form version can''t move to another form' using errcode = '42501';
    end if;
  end if;

  for v_page in select * from jsonb_array_elements(new.pages)
  loop
    if jsonb_typeof(v_page -> 'path') <> 'string'
       or (v_page ->> 'path') not like new.agency_id::text || '/forms/%'
       or coalesce((v_page ->> 'width')::numeric, 0) <= 0
       or coalesce((v_page ->> 'height')::numeric, 0) <= 0 then
      raise exception 'Each page needs a path in the agency''s forms folder, a width and a height'
        using errcode = '22023';
    end if;
  end loop;
  return new;
end;
$$;

create trigger form_versions_guard
  before insert or update or delete on public.form_versions
  for each row execute function private.form_versions_guard();

-- Form fields: only a draft's fields change, and every field sits on a page that exists.
create function private.form_fields_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_status public.form_version_status;
  v_pages  integer;
begin
  select v.status, jsonb_array_length(v.pages)
    into v_status, v_pages
  from public.form_versions v
  where v.id = case when tg_op = 'DELETE' then old.form_version_id else new.form_version_id end;

  if tg_op = 'DELETE' then
    if v_status is not null and v_status <> 'draft' then
      raise exception 'Fields of a published form version can''t change' using errcode = '42501';
    end if;
    return old;
  end if;

  if v_status is distinct from 'draft' then
    raise exception 'Fields of a published form version can''t change' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and new.form_version_id <> old.form_version_id then
    raise exception 'A field can''t move to another form version' using errcode = '42501';
  end if;
  if new.page > v_pages then
    raise exception 'Field "%" is on page %, but the form has % page(s)', new.key, new.page, v_pages
      using errcode = '22023';
  end if;
  return new;
end;
$$;

create trigger form_fields_guard
  before insert or update or delete on public.form_fields
  for each row execute function private.form_fields_guard();

-- A form's current version must be one of its own published versions.
create function private.department_forms_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.current_version_id is not null
     and new.current_version_id is distinct from (case when tg_op = 'UPDATE' then old.current_version_id end)
     and not exists (
       select 1 from public.form_versions v
       where v.id = new.current_version_id and v.form_id = new.id and v.status = 'published'
     ) then
    raise exception 'The current version must be a published version of this form'
      using errcode = '22023';
  end if;
  return new;
end;
$$;

create trigger department_forms_guard
  before insert or update on public.department_forms
  for each row execute function private.department_forms_guard();

-- ---------------------------------------------------------------------------------------------
-- Privileges and row-level security
-- ---------------------------------------------------------------------------------------------
grant select, insert, update, delete on
  public.categories, public.event_tags, public.objectives, public.standards_documents,
  public.department_forms, public.form_versions, public.form_fields, public.procedures,
  public.policy_rules, public.policy_rule_triggers, public.policy_rule_requirements
to authenticated;
grant all on
  public.categories, public.event_tags, public.objectives, public.standards_documents,
  public.department_forms, public.form_versions, public.form_fields, public.procedures,
  public.policy_rules, public.policy_rule_triggers, public.policy_rule_requirements
to service_role;
revoke all on
  public.categories, public.event_tags, public.objectives, public.standards_documents,
  public.department_forms, public.form_versions, public.form_fields, public.procedures,
  public.policy_rules, public.policy_rule_triggers, public.policy_rule_requirements
from anon;

-- Standard library tables: members (and a platform admin with a support grant) read; agency
-- admins write.
do $$
declare t text;
begin
  foreach t in array array['categories', 'event_tags', 'objectives', 'standards_documents',
                           'department_forms', 'procedures', 'policy_rules',
                           'policy_rule_triggers', 'policy_rule_requirements']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format(
      'create policy %I on public.%I for select to authenticated using (private.can_read_agency(agency_id))',
      t || '_select', t);
    execute format(
      'create policy %I on public.%I for insert to authenticated '
      'with check (private.has_role(agency_id, array[''admin'']::public.member_role[]))',
      t || '_insert', t);
    execute format(
      'create policy %I on public.%I for update to authenticated '
      'using (private.has_role(agency_id, array[''admin'']::public.member_role[])) '
      'with check (private.has_role(agency_id, array[''admin'']::public.member_role[]))',
      t || '_update', t);
    execute format(
      'create policy %I on public.%I for delete to authenticated '
      'using (private.has_role(agency_id, array[''admin'']::public.member_role[]))',
      t || '_delete', t);
  end loop;
end;
$$;

-- Form versions and fields: staff see drafts; trainees only published (and retired) layouts.
alter table public.form_versions enable row level security;
create policy form_versions_select on public.form_versions for select to authenticated
  using (
    private.has_role(agency_id, array['admin', 'fto']::public.member_role[])
    or private.has_support_grant(agency_id)
    or (status <> 'draft' and private.is_member(agency_id))
  );
create policy form_versions_insert on public.form_versions for insert to authenticated
  with check (private.has_role(agency_id, array['admin']::public.member_role[]));
create policy form_versions_update on public.form_versions for update to authenticated
  using (private.has_role(agency_id, array['admin']::public.member_role[]))
  with check (private.has_role(agency_id, array['admin']::public.member_role[]));
create policy form_versions_delete on public.form_versions for delete to authenticated
  using (private.has_role(agency_id, array['admin']::public.member_role[]));

alter table public.form_fields enable row level security;
create policy form_fields_select on public.form_fields for select to authenticated
  using (
    private.has_role(agency_id, array['admin', 'fto']::public.member_role[])
    or private.has_support_grant(agency_id)
    or (
      private.is_member(agency_id)
      and exists (
        select 1 from public.form_versions v
        where v.id = form_fields.form_version_id and v.status <> 'draft'
      )
    )
  );
create policy form_fields_insert on public.form_fields for insert to authenticated
  with check (private.has_role(agency_id, array['admin']::public.member_role[]));
create policy form_fields_update on public.form_fields for update to authenticated
  using (private.has_role(agency_id, array['admin']::public.member_role[]))
  with check (private.has_role(agency_id, array['admin']::public.member_role[]));
create policy form_fields_delete on public.form_fields for delete to authenticated
  using (private.has_role(agency_id, array['admin']::public.member_role[]));

-- ---------------------------------------------------------------------------------------------
-- RPCs (SECURITY INVOKER: they run with the caller's rights, so RLS still decides)
-- ---------------------------------------------------------------------------------------------

-- Replace every field of a draft in one transaction (the layout editor saves this way).
create function public.save_form_fields(p_version_id uuid, p_fields jsonb)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_version public.form_versions;
  v_count   integer;
begin
  if jsonb_typeof(p_fields) <> 'array' or jsonb_array_length(p_fields) > 500 then
    raise exception 'Send between 0 and 500 fields' using errcode = '22023';
  end if;
  select * into v_version from public.form_versions where id = p_version_id for update;
  if not found then
    raise exception 'Form version not found' using errcode = 'P0002';
  end if;
  if v_version.status <> 'draft' then
    raise exception 'Only a draft can be edited' using errcode = '42501';
  end if;

  delete from public.form_fields where form_version_id = v_version.id;
  insert into public.form_fields (
    agency_id, form_version_id, key, label, field_type, options, page, x, y, w, h, font_size,
    max_length, tab_order, required, guidance, grading_method, points)
  select
    v_version.agency_id, v_version.id, f.key, f.label, f.field_type, coalesce(f.options, '[]'),
    f.page, f.x, f.y, f.w, f.h, f.font_size, f.max_length, coalesce(f.tab_order, 0),
    coalesce(f.required, false), coalesce(f.guidance, ''), coalesce(f.grading_method, 'exact'),
    coalesce(f.points, 1)
  from jsonb_to_recordset(p_fields) as f(
    key text, label text, field_type public.form_field_type, options jsonb, page integer,
    x double precision, y double precision, w double precision, h double precision,
    font_size numeric, max_length integer, tab_order integer, required boolean, guidance text,
    grading_method public.grading_method, points numeric);
  get diagnostics v_count = row_count;

  update public.form_versions set updated_at = now() where id = v_version.id;
  return v_count;
end;
$$;

-- Publish a draft: the previously published version (if any) is retired, and the form points at
-- the new one.
create function public.publish_form_version(p_version_id uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_version public.form_versions;
begin
  select * into v_version from public.form_versions where id = p_version_id for update;
  if not found then
    raise exception 'Form version not found' using errcode = 'P0002';
  end if;
  if v_version.status <> 'draft' then
    raise exception 'Only a draft can be published' using errcode = '22023';
  end if;
  if not exists (select 1 from public.form_fields where form_version_id = v_version.id) then
    raise exception 'Add at least one field before publishing' using errcode = '22023';
  end if;

  update public.form_versions set status = 'retired'
   where form_id = v_version.form_id and status = 'published';
  update public.form_versions
     set status = 'published', published_at = now(), published_by = (select auth.uid())
   where id = v_version.id;
  update public.department_forms set current_version_id = v_version.id
   where id = v_version.form_id;
end;
$$;

-- Start editing a published form: copies the published version (pages and fields) into a new
-- draft. Returns the existing draft instead if there already is one.
create function public.create_form_draft(p_form_id uuid)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_source public.form_versions;
  v_new_id uuid;
begin
  select id into v_new_id from public.form_versions where form_id = p_form_id and status = 'draft';
  if found then
    return v_new_id;
  end if;

  select * into v_source from public.form_versions where form_id = p_form_id and status = 'published';
  if not found then
    raise exception 'This form has no published version to copy' using errcode = 'P0002';
  end if;

  insert into public.form_versions (
    agency_id, form_id, version_no, source_path, source_kind, source_file_name, pages,
    render_dpi, layout_source, created_by)
  values (
    v_source.agency_id, v_source.form_id,
    (select max(version_no) + 1 from public.form_versions where form_id = p_form_id),
    v_source.source_path, v_source.source_kind, v_source.source_file_name, v_source.pages,
    v_source.render_dpi, v_source.layout_source, (select auth.uid()))
  returning id into v_new_id;

  insert into public.form_fields (
    agency_id, form_version_id, key, label, field_type, options, page, x, y, w, h, font_size,
    max_length, tab_order, required, guidance, grading_method, points)
  select
    agency_id, v_new_id, key, label, field_type, options, page, x, y, w, h, font_size,
    max_length, tab_order, required, guidance, grading_method, points
  from public.form_fields
  where form_version_id = v_source.id;

  return v_new_id;
end;
$$;

revoke all on function public.save_form_fields(uuid, jsonb) from public, anon;
revoke all on function public.publish_form_version(uuid) from public, anon;
revoke all on function public.create_form_draft(uuid) from public, anon;
grant execute on function public.save_form_fields(uuid, jsonb) to authenticated, service_role;
grant execute on function public.publish_form_version(uuid) to authenticated, service_role;
grant execute on function public.create_form_draft(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- Storage: private bucket `library`, one top-level folder per agency id
-- ---------------------------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'library', 'library', false, 52428800,
  array['application/pdf', 'image/png', 'image/jpeg', 'text/plain',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document']
)
on conflict (id) do nothing;

-- The agency that owns a storage object: its first path segment, if that is a uuid.
create function private.storage_agency(p_name text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case
    when split_part(p_name, '/', 1) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then split_part(p_name, '/', 1)::uuid
  end;
$$;
revoke all on function private.storage_agency(text) from public;
grant execute on function private.storage_agency(text) to authenticated, service_role;

create policy library_objects_select on storage.objects for select to authenticated
  using (bucket_id = 'library' and private.can_read_agency(private.storage_agency(name)));
create policy library_objects_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'library'
    and private.has_role(private.storage_agency(name), array['admin']::public.member_role[])
  );
create policy library_objects_update on storage.objects for update to authenticated
  using (
    bucket_id = 'library'
    and private.has_role(private.storage_agency(name), array['admin']::public.member_role[])
  )
  with check (
    bucket_id = 'library'
    and private.has_role(private.storage_agency(name), array['admin']::public.member_role[])
  );
create policy library_objects_delete on storage.objects for delete to authenticated
  using (
    bucket_id = 'library'
    and private.has_role(private.storage_agency(name), array['admin']::public.member_role[])
  );
