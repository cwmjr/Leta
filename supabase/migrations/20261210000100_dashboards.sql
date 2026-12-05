-- LETA phase 9: dashboards, AI use and support access.
--
--   training_report(...)          how people do on tests: by skill, category, objective and month, and what goes wrong
--   training_status(...)          who is behind, waiting, or hasn't been seen for a while
--   review_speed(...)             how long reviewers take. Agency admins
--   ai_usage_report(...)          what AI was used for and what it cost
--   platform_agency_overview()    gains active people, storage and last month's AI. Counts only, as before
--   support_read(...)             the only way a platform admin with a grant reads an agency. Logs every read
--
-- Each works out once whose figures the caller may see, then adds up, so nothing is checked row by row.

-- ---------------------------------------------------------------------------------------------
-- Whose figures someone may see
-- ---------------------------------------------------------------------------------------------
-- Admins: every trainee. FTOs: the ones paired with them. Everyone: themselves, when they ask for themselves.
create function private.followed_trainees(p_agency uuid, p_cohort uuid, p_user uuid)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.user_id
  from public.memberships m
  where m.agency_id = p_agency
    and m.status <> 'disabled'
    and (p_cohort is null or m.cohort_id = p_cohort)
    and (p_user is null or m.user_id = p_user)
    and (
      (p_user = (select auth.uid()) and (select private.is_member(p_agency)))
      or (
        m.role = 'trainee'
        and (
          (select private.has_role(p_agency, array['admin']::public.member_role[]))
          or (
            (select private.has_role(p_agency, array['fto']::public.member_role[]))
            and exists (
              select 1 from public.fto_trainees f
              where f.agency_id = p_agency and f.fto_user_id = (select auth.uid()) and f.trainee_user_id = m.user_id
            )
          )
        )
      )
    );
$$;
revoke all on function private.followed_trainees(uuid, uuid, uuid) from public;

-- The tests that count: assigned, handed in, and with results the trainee may see. If someone did a scenario more than
-- once, the last time counts. So staff and trainees always look at the same figures.
create function private.final_tests(p_agency uuid, p_cohort uuid, p_user uuid)
returns table (user_id uuid, scenario_id uuid, submission_id uuid, version_id uuid, hand_in_id uuid, submitted_at timestamptz, percent numeric)
language sql
stable
security definer
set search_path = ''
as $$
  select distinct on (s.user_id, s.scenario_id)
         s.user_id, s.scenario_id, s.id, s.version_id, v.id, s.submitted_at, g.percent
  from public.submissions s
  join private.followed_trainees(p_agency, p_cohort, p_user) as p(user_id) on p.user_id = s.user_id
  cross join lateral (
    select x.id from public.submission_versions x where x.submission_id = s.id order by x.version_no desc limit 1
  ) v
  join public.submission_grades g on g.submission_version_id = v.id and g.percent is not null
  where s.agency_id = p_agency
    and s.assignment_id is not null
    and s.status = 'submitted'
    and (s.results = 'immediate' or s.released_at is not null)
  order by s.user_id, s.scenario_id, s.submitted_at desc;
$$;
revoke all on function private.final_tests(uuid, uuid, uuid) from public;

