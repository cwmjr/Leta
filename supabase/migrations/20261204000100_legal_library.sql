-- LETA phase 3: the legal library and the tutor.
--
--   law_sources               a code or ordinance file. agency_id null = the shared library every
--                             agency can use; otherwise private to that agency
--     law_sections            one numbered section of it, with full-text and embedding columns
--   case_law                  a court decision: summary, holding, rules, treatment
--     case_law_chunks         the opinion (and its summary) in passages, for search
--   agency_training_statutes  sections an agency trains on, with the elements it verified
--   agency_training_cases     cases an agency trains on
--   category_law_sections     which of those belong to which of the agency's categories
--   category_cases
--   tutor_threads/_messages   each member's private conversations with the tutor
--
-- Shared law is public record: everyone signed in reads it, platform admins write it. Private law
-- is read by the agency's members and written by its admins. Re-uploading a source keeps each
-- section's id (matched by section number), so training sets survive yearly code updates.

-- ---------------------------------------------------------------------------------------------
-- Types and helpers
-- ---------------------------------------------------------------------------------------------
create type public.law_level as enum ('federal', 'state', 'county', 'municipal');
create type public.case_treatment as enum ('good_law', 'limited', 'overruled', 'unknown');
create type public.review_status as enum ('none', 'draft', 'verified');
create type public.elements_origin as enum ('ai', 'manual', 'shared');

