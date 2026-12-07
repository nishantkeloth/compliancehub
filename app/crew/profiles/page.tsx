import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import { getEffectiveAccess, can } from "@/lib/rbac";
import NewCrewForm from "./new-crew-form";
import IntakePanel from "./intake-panel";
import CrewList, { type CrewListItem } from "./crew-list";

export default async function CrewProfilesPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; status?: string }>;
}) {
  const { q, status } = await searchParams;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const access = await getEffectiveAccess(supabase, user.id);
  if (!can(access, "crew.view")) redirect("/");
  const canManage = can(access, "crew.manage");
  // "Fill from documents" additionally needs crew.matrix.manage — the AI
  // infrastructure's RLS policies are gated on that permission, not
  // crew.manage (see supabase/migrations/0010_ai_crew_intake.sql).
  const canIntake = canManage && can(access, "crew.matrix.manage");

  // Load the whole register once; searching/filtering then happens live in
  // the browser (crew-list.tsx) as the user types. Paged because PostgREST
  // caps a single response at 1000 rows.
  const crewRows: any[] = [];
  for (let from = 0; ; from += 1000) {
    const { data } = await supabase
      .from("crew_profiles")
      .select("id, crew_code, employee_code, full_name, employment_status, nationality, availability_date, photo_url, job_roles(name)")
      .eq("org_id", access.orgId)
      .order("full_name")
      .order("id")
      .range(from, from + 999);
    if (!data) break;
    crewRows.push(...data);
    if (data.length < 1000) break;
  }
  const crewItems: CrewListItem[] = crewRows.map((c: any) => {
    const role = Array.isArray(c.job_roles) ? c.job_roles[0] : c.job_roles;
    return {
      id: c.id,
      crew_code: c.crew_code,
      employee_code: c.employee_code,
      full_name: c.full_name,
      employment_status: c.employment_status,
      nationality: c.nationality,
      availability_date: c.availability_date,
      photo_url: c.photo_url,
      role_name: role?.name ?? null,
    };
  });

  // Org-wide headcount, independent of the search/status filter above —
  // a head=true count-only query so it stays cheap as the register
  // grows. Deliberately unfiltered: this badge answers "how many crew do
  // we have", not "how many rows are on screen" (the filtered list below
  // already answers that one).
  const [jobRolesRes, totalCountRes] = await Promise.all([
    supabase.from("job_roles").select("id, name").eq("org_id", access.orgId).eq("is_active", true).order("name"),
    supabase.from("crew_profiles").select("id", { count: "exact", head: true }).eq("org_id", access.orgId),
  ]);
  const totalCrew = totalCountRes.count ?? 0;

  return (
    <>
      <p className="text-sm mb-6" style={{ color: "var(--ch-sub)" }}>
        Employee/crew master records. Documents, certifications, and deployment assignments build
        on this and come next.
      </p>

      <div className="flex items-start gap-2 flex-wrap">
        {canManage && <NewCrewForm jobRoles={jobRolesRes.data ?? []} />}
        {canManage && canIntake && <IntakePanel />}
        <CrewList crew={crewItems} initialQuery={q?.trim() ?? ""} initialStatus={status?.trim() ?? ""} totalCrew={totalCrew} />
      </div>
    </>
  );
}
