-- Courses: modules and single lessons bundled under one name and assigned in one go.
--
--   courses         a named set of lessons, such as "Domestic Violence" or "Intro to Report Writing"
--     course_items  whole modules and single lessons in it, in order
--
-- A lesson belongs to one module but can be in any number of courses. Trainees meet a course only through an
-- assignment, and what's in it follows the course, as a module's lessons follow the module. Whoever may publish
-- (admins, and FTOs where the agency allows it) builds courses; every member can read them.

-- ---------------------------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------------------------
create table public.courses (
  id           uuid primary key default gen_random_uuid(),
  agency_id    uuid not null references public.agencies (id) on delete cascade,
  title        text not null check (length(btrim(title)) between 1 and 160),
  description  text not null default '' check (length(description) <= 2000),
  -- Archived: not offered for new assignments. Assignments that have it keep it.
  archived_at  timestamptz,
  created_by   uuid references public.profiles (id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (agency_id, id)
);
create unique index courses_agency_title_key on public.courses (agency_id, lower(title));
create index courses_created_by_idx on public.courses (created_by);
create trigger courses_updated_at before update on public.courses
  for each row execute function private.set_updated_at();

create table public.course_items (
  id          uuid primary key default gen_random_uuid(),
  agency_id   uuid not null,
  course_id   uuid not null,
  module_id   uuid,
  lesson_id   uuid,
  sort_order  integer not null default 0,
  foreign key (agency_id, course_id) references public.courses (agency_id, id) on delete cascade,
  foreign key (agency_id, module_id) references public.modules (agency_id, id) on delete cascade,
  foreign key (agency_id, lesson_id) references public.lessons (agency_id, id) on delete cascade,
  constraint course_items_one_thing check (num_nonnulls(module_id, lesson_id) = 1),
  unique (course_id, module_id),
  unique (course_id, lesson_id)
);
create index course_items_agency_course_idx on public.course_items (agency_id, course_id, sort_order);
create index course_items_module_idx on public.course_items (agency_id, module_id);
create index course_items_lesson_idx on public.course_items (agency_id, lesson_id);

-- An assignment can hold courses too. A course that's been assigned can't be deleted, only archived.
alter table public.assignment_items add column course_id uuid;
alter table public.assignment_items
  add constraint assignment_items_course_fkey foreign key (agency_id, course_id) references public.courses (agency_id, id),
  add constraint assignment_items_course_key unique (assignment_id, course_id);
create index assignment_items_course_idx on public.assignment_items (agency_id, course_id);
do $$
declare v_name text;
begin
  select conname into v_name
  from pg_constraint
  where conrelid = 'public.assignment_items'::regclass and contype = 'c'
    and pg_get_constraintdef(oid) like '%num_nonnulls%';
  execute format('alter table public.assignment_items drop constraint %I', v_name);
end;
$$;
alter table public.assignment_items
  add constraint assignment_items_one_thing check (num_nonnulls(module_id, lesson_id, scenario_id, course_id) = 1);

-- ---------------------------------------------------------------------------------------------
-- Privileges and row-level security
-- ---------------------------------------------------------------------------------------------
revoke all on public.courses, public.course_items from anon, authenticated;
grant select, insert, delete on public.courses, public.course_items to authenticated;
grant update (title, description, archived_at) on public.courses to authenticated;
grant all on public.courses, public.course_items to service_role;
alter table public.courses      enable row level security;
alter table public.course_items enable row level security;

do $$
declare t text;
begin
  foreach t in array array['courses', 'course_items']
  loop
    execute format(
      'create policy %I on public.%I for select to authenticated using (private.can_read_agency(agency_id))',
      t || '_select', t);
    execute format(
      'create policy %I on public.%I for delete to authenticated using (private.can_publish(agency_id))',
      t || '_delete', t);
  end loop;
end;
$$;
create policy courses_insert on public.courses for insert to authenticated
  with check (created_by = (select auth.uid()) and private.can_publish(agency_id));
create policy courses_update on public.courses for update to authenticated
  using (private.can_publish(agency_id))
  with check (private.can_publish(agency_id));
create policy course_items_insert on public.course_items for insert to authenticated
  with check (private.can_publish(agency_id));

-- ---------------------------------------------------------------------------------------------
-- RPCs
-- ---------------------------------------------------------------------------------------------
-- Creates or changes a course with everything in it, in one transaction. Null id: a new one. Runs with the
-- caller's rights, so the policies above decide.
create function public.save_course(p_course_id uuid, p_agency_id uuid, p_title text, p_description text, p_items jsonb)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id uuid := p_course_id;
begin
  if v_id is null then
    insert into public.courses (agency_id, title, description, created_by)
    values (p_agency_id, p_title, p_description, (select auth.uid()))
    returning id into v_id;
  else
    update public.courses set title = p_title, description = p_description
     where id = p_course_id and agency_id = p_agency_id
    returning id into v_id;
    if v_id is null then
      raise exception 'Course not found' using errcode = 'P0002';
    end if;
  end if;

  delete from public.course_items where course_id = v_id;
  insert into public.course_items (agency_id, course_id, module_id, lesson_id, sort_order)
  select p_agency_id, v_id, i.module_id, i.lesson_id, i.sort_order
  from jsonb_to_recordset(p_items) as i(module_id uuid, lesson_id uuid, sort_order integer);
  return v_id;
end;
$$;
revoke all on function public.save_course(uuid, uuid, text, text, jsonb) from public, anon;
grant execute on function public.save_course(uuid, uuid, text, text, jsonb) to authenticated;

-- Creates or changes an assignment with everything in it, now including courses.
create or replace function public.save_assignment(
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
  insert into public.assignment_items (agency_id, assignment_id, module_id, lesson_id, scenario_id, course_id, sort_order)
  select p_agency_id, v_id, i.module_id, i.lesson_id, i.scenario_id, i.course_id, i.sort_order
  from jsonb_to_recordset(p_items) as i(module_id uuid, lesson_id uuid, scenario_id uuid, course_id uuid, sort_order integer);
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
-- Counting a trainee's assigned lessons: a course's lessons count like a module's
-- ---------------------------------------------------------------------------------------------
create or replace function private.lessons_left(p_assignment uuid, p_user uuid)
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
      where i.assignment_id = p_assignment
        and (
          i.lesson_id = l.id or i.module_id = l.module_id
          or exists (
            select 1 from public.course_items c
            where c.course_id = i.course_id and (c.lesson_id = l.id or c.module_id = l.module_id)
          )
        )
    )
    and not exists (
      select 1 from public.lesson_progress p where p.user_id = p_user and p.lesson_id = l.id
    );
$$;

-- What each person has done and still has to do, with courses' lessons counted.
create or replace function public.training_status(p_agency_id uuid, p_cohort_id uuid default null, p_user_id uuid default null)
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
          or exists (
            select 1 from public.course_items c
            where c.course_id = i.course_id and (c.lesson_id = l.id or c.module_id = l.module_id)
          )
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
