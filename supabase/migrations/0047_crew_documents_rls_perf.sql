-- Speed: evaluate the permission helpers ONCE per query instead of once per row.
-- Wrapping each function call in (select ...) makes Postgres treat it as an
-- initplan, so a 4,000-row read no longer runs my_org_id()/has_permission() 4,000 times.
-- Access rules are unchanged: same org, same permission, or platform admin.
alter policy crew_documents_select on public.crew_documents
  using (
    (
      org_id = (select my_org_id())
      and (select has_permission('crew.documents.view'::text))
    )
    or (select is_platform_admin())
  );

-- Matches the Crew Documents page query: org + active, newest first.
create index if not exists crew_documents_org_active_created_idx
  on public.crew_documents (org_id, is_active, created_at desc, id);

analyze public.crew_documents;
