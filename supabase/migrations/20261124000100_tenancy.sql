-- LETA phase 1: multi-agency tenancy, roles and row-level security.
--
-- Model
--   * platform admins   : run the platform (create agencies, shared law library). They do NOT
--                         see agency training data unless an agency admin grants support access.
--   * agencies          : tenants. Every agency-owned table carries agency_id NOT NULL.
--   * memberships       : user <-> agency with a role (admin | fto | trainee). One user may
--                         belong to several agencies.
--   * fto_trainees      : which FTO supervises which trainee inside an agency.
--
-- RLS helpers live in the non-exposed `private` schema, are SECURITY DEFINER (so they can read
-- memberships without recursing into memberships' own policies) and pin search_path = ''.

create schema if not exists private;
grant usage on schema private to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Types
-- ---------------------------------------------------------------------------------------------
create type public.member_role as enum ('admin', 'fto', 'trainee');
create type public.member_status as enum ('invited', 'active', 'disabled');
create type public.agency_status as enum ('active', 'suspended');

-- ---------------------------------------------------------------------------------------------
-- Generic trigger: updated_at
-- ---------------------------------------------------------------------------------------------
create function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------------------------
create table public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  email       text not null,
  full_name   text not null default '',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table public.platform_admins (
  user_id     uuid primary key references auth.users (id) on delete cascade,
  created_at  timestamptz not null default now()
);

create table public.agencies (
  id                     uuid primary key default gen_random_uuid(),
  name                   text not null check (length(btrim(name)) between 2 and 120),
  slug                   text not null unique
                           check (slug ~ '^[a-z0-9](?:[a-z0-9-]{0,46}[a-z0-9])?$'),
  state                  text check (state is null or state ~ '^[A-Z]{2}$'),
  jurisdiction           text,
  logo_path              text,
  primary_color          text check (primary_color is null or primary_color ~ '^#[0-9a-fA-F]{6}$'),
  settings               jsonb not null
                           default '{"fto_can_publish": false, "tutor_scope": "training_set"}'::jsonb,
  status                 public.agency_status not null default 'active',
  is_demo                boolean not null default false,
  ai_monthly_budget_usd  numeric(10, 2) not null default 50 check (ai_monthly_budget_usd >= 0),
  created_by             uuid references auth.users (id) on delete set null,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now()
);

-- Only one demo agency may exist.
create unique index agencies_single_demo on public.agencies (is_demo) where is_demo;

create table public.cohorts (
  id          uuid primary key default gen_random_uuid(),
  agency_id   uuid not null references public.agencies (id) on delete cascade,
  name        text not null check (length(btrim(name)) between 1 and 120),
  starts_on   date,
  ends_on     date,
  created_at  timestamptz not null default now(),
  unique (agency_id, name),
  unique (agency_id, id),
  check (ends_on is null or starts_on is null or ends_on >= starts_on)
);

create table public.memberships (
  id            uuid primary key default gen_random_uuid(),
  agency_id     uuid not null references public.agencies (id) on delete cascade,
  -- References profiles (which cascade from auth.users) so the API can embed member names.
  user_id       uuid not null references public.profiles (id) on delete cascade,
  role          public.member_role not null,
  status        public.member_status not null default 'invited',
  badge_number  text,
  cohort_id     uuid,
  invited_by    uuid references auth.users (id) on delete set null,
  invited_at    timestamptz not null default now(),
  activated_at  timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (agency_id, user_id),
  -- A trainee's cohort must belong to the same agency.
  foreign key (agency_id, cohort_id) references public.cohorts (agency_id, id)
    on delete set null (cohort_id)
);
create index memberships_user_idx on public.memberships (user_id);
create index memberships_agency_role_idx on public.memberships (agency_id, role);

create table public.fto_trainees (
  agency_id        uuid not null,
  fto_user_id      uuid not null,
  trainee_user_id  uuid not null,
  created_by       uuid references auth.users (id) on delete set null,
  created_at       timestamptz not null default now(),
  primary key (agency_id, fto_user_id, trainee_user_id),
  foreign key (agency_id, fto_user_id)
    references public.memberships (agency_id, user_id) on delete cascade,
  foreign key (agency_id, trainee_user_id)
    references public.memberships (agency_id, user_id) on delete cascade,
  check (fto_user_id <> trainee_user_id)
);
create index fto_trainees_trainee_idx on public.fto_trainees (agency_id, trainee_user_id);

create table public.support_access_grants (
  id                 uuid primary key default gen_random_uuid(),
  agency_id          uuid not null references public.agencies (id) on delete cascade,
  platform_admin_id  uuid not null references auth.users (id) on delete cascade,
  granted_by         uuid not null references auth.users (id) on delete cascade,
  reason             text not null check (length(btrim(reason)) >= 5),
  expires_at         timestamptz not null,
  revoked_at         timestamptz,
  created_at         timestamptz not null default now(),
  check (expires_at > created_at and expires_at <= created_at + interval '7 days')
);
create index support_access_grants_lookup_idx
  on public.support_access_grants (agency_id, platform_admin_id);

create table public.support_access_log (
  id         bigint generated always as identity primary key,
  grant_id   uuid references public.support_access_grants (id) on delete set null,
  agency_id  uuid not null references public.agencies (id) on delete cascade,
  actor_id   uuid references auth.users (id) on delete set null,
  action     text not null,
  target     text,
  at         timestamptz not null default now()
);

create table public.ai_usage (
  id             bigint generated always as identity primary key,
  agency_id      uuid references public.agencies (id) on delete cascade,
  user_id        uuid references auth.users (id) on delete set null,
  feature        text not null,
  model          text not null,
  input_tokens   integer not null default 0,
  output_tokens  integer not null default 0,
  cost_usd       numeric(12, 6) not null default 0,
  created_at     timestamptz not null default now()
);
create index ai_usage_agency_month_idx on public.ai_usage (agency_id, created_at);

-- Security-relevant actions (invites, role changes, overrides, suspensions…).
create table public.audit_events (
  id           bigint generated always as identity primary key,
  agency_id    uuid references public.agencies (id) on delete cascade,
  actor_id     uuid references auth.users (id) on delete set null,
  action       text not null,
  target_type  text,
  target_id    text,
  details      jsonb not null default '{}'::jsonb,
  created_at   timestamptz not null default now()
);
create index audit_events_agency_idx on public.audit_events (agency_id, created_at desc);

-- updated_at triggers
create trigger profiles_updated_at before update on public.profiles
  for each row execute function private.set_updated_at();
create trigger agencies_updated_at before update on public.agencies
  for each row execute function private.set_updated_at();
create trigger memberships_updated_at before update on public.memberships
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------------------------------
-- Profiles mirror auth.users
-- ---------------------------------------------------------------------------------------------
create function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email, full_name)
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(new.raw_user_meta_data ->> 'full_name', '')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

