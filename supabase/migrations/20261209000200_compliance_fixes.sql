-- The reason for publishing in spite of a serious finding is for staff: it can say which answer is in doubt, and
-- trainees can read published versions. It moves to the tables with the answers, which only staff read.

alter table public.lesson_keys add column publish_note text not null default '' check (length(publish_note) <= 2000);
alter table public.scenario_keys add column publish_note text not null default '' check (length(publish_note) <= 2000);

-- What's published can't change, except here.
alter table public.lesson_keys disable trigger lesson_keys_guard;
alter table public.scenario_keys disable trigger scenario_keys_guard;
update public.lesson_keys k set publish_note = v.publish_note
  from public.lesson_versions v where v.id = k.version_id and v.publish_note <> '';
update public.scenario_keys k set publish_note = v.publish_note
  from public.scenario_versions v where v.id = k.version_id and v.publish_note <> '';
alter table public.lesson_keys enable trigger lesson_keys_guard;
alter table public.scenario_keys enable trigger scenario_keys_guard;

create or replace function private.publish_gate()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_open integer;
  v_note text;
begin
  if old.status <> 'draft' or new.status <> 'published' then
    return new;
  end if;
  if tg_table_name = 'lesson_versions' then
    select k.publish_note into v_note from public.lesson_keys k where k.version_id = new.id;
    v_open := private.blocking_findings(new.id, null);
  else
    select k.publish_note into v_note from public.scenario_keys k where k.version_id = new.id;
    v_open := private.blocking_findings(null, new.id);
  end if;
  if v_open > 0 and coalesce(btrim(v_note), '') = '' then
    raise exception 'Serious findings are open: %. Settle them first, or publish with a reason', v_open using errcode = '22023';
  end if;
  return new;
end;
$$;

create or replace function public.publish_lesson(p_version_id uuid, p_note text default '')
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
  insert into public.lesson_keys (version_id, agency_id, publish_note)
  values (p_version_id, v_version.agency_id, btrim(coalesce(p_note, '')))
  on conflict (version_id) do update set publish_note = excluded.publish_note;
  update public.lesson_versions set status = 'retired'
   where lesson_id = v_version.lesson_id and status = 'published';
  update public.lesson_versions
     set status = 'published', published_at = now(), published_by = (select auth.uid())
   where id = p_version_id;
  update public.lessons set current_version_id = p_version_id where id = v_version.lesson_id;
end;
$$;

create or replace function public.publish_scenario(p_version_id uuid, p_note text default '')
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
  insert into public.scenario_keys (version_id, agency_id, publish_note)
  values (p_version_id, v_version.agency_id, btrim(coalesce(p_note, '')))
  on conflict (version_id) do update set publish_note = excluded.publish_note;
  update public.scenario_versions set status = 'retired'
   where scenario_id = v_version.scenario_id and status = 'published';
  update public.scenario_versions
     set status = 'published', published_at = now(), published_by = (select auth.uid())
   where id = p_version_id;
  update public.scenarios set current_version_id = p_version_id where id = v_version.scenario_id;
end;
$$;

alter table public.lesson_versions drop column publish_note;
alter table public.scenario_versions drop column publish_note;

-- One whose check failed waits until tomorrow, but only if it failed after the source changed. A failure from before
-- says nothing about this change.
create or replace function public.outdated_content(p_limit integer, p_agency_id uuid default null)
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
             or (x.status = 'failed' and x.finished_at > greatest(c.outdated_at, now() - interval '20 hours')))
    )
  order by c.outdated_at
  limit least(greatest(p_limit, 1), 200);
$$;

-- A check that's under way may have read the source before it changed, so it counts as out of date too.
create or replace function private.mark_checks(p_lesson_versions uuid[], p_scenario_versions uuid[], p_checks uuid[], p_what text)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.content_checks c
     set outdated_by = left(p_what, 400), outdated_at = now()
   where c.status in ('running', 'done') and c.outdated_by is null
     and (c.lesson_version_id = any (p_lesson_versions) or c.scenario_version_id = any (p_scenario_versions)
          or c.id = any (p_checks));
$$;
