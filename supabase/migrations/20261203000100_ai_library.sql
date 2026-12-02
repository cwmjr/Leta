-- Phase 2b: AI over the agency library.
--
--   standards_documents   + page/chunk counts and when the text was last indexed
--   standards_chunks      the text of each document in sections, with full-text and embedding
--                         columns for search
--   generation_jobs       one row per AI run (who started it, what it read, status, cost)
--   ai_proposals          library items the AI proposes from the agency's documents; an admin
--                         accepts or dismisses each one
--   ai_usage.generation_job_id   ties metered usage to the run that caused it
--
--   match_standards_chunks(...)   hybrid keyword + meaning search inside one agency's documents
--   agency_ai_month_spend(...)    this month's AI spend for an agency (server only)

create extension if not exists vector with schema extensions;

-- ---------------------------------------------------------------------------------------------
-- Document indexing
-- ---------------------------------------------------------------------------------------------
alter table public.standards_documents
  add column page_count   integer check (page_count >= 0),
  add column chunk_count  integer not null default 0 check (chunk_count >= 0),
  add column char_count   integer not null default 0 check (char_count >= 0),
  add column ingested_at  timestamptz;

-- Sections never overlap, so joining a document's chunks in order gives back its full text.
-- Search filters by agency first and then ranks that agency's chunks exactly; with a few thousand
-- chunks per agency that's fast and never misses results the way an approximate index filtered
-- after the fact can. Add an HNSW index with iterative scans if agencies grow far beyond that.
create table public.standards_chunks (
  id           uuid primary key default gen_random_uuid(),
  agency_id    uuid not null references public.agencies (id) on delete cascade,
  document_id  uuid not null,
  ordinal      integer not null check (ordinal >= 0),
  heading      text not null default '' check (length(heading) <= 500),
  content      text not null check (length(content) between 1 and 20000),
  page_from    integer check (page_from >= 1),
  page_to      integer check (page_to >= page_from),
  token_count  integer not null default 0 check (token_count >= 0),
  embedding    extensions.vector(1536),
  fts          tsvector generated always as (
                 to_tsvector('english'::regconfig, heading || ' ' || content)
               ) stored,
  created_at   timestamptz not null default now(),
  unique (document_id, ordinal),
  foreign key (agency_id, document_id)
    references public.standards_documents (agency_id, id) on delete cascade
);
create index standards_chunks_agency_document_idx on public.standards_chunks (agency_id, document_id);
create index standards_chunks_fts_idx on public.standards_chunks using gin (fts);

-- ---------------------------------------------------------------------------------------------
-- AI runs and proposals
-- ---------------------------------------------------------------------------------------------
create type public.generation_job_kind as enum ('form_field_detection', 'library_proposals');
create type public.generation_job_status as enum ('running', 'succeeded', 'failed');
create type public.proposal_kind as enum
  ('category', 'event_tag', 'objective', 'procedure', 'policy_rule', 'field_guidance');
create type public.proposal_status as enum ('pending', 'accepted', 'dismissed');

create table public.generation_jobs (
  id           uuid primary key default gen_random_uuid(),
  agency_id    uuid not null references public.agencies (id) on delete cascade,
  kind         public.generation_job_kind not null,
  status       public.generation_job_status not null default 'running',
  input        jsonb not null default '{}'::jsonb,
  summary      jsonb not null default '{}'::jsonb,
  error        text check (length(error) <= 2000),
  model        text not null default '' check (length(model) <= 120),
  cost_usd     numeric(12, 6) not null default 0 check (cost_usd >= 0),
  created_by   uuid references public.profiles (id) on delete set null,
  created_at   timestamptz not null default now(),
  finished_at  timestamptz,
  unique (agency_id, id),
  check ((status = 'running') = (finished_at is null))
);
create index generation_jobs_agency_created_idx on public.generation_jobs (agency_id, created_at desc);
create index generation_jobs_created_by_idx on public.generation_jobs (created_by);

create table public.ai_proposals (
  id                  uuid primary key default gen_random_uuid(),
  agency_id           uuid not null references public.agencies (id) on delete cascade,
  job_id              uuid not null,
  kind                public.proposal_kind not null,
  title               text not null check (length(btrim(title)) between 1 and 300),
  payload             jsonb not null,
  source_document_id  uuid,
  source_quote        text not null default '' check (length(source_quote) <= 2000),
  quote_verified      boolean not null default false,
  status              public.proposal_status not null default 'pending',
  result_id           uuid,
  decided_by          uuid references public.profiles (id) on delete set null,
  decided_at          timestamptz,
  created_at          timestamptz not null default now(),
  check ((status = 'pending') = (decided_at is null)),
  foreign key (agency_id, job_id)
    references public.generation_jobs (agency_id, id) on delete cascade,
  foreign key (agency_id, source_document_id)
    references public.standards_documents (agency_id, id) on delete set null (source_document_id)
);
create index ai_proposals_agency_status_kind_idx on public.ai_proposals (agency_id, status, kind);
create index ai_proposals_job_idx on public.ai_proposals (agency_id, job_id);
create index ai_proposals_source_document_idx on public.ai_proposals (agency_id, source_document_id);
create index ai_proposals_decided_by_idx on public.ai_proposals (decided_by);

