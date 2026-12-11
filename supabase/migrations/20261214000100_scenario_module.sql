-- LETA: a test made for a topic.
--
-- Build makes a topic's lessons and a test to match in one go. The test records which module it was made for, so
-- they're shown, published and assigned together. A test can stand alone too: the column is optional, and deleting
-- the module leaves the test in place.

alter table public.scenarios
  add column module_id uuid,
  add foreign key (agency_id, module_id) references public.modules (agency_id, id) on delete set null (module_id);

create index scenarios_module_idx on public.scenarios (agency_id, module_id) where module_id is not null;
