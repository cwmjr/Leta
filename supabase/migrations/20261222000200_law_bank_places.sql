-- LETA: the law bank knows cities and counties.
--
-- Shared law used to reach every agency in its state, which is right for a state code and wrong for one city's
-- ordinances. Agencies now say which county (or parish) and city they serve, and shared county and city law says
-- where it applies. A city's law reaches agencies of that city, and agencies that serve its whole county, such as a
-- sheriff's office; county law reaches every agency in the county.
--
-- An agency's own private law isn't affected: it's always that agency's.

alter table public.agencies
  add column county text not null default '' check (length(county) <= 80),
  add column city   text not null default '' check (length(city) <= 80);

alter table public.law_sources
  add column county text not null default '' check (length(county) <= 80),
  add column city   text not null default '' check (length(city) <= 80),
  -- Shared local law without a place would reach nobody, or everybody.
  add constraint law_sources_shared_place check (
    agency_id is not null
    or (level <> 'county' or btrim(county) <> '') and (level <> 'municipal' or btrim(city) <> '')
  );

-- "East Baton Rouge Parish" and "east baton rouge" are the same place, as are "City of Baton Rouge" and "Baton Rouge".
-- src/lib/law/places.ts does the same in the app: change them together.
create function private.place_key(p_name text)
returns text
language sql
immutable
set search_path = ''
as $$
  select lower(btrim(regexp_replace(
    regexp_replace(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'), '^ ?(city|town|village) of ', '', 'i'),
    ' (parish|county|borough) ?$', '', 'i')));
$$;

-- Whether shared law of this level and place reaches an agency there. The state is checked by the caller.
create function private.law_reaches(p_level public.law_level, p_county text, p_city text, p_agency_county text, p_agency_city text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case p_level
    when 'county' then private.place_key(p_county) <> '' and private.place_key(p_county) = private.place_key(p_agency_county)
    when 'municipal' then private.place_key(p_city) <> '' and (
      private.place_key(p_city) = private.place_key(p_agency_city)
      or (private.place_key(p_agency_city) = '' and private.place_key(p_county) <> ''
          and private.place_key(p_county) = private.place_key(p_agency_county))
    )
    else true
  end;
$$;
revoke all on function private.place_key(text) from public;
revoke all on function private.law_reaches(public.law_level, text, text, text, text) from public;
grant execute on function private.place_key(text) to authenticated, service_role;
grant execute on function private.law_reaches(public.law_level, text, text, text, text) to authenticated, service_role;

-- The same search, reaching only the local law of the agency's own county and city.
create or replace function public.match_law_sections(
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
          and (l.agency_id = a.id or (l.agency_id is null and l.jurisdiction in ('US', a.state)
                 and private.law_reaches(l.level, l.county, l.city, a.county, a.city)))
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
