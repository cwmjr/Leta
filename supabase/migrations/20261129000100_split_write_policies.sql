-- Split the catch-all write policies on cohorts and fto_trainees into one policy per action.
-- A `for all` policy also applies to SELECT, so every read was checking two policies (database
-- advisor 0006, multiple permissive policies). Reads are now governed by the select policy alone;
-- who may write is unchanged: agency admins only.

drop policy cohorts_write on public.cohorts;

create policy cohorts_insert on public.cohorts for insert to authenticated
  with check (private.has_role(agency_id, array['admin']::public.member_role[]));
create policy cohorts_update on public.cohorts for update to authenticated
  using (private.has_role(agency_id, array['admin']::public.member_role[]))
  with check (private.has_role(agency_id, array['admin']::public.member_role[]));
create policy cohorts_delete on public.cohorts for delete to authenticated
  using (private.has_role(agency_id, array['admin']::public.member_role[]));

drop policy fto_trainees_write on public.fto_trainees;

create policy fto_trainees_insert on public.fto_trainees for insert to authenticated
  with check (private.has_role(agency_id, array['admin']::public.member_role[]));
create policy fto_trainees_update on public.fto_trainees for update to authenticated
  using (private.has_role(agency_id, array['admin']::public.member_role[]))
  with check (private.has_role(agency_id, array['admin']::public.member_role[]));
create policy fto_trainees_delete on public.fto_trainees for delete to authenticated
  using (private.has_role(agency_id, array['admin']::public.member_role[]));
