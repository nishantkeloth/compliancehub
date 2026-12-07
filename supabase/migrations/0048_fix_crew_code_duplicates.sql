-- ============================================================
-- Crew codes were repeating (about ten people sharing CRW10035, etc.).
--
-- Cause: the "crew" counter on the Number Ranges screen stood at 100,362
-- while the code is only 5 digits wide. lpad(text, 5, '0') TRUNCATES a
-- longer value to its first 5 characters, so 100350..100359 all became
-- "10035", 100360..100362 all became "10036", and so on.
--
-- This migration:
--   1. makes the generator never truncate (numbers longer than the
--      padding are used in full),
--   2. renumbers every crew member CRW00001.. in created order, keeping
--      the old value in crew_code_before_0048 as a safety net,
--   3. puts the counter back to the highest number issued,
--   4. adds a unique index so a duplicate can never be saved again.
-- ============================================================
begin;

create or replace function public.next_number_range_code(p_org_id uuid, p_entity_type text)
 returns text
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_next bigint;
  v_prefix text;
  v_padding int;
  v_code text;
  v_default_prefix text;
begin
  if p_org_id is distinct from my_org_id() and not is_platform_admin() then
    raise exception 'not authorized';
  end if;

  v_default_prefix := case p_entity_type
    when 'client' then 'CLI'
    when 'contractor' then 'CON'
    when 'contract' then 'CTR'
    when 'project' then 'PRJ'
    when 'crew_matrix' then 'CMX'
    when 'mobilization' then 'MOB'
    when 'crew_matrix_share' then 'SHR'
    when 'offshore_site' then 'SIT'
    when 'crew' then 'CRW'
    else 'GEN'
  end;

  insert into number_range_configs (org_id, entity_type, prefix, padding_length, current_number)
  values (p_org_id, p_entity_type, v_default_prefix, 5, 0)
  on conflict (org_id, entity_type) do nothing;

  update number_range_configs
  set current_number = current_number + 1,
      updated_at = now()
  where org_id = p_org_id and entity_type = p_entity_type
  returning current_number, prefix, padding_length into v_next, v_prefix, v_padding;

  -- Never truncate: lpad() cuts a longer number down to the padding width.
  v_code := coalesce(v_prefix, '')
    || case when length(v_next::text) >= v_padding then v_next::text else lpad(v_next::text, v_padding, '0') end;
  return v_code;
end;
$function$;

-- Safety net: keep what each person had before.
alter table crew_profiles add column if not exists crew_code_before_0048 text;
update crew_profiles set crew_code_before_0048 = crew_code where crew_code_before_0048 is null;

-- Renumber per company, oldest first.
with numbered as (
  select cp.id,
         cp.org_id,
         row_number() over (partition by cp.org_id order by cp.created_at, cp.id) as rn,
         coalesce((select prefix from number_range_configs n where n.org_id = cp.org_id and n.entity_type = 'crew'), 'CRW') as prefix,
         coalesce((select padding_length from number_range_configs n where n.org_id = cp.org_id and n.entity_type = 'crew'), 5) as padding
  from crew_profiles cp
)
update crew_profiles c
set crew_code = coalesce(n.prefix, '')
  || case when length(n.rn::text) >= n.padding then n.rn::text else lpad(n.rn::text, n.padding, '0') end
from numbered n
where c.id = n.id;

-- Counter = how many have been issued per company (next new person gets +1).
update number_range_configs n
set current_number = coalesce((select count(*) from crew_profiles c where c.org_id = n.org_id), 0),
    updated_at = now()
where n.entity_type = 'crew';

create unique index if not exists crew_profiles_org_crew_code_uniq
  on crew_profiles (org_id, crew_code)
  where crew_code is not null;

commit;