-- ---------------------------------------------------------------------------------------------
-- How people do
-- ---------------------------------------------------------------------------------------------
-- An objective is judged by the tasks that test its kind, as in src/lib/scenarios/remedy.ts, and by the whole
-- test when the scenario has no such task.
create function public.training_report(p_agency_id uuid, p_cohort_id uuid default null, p_user_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_member(p_agency_id) then
    raise exception 'Agency not found' using errcode = 'P0002';
  end if;
  return (
    with people as materialized (
      select f.user_id from private.followed_trainees(p_agency_id, p_cohort_id, p_user_id) as f(user_id)
    ),
    finals as materialized (select * from private.final_tests(p_agency_id, p_cohort_id, p_user_id)),
    task_types as materialized (
      select sv.id as version_id, task.value ->> 'id' as task_id, task.value ->> 'type' as type
      from public.scenario_versions sv
      cross join lateral jsonb_array_elements(coalesce(sv.content -> 'tasks', '[]'::jsonb)) as task (value)
      where sv.id in (select f.version_id from finals f)
    ),
    scores as materialized (
      select f.user_id, f.scenario_id, f.submission_id, t.type, x.task_id, x.item, x.label, x.status, x.score, x.max_score
      from finals f
      join public.submission_scores x on x.submission_version_id = f.hand_in_id and x.status <> 'review'
      join task_types t on t.version_id = f.version_id and t.task_id = x.task_id
    ),
    by_task as materialized (
      select s.user_id, s.submission_id, s.type, sum(s.score) / sum(s.max_score) * 100 as percent
      from scores s
      group by s.user_id, s.submission_id, s.type, s.task_id
      having sum(s.max_score) > 0
    ),
    by_objective as materialized (
      select f.user_id, f.submission_id, o.id as objective_id, coalesce(avg(t.percent), f.percent) as percent
      from finals f
      join public.scenario_objectives so on so.scenario_id = f.scenario_id
      join public.objectives o on o.id = so.objective_id and o.archived_at is null
      left join by_task t on t.submission_id = f.submission_id
        and t.type = any (case o.kind
          when 'report_writing' then array['report']
          when 'form' then array['forms']
          when 'procedure' then array['procedure']
          when 'policy' then array['report', 'forms', 'procedure']
          else array['legal'] end)
      group by f.user_id, f.submission_id, f.percent, o.id
    ),
    -- What was right to do, and what someone did that wasn't. A step or question belongs to one scenario; a statute,
    -- case or form can come up in several.
    checked as materialized (
      select s.scenario_id, s.submission_id, s.label, s.status, split_part(s.item, ':', 1) as kind,
             case when split_part(s.item, ':', 1) in ('step', 'question') then s.scenario_id || ':' || s.item else s.item end as key,
             s.label like '%doesn''t fit' or s.label like '%doesn''t control here' or s.label like '%isn''t needed here' as extra
      from scores s
      where split_part(s.item, ':', 1) in ('offense', 'case', 'step', 'form', 'extra', 'question')
    ),
    wrong as (
      select c.kind, c.key, c.extra, mode() within group (order by c.label) as label,
             count(distinct c.submission_id) filter (where c.status <> 'correct') as wrong,
             array_agg(distinct c.scenario_id) as scenarios
      from checked c
      group by c.kind, c.key, c.extra
      having count(*) filter (where c.status <> 'correct') > 0
    ),
    times_done as materialized (select f.scenario_id, count(*) as times from finals f group by f.scenario_id),
    ranked as (
      select w.*, n.out_of,
             row_number() over (partition by w.kind order by w.wrong desc, w.wrong::numeric / n.out_of desc, w.label) as place
      from wrong w
      cross join lateral (select sum(t.times) as out_of from times_done t where t.scenario_id = any (w.scenarios)) n
    ),
    each_skill as (
      select k.user_id, jsonb_object_agg(k.type, k.percent) as skills
      from (select t.user_id, t.type, round(avg(t.percent), 1) as percent from by_task t group by t.user_id, t.type) k
      group by k.user_id
    ),
    each_objective as (
      select k.user_id, jsonb_object_agg(k.objective_id, k.percent) as objectives
      from (select b.user_id, b.objective_id, round(avg(b.percent), 1) as percent from by_objective b group by b.user_id, b.objective_id) k
      group by k.user_id
    ),
    forms as (
      select s.submission_id, split_part(s.item, ':', 2) as form_id,
             bool_or(split_part(s.item, ':', 3) = '' and s.status = 'incorrect') as missing
      from scores s
      where s.item like 'form:%'
      group by 1, 2
    )
    select jsonb_build_object(
      'people', (select count(*) from people),
      'tested', (select count(distinct f.user_id) from finals f),
      'tests', (select count(*) from finals),
      'average', (select round(avg(f.percent), 1) from finals f),
      'formsNeeded', (select count(*) from forms),
      'formsDone', (select count(*) from forms where not missing),
      'months', coalesce((
        select jsonb_agg(jsonb_build_object('month', m.month, 'percent', m.percent, 'tests', m.tests) order by m.month)
        from (
          select to_char(f.submitted_at at time zone 'utc', 'YYYY-MM') as month, round(avg(f.percent), 1) as percent, count(*) as tests
          from finals f group by 1
        ) m), '[]'::jsonb),
      'skills', coalesce((
        select jsonb_agg(jsonb_build_object('id', k.type, 'percent', k.percent, 'tests', k.tests))
        from (
          select t.type, round(avg(t.percent), 1) as percent, count(distinct t.submission_id) as tests
          from by_task t group by t.type
        ) k), '[]'::jsonb),
      'categories', coalesce((
        select jsonb_agg(jsonb_build_object('id', c.category_id, 'percent', c.percent, 'tests', c.tests))
        from (
          select sc.category_id, round(avg(f.percent), 1) as percent, count(*) as tests
          from finals f join public.scenarios sc on sc.id = f.scenario_id group by sc.category_id
        ) c), '[]'::jsonb),
      'objectives', coalesce((
        select jsonb_agg(jsonb_build_object('id', o.objective_id, 'percent', o.percent, 'tests', o.tests))
        from (
          select b.objective_id, round(avg(b.percent), 1) as percent, count(*) as tests
          from by_objective b group by b.objective_id
        ) o), '[]'::jsonb),
      'criteria', coalesce((
        select jsonb_agg(jsonb_build_object('id', c.label, 'percent', c.percent, 'tests', c.tests))
        from (
          select mode() within group (order by s.label) as label, round(avg(s.score / s.max_score) * 100, 1) as percent,
                 count(distinct s.submission_id) as tests
          from scores s where s.item like 'criterion:%' and s.max_score > 0 group by lower(s.label)
        ) c), '[]'::jsonb),
      'missed', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'kind', r.kind, 'label', r.label, 'extra', r.extra, 'wrong', r.wrong, 'outOf', r.out_of,
                 'scenarioId', case when cardinality(r.scenarios) = 1 then r.scenarios[1] end) order by r.kind, r.place)
        from ranked r where r.place <= 8), '[]'::jsonb),
      'each', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'userId', e.user_id, 'percent', e.percent, 'tests', e.tests,
                 'skills', coalesce(k.skills, '{}'::jsonb), 'objectives', coalesce(o.objectives, '{}'::jsonb)))
        from (
          select f.user_id, round(avg(f.percent), 1) as percent, count(*) as tests from finals f group by f.user_id
        ) e
        left join each_skill k on k.user_id = e.user_id
        left join each_objective o on o.user_id = e.user_id), '[]'::jsonb)
    )
  );
