-- Save a policy rule with its triggers and requirements in one transaction. SECURITY INVOKER:
-- row-level security still decides (agency admins only), and the composite foreign keys keep
-- every trigger and requirement inside the rule's agency.

create function public.save_policy_rule(
  p_agency_id      uuid,
  p_rule_id        uuid,          -- null to create
  p_name           text,
  p_description    text,
  p_source_document_id uuid,
  p_source_quote   text,
  p_active         boolean,
  p_category_ids   uuid[],
  p_event_tag_ids  uuid[],
  p_form_ids       uuid[],
  p_procedure_ids  uuid[]
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id uuid := p_rule_id;
begin
  if coalesce(cardinality(p_category_ids), 0) + coalesce(cardinality(p_event_tag_ids), 0) = 0 then
    raise exception 'Choose at least one category or event that triggers the rule' using errcode = '22023';
  end if;
  if coalesce(cardinality(p_form_ids), 0) + coalesce(cardinality(p_procedure_ids), 0) = 0 then
    raise exception 'Choose at least one form or procedure the rule requires' using errcode = '22023';
  end if;

  if v_id is null then
    insert into public.policy_rules (agency_id, name, description, source_document_id, source_quote, active, created_by)
    values (p_agency_id, p_name, coalesce(p_description, ''), p_source_document_id, coalesce(p_source_quote, ''),
            coalesce(p_active, true), (select auth.uid()))
    returning id into v_id;
  else
    update public.policy_rules
       set name = p_name,
           description = coalesce(p_description, ''),
           source_document_id = p_source_document_id,
           source_quote = coalesce(p_source_quote, ''),
           active = coalesce(p_active, true)
     where id = v_id and agency_id = p_agency_id;
    if not found then
      raise exception 'Policy rule not found' using errcode = 'P0002';
    end if;
    delete from public.policy_rule_triggers where rule_id = v_id;
    delete from public.policy_rule_requirements where rule_id = v_id;
  end if;

  insert into public.policy_rule_triggers (agency_id, rule_id, category_id)
  select p_agency_id, v_id, c from unnest(coalesce(p_category_ids, '{}')) as c group by c;
  insert into public.policy_rule_triggers (agency_id, rule_id, event_tag_id)
  select p_agency_id, v_id, t from unnest(coalesce(p_event_tag_ids, '{}')) as t group by t;
  insert into public.policy_rule_requirements (agency_id, rule_id, form_id)
  select p_agency_id, v_id, f from unnest(coalesce(p_form_ids, '{}')) as f group by f;
  insert into public.policy_rule_requirements (agency_id, rule_id, procedure_id)
  select p_agency_id, v_id, p from unnest(coalesce(p_procedure_ids, '{}')) as p group by p;

  return v_id;
end;
$$;

revoke all on function public.save_policy_rule(uuid, uuid, text, text, uuid, text, boolean, uuid[], uuid[], uuid[], uuid[]) from public, anon;
grant execute on function public.save_policy_rule(uuid, uuid, text, text, uuid, text, boolean, uuid[], uuid[], uuid[], uuid[]) to authenticated, service_role;
