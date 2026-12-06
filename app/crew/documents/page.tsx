import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import { getEffectiveAccess, can } from "@/lib/rbac";
import DocumentsMatrix from "./documents-matrix";

export default async function CrewDocumentsPage() {
  const T0 = Date.now();
  const perf: Record<string, number> = {};
  const mark = (k: string) => { perf[k] = Date.now() - T0; };
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  mark("getUser");
  if (!user) redirect("/login");

  const access = await getEffectiveAccess(supabase, user.id);
  mark("access");
  if (!can(access, "crew.documents.view")) redirect("/");
  const canManage = can(access, "crew.documents.manage");

  // PostgREST caps an unbounded query at 1000 rows. An org's crew_documents
  // table grows without bound (every crew member × every document type,
  // plus history), so a single unpaginated fetch here silently drops older
  // rows once the org passes 1000 total documents — which showed up as
  // crew members with a genuinely valid, active document displaying as
  // "Not set" simply because their row was older than the cutoff. Page
  // through in batches of 1000 so every row is always included.
  const CREW_DOCS_PAGE_SIZE = 1000;
  // Fetch the first page together with the total row count, then fetch every
  // remaining page IN PARALLEL. The old loop asked for one page, waited,
  // then asked for the next, so N pages cost N full round trips in a row.
  const DOC_COLUMNS =
    "id, crew_id, document_type_id, document_number, sponsor, issue_date, expiry_date, entry_date, extension_date, dose_number, reliever_crew_id, notes, custom_fields, created_at";
  const fetchDocPage = (from: number, withCount: boolean) =>
    supabase
      .from("crew_documents")
      .select(DOC_COLUMNS, withCount ? { count: "exact" } : undefined)
      .eq("org_id", access.orgId)
      .eq("is_active", true)
      .order("created_at", { ascending: false })
      .order("id", { ascending: true }) // stable order so parallel pages never overlap or skip rows
      .range(from, from + CREW_DOCS_PAGE_SIZE - 1);
  async function fetchAllCrewDocuments() {
    // No row count (an exact count makes the database touch and permission-check
    // every row a second time). Instead fetch pages in parallel batches and stop
    // once a page comes back short.
    const BATCH = 5;
    const rows: any[] = [];
    for (let start = 0; ; start += BATCH * CREW_DOCS_PAGE_SIZE) {
      const results = await Promise.all(
        Array.from({ length: BATCH }, (_, i) => fetchDocPage(start + i * CREW_DOCS_PAGE_SIZE, false))
      );
      let lastFull = true;
      for (const r of results) {
        if (r.error || !r.data) return rows;
        rows.push(...r.data);
        lastFull = r.data.length === CREW_DOCS_PAGE_SIZE;
      }
      if (!lastFull) break;
    }
    return rows;
  }

  const [[crewRes, assignmentsRes, documentTypesRes, offshoreSitesRes], crewDocuments] = await Promise.all([
    Promise.all([
      supabase
        .from("crew_profiles")
        .select("id, full_name, employment_status, job_roles(name)")
        .eq("org_id", access.orgId)
        .order("full_name"),
      supabase
        .from("crew_assignments")
        .select("crew_id, offshore_site_id, offshore_sites(name)")
        .eq("org_id", access.orgId)
        .is("end_date", null),
      supabase
        .from("document_types")
        .select("id, name, category, tracks_number, warning_threshold_days, is_active")
        .eq("org_id", access.orgId)
        .eq("is_active", true)
        .order("name"),
      supabase.from("offshore_sites").select("id, name").eq("org_id", access.orgId).eq("status", "active").order("name"),
    ]),
    fetchAllCrewDocuments().then((r) => { mark("docs"); return r; }),
  ]);
  mark("all");

  // One cell per (crew_id, document_type_id) — keep only the most recent
  // row for each, matching the "status is always computed from the most
  // recent row" rule from the spec (a vaccination's later dose naturally
  // wins here since rows are already ordered newest-first).
  const cellMap: Record<string, Record<string, any>> = {};
  for (const doc of crewDocuments) {
    const d = doc as any;
    cellMap[d.crew_id] ??= {};
    cellMap[d.crew_id][d.document_type_id] ??= d;
  }

  const siteByCrew: Record<string, { id: string; name: string }> = {};
  for (const a of assignmentsRes.data ?? []) {
    const row = a as any;
    const site = Array.isArray(row.offshore_sites) ? row.offshore_sites[0] : row.offshore_sites;
    if (site) siteByCrew[row.crew_id] = { id: row.offshore_site_id, name: site.name };
  }

  const crew = (crewRes.data ?? []).map((c: any) => {
    const role = Array.isArray(c.job_roles) ? c.job_roles[0] : c.job_roles;
    const site = siteByCrew[c.id];
    return {
      id: c.id,
      fullName: c.full_name,
      employmentStatus: c.employment_status,
      roleName: role?.name ?? null,
      siteId: site?.id ?? null,
      siteName: site?.name ?? null,
    };
  });

  return (
    <>
      <p className="text-sm mb-6" style={{ color: "var(--ch-sub)" }}>
        Visas, passports, seaman books, certificates and vaccinations across the whole crew — a
        digital replacement for the per-vessel Excel trackers. Click any cell to view or update
        that record.
      </p>

      <span hidden data-perf={JSON.stringify({ ...perf, docRows: crewDocuments.length })} />
      <DocumentsMatrix
        crew={crew}
        documentTypes={documentTypesRes.data ?? []}
        cellMap={cellMap}
        offshoreSites={offshoreSitesRes.data ?? []}
        canManage={canManage}
      />
    </>
  );
}