end;
$$;

-- What each person has done and still has to do. `overdue` counts assignments whose date has passed with something in
-- them unfinished; work that came back for changes counts as handed in.
create function public.training_status(p_agency_id uuid, p_cohort_id uuid default null, p_user_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_member(p_agency_id) then
    raise exception 'Agency not found' using errcode = 'P0002';
  end if;
  return (
    with people as materialized (
      select f.user_id from private.followed_trainees(p_agency_id, p_cohort_id, p_user_id) as f(user_id)
    ),
    open_lessons as materialized (
      select l.id, l.module_id
      from public.lessons l
      join public.modules m on m.id = l.module_id and m.status = 'published'
      where l.agency_id = p_agency_id and l.current_version_id is not null and l.archived_at is null
    ),
    results as materialized (
      select t.user_id, round(avg(t.percent), 1) as percent, count(*) as tests
      from private.final_tests(p_agency_id, p_cohort_id, p_user_id) t
      group by t.user_id
    ),
    given as materialized (
      select a.id, a.due_at, r.user_id
      from public.assignments a
      join public.assignment_recipients r on r.assignment_id = a.id
      join people p on p.user_id = r.user_id
      where a.agency_id = p_agency_id and a.archived_at is null and (a.opens_at is null or a.opens_at <= now())
    ),
    unfinished as materialized (
      select g.user_id, g.due_at
      from given g
      where exists (
        select 1
        from public.assignment_items i
        join public.scenarios sc on sc.id = i.scenario_id and sc.current_version_id is not null and sc.archived_at is null
        where i.assignment_id = g.id
          and not exists (
            select 1 from public.submissions s
            where s.user_id = g.user_id and s.scenario_id = i.scenario_id and s.assignment_id = g.id
              and (s.status = 'submitted' or s.returned_at is not null)
          )
      ) or exists (
        select 1
        from public.assignment_items i
        join open_lessons l on l.id = i.lesson_id or l.module_id = i.module_id
        where i.assignment_id = g.id
          and not exists (
            select 1 from public.lesson_progress lp where lp.user_id = g.user_id and lp.lesson_id = l.id
          )
      )
    )
    select jsonb_build_object(
      'lessons', (select count(*) from open_lessons),
      'each', coalesce((
        select jsonb_agg(jsonb_build_object(
          'userId', p.user_id,
          'percent', t.percent,
          'tests', coalesce(t.tests, 0),
          'lessonsDone', (
            select count(*) from public.lesson_progress lp join open_lessons l on l.id = lp.lesson_id where lp.user_id = p.user_id),
          'open', (select count(*) from unfinished u where u.user_id = p.user_id),
          'overdue', (select count(*) from unfinished u where u.user_id = p.user_id and u.due_at < now()),
          'nextDue', (select min(u.due_at) from unfinished u where u.user_id = p.user_id and u.due_at >= now()),
          'waiting', (
            select count(*) from public.submissions s
            where s.agency_id = p_agency_id and s.user_id = p.user_id and s.assignment_id is not null
              and s.status = 'submitted' and s.results = 'after_review' and s.released_at is null),
          'returned', (
            select count(*) from public.submissions s
            where s.agency_id = p_agency_id and s.user_id = p.user_id and s.status = 'in_progress' and s.returned_at is not null),
          'lastActive', greatest(
            (select max(x.created_at) from public.lesson_attempts x where x.agency_id = p_agency_id and x.user_id = p.user_id),
            (select max(x.completed_at) from public.lesson_progress x where x.agency_id = p_agency_id and x.user_id = p.user_id),
            (select max(x.updated_at) from public.submissions x where x.agency_id = p_agency_id and x.user_id = p.user_id))
        )) from people p left join results t on t.user_id = p.user_id), '[]'::jsonb)
    )
  );
end;
$$;

-- Decisions in the past 90 days, by who made them.
create function public.review_speed(p_agency_id uuid)
returns table (user_id uuid, approved integer, returned integer, median_hours numeric)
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
  select r.decided_by,
         (count(*) filter (where r.decision = 'approved'))::integer,
         (count(*) filter (where r.decision = 'returned'))::integer,
         round((percentile_cont(0.5) within group (order by extract(epoch from r.decided_at - v.submitted_at) / 3600))::numeric, 1)
  from public.submission_reviews r
  join public.submission_versions v on v.id = r.submission_version_id
  where r.agency_id = p_agency_id and r.decided_by is not null and r.decided_at > now() - interval '90 days'
  group by r.decided_by;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- AI use
-- ---------------------------------------------------------------------------------------------
-- This month by feature, and the last six months. Null: the platform's own work on the shared library. Only the
-- agency's admins see who used it.
create function public.ai_usage_report(p_agency_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_admin boolean := p_agency_id is not null and private.has_role(p_agency_id, array['admin']::public.member_role[]);
begin
  if not v_admin and not private.is_platform_admin() then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  return (
    with used as materialized (
      select u.user_id, u.feature, u.cost_usd, u.created_at
      from public.ai_usage u
      where u.agency_id is not distinct from p_agency_id
        and u.created_at >= date_trunc('month', now()) - interval '5 months'
    ),
    now_used as (select * from used u where u.created_at >= date_trunc('month', now()))
    select jsonb_build_object(
      'months', coalesce((
        select jsonb_agg(jsonb_build_object('month', m.month, 'cost', m.cost, 'calls', m.calls) order by m.month)
        from (
          select to_char(u.created_at at time zone 'utc', 'YYYY-MM') as month, round(sum(u.cost_usd), 4) as cost, count(*) as calls
          from used u group by 1
        ) m), '[]'::jsonb),
      'features', coalesce((
        select jsonb_agg(jsonb_build_object('id', f.feature, 'cost', f.cost, 'calls', f.calls) order by f.cost desc, f.feature)
        from (
          select u.feature, round(sum(u.cost_usd), 4) as cost, count(*) as calls from now_used u group by u.feature
        ) f), '[]'::jsonb),
      'people', case when v_admin then coalesce((
        select jsonb_agg(jsonb_build_object('id', p.user_id, 'cost', p.cost, 'calls', p.calls) order by p.cost desc)
        from (
          select u.user_id, round(sum(u.cost_usd), 4) as cost, count(*) as calls
          from now_used u group by u.user_id order by 2 desc limit 25
        ) p), '[]'::jsonb) end
    )
  );
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Platform overview: counts only, no names and no training data
-- ---------------------------------------------------------------------------------------------
drop function public.platform_agency_overview();
create function public.platform_agency_overview()
returns table (
  id uuid,
  name text,
  slug text,
  state text,
  status public.agency_status,
  is_demo boolean,
  ai_monthly_budget_usd numeric,
  admins bigint,
  ftos bigint,
  trainees bigint,
  ai_spend_this_month numeric,
  ai_spend_last_month numeric,
  active_people bigint, -- did something in the past 30 days
  storage_bytes bigint,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_platform_admin() then
    raise exception 'Platform admins only' using errcode = '42501';
  end if;
  return query
  with stored as (
    select private.storage_agency(o.name) as agency_id, sum((o.metadata ->> 'size')::bigint)::bigint as bytes
    from storage.objects o
    where o.bucket_id in ('library', 'footage')
    group by 1
  ),
  spent as (
    select u.agency_id,
           coalesce(sum(u.cost_usd) filter (where u.created_at >= date_trunc('month', now())), 0) as this_month,
           coalesce(sum(u.cost_usd) filter (where u.created_at < date_trunc('month', now())), 0) as last_month
    from public.ai_usage u
    where u.agency_id is not null and u.created_at >= date_trunc('month', now()) - interval '1 month'
    group by u.agency_id
  ),
  people as (
    select m.agency_id,
           count(*) filter (where m.role = 'admin') as admins,
           count(*) filter (where m.role = 'fto') as ftos,
           count(*) filter (where m.role = 'trainee') as trainees,
           count(*) filter (where
             exists (select 1 from public.lesson_attempts x where x.user_id = m.user_id and x.agency_id = m.agency_id and x.created_at > now() - interval '30 days')
             or exists (select 1 from public.lesson_progress x where x.user_id = m.user_id and x.agency_id = m.agency_id and x.completed_at > now() - interval '30 days')
             or exists (select 1 from public.submissions x where x.agency_id = m.agency_id and x.user_id = m.user_id and x.updated_at > now() - interval '30 days')
             or exists (select 1 from public.audit_events x where x.agency_id = m.agency_id and x.actor_id = m.user_id and x.created_at > now() - interval '30 days')
             or exists (select 1 from public.ai_usage x where x.agency_id = m.agency_id and x.user_id = m.user_id and x.created_at > now() - interval '30 days')
           ) as active
    from public.memberships m
    where m.status <> 'disabled'
    group by m.agency_id
  )
  select a.id, a.name, a.slug, a.state, a.status, a.is_demo, a.ai_monthly_budget_usd,
         coalesce(p.admins, 0), coalesce(p.ftos, 0), coalesce(p.trainees, 0),
         coalesce(s.this_month, 0), coalesce(s.last_month, 0), coalesce(p.active, 0), coalesce(f.bytes, 0), a.created_at
  from public.agencies a
  left join people p on p.agency_id = a.id
  left join spent s on s.agency_id = a.id
  left join stored f on f.agency_id = a.id
  order by a.is_demo desc, a.name;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Support access
-- ---------------------------------------------------------------------------------------------
-- Until now a grant opened the tables themselves, and nothing logged what was read. From here on it opens
-- support_read() and nothing else.
create or replace function private.can_read_agency(p_agency uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_member(p_agency);
$$;

alter policy memberships_select on public.memberships
  using (
    user_id = (select auth.uid())
    or private.has_role(agency_id, array['admin', 'fto']::public.member_role[])
    or (private.is_member(agency_id) and role in ('admin', 'fto'))
    or (private.is_platform_admin() and role = 'admin')
  );
alter policy fto_trainees_select on public.fto_trainees
  using (
    private.has_role(agency_id, array['admin']::public.member_role[])
    or (fto_user_id = (select auth.uid()) and private.is_member(agency_id))
    or (trainee_user_id = (select auth.uid()) and private.is_member(agency_id))
  );
alter policy form_versions_select on public.form_versions
  using (
    private.has_role(agency_id, array['admin', 'fto']::public.member_role[])
    or (status <> 'draft' and private.is_member(agency_id))
  );
alter policy form_fields_select on public.form_fields
  using (
    private.has_role(agency_id, array['admin', 'fto']::public.member_role[])
    or (
      private.is_member(agency_id)
      and exists (
        select 1 from public.form_versions v
        where v.id = form_fields.form_version_id and v.status <> 'draft'
      )
    )
  );
alter policy modules_select on public.modules
  using (
    private.has_role(agency_id, array['admin', 'fto']::public.member_role[])
    or (status = 'published' and private.is_member(agency_id))
  );
alter policy lessons_select on public.lessons
  using (
    private.has_role(agency_id, array['admin', 'fto']::public.member_role[])
    or (
      current_version_id is not null and archived_at is null
      and private.is_member(agency_id)
      and exists (select 1 from public.modules m where m.id = lessons.module_id and m.status = 'published')
    )
  );
alter policy lesson_versions_select on public.lesson_versions
  using (
    private.has_role(agency_id, array['admin', 'fto']::public.member_role[])
    or (
      status <> 'draft' and private.is_member(agency_id)
      and exists (select 1 from public.lessons l where l.id = lesson_versions.lesson_id)
    )
  );
alter policy lesson_sources_select on public.lesson_sources
  using (
    private.has_role(agency_id, array['admin', 'fto']::public.member_role[])
    or (
      private.is_member(agency_id)
      and exists (
        select 1 from public.lesson_versions v
        where v.id = lesson_sources.version_id and v.status <> 'draft'
      )
    )
  );
-- Fails if any rule still relies on it, which is the point.
drop function private.has_support_grant(uuid);

-- The grant the caller holds for an agency right now, if any.
create function private.live_support_grant(p_agency uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select g.id
  from public.support_access_grants g
  where g.agency_id = p_agency
    and g.platform_admin_id = (select auth.uid())
    and g.revoked_at is null
    and g.expires_at > now()
    and private.is_platform_admin()
  order by g.expires_at desc
  limit 1;
$$;
revoke all on function private.live_support_grant(uuid) from public;

-- An agency's admins give a grant and end it. Nothing else about it can be set or changed: a later creation date
-- would make it last longer than a week.
revoke insert, update, delete on public.support_access_grants from authenticated;
grant insert (agency_id, platform_admin_id, granted_by, reason, expires_at) on public.support_access_grants to authenticated;
grant update (revoked_at) on public.support_access_grants to authenticated;

create function private.support_access_grants_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if not exists (select 1 from public.platform_admins p where p.user_id = new.platform_admin_id) then
      raise exception 'Only platform support can be let in' using errcode = '23514';
    end if;
    return new;
  end if;
  if old.revoked_at is not null then
    raise exception 'That access has already ended' using errcode = '22023';
  end if;
  new.revoked_at := now();
  return new;
end;
$$;
create trigger support_access_grants_guard before insert or update on public.support_access_grants
  for each row execute function private.support_access_grants_guard();
create index support_access_log_agency_idx on public.support_access_log (agency_id, at desc);

-- Who an agency admin can let in.
create function public.support_contacts()
returns table (id uuid, full_name text, email text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.memberships m
    where m.user_id = (select auth.uid()) and m.role = 'admin' and m.status <> 'disabled'
  ) then
    raise exception 'Agency admins only' using errcode = '42501';
  end if;
  return query
  select p.id, p.full_name, p.email
  from public.platform_admins a join public.profiles p on p.id = a.user_id
  order by p.full_name, p.email;
end;
$$;

-- For an agency's admins: who was let in, and what they looked at. Their names aren't readable otherwise.
create function public.support_access_overview(p_agency_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.has_role(p_agency_id, array['admin']::public.member_role[]) then
    raise exception 'Agency admins only' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'grants', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', g.id, 'name', coalesce(nullif(p.full_name, ''), p.email), 'grantedBy', coalesce(nullif(b.full_name, ''), b.email),
               'reason', g.reason, 'createdAt', g.created_at, 'expiresAt', g.expires_at, 'revokedAt', g.revoked_at,
               'live', g.revoked_at is null and g.expires_at > now()) order by g.created_at desc)
      from (select * from public.support_access_grants x where x.agency_id = p_agency_id order by x.created_at desc limit 50) g
      left join public.profiles p on p.id = g.platform_admin_id
      left join public.profiles b on b.id = g.granted_by), '[]'::jsonb),
    'log', coalesce((
      select jsonb_agg(jsonb_build_object('at', l.at, 'name', coalesce(nullif(p.full_name, ''), p.email), 'target', l.target) order by l.at desc)
      from (select * from public.support_access_log x where x.agency_id = p_agency_id order by x.at desc limit 100) l
      left join public.profiles p on p.id = l.actor_id), '[]'::jsonb)
  );
end;
$$;

-- What support sees: how the agency is set up, who's in it, and where things stand. Not what trainees wrote, not the
-- answers, not conversations with the tutor, and no files. Every call is logged before anything is read.
create function public.support_read(p_agency_id uuid, p_section text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_grant uuid := private.live_support_grant(p_agency_id);
begin
  if v_grant is null then
    raise exception 'You don''t have support access to this agency' using errcode = '42501';
  end if;
  if p_section is null or p_section not in ('overview', 'people', 'library', 'training', 'work', 'activity') then
    raise exception 'There is no such section' using errcode = '22023';
  end if;
  insert into public.support_access_log (grant_id, agency_id, actor_id, action, target)
  values (v_grant, p_agency_id, (select auth.uid()), 'read', p_section);

  if p_section = 'overview' then
    return (
      select jsonb_build_object(
        'agency', jsonb_build_object('name', a.name, 'state', a.state, 'jurisdiction', a.jurisdiction, 'status', a.status, 'settings', a.settings, 'budget', a.ai_monthly_budget_usd),
        'counts', jsonb_build_object(
          'documents', (select count(*) from public.standards_documents x where x.agency_id = a.id),
          'forms', (select count(*) from public.department_forms x where x.agency_id = a.id and x.archived_at is null),
          'procedures', (select count(*) from public.procedures x where x.agency_id = a.id and x.archived_at is null),
          'policyRules', (select count(*) from public.policy_rules x where x.agency_id = a.id and x.active),
          'statutes', (select count(*) from public.agency_training_statutes x where x.agency_id = a.id),
          'cases', (select count(*) from public.agency_training_cases x where x.agency_id = a.id),
          'modules', (select count(*) from public.modules x where x.agency_id = a.id and x.status = 'published'),
          'scenarios', (select count(*) from public.scenarios x where x.agency_id = a.id and x.current_version_id is not null and x.archived_at is null),
          'assignments', (select count(*) from public.assignments x where x.agency_id = a.id and x.archived_at is null)),
        'problems', coalesce((
          select jsonb_agg(jsonb_build_object('what', p.what, 'error', p.error, 'at', p.at) order by p.at desc)
          from (
            (select 'Document: ' || d.title as what, coalesce(d.ingest_error, '') as error, d.updated_at as at
             from public.standards_documents d where d.agency_id = a.id and d.ingest_status = 'failed'
             order by d.updated_at desc limit 20)
            union all
            (select 'AI run: ' || replace(j.kind::text, '_', ' '), coalesce(j.error, ''), j.created_at
             from public.generation_jobs j
             where j.agency_id = a.id and j.status = 'failed' and j.created_at > now() - interval '30 days'
             order by j.created_at desc limit 20)
            union all
            (select 'Compliance check', coalesce(c.error, ''), c.started_at
             from public.content_checks c
             where c.agency_id = a.id and c.status = 'failed' and c.started_at > now() - interval '30 days'
             order by c.started_at desc limit 20)
          ) p), '[]'::jsonb))
      from public.agencies a where a.id = p_agency_id
    );
  elsif p_section = 'people' then
    return coalesce((
      select jsonb_agg(jsonb_build_object(
               'name', coalesce(nullif(p.full_name, ''), p.email), 'email', p.email, 'role', m.role, 'status', m.status,
               'cohort', c.name, 'invitedAt', m.invited_at, 'activatedAt', m.activated_at,
               'pairs', (select count(*) from public.fto_trainees f
                         where f.agency_id = m.agency_id and m.user_id in (f.fto_user_id, f.trainee_user_id)))
             order by m.role, p.full_name)
      from public.memberships m
      join public.profiles p on p.id = m.user_id
      left join public.cohorts c on c.id = m.cohort_id
      where m.agency_id = p_agency_id), '[]'::jsonb);
  elsif p_section = 'library' then
    return jsonb_build_object(
      'documents', coalesce((
        select jsonb_agg(jsonb_build_object('title', d.title, 'type', d.doc_type, 'status', d.ingest_status, 'error', d.ingest_error,
                                            'sections', d.chunk_count, 'fileName', d.file_name, 'sizeBytes', d.size_bytes, 'at', d.created_at) order by d.title)
        from public.standards_documents d where d.agency_id = p_agency_id), '[]'::jsonb),
      'forms', coalesce((
        select jsonb_agg(jsonb_build_object('title', f.name, 'archived', f.archived_at is not null,
                 'published', (select v.version_no from public.form_versions v where v.id = f.current_version_id),
                 'draft', exists (select 1 from public.form_versions v where v.form_id = f.id and v.status = 'draft')) order by f.name)
        from public.department_forms f where f.agency_id = p_agency_id), '[]'::jsonb),
      'procedures', coalesce((
        select jsonb_agg(jsonb_build_object('title', x.title, 'steps', jsonb_array_length(x.steps), 'archived', x.archived_at is not null) order by x.title)
        from public.procedures x where x.agency_id = p_agency_id), '[]'::jsonb),
      'statutes', (
        select jsonb_build_object('total', count(*), 'verified', count(*) filter (where t.elements_status = 'verified'))
        from public.agency_training_statutes t where t.agency_id = p_agency_id),
      'cases', (select count(*) from public.agency_training_cases t where t.agency_id = p_agency_id));
  elsif p_section = 'training' then
    return jsonb_build_object(
      'lessons', coalesce((
        select jsonb_agg(jsonb_build_object('module', m.title, 'moduleStatus', m.status, 'title', l.title, 'archived', l.archived_at is not null,
                 'published', l.current_version_id is not null,
                 'draft', exists (select 1 from public.lesson_versions v where v.lesson_id = l.id and v.status = 'draft'),
                 'finished', (select count(*) from public.lesson_progress x where x.lesson_id = l.id))
               order by m.sort_order, m.title, l.sort_order, l.title)
        from public.lessons l join public.modules m on m.id = l.module_id where l.agency_id = p_agency_id), '[]'::jsonb),
      'scenarios', coalesce((
        select jsonb_agg(jsonb_build_object('title', s.title, 'pool', s.pool, 'archived', s.archived_at is not null,
                 'published', s.current_version_id is not null,
                 'draft', exists (select 1 from public.scenario_versions v where v.scenario_id = s.id and v.status = 'draft'),
                 'attempts', (select count(*) from public.submissions x where x.scenario_id = s.id)) order by s.title)
        from public.scenarios s where s.agency_id = p_agency_id), '[]'::jsonb));
  elsif p_section = 'work' then
    return jsonb_build_object(
      'assignments', coalesce((
        select jsonb_agg(jsonb_build_object('title', a.title, 'dueAt', a.due_at, 'archived', a.archived_at is not null,
                 'people', (select count(*) from public.assignment_recipients r where r.assignment_id = a.id)) order by a.created_at desc)
        from (select * from public.assignments x where x.agency_id = p_agency_id order by x.created_at desc limit 100) a), '[]'::jsonb),
      'attempts', coalesce((
        select jsonb_agg(jsonb_build_object('name', coalesce(nullif(p.full_name, ''), p.email), 'scenario', c.title, 'practice', s.assignment_id is null,
                 'status', s.status, 'startedAt', s.started_at, 'submittedAt', s.submitted_at, 'returnedAt', s.returned_at, 'releasedAt', s.released_at,
                 'percent', g.percent, 'waiting', g.waiting) order by s.started_at desc)
        from (select * from public.submissions x where x.agency_id = p_agency_id order by x.started_at desc limit 100) s
        join public.scenarios c on c.id = s.scenario_id
        join public.profiles p on p.id = s.user_id
        left join lateral (
          select y.percent, y.waiting from public.submission_versions v join public.submission_grades y on y.submission_version_id = v.id
          where v.submission_id = s.id order by v.version_no desc limit 1
        ) g on true), '[]'::jsonb));
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('at', e.created_at, 'name', coalesce(nullif(p.full_name, ''), p.email), 'action', e.action, 'about', coalesce(e.details ->> 'title', e.details ->> 'name')) order by e.created_at desc)
    from (select * from public.audit_events x where x.agency_id = p_agency_id order by x.created_at desc limit 100) e
    left join public.profiles p on p.id = e.actor_id), '[]'::jsonb);
end;
$$;

revoke all on function
  public.training_report(uuid, uuid, uuid), public.training_status(uuid, uuid, uuid), public.review_speed(uuid),
  public.ai_usage_report(uuid), public.platform_agency_overview(), public.support_contacts(),
  public.support_access_overview(uuid), public.support_read(uuid, text)
from public, anon;
grant execute on function
  public.training_report(uuid, uuid, uuid), public.training_status(uuid, uuid, uuid), public.review_speed(uuid),
  public.ai_usage_report(uuid), public.platform_agency_overview(), public.support_contacts(),
  public.support_access_overview(uuid), public.support_read(uuid, text)
to authenticated;
