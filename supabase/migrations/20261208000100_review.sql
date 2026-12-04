-- LETA phase 7: people review what trainees hand in.
--
--   submission_scores        gains what AI or the answers said next to what a person decided
--   submission_reviews       a reviewer's summary of one hand-in, and their decision: returned or approved
--   submission_comments      comments on a passage, a form cell, a whole task... Some are suggested by AI
--   submission_lessons       lessons the trainee should go back to
--
-- Returning work opens the same attempt again, open book and without a clock, and the trainee sees the
-- comments but no scores or answers. Handing in again makes a new submission_version, so what was handed in
-- and said before is kept. Approving shows the trainee everything.
--
-- Totals are worked out here, in one place, whoever changes a score.

create type public.review_decision as enum ('returned', 'approved');

-- ---------------------------------------------------------------------------------------------
-- Scores
-- ---------------------------------------------------------------------------------------------
alter table public.submission_scores
  -- What AI suggests for something that waits, or what the answers or AI gave before a person changed it.
  add column suggested_score  numeric(8, 2) check (suggested_score >= 0 and suggested_score <= max_score),
  add column suggested_note   text not null default '' check (length(suggested_note) <= 4000),
  add column suggested_by     public.scored_by check (suggested_by <> 'reviewer'),
  -- The status before a person scored it, to go back to. Only set while their score stands.
  add column original_status  public.score_status,
  -- What the reviewer tells the trainee about it.
  add column comment          text not null default '' check (length(comment) <= 4000),
  add column reviewed_by      uuid references public.profiles (id) on delete set null,
  add column reviewed_at      timestamptz;
create index submission_scores_reviewed_by_idx on public.submission_scores (reviewed_by);

-- When the work was last given back for changes.
alter table public.submissions add column returned_at timestamptz;

-- So comments and reviews can only be about a hand-in of their own submission.
alter table public.submission_versions add unique (submission_id, id);

-- ---------------------------------------------------------------------------------------------
-- Reviews, comments, lessons
-- ---------------------------------------------------------------------------------------------
create table public.submission_reviews (
  submission_version_id  uuid primary key,
  agency_id              uuid not null,
  submission_id          uuid not null,
  summary                text not null default '' check (length(summary) <= 8000),
  decision               public.review_decision, -- null while it's being reviewed
  decided_by             uuid references public.profiles (id) on delete set null,
  decided_at             timestamptz,
  updated_at             timestamptz not null default now(),
  foreign key (agency_id, submission_id) references public.submissions (agency_id, id) on delete cascade,
  foreign key (submission_id, submission_version_id)
    references public.submission_versions (submission_id, id) on delete cascade,
  check ((decision is null) = (decided_at is null))
);
create index submission_reviews_agency_submission_idx on public.submission_reviews (agency_id, submission_id);
create index submission_reviews_submission_version_idx on public.submission_reviews (submission_id, submission_version_id);
create index submission_reviews_decided_by_idx on public.submission_reviews (decided_by);

create table public.submission_comments (
  id                     uuid primary key default gen_random_uuid(),
  agency_id              uuid not null,
  submission_id          uuid not null,
  submission_version_id  uuid not null,
  task_id                text not null check (length(task_id) between 1 and 40),
  -- What it's about: "section:<id>" of a report, or what was checked, as in submission_scores. Empty: the whole task.
  target                 text not null default '' check (length(target) <= 200),
  -- The passage it's about, as places in that text. What was handed in never changes, so they always fit.
  start_at               integer check (start_at >= 0),
  end_at                 integer,
  quote                  text not null default '' check (length(quote) <= 4000),
  category               text not null default 'other'
                           check (category in ('praise', 'facts', 'writing', 'offense', 'degree', 'case_law', 'policy',
                                               'procedure', 'forms', 'other')),
  body                   text not null check (length(btrim(body)) between 1 and 4000),
  -- AI's, and no reviewer has kept it yet. Trainees never see these.
  suggested              boolean not null default false,
  created_by             uuid references public.profiles (id) on delete set null,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  foreign key (agency_id, submission_id) references public.submissions (agency_id, id) on delete cascade,
  foreign key (submission_id, submission_version_id)
    references public.submission_versions (submission_id, id) on delete cascade,
  check ((start_at is null) = (end_at is null) and (start_at is null or end_at > start_at)),
  check ((start_at is null) = (quote = ''))
);
create index submission_comments_agency_submission_idx on public.submission_comments (agency_id, submission_id);
create index submission_comments_version_idx on public.submission_comments (submission_id, submission_version_id);
create index submission_comments_created_by_idx on public.submission_comments (created_by);