alter table public.ai_usage
  add column generation_job_id uuid references public.generation_jobs (id) on delete set null;
create index ai_usage_generation_job_idx on public.ai_usage (generation_job_id);

-- ---------------------------------------------------------------------------------------------
-- Privileges and row-level security
-- ---------------------------------------------------------------------------------------------
grant select, insert, delete on public.standards_chunks to authenticated;
grant select, insert, update, delete on public.generation_jobs, public.ai_proposals to authenticated;
grant all on public.standards_chunks, public.generation_jobs, public.ai_proposals to service_role;
revoke all on public.standards_chunks, public.generation_jobs, public.ai_proposals from anon;

alter table public.standards_chunks enable row level security;
alter table public.generation_jobs  enable row level security;
alter table public.ai_proposals     enable row level security;

-- Chunks are readable wherever their document is (every member; the tutor uses them later).
create policy standards_chunks_select on public.standards_chunks for select to authenticated
  using (private.can_read_agency(agency_id));
create policy standards_chunks_insert on public.standards_chunks for insert to authenticated
  with check (private.has_role(agency_id, array['admin']::public.member_role[]));
create policy standards_chunks_delete on public.standards_chunks for delete to authenticated
  using (private.has_role(agency_id, array['admin']::public.member_role[]));

-- AI runs and proposals are agency-admin only.
do $$
declare t text;
begin
  foreach t in array array['generation_jobs', 'ai_proposals']
  loop
    execute format(
      'create policy %I on public.%I for select to authenticated '
      'using (private.has_role(agency_id, array[''admin'']::public.member_role[]))',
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

-- ---------------------------------------------------------------------------------------------
-- Search: rank by meaning (embedding distance) and by keywords separately, then combine the two
-- rankings (reciprocal rank fusion). Runs as the caller, so row-level security still applies.
-- ---------------------------------------------------------------------------------------------
create function public.match_standards_chunks(
  p_agency_id        uuid,
  p_query            text,
  p_query_embedding  extensions.vector(1536) default null,
  p_match_count      integer default 8,
  p_document_ids     uuid[] default null
)
returns table (
  id              uuid,
  document_id     uuid,
  document_title  text,
  heading         text,
  content         text,
  page_from       integer,
  page_to         integer,
  score           double precision
)
language sql
stable
security invoker
set search_path = ''
as $$
  with params as (
    select least(greatest(coalesce(p_match_count, 8), 1), 50) as n,
           websearch_to_tsquery('english'::regconfig, coalesce(p_query, '')) as q
  ),
  candidates as (
    select c.*
    from public.standards_chunks c
    where c.agency_id = p_agency_id
      and (p_document_ids is null or c.document_id = any (p_document_ids))
  ),
  semantic as (
    select c.id,
           row_number() over (order by c.embedding operator(extensions.<=>) p_query_embedding) as rank
    from candidates c
    where p_query_embedding is not null and c.embedding is not null
    order by c.embedding operator(extensions.<=>) p_query_embedding
    limit (select n * 4 from params)
  ),
  keyword as (
    select c.id,
           row_number() over (order by ts_rank_cd(c.fts, p.q) desc) as rank
    from candidates c, params p
    where c.fts @@ p.q
    order by ts_rank_cd(c.fts, p.q) desc
    limit (select n * 4 from params)
  ),
  fused as (
    select coalesce(s.id, k.id) as id,
           coalesce(1.0 / (60 + s.rank), 0) + coalesce(1.0 / (60 + k.rank), 0) as score
    from semantic s
    full outer join keyword k on k.id = s.id
  )
  select c.id, c.document_id, d.title, c.heading, c.content, c.page_from, c.page_to, f.score
  from fused f
  join public.standards_chunks c on c.id = f.id
  join public.standards_documents d on d.agency_id = c.agency_id and d.id = c.document_id
  order by f.score desc, c.ordinal
  limit (select n from params);
$$;
revoke all on function public.match_standards_chunks(uuid, text, extensions.vector, integer, uuid[]) from public, anon;
grant execute on function public.match_standards_chunks(uuid, text, extensions.vector, integer, uuid[]) to authenticated, service_role;

-- This month's metered AI spend for one agency. Server only: the budget check runs with the
-- secret key after the caller's membership has been checked.
create function public.agency_ai_month_spend(p_agency_id uuid)
returns numeric
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(sum(u.cost_usd), 0)
  from public.ai_usage u
  where u.agency_id = p_agency_id
    and u.created_at >= date_trunc('month', now());
$$;
revoke all on function public.agency_ai_month_spend(uuid) from public, anon, authenticated;
grant execute on function public.agency_ai_month_spend(uuid) to service_role;