-- Who may change a law or case row: platform admins for the shared library (null agency), the
-- agency's admins for its own.
create function private.can_write_law(p_agency uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p_agency is null then private.is_platform_admin()
    else private.has_role(p_agency, array['admin']::public.member_role[])
  end;
$$;
revoke all on function private.can_write_law(uuid) from public;
grant execute on function private.can_write_law(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- Statutes and ordinances
-- ---------------------------------------------------------------------------------------------
create table public.law_sources (
  id               uuid primary key default gen_random_uuid(),
  agency_id        uuid references public.agencies (id) on delete cascade,
  title            text not null check (length(btrim(title)) between 1 and 200),
  level            public.law_level not null,
  -- 'US' for federal law, otherwise the state the law belongs to.
  jurisdiction     text not null check (jurisdiction ~ '^[A-Z]{2}$'),
  -- Goes in front of each section number, e.g. 'Utah Code §'.
  citation_prefix  text not null default '' check (length(citation_prefix) <= 60),
  -- How section numbers look in the file, e.g. '76-5-102'. Optional; helps tell them apart.
  section_example  text not null default '' check (length(section_example) <= 40),
  version_label    text not null default '' check (length(version_label) <= 60),
  effective_on     date,
  storage_path     text not null unique
                     check (storage_path like coalesce(agency_id::text, 'shared') || '/law/%'),
  file_name        text not null check (length(file_name) between 1 and 255),
  mime_type        text not null check (length(mime_type) <= 120),
  size_bytes       bigint not null check (size_bytes > 0),
  ingest_status    public.ingest_status not null default 'uploaded',
  ingest_error     text,
  -- Goes up by one each time the file is read; sections carry the revision they were last seen in.
  revision         integer not null default 0 check (revision >= 0),
  section_count    integer not null default 0 check (section_count >= 0),
  char_count       integer not null default 0 check (char_count >= 0),
  ingested_at      timestamptz,
  archived_at      timestamptz,
  uploaded_by      uuid references public.profiles (id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  check ((level = 'federal') = (jurisdiction = 'US'))
);
create unique index law_sources_owner_title_key
  on public.law_sources (agency_id, lower(title)) nulls not distinct;
create index law_sources_jurisdiction_idx on public.law_sources (jurisdiction);
create index law_sources_uploaded_by_idx on public.law_sources (uploaded_by);

-- Search filters to one agency's reachable law first and then ranks it exactly, like
-- standards_chunks. Add an HNSW index with iterative scans if a state's library grows past tens of
-- thousands of sections.
create table public.law_sections (
  id             uuid primary key default gen_random_uuid(),
  source_id      uuid not null references public.law_sources (id) on delete cascade,
  agency_id      uuid references public.agencies (id) on delete cascade, -- copied from the source
  revision       integer not null default 0,
  ordinal        integer not null check (ordinal >= 0),
  number         text not null check (length(number) between 1 and 60),
  number_key     text not null check (length(number_key) between 1 and 60),
  citation       text not null check (length(citation) between 1 and 160),
  heading        text not null default '' check (length(heading) <= 500),
  path           text[] not null default '{}' check (cardinality(path) <= 8),
  body           text not null check (length(body) between 1 and 200000),
  body_hash      text generated always as (md5(body)) stored,
  embedding      extensions.vector(1536),
  has_embedding  boolean generated always as (embedding is not null) stored,
  fts            tsvector generated always as (
                   setweight(to_tsvector('english'::regconfig, citation || ' ' || heading), 'A') ||
                   setweight(to_tsvector('english'::regconfig, body), 'B')
                 ) stored,
  -- Set when a newer upload no longer has this section but an agency still trains on it.
  removed_at     timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (source_id, number_key)
);
create index law_sections_source_ordinal_idx on public.law_sections (source_id, ordinal);
create index law_sections_agency_idx on public.law_sections (agency_id);
create index law_sections_number_key_idx on public.law_sections (number_key);
create index law_sections_fts_idx on public.law_sections using gin (fts);

-- ---------------------------------------------------------------------------------------------
-- Case law
-- ---------------------------------------------------------------------------------------------
create table public.case_law (
  id                    uuid primary key default gen_random_uuid(),
  agency_id             uuid references public.agencies (id) on delete cascade,
  name                  text not null check (length(btrim(name)) between 1 and 300),
  citation              text not null default '' check (length(citation) <= 160),
  citation_key          text not null default '' check (length(citation_key) <= 160),
  other_citations       text[] not null default '{}' check (cardinality(other_citations) <= 30),
  court                 text not null default '' check (length(court) <= 160),
  jurisdiction          text not null check (jurisdiction ~ '^[A-Z]{2}$'),
  decided_on            date,
  topics                text[] not null default '{}' check (cardinality(topics) <= 20),
  summary               text not null default '' check (length(summary) <= 6000),
  holding               text not null default '' check (length(holding) <= 4000),
  -- What an officer must be able to show: [{ "id", "text", "quote", "quote_verified" }]
  rules                 jsonb not null default '[]'
                          check (jsonb_typeof(rules) = 'array' and jsonb_array_length(rules) <= 40),
  summary_status        public.review_status not null default 'none',
  summary_verified_by   uuid references public.profiles (id) on delete set null,
  summary_verified_at   timestamptz,
  -- Set by a person who checked a citator, never by AI.
  treatment             public.case_treatment not null default 'unknown',
  treatment_note        text not null default '' check (length(treatment_note) <= 2000),
  treatment_checked_on  date,
  origin                text not null default 'upload' check (origin in ('upload', 'courtlistener')),
  source_url            text check (source_url is null or (source_url ~ '^https://' and length(source_url) <= 500)),
  storage_path          text unique
                          check (storage_path is null
                                 or storage_path like coalesce(agency_id::text, 'shared') || '/cases/%'),
  file_name             text check (length(file_name) between 1 and 255),
  mime_type             text check (length(mime_type) <= 120),
  size_bytes            bigint check (size_bytes > 0),
  ingest_status         public.ingest_status not null default 'uploaded',
  ingest_error          text,
  chunk_count           integer not null default 0 check (chunk_count >= 0),
  char_count            integer not null default 0 check (char_count >= 0),
  ingested_at           timestamptz,
  archived_at           timestamptz,
  uploaded_by           uuid references public.profiles (id) on delete set null,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  check ((summary_status = 'verified') = (summary_verified_at is not null))
);
create unique index case_law_owner_citation_key
  on public.case_law (agency_id, citation_key) nulls not distinct where citation_key <> '';
create index case_law_jurisdiction_idx on public.case_law (jurisdiction);
create index case_law_uploaded_by_idx on public.case_law (uploaded_by);
create index case_law_summary_verified_by_idx on public.case_law (summary_verified_by);

create table public.case_law_chunks (
  id           uuid primary key default gen_random_uuid(),
  case_id      uuid not null references public.case_law (id) on delete cascade,
  agency_id    uuid references public.agencies (id) on delete cascade, -- copied from the case
  kind         text not null default 'opinion' check (kind in ('summary', 'opinion')),
  ordinal      integer not null check (ordinal >= 0),
  heading      text not null default '' check (length(heading) <= 500),
  content      text not null check (length(content) between 1 and 20000),
  token_count  integer not null default 0 check (token_count >= 0),
  embedding    extensions.vector(1536),
  fts          tsvector generated always as (
                 to_tsvector('english'::regconfig, heading || ' ' || content)
               ) stored,
  created_at   timestamptz not null default now(),
  unique (case_id, kind, ordinal)
);
create index case_law_chunks_agency_idx on public.case_law_chunks (agency_id);
create index case_law_chunks_fts_idx on public.case_law_chunks using gin (fts);

-- ---------------------------------------------------------------------------------------------
-- What each agency trains on
-- ---------------------------------------------------------------------------------------------
-- No cascade from law_sections: a section an agency trains on can't be deleted from under it.
-- elements: [{ "id", "text", "quote", "quote_verified" }]
-- degrees:  [{ "id", "degree", "when", "quote", "quote_verified" }]
create table public.agency_training_statutes (
  id                    uuid primary key default gen_random_uuid(),
  agency_id             uuid not null references public.agencies (id) on delete cascade,
  law_section_id        uuid not null references public.law_sections (id),
  note                  text not null default '' check (length(note) <= 4000),
  elements              jsonb not null default '[]'
                          check (jsonb_typeof(elements) = 'array' and jsonb_array_length(elements) <= 60),
  degrees               jsonb not null default '[]'
                          check (jsonb_typeof(degrees) = 'array' and jsonb_array_length(degrees) <= 40),
  elements_status       public.review_status not null default 'none',
  elements_origin       public.elements_origin,
  -- The section text the elements were written from; differs from the section's body_hash once the
  -- statute changes.
  elements_body_hash    text,
  elements_verified_by  uuid references public.profiles (id) on delete set null,
  elements_verified_at  timestamptz,
  selected_by           uuid references public.profiles (id) on delete set null,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  unique (agency_id, law_section_id),
  check ((elements_status = 'verified') = (elements_verified_at is not null)),
  check ((elements_status = 'none') = (elements_origin is null))
);
create index agency_training_statutes_section_idx on public.agency_training_statutes (law_section_id);
create index agency_training_statutes_verified_by_idx on public.agency_training_statutes (elements_verified_by);
create index agency_training_statutes_selected_by_idx on public.agency_training_statutes (selected_by);

create table public.agency_training_cases (
  id           uuid primary key default gen_random_uuid(),
  agency_id    uuid not null references public.agencies (id) on delete cascade,
  case_id      uuid not null references public.case_law (id),
  note         text not null default '' check (length(note) <= 4000),
  selected_by  uuid references public.profiles (id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (agency_id, case_id)
);
create index agency_training_cases_case_idx on public.agency_training_cases (case_id);
create index agency_training_cases_selected_by_idx on public.agency_training_cases (selected_by);

create table public.category_law_sections (
  agency_id       uuid not null,
  category_id     uuid not null,
  law_section_id  uuid not null,
  primary key (agency_id, category_id, law_section_id),
  foreign key (agency_id, category_id)
    references public.categories (agency_id, id) on delete cascade,
  foreign key (agency_id, law_section_id)
    references public.agency_training_statutes (agency_id, law_section_id) on delete cascade
);
create index category_law_sections_section_idx on public.category_law_sections (agency_id, law_section_id);

create table public.category_cases (
  agency_id    uuid not null,
  category_id  uuid not null,
  case_id      uuid not null,
  primary key (agency_id, category_id, case_id),
  foreign key (agency_id, category_id)
    references public.categories (agency_id, id) on delete cascade,
  foreign key (agency_id, case_id)
    references public.agency_training_cases (agency_id, case_id) on delete cascade
);
create index category_cases_case_idx on public.category_cases (agency_id, case_id);

-- ---------------------------------------------------------------------------------------------
-- Tutor conversations (private to the person having them)
-- ---------------------------------------------------------------------------------------------
create table public.tutor_threads (
  id          uuid primary key default gen_random_uuid(),
  agency_id   uuid not null references public.agencies (id) on delete cascade,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  title       text not null default 'New conversation' check (length(btrim(title)) between 1 and 120),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (id, agency_id, user_id)
);
create index tutor_threads_owner_idx on public.tutor_threads (agency_id, user_id, updated_at desc);
create index tutor_threads_user_idx on public.tutor_threads (user_id);

-- parts: the message in the AI SDK's UIMessage format, tool results included, so a reloaded
-- conversation still shows the passages each answer cites.
create table public.tutor_messages (
  id          uuid primary key default gen_random_uuid(),
  seq         bigint generated always as identity,
  thread_id   uuid not null,
  agency_id   uuid not null,
  user_id     uuid not null,
  role        text not null check (role in ('user', 'assistant')),
  parts       jsonb not null check (jsonb_typeof(parts) = 'array' and octet_length(parts::text) <= 1000000),
  created_at  timestamptz not null default now(),
  foreign key (thread_id, agency_id, user_id)
    references public.tutor_threads (id, agency_id, user_id) on delete cascade
);
create index tutor_messages_thread_idx on public.tutor_messages (thread_id, agency_id, user_id);
create index tutor_messages_thread_seq_idx on public.tutor_messages (thread_id, seq);

-- ---------------------------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['law_sources', 'law_sections', 'case_law', 'agency_training_statutes',
                           'agency_training_cases', 'tutor_threads']
  loop
    execute format(
      'create trigger %I before update on public.%I for each row execute function private.set_updated_at()',
      t || '_updated_at', t);
  end loop;
end;
$$;

-- A source or case never moves between agencies, or in or out of the shared library.
create function private.law_owner_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.agency_id is distinct from old.agency_id then
    raise exception 'Law can''t move between libraries' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger law_sources_owner_guard before update on public.law_sources
  for each row execute function private.law_owner_guard();
create trigger case_law_owner_guard before update on public.case_law
  for each row execute function private.law_owner_guard();

-- Sections and passages always carry their parent's agency, whatever the client sends. Row-level
-- security then checks that agency. SECURITY DEFINER so the parent is found even when the caller
-- can't read it (the check then fails on the true agency).
create function private.law_sections_set_agency()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.source_id <> old.source_id then
    raise exception 'A section can''t move to another source' using errcode = '42501';
  end if;
  select s.agency_id into new.agency_id from public.law_sources s where s.id = new.source_id;
  return new;
end;
$$;
create trigger law_sections_set_agency before insert or update on public.law_sections
  for each row execute function private.law_sections_set_agency();

create function private.case_law_chunks_set_agency()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.case_id <> old.case_id then
    raise exception 'A passage can''t move to another case' using errcode = '42501';
  end if;
  select c.agency_id into new.agency_id from public.case_law c where c.id = new.case_id;
  return new;
end;
$$;
create trigger case_law_chunks_set_agency before insert or update on public.case_law_chunks
  for each row execute function private.case_law_chunks_set_agency();

-- An agency trains on shared law or its own, never another agency's (someone who belongs to two
-- agencies could otherwise mix them).
create function private.training_statutes_validate()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.law_sections s
    where s.id = new.law_section_id and (s.agency_id is null or s.agency_id = new.agency_id)
  ) then
    raise exception 'That section isn''t in the shared library or this agency''s own'
      using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger training_statutes_validate
  before insert or update of agency_id, law_section_id on public.agency_training_statutes
  for each row execute function private.training_statutes_validate();

create function private.training_cases_validate()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.case_law c
    where c.id = new.case_id and (c.agency_id is null or c.agency_id = new.agency_id)
  ) then
    raise exception 'That case isn''t in the shared library or this agency''s own'
      using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger training_cases_validate
  before insert or update of agency_id, case_id on public.agency_training_cases
  for each row execute function private.training_cases_validate();

-- ---------------------------------------------------------------------------------------------
-- Privileges and row-level security
-- ---------------------------------------------------------------------------------------------
grant select, insert, update, delete on
  public.law_sources, public.law_sections, public.case_law, public.case_law_chunks,
  public.agency_training_statutes, public.agency_training_cases,
  public.category_law_sections, public.category_cases, public.tutor_threads
to authenticated;
grant select, insert, delete on public.tutor_messages to authenticated;
grant all on
  public.law_sources, public.law_sections, public.case_law, public.case_law_chunks,
  public.agency_training_statutes, public.agency_training_cases,
  public.category_law_sections, public.category_cases, public.tutor_threads, public.tutor_messages
to service_role;
grant usage on all sequences in schema public to service_role;
revoke all on
  public.law_sources, public.law_sections, public.case_law, public.case_law_chunks,
  public.agency_training_statutes, public.agency_training_cases,
  public.category_law_sections, public.category_cases, public.tutor_threads, public.tutor_messages
from anon;

-- Law and cases: shared rows are readable by everyone signed in, private ones by the agency.
do $$
declare t text;
begin
  foreach t in array array['law_sources', 'law_sections', 'case_law', 'case_law_chunks']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format(
      'create policy %I on public.%I for select to authenticated '
      'using (agency_id is null or private.can_read_agency(agency_id))',
      t || '_select', t);
    execute format(
      'create policy %I on public.%I for insert to authenticated '
      'with check (private.can_write_law(agency_id))',
      t || '_insert', t);
    execute format(
      'create policy %I on public.%I for update to authenticated '
      'using (private.can_write_law(agency_id)) with check (private.can_write_law(agency_id))',
      t || '_update', t);
    execute format(
      'create policy %I on public.%I for delete to authenticated '
      'using (private.can_write_law(agency_id))',
      t || '_delete', t);
  end loop;

  -- The training set: members read, agency admins write.
  foreach t in array array['agency_training_statutes', 'agency_training_cases',
                           'category_law_sections', 'category_cases']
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

-- Tutor conversations: only the person having them, while they belong to the agency. Admins, FTOs
-- and platform admins (support grant or not) can't read them.
alter table public.tutor_threads enable row level security;
create policy tutor_threads_select on public.tutor_threads for select to authenticated
  using (user_id = (select auth.uid()) and private.is_member(agency_id));
create policy tutor_threads_insert on public.tutor_threads for insert to authenticated
  with check (user_id = (select auth.uid()) and private.is_member(agency_id));
create policy tutor_threads_update on public.tutor_threads for update to authenticated
  using (user_id = (select auth.uid()) and private.is_member(agency_id))
  with check (user_id = (select auth.uid()) and private.is_member(agency_id));
create policy tutor_threads_delete on public.tutor_threads for delete to authenticated
  using (user_id = (select auth.uid()) and private.is_member(agency_id));

alter table public.tutor_messages enable row level security;
create policy tutor_messages_select on public.tutor_messages for select to authenticated
  using (user_id = (select auth.uid()) and private.is_member(agency_id));
create policy tutor_messages_insert on public.tutor_messages for insert to authenticated
  with check (user_id = (select auth.uid()) and private.is_member(agency_id));
create policy tutor_messages_delete on public.tutor_messages for delete to authenticated
  using (user_id = (select auth.uid()) and private.is_member(agency_id));

-- ---------------------------------------------------------------------------------------------
-- Search (SECURITY INVOKER: row-level security still applies)
-- ---------------------------------------------------------------------------------------------
-- Sections an agency can use, ranked by meaning and by keywords, then combined (reciprocal rank
-- fusion). Exact section numbers in the question always come first. With p_training_only, only the
-- agency's training set; otherwise also its own law, its state's shared law and federal law.
create function public.match_law_sections(
  p_agency_id        uuid,
  p_query            text,
  p_query_embedding  extensions.vector(1536) default null,
  p_match_count      integer default 8,
  p_number_keys      text[] default '{}',
  p_training_only    boolean default true
)
returns table (
  id            uuid,
  source_id     uuid,
  source_title  text,
  citation      text,
  heading       text,
  path          text[],
  excerpt       text,   -- the start of the section
  body_length   integer,
  in_training   boolean,
  score         double precision
)
language sql
stable
security invoker
set search_path = ''
as $$
  with params as (
    select least(greatest(coalesce(p_match_count, 8), 1), 60) as n,
           websearch_to_tsquery('english'::regconfig, coalesce(p_query, '')) as q_all,
           replace(plainto_tsquery('english'::regconfig, coalesce(p_query, ''))::text, ' & ', ' | ')::tsquery as q_any
  ),
  candidates as (
    select s.id, s.embedding, s.fts, s.number_key, (t.id is not null) as in_training
    from public.agencies a
    cross join public.law_sections s
    join public.law_sources l on l.id = s.source_id
    left join public.agency_training_statutes t on t.agency_id = a.id and t.law_section_id = s.id
    where a.id = p_agency_id
      and (
        t.id is not null
        or (
          not coalesce(p_training_only, true)
          and s.removed_at is null
          and l.archived_at is null
          and (l.agency_id = a.id or (l.agency_id is null and l.jurisdiction in ('US', a.state)))
        )
      )
  ),
  semantic as (
    select c.id,
           row_number() over (order by c.embedding operator(extensions.<=>) p_query_embedding) as rank
    from candidates c
    where p_query_embedding is not null and c.embedding is not null
    order by c.embedding operator(extensions.<=>) p_query_embedding
    limit (select n * 4 from params)
  ),
  -- Sections with every word first, then sections with any of them.
  keyword as (
    select c.id,
           row_number() over (order by (c.fts @@ p.q_all) desc, ts_rank(c.fts, p.q_any) desc) as rank
    from candidates c, params p
    where c.fts @@ p.q_any
    order by (c.fts @@ p.q_all) desc, ts_rank(c.fts, p.q_any) desc
    limit (select n * 4 from params)
  ),
  fused as (
    select c.id, c.in_training,
           coalesce(1.0 / (60 + s.rank), 0) + coalesce(1.0 / (60 + k.rank), 0)
             + case when c.number_key = any (coalesce(p_number_keys, '{}')) then 1 else 0 end as score
    from candidates c
    left join semantic s on s.id = c.id
    left join keyword k on k.id = c.id
  )
  select s.id, s.source_id, l.title, s.citation, s.heading, s.path, left(s.body, 6000), length(s.body),
         f.in_training, f.score
  from fused f
  join public.law_sections s on s.id = f.id
  join public.law_sources l on l.id = s.source_id
  where f.score > 0
  order by f.score desc, s.citation
  limit (select n from params);
$$;
revoke all on function public.match_law_sections(uuid, text, extensions.vector, integer, text[], boolean) from public, anon;
grant execute on function public.match_law_sections(uuid, text, extensions.vector, integer, text[], boolean) to authenticated, service_role;

-- The same for cases: one row per case, with its best-matching passage.
create function public.match_case_law(
  p_agency_id        uuid,
  p_query            text,
  p_query_embedding  extensions.vector(1536) default null,
  p_match_count      integer default 5,
  p_citation_keys    text[] default '{}',
  p_training_only    boolean default true
)
returns table (
  id               uuid,
  name             text,
  citation         text,
  court            text,
  decided_on       date,
  holding          text,
  rules            jsonb,
  summary_status   public.review_status,
  treatment        public.case_treatment,
  treatment_note   text,
  passage_heading  text,
  passage          text,
  in_training      boolean,
  score            double precision
)
language sql
stable
security invoker
set search_path = ''
as $$
  with params as (
    select least(greatest(coalesce(p_match_count, 5), 1), 30) as n,
           websearch_to_tsquery('english'::regconfig, coalesce(p_query, '')) as q_all,
           replace(plainto_tsquery('english'::regconfig, coalesce(p_query, ''))::text, ' & ', ' | ')::tsquery as q_any
  ),
  candidates as (
    select c.id, c.case_id, c.embedding, c.fts, k.citation_key, (t.id is not null) as in_training
    from public.agencies a
    cross join public.case_law k
    join public.case_law_chunks c on c.case_id = k.id
    left join public.agency_training_cases t on t.agency_id = a.id and t.case_id = k.id
    where a.id = p_agency_id
      and (
        t.id is not null
        or (
          not coalesce(p_training_only, true)
          and k.archived_at is null
          and (k.agency_id = a.id or (k.agency_id is null and k.jurisdiction in ('US', a.state)))
        )
      )
  ),
  semantic as (
    select c.id,
           row_number() over (order by c.embedding operator(extensions.<=>) p_query_embedding) as rank
    from candidates c
    where p_query_embedding is not null and c.embedding is not null
    order by c.embedding operator(extensions.<=>) p_query_embedding
    limit (select n * 8 from params)
  ),
  keyword as (
    select c.id,
           row_number() over (order by (c.fts @@ p.q_all) desc, ts_rank(c.fts, p.q_any) desc) as rank
    from candidates c, params p
    where c.fts @@ p.q_any
    order by (c.fts @@ p.q_all) desc, ts_rank(c.fts, p.q_any) desc
    limit (select n * 8 from params)
  ),
  fused as (
    select c.id, c.case_id, c.in_training,
           coalesce(1.0 / (60 + s.rank), 0) + coalesce(1.0 / (60 + w.rank), 0)
             + case when c.citation_key = any (coalesce(p_citation_keys, '{}')) then 1 else 0 end as score
    from candidates c
    left join semantic s on s.id = c.id
    left join keyword w on w.id = c.id
  ),
  best as (
    select distinct on (f.case_id) f.*
    from fused f
    where f.score > 0
    order by f.case_id, f.score desc, f.id
  )
  select k.id, k.name, k.citation, k.court, k.decided_on, k.holding, k.rules, k.summary_status,
         k.treatment, k.treatment_note, c.heading, c.content, b.in_training, b.score
  from best b
  join public.case_law k on k.id = b.case_id
  join public.case_law_chunks c on c.id = b.id
  order by b.score desc, k.name
  limit (select n from params);
$$;
revoke all on function public.match_case_law(uuid, text, extensions.vector, integer, text[], boolean) from public, anon;
grant execute on function public.match_case_law(uuid, text, extensions.vector, integer, text[], boolean) to authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- Other RPCs
-- ---------------------------------------------------------------------------------------------

-- After a source is read again: sections the new file no longer has are deleted, unless an agency
-- trains on them, in which case they stay and are marked removed. SECURITY DEFINER because a
-- platform admin can't see agencies' training sets; it returns only how many were kept.
create function public.finish_law_revision(p_source_id uuid, p_revision integer)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_source public.law_sources;
  v_kept   integer;
begin
  select * into v_source from public.law_sources where id = p_source_id for update;
  if not found or not private.can_write_law(v_source.agency_id) then
    raise exception 'Law source not found' using errcode = 'P0002';
  end if;

  delete from public.law_sections s
  where s.source_id = p_source_id
    and s.revision < p_revision
    and not exists (
      select 1 from public.agency_training_statutes t where t.law_section_id = s.id
    );
  update public.law_sections s
     set removed_at = coalesce(s.removed_at, now())
   where s.source_id = p_source_id and s.revision < p_revision;
  get diagnostics v_kept = row_count;
  return v_kept;
end;
$$;
revoke all on function public.finish_law_revision(uuid, integer) from public, anon;
grant execute on function public.finish_law_revision(uuid, integer) to authenticated;

-- Elements another agency has verified for the same shared section, from the same text, offered as
-- a starting draft. Returns the elements only: never which agency, who verified them, or its notes.
create function public.verified_elements_elsewhere(p_agency_id uuid, p_law_section_id uuid)
returns table (elements jsonb, degrees jsonb)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.has_role(p_agency_id, array['admin']::public.member_role[]) then
    raise exception 'Agency admins only' using errcode = '42501';
  end if;
  return query
  select t.elements, t.degrees
  from public.agency_training_statutes t
  join public.law_sections s on s.id = t.law_section_id
  where t.law_section_id = p_law_section_id
    and s.agency_id is null
    and t.agency_id <> p_agency_id
    and t.elements_status = 'verified'
    and t.elements_body_hash = s.body_hash
  order by t.elements_verified_at desc
  limit 1;
end;
$$;
revoke all on function public.verified_elements_elsewhere(uuid, uuid) from public, anon;
grant execute on function public.verified_elements_elsewhere(uuid, uuid) to authenticated;

-- Null now means the platform's own spend on the shared library.
create or replace function public.agency_ai_month_spend(p_agency_id uuid)
returns numeric
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(sum(u.cost_usd), 0)
  from public.ai_usage u
  where u.agency_id is not distinct from p_agency_id
    and u.created_at >= date_trunc('month', now());
$$;

-- ---------------------------------------------------------------------------------------------
-- Storage: files for the shared library live under shared/..., written by platform admins and
-- readable by everyone signed in. Agency folders work as before.
-- ---------------------------------------------------------------------------------------------
drop policy library_objects_select on storage.objects;
drop policy library_objects_insert on storage.objects;
drop policy library_objects_update on storage.objects;
drop policy library_objects_delete on storage.objects;

create function private.can_write_library_object(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when split_part(p_name, '/', 1) = 'shared' then private.is_platform_admin()
    else private.has_role(private.storage_agency(p_name), array['admin']::public.member_role[])
  end;
$$;
revoke all on function private.can_write_library_object(text) from public;
grant execute on function private.can_write_library_object(text) to authenticated, service_role;

create policy library_objects_select on storage.objects for select to authenticated
  using (
    bucket_id = 'library'
    and (split_part(name, '/', 1) = 'shared' or private.can_read_agency(private.storage_agency(name)))
  );
create policy library_objects_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'library' and private.can_write_library_object(name));
create policy library_objects_update on storage.objects for update to authenticated
  using (bucket_id = 'library' and private.can_write_library_object(name))
  with check (bucket_id = 'library' and private.can_write_library_object(name));
create policy library_objects_delete on storage.objects for delete to authenticated
  using (bucket_id = 'library' and private.can_write_library_object(name));