create table public.submission_lessons (
  agency_id              uuid not null,
  submission_id          uuid not null,
  submission_version_id  uuid not null,
  lesson_id              uuid not null,
  reason                 text not null default '' check (length(reason) <= 400),
  added_by               uuid references public.profiles (id) on delete set null,
  created_at             timestamptz not null default now(),
  primary key (submission_version_id, lesson_id),
  foreign key (agency_id, submission_id) references public.submissions (agency_id, id) on delete cascade,
  foreign key (submission_id, submission_version_id)
    references public.submission_versions (submission_id, id) on delete cascade,
  foreign key (agency_id, lesson_id) references public.lessons (agency_id, id) on delete cascade
);
create index submission_lessons_agency_submission_idx on public.submission_lessons (agency_id, submission_id);
create index submission_lessons_version_idx on public.submission_lessons (submission_id, submission_version_id);
create index submission_lessons_lesson_idx on public.submission_lessons (agency_id, lesson_id);
create index submission_lessons_added_by_idx on public.submission_lessons (added_by);

create trigger submission_reviews_updated_at before update on public.submission_reviews
  for each row execute function private.set_updated_at();
create trigger submission_comments_updated_at before update on public.submission_comments
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------------------------------
-- Who may see what
-- ---------------------------------------------------------------------------------------------
-- Admins and the trainee's own FTO. Nobody reviews their own work, even if their role changed since.
create function private.may_review(p_submission uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.supervises_submission(p_submission)
     and exists (select 1 from public.submissions s where s.id = p_submission and s.user_id <> (select auth.uid()));
$$;

-- The trainee's own review, once it's decided.
create function private.may_see_own_review(p_version uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.submission_reviews r
    join public.submissions s on s.id = r.submission_id
    where r.submission_version_id = p_version
      and r.decision is not null
      and s.user_id = (select auth.uid())
      and private.is_member(s.agency_id)
  );
$$;

revoke all on function private.may_review(uuid), private.may_see_own_review(uuid) from public;
grant execute on function private.may_review(uuid), private.may_see_own_review(uuid) to authenticated, service_role;

grant select on public.submission_reviews, public.submission_comments, public.submission_lessons to authenticated;
grant insert, delete on public.submission_comments, public.submission_lessons to authenticated;
grant update (category, body, suggested, created_by) on public.submission_comments to authenticated;

do $$
declare t text;
begin
  foreach t in array array['submission_reviews', 'submission_comments', 'submission_lessons']
  loop
    execute format('grant all on public.%I to service_role', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('alter table public.%I enable row level security', t);
  end loop;
end;
$$;

create policy submission_reviews_select on public.submission_reviews for select to authenticated
  using (private.supervises_submission(submission_id) or private.may_see_own_review(submission_version_id));
create policy submission_comments_select on public.submission_comments for select to authenticated
  using (
    private.supervises_submission(submission_id)
    or (not suggested and private.may_see_own_review(submission_version_id))
  );
create policy submission_lessons_select on public.submission_lessons for select to authenticated
  using (private.supervises_submission(submission_id) or private.may_see_own_review(submission_version_id));

-- People sign their own comments. Keeping one of AI's makes it theirs.
create policy submission_comments_insert on public.submission_comments for insert to authenticated
  with check (private.may_review(submission_id) and created_by = (select auth.uid()) and not suggested);
create policy submission_comments_update on public.submission_comments for update to authenticated
  using (private.may_review(submission_id))
  with check (private.may_review(submission_id) and created_by = (select auth.uid()) and not suggested);
create policy submission_comments_delete on public.submission_comments for delete to authenticated
  using (private.may_review(submission_id));
create policy submission_lessons_insert on public.submission_lessons for insert to authenticated
  with check (private.may_review(submission_id) and added_by = (select auth.uid()));
create policy submission_lessons_delete on public.submission_lessons for delete to authenticated
  using (private.may_review(submission_id));

-- ---------------------------------------------------------------------------------------------
-- Totals
-- ---------------------------------------------------------------------------------------------
-- Each task's share of its points, weighed by the scenario. Only what has been scored counts. The same sum
-- as summarize() in src/lib/scenarios/grade.ts, which shows it task by task.
create function private.refresh_grade(p_version uuid)
returns public.submission_grades
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_grade public.submission_grades;
begin
  insert into public.submission_grades (submission_version_id, agency_id, submission_id, percent, waiting)
  select v.id, v.agency_id, v.submission_id,
    (
      select round(sum(t.percent * t.weight) / nullif(sum(t.weight), 0), 2)
      from (
        select round(sum(s.score) / nullif(sum(s.max_score), 0) * 100, 2) as percent,
               max(coalesce((task.value ->> 'weight')::numeric, 0)) as weight
        from jsonb_array_elements(coalesce(sv.content -> 'tasks', '[]'::jsonb)) as task (value)
        join public.submission_scores s
          on s.submission_version_id = v.id and s.task_id = task.value ->> 'id' and s.status <> 'review'
        group by task.value ->> 'id'
      ) t
      where t.percent is not null
    ),
    (select count(*) from public.submission_scores s where s.submission_version_id = v.id and s.status = 'review')
  from public.submission_versions v
  join public.submissions sub on sub.id = v.submission_id
  join public.scenario_versions sv on sv.id = sub.version_id
  where v.id = p_version
  on conflict (submission_version_id) do update
    set percent = excluded.percent, waiting = excluded.waiting, graded_at = now()
  returning * into v_grade;
  return v_grade;
end;
$$;
revoke all on function private.refresh_grade(uuid) from public;
grant execute on function private.refresh_grade(uuid) to service_role;

-- Stores what the server worked out, with AI's suggestions, all or nothing. Scores a person gave are kept, as
-- are comments a person wrote or kept.
create function public.save_submission_scores(
  p_submission_version_id uuid, p_scores jsonb, p_feedback jsonb default '{}', p_comments jsonb default '[]')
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
    scored_by, note, suggested_score, suggested_note, suggested_by, original_status, comment, reviewed_by, reviewed_at)
  select v_version.agency_id, v_version.submission_id, v_version.id, s.task_id, s.item, s.label, s.sort_order,
         s.status, s.score, s.max_score, s.scored_by, coalesce(s.note, ''), s.suggested_score,
         coalesce(s.suggested_note, ''), s.suggested_by, s.original_status, coalesce(s.comment, ''), s.reviewed_by,
         s.reviewed_at
  from jsonb_to_recordset(p_scores) as s(
    task_id text, item text, label text, sort_order integer, status public.score_status, score numeric,
    max_score numeric, scored_by public.scored_by, note text, suggested_score numeric, suggested_note text,
    suggested_by public.scored_by, original_status public.score_status, comment text, reviewed_by uuid,
    reviewed_at timestamptz)
  on conflict (submission_version_id, task_id, item) do nothing;

  delete from public.submission_comments where submission_version_id = p_submission_version_id and suggested;
  insert into public.submission_comments (
    agency_id, submission_id, submission_version_id, task_id, target, start_at, end_at, quote, category, body, suggested)
  select v_version.agency_id, v_version.submission_id, v_version.id, c.task_id, coalesce(c.target, ''), c.start_at,
         c.end_at, coalesce(c.quote, ''), c.category, c.body, true
  from jsonb_to_recordset(p_comments) as c(
    task_id text, target text, start_at integer, end_at integer, quote text, category text, body text);

  perform private.refresh_grade(p_submission_version_id);
  update public.submission_grades set feedback = p_feedback where submission_version_id = p_submission_version_id;
end;
$$;

-- The site as it was before this phase calls it this way, and release_results() too. Both go away with the
-- next migration.
create or replace function public.save_submission_scores(
  p_submission_version_id uuid, p_scores jsonb, p_percent numeric, p_waiting integer, p_feedback jsonb default '{}')
returns void
language sql
security invoker
set search_path = ''
as $$
  select public.save_submission_scores(p_submission_version_id, p_scores, p_feedback, '[]'::jsonb);
$$;

-- ---------------------------------------------------------------------------------------------
-- Reviewing (SECURITY DEFINER: nobody writes scores or decisions directly, these check everything)
-- ---------------------------------------------------------------------------------------------
-- The hand-in a reviewer may work on: the latest one, while the trainee isn't working on it again.
create function private.reviewable_version(p_version uuid)
returns public.submission_versions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_version public.submission_versions;
  v_status public.submission_status;
begin
  select * into v_version from public.submission_versions where id = p_version;
  if not found or not private.may_review(v_version.submission_id) then
    raise exception 'This work isn''t there any more' using errcode = 'P0002';
  end if;
  -- One change at a time, so totals and decisions always go with the scores.
  select status into v_status from public.submissions where id = v_version.submission_id for update;
  if v_status <> 'submitted' then
    raise exception 'The trainee is working on this again. You can review it once it''s handed in' using errcode = '22023';
  end if;
  if exists (select 1 from public.submission_versions v
             where v.submission_id = v_version.submission_id and v.version_no > v_version.version_no) then
    raise exception 'This was handed in again since. Reload the page to review the newest work' using errcode = '22023';
  end if;
  return v_version;
end;
$$;
revoke all on function private.reviewable_version(uuid) from public;

create function private.status_for(p_score numeric, p_max numeric)
returns public.score_status
language sql
immutable
set search_path = ''
as $$
  select case when p_score >= p_max then 'correct' when p_score <= 0 then 'incorrect' else 'partial' end::public.score_status;
$$;
revoke all on function private.status_for(numeric, numeric) from public;

-- Gives one thing a score. Null goes back to what the answers or AI said, or to waiting.
create function public.score_submission_item(
  p_submission_version_id uuid, p_task_id text, p_item text, p_score numeric, p_comment text default '')
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.submission_scores;
begin
  perform private.reviewable_version(p_submission_version_id);
  select * into v_row from public.submission_scores
   where submission_version_id = p_submission_version_id and task_id = p_task_id and item = p_item
   for update;
  if not found then
    raise exception 'That isn''t part of this work any more. Reload the page' using errcode = 'P0002';
  end if;
  if p_score is null then
    if v_row.scored_by is distinct from 'reviewer' then
      return;
    end if;
    update public.submission_scores
       set status = coalesce(original_status, 'review'),
           score = case when coalesce(original_status, 'review') = 'review' then 0 else coalesce(suggested_score, 0) end,
           scored_by = case when coalesce(original_status, 'review') = 'review' then null else suggested_by end,
           -- A suggestion for something that waits stays. What was overridden is the score again.
           suggested_score = case when coalesce(original_status, 'review') = 'review' then suggested_score end,
           suggested_note = case when coalesce(original_status, 'review') = 'review' then suggested_note else '' end,
           suggested_by = case when coalesce(original_status, 'review') = 'review' then suggested_by end,
           original_status = null, comment = '', reviewed_by = null, reviewed_at = null
     where id = v_row.id;
  else
    if p_score < 0 or p_score > v_row.max_score then
      raise exception 'Give a score from 0 to %', trim_scale(v_row.max_score) using errcode = '22023';
    end if;
    update public.submission_scores
       set status = private.status_for(p_score, max_score),
           score = p_score,
           suggested_score = case when v_row.scored_by in ('auto', 'ai') then v_row.score else suggested_score end,
           suggested_by = case when v_row.scored_by in ('auto', 'ai') then v_row.scored_by else suggested_by end,
           original_status = case when v_row.scored_by is distinct from 'reviewer' then v_row.status else original_status end,
           scored_by = 'reviewer',
           comment = btrim(coalesce(p_comment, '')),
           reviewed_by = (select auth.uid()), reviewed_at = now()
     where id = v_row.id;
  end if;
  perform private.refresh_grade(p_submission_version_id);
end;
$$;

-- Takes AI's suggestion for everything in a task that still waits. Returns how many.
create function public.accept_suggested_scores(p_submission_version_id uuid, p_task_id text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  perform private.reviewable_version(p_submission_version_id);
  update public.submission_scores
     set original_status = status, status = private.status_for(suggested_score, max_score), score = suggested_score,
         scored_by = 'reviewer', comment = suggested_note, reviewed_by = (select auth.uid()), reviewed_at = now()
   where submission_version_id = p_submission_version_id and task_id = p_task_id
     and status = 'review' and suggested_score is not null;
  get diagnostics v_count = row_count;
  perform private.refresh_grade(p_submission_version_id);
  return v_count;
end;
$$;

-- Keeps the reviewer's summary while they work. After a decision it changes only by deciding again.
create function public.save_review_summary(p_submission_version_id uuid, p_summary text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_version public.submission_versions := private.reviewable_version(p_submission_version_id);
begin
  insert into public.submission_reviews (submission_version_id, agency_id, submission_id, summary)
  values (v_version.id, v_version.agency_id, v_version.submission_id, btrim(coalesce(p_summary, '')))
  on conflict (submission_version_id) do update set summary = excluded.summary
   where submission_reviews.decision is null;
end;
$$;

-- returned: the trainee changes it and hands it in again. approved: they see their results.
create function public.decide_review(p_submission_version_id uuid, p_decision public.review_decision, p_summary text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_version public.submission_versions := private.reviewable_version(p_submission_version_id);
  v_summary text := btrim(coalesce(p_summary, ''));
  v_submission public.submissions;
  v_waiting integer;
begin
  select * into v_submission from public.submissions where id = v_version.submission_id;
  if p_decision = 'returned' then
    if v_submission.results = 'immediate' or v_submission.released_at is not null then
      raise exception 'The trainee has already seen the answers, so this can''t go back for changes' using errcode = '22023';
    end if;
    if v_summary = '' and not exists (
      select 1 from public.submission_comments c where c.submission_version_id = v_version.id and not c.suggested
    ) then
      raise exception 'Say what to change first, in the summary or a comment' using errcode = '22023';
    end if;
    if exists (
      select 1 from public.submissions s
      where s.user_id = v_submission.user_id and s.scenario_id = v_submission.scenario_id and s.status = 'in_progress'
        and s.assignment_id is not distinct from v_submission.assignment_id
    ) then
      raise exception 'The trainee has already started another try' using errcode = '22023';
    end if;
    if not exists (
      select 1 from public.assignments a
      join public.assignment_recipients r on r.assignment_id = a.id and r.user_id = v_submission.user_id
      where a.id = v_submission.assignment_id and a.archived_at is null
    ) then
      raise exception 'The assignment is archived or isn''t theirs any more, so they couldn''t work on it' using errcode = '22023';
    end if;
  else
    select g.waiting into v_waiting from public.submission_grades g where g.submission_version_id = v_version.id;
    if v_waiting is null then
      raise exception 'Score it first' using errcode = '22023';
    end if;
    if v_waiting > 0 then
      raise exception 'Score everything first. Still to do: %', v_waiting using errcode = '22023';
    end if;
  end if;

  insert into public.submission_reviews (
    submission_version_id, agency_id, submission_id, summary, decision, decided_by, decided_at)
  values (
    v_version.id, v_version.agency_id, v_version.submission_id, v_summary, p_decision, (select auth.uid()), now())
  on conflict (submission_version_id) do update
    set summary = excluded.summary, decision = excluded.decision, decided_by = excluded.decided_by,
        decided_at = excluded.decided_at;
  -- What the reviewer didn't keep is gone.
  delete from public.submission_comments where submission_version_id = v_version.id and suggested;

  if p_decision = 'returned' then
    -- Open book and no clock: this time it's for learning.
    update public.submissions
       set status = 'in_progress', submitted_at = null, returned_at = now(), deadline_at = null, library_open = true,
           tutor_allowed = true, work = v_version.responses, work_rev = work_rev + 1
     where id = v_submission.id;
  else
    update public.submissions
       set released_at = coalesce(released_at, now()), released_by = coalesce(released_by, (select auth.uid()))
     where id = v_submission.id;
  end if;
end;
$$;

-- Takes an approval back, to change it. The trainee's results are hidden again if they were hidden before.
create function public.reopen_review(p_submission_version_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_version public.submission_versions := private.reviewable_version(p_submission_version_id);
begin
  update public.submission_reviews set decision = null, decided_by = null, decided_at = null
   where submission_version_id = v_version.id;
  update public.submissions set released_at = null, released_by = null where id = v_version.submission_id;
end;
$$;

-- Hands in what's saved. Staff can do it when the time ran out, or when work they returned isn't coming back.
create or replace function public.hand_in_submission(p_submission_id uuid)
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
    or ((v_submission.deadline_at < now() or v_submission.returned_at is not null)
        and private.supervises_submission(p_submission_id))
  ) then
    raise exception 'This work isn''t there any more' using errcode = 'P0002';
  end if;
  if v_submission.status <> 'in_progress' then
    raise exception 'This has already been handed in' using errcode = '22023';
  end if;
  -- The due date was for the first time.
  if v_submission.returned_at is null then
    select a.due_at into v_due from public.assignments a where a.id = v_submission.assignment_id;
  end if;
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

revoke all on function
  public.save_submission_scores(uuid, jsonb, jsonb, jsonb),
  public.save_submission_scores(uuid, jsonb, numeric, integer, jsonb),
  public.score_submission_item(uuid, text, text, numeric, text),
  public.accept_suggested_scores(uuid, text),
  public.save_review_summary(uuid, text),
  public.decide_review(uuid, public.review_decision, text),
  public.reopen_review(uuid),
  public.hand_in_submission(uuid)
from public, anon, authenticated;
grant execute on function
  public.save_submission_scores(uuid, jsonb, jsonb, jsonb),
  public.save_submission_scores(uuid, jsonb, numeric, integer, jsonb)
to service_role;
grant execute on function
  public.score_submission_item(uuid, text, text, numeric, text),
  public.accept_suggested_scores(uuid, text),
  public.save_review_summary(uuid, text),
  public.decide_review(uuid, public.review_decision, text),
  public.reopen_review(uuid),
  public.hand_in_submission(uuid)
to authenticated;