create function private.handle_user_email_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.profiles set email = coalesce(new.email, '') where id = new.id;
  return new;
end;
$$;

create trigger on_auth_user_email_changed
  after update of email on auth.users
  for each row
  when (old.email is distinct from new.email)
  execute function private.handle_user_email_change();

-- ---------------------------------------------------------------------------------------------
-- RLS helper functions
-- ---------------------------------------------------------------------------------------------
create function private.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.platform_admins pa where pa.user_id = (select auth.uid())
  );
$$;

-- Belongs to the agency (not disabled), whatever the agency's status. Used to let members see
-- their own agency row even while it is suspended.
create function private.belongs_to(p_agency uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.memberships m
    where m.agency_id = p_agency
      and m.user_id = (select auth.uid())
      and m.status <> 'disabled'
  );
$$;

-- Active member of an active agency.
create function private.is_member(p_agency uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.memberships m
    join public.agencies a on a.id = m.agency_id
    where m.agency_id = p_agency
      and m.user_id = (select auth.uid())
      and m.status <> 'disabled'
      and a.status = 'active'
  );
$$;

create function private.has_role(p_agency uuid, p_roles public.member_role[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.memberships m
    join public.agencies a on a.id = m.agency_id
    where m.agency_id = p_agency
      and m.user_id = (select auth.uid())
      and m.status <> 'disabled'
      and a.status = 'active'
      and m.role = any (p_roles)
  );
$$;

create function private.is_fto_of(p_agency uuid, p_trainee uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.has_role(p_agency, array['fto', 'admin']::public.member_role[])
     and exists (
       select 1
       from public.fto_trainees f
       where f.agency_id = p_agency
         and f.fto_user_id = (select auth.uid())
         and f.trainee_user_id = p_trainee
     );
$$;

create function private.has_support_grant(p_agency uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_platform_admin()
     and exists (
       select 1
       from public.support_access_grants g
       where g.agency_id = p_agency
         and g.platform_admin_id = (select auth.uid())
         and g.revoked_at is null
         and g.expires_at > now()
     );
$$;

-- Members of the agency, or a platform admin holding a live support grant.
create function private.can_read_agency(p_agency uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_member(p_agency) or private.has_support_grant(p_agency);
$$;

-- True when the current user and p_user share at least one agency.
create function private.shares_agency_with(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.memberships mine
    join public.memberships theirs on theirs.agency_id = mine.agency_id
    where mine.user_id = (select auth.uid())
      and mine.status <> 'disabled'
      and theirs.user_id = p_user
  );
$$;

-- True when p_user is an admin of any agency (lets platform admins see agency-admin names).
create function private.is_any_agency_admin(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.memberships m where m.user_id = p_user and m.role = 'admin'
  );
$$;

revoke all on all functions in schema private from public;
grant execute on function
  private.is_platform_admin(),
  private.belongs_to(uuid),
  private.is_member(uuid),
  private.has_role(uuid, public.member_role[]),
  private.is_fto_of(uuid, uuid),
  private.has_support_grant(uuid),
  private.can_read_agency(uuid),
  private.shares_agency_with(uuid),
  private.is_any_agency_admin(uuid)
to authenticated;

grant usage on schema private to service_role;
grant execute on all functions in schema private to service_role;

-- ---------------------------------------------------------------------------------------------
-- Integrity triggers
-- ---------------------------------------------------------------------------------------------

-- Agency admins may edit their agency's profile, but only a platform admin may change the slug,
-- status, demo flag or AI budget.
create function private.agencies_guard_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- The server's secret key runs as the service_role database role.
  if current_user = 'service_role' then
    return new;
  end if;
  if private.is_platform_admin() then
    return new;
  end if;
  if new.slug is distinct from old.slug
     or new.status is distinct from old.status
     or new.is_demo is distinct from old.is_demo
     or new.ai_monthly_budget_usd is distinct from old.ai_monthly_budget_usd
     or new.created_by is distinct from old.created_by then
    raise exception 'Only a platform admin can change slug, status, demo flag or AI budget'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger agencies_guard_update before update on public.agencies
  for each row execute function private.agencies_guard_update();

-- Every agency keeps at least one enabled admin.
create function private.memberships_keep_one_admin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_agency uuid := old.agency_id;
begin
  if old.role <> 'admin' or old.status = 'disabled' then
    return coalesce(new, old);
  end if;
  if tg_op = 'UPDATE' and new.role = 'admin' and new.status <> 'disabled' then
    return new;
  end if;
  -- The agency itself is being deleted (cascade): allow.
  if not exists (select 1 from public.agencies a where a.id = v_agency) then
    return coalesce(new, old);
  end if;
  if not exists (
    select 1
    from public.memberships m
    where m.agency_id = v_agency
      and m.id <> old.id
      and m.role = 'admin'
      and m.status <> 'disabled'
  ) then
    raise exception 'An agency must keep at least one enabled admin' using errcode = '23514';
  end if;
  return coalesce(new, old);
end;
$$;

create trigger memberships_keep_one_admin
  before update or delete on public.memberships
  for each row execute function private.memberships_keep_one_admin();

-- Cohorts only apply to trainees.
create function private.memberships_validate()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.role <> 'trainee' then
    new.cohort_id := null;
  end if;
  return new;
end;
$$;

create trigger memberships_validate before insert or update on public.memberships
  for each row execute function private.memberships_validate();

-- Pairings must be FTO/admin -> trainee.
create function private.fto_trainees_validate()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.memberships m
    where m.agency_id = new.agency_id and m.user_id = new.fto_user_id
      and m.role in ('fto', 'admin') and m.status <> 'disabled'
  ) then
    raise exception 'The supervisor must be an FTO or admin of this agency' using errcode = '23514';
  end if;
  if not exists (
    select 1 from public.memberships m
    where m.agency_id = new.agency_id and m.user_id = new.trainee_user_id
      and m.role = 'trainee' and m.status <> 'disabled'
  ) then
    raise exception 'The trainee must be a trainee of this agency' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger fto_trainees_validate before insert or update on public.fto_trainees
  for each row execute function private.fto_trainees_validate();

-- A pairing goes away when either side stops being an FTO/trainee.
create function private.memberships_cleanup_pairings()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.role = 'trainee' or new.status = 'disabled' then
    delete from public.fto_trainees
    where agency_id = new.agency_id and fto_user_id = new.user_id;
  end if;
  if new.role <> 'trainee' or new.status = 'disabled' then
    delete from public.fto_trainees
    where agency_id = new.agency_id and trainee_user_id = new.user_id;
  end if;
  return new;
end;
$$;

create trigger memberships_cleanup_pairings
  after update of role, status on public.memberships
  for each row execute function private.memberships_cleanup_pairings();

-- ---------------------------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------------------------
alter table public.profiles              enable row level security;
alter table public.platform_admins       enable row level security;
alter table public.agencies              enable row level security;
alter table public.cohorts               enable row level security;
alter table public.memberships           enable row level security;
alter table public.fto_trainees          enable row level security;
alter table public.support_access_grants enable row level security;
alter table public.support_access_log    enable row level security;
alter table public.ai_usage              enable row level security;
alter table public.audit_events          enable row level security;

-- Newer projects don't expose new tables to the Data API automatically, so grant access
-- explicitly. Row-level security (enabled above) still decides which rows each user sees; the
-- revokes below then narrow what each role may do.
grant select, insert, update, delete on
  public.profiles, public.platform_admins, public.agencies, public.cohorts, public.memberships,
  public.fto_trainees, public.support_access_grants, public.support_access_log, public.ai_usage,
  public.audit_events
to authenticated;
grant all on
  public.profiles, public.platform_admins, public.agencies, public.cohorts, public.memberships,
  public.fto_trainees, public.support_access_grants, public.support_access_log, public.ai_usage,
  public.audit_events
to service_role;
grant usage on all sequences in schema public to service_role;

-- The public (anon) role never reads tenant tables directly.
revoke all on
  public.profiles, public.platform_admins, public.agencies, public.cohorts, public.memberships,
  public.fto_trainees, public.support_access_grants, public.support_access_log, public.ai_usage,
  public.audit_events
from anon;

-- profiles --------------------------------------------------------------------------------------
create policy profiles_select on public.profiles for select to authenticated
  using (
    id = (select auth.uid())
    or private.shares_agency_with(id)
    or (private.is_platform_admin() and private.is_any_agency_admin(id))
  );

-- Users may change only their own display name; email is maintained from auth.users.
revoke insert, update, delete on public.profiles from authenticated;
grant update (full_name) on public.profiles to authenticated;
create policy profiles_update_self on public.profiles for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- platform_admins ------------------------------------------------------------------------------
revoke insert, update, delete on public.platform_admins from authenticated;
create policy platform_admins_select on public.platform_admins for select to authenticated
  using (user_id = (select auth.uid()) or private.is_platform_admin());

-- agencies ---------------------------------------------------------------------------------------
create policy agencies_select on public.agencies for select to authenticated
  using (
    private.belongs_to(id)
    or private.is_platform_admin()
  );
create policy agencies_insert on public.agencies for insert to authenticated
  with check (private.is_platform_admin());
create policy agencies_update on public.agencies for update to authenticated
  using (private.is_platform_admin() or private.has_role(id, array['admin']::public.member_role[]))
  with check (private.is_platform_admin() or private.has_role(id, array['admin']::public.member_role[]));
create policy agencies_delete on public.agencies for delete to authenticated
  using (private.is_platform_admin());

-- cohorts ----------------------------------------------------------------------------------------
create policy cohorts_select on public.cohorts for select to authenticated
  using (private.can_read_agency(agency_id));
create policy cohorts_write on public.cohorts for all to authenticated
  using (private.has_role(agency_id, array['admin']::public.member_role[]))
  with check (private.has_role(agency_id, array['admin']::public.member_role[]));

-- memberships ------------------------------------------------------------------------------------
-- Staff (admins, FTOs) see the agency roster; trainees see themselves plus the agency's staff.
create policy memberships_select on public.memberships for select to authenticated
  using (
    user_id = (select auth.uid())
    or private.has_role(agency_id, array['admin', 'fto']::public.member_role[])
    or (private.is_member(agency_id) and role in ('admin', 'fto'))
    or private.has_support_grant(agency_id)
    or (private.is_platform_admin() and role = 'admin')
  );
create policy memberships_insert on public.memberships for insert to authenticated
  with check (
    private.has_role(agency_id, array['admin']::public.member_role[])
    or (private.is_platform_admin() and role = 'admin')
  );
create policy memberships_update on public.memberships for update to authenticated
  using (
    private.has_role(agency_id, array['admin']::public.member_role[])
    or (private.is_platform_admin() and role = 'admin')
  )
  with check (
    private.has_role(agency_id, array['admin']::public.member_role[])
    or (private.is_platform_admin() and role = 'admin')
  );
create policy memberships_delete on public.memberships for delete to authenticated
  using (private.has_role(agency_id, array['admin']::public.member_role[]));

-- fto_trainees -----------------------------------------------------------------------------------
create policy fto_trainees_select on public.fto_trainees for select to authenticated
  using (
    private.has_role(agency_id, array['admin']::public.member_role[])
    or (fto_user_id = (select auth.uid()) and private.is_member(agency_id))
    or (trainee_user_id = (select auth.uid()) and private.is_member(agency_id))
    or private.has_support_grant(agency_id)
  );
create policy fto_trainees_write on public.fto_trainees for all to authenticated
  using (private.has_role(agency_id, array['admin']::public.member_role[]))
  with check (private.has_role(agency_id, array['admin']::public.member_role[]));

-- support access ---------------------------------------------------------------------------------
-- Agency admins grant and revoke; the platform admin named on a grant can see it.
create policy support_grants_select on public.support_access_grants for select to authenticated
  using (
    private.has_role(agency_id, array['admin']::public.member_role[])
    or platform_admin_id = (select auth.uid())
  );
create policy support_grants_insert on public.support_access_grants for insert to authenticated
  with check (
    private.has_role(agency_id, array['admin']::public.member_role[])
    and granted_by = (select auth.uid())
  );
create policy support_grants_update on public.support_access_grants for update to authenticated
  using (private.has_role(agency_id, array['admin']::public.member_role[]))
  with check (private.has_role(agency_id, array['admin']::public.member_role[]));

create policy support_log_select on public.support_access_log for select to authenticated
  using (
    private.has_role(agency_id, array['admin']::public.member_role[])
    or private.is_platform_admin()
  );
revoke insert, update, delete on public.support_access_log from authenticated;

-- ai_usage and audit_events are written only by the server (secret key). -----------------------
create policy ai_usage_select on public.ai_usage for select to authenticated
  using (
    (agency_id is not null and private.has_role(agency_id, array['admin']::public.member_role[]))
    or private.is_platform_admin()
  );
revoke insert, update, delete on public.ai_usage from authenticated;

create policy audit_events_select on public.audit_events for select to authenticated
  using (
    (agency_id is not null and private.has_role(agency_id, array['admin']::public.member_role[]))
    or private.is_platform_admin()
  );
revoke insert, update, delete on public.audit_events from authenticated;

-- ---------------------------------------------------------------------------------------------
-- RPCs
-- ---------------------------------------------------------------------------------------------

-- Called after sign-in: flips the caller's invited memberships to active.
create function public.activate_my_memberships()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  update public.memberships
     set status = 'active', activated_at = now()
   where user_id = (select auth.uid())
     and status = 'invited';
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke all on function public.activate_my_memberships() from public, anon;
grant execute on function public.activate_my_memberships() to authenticated;

-- Platform overview with counts only (no personal data, no training data).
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
  select
    a.id, a.name, a.slug, a.state, a.status, a.is_demo, a.ai_monthly_budget_usd,
    count(*) filter (where m.role = 'admin'   and m.status <> 'disabled'),
    count(*) filter (where m.role = 'fto'     and m.status <> 'disabled'),
    count(*) filter (where m.role = 'trainee' and m.status <> 'disabled'),
    coalesce((
      select sum(u.cost_usd) from public.ai_usage u
      where u.agency_id = a.id and u.created_at >= date_trunc('month', now())
    ), 0),
    a.created_at
  from public.agencies a
  left join public.memberships m on m.agency_id = a.id
  group by a.id
  order by a.is_demo desc, a.name;
end;
$$;
revoke all on function public.platform_agency_overview() from public, anon;
grant execute on function public.platform_agency_overview() to authenticated;

-- Functions created above after the first grant: make sure the server role can run them all.
grant execute on all functions in schema private to service_role;
alter default privileges in schema private grant execute on functions to service_role;
