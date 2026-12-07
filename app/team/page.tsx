import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import { can, getEffectiveAccess } from "@/lib/rbac";
import NewMemberForm from "./new-member-form";
import MemberRow from "./member-row";
import { createAdminClient } from "@/lib/supabase/admin";

export default async function TeamPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const access = await getEffectiveAccess(supabase, user.id);
  if (!can(access, "team.view") || !access.orgId) {
    redirect("/");
  }

  const { data: members } = await supabase
    .from("profiles")
    .select("id, full_name, status, role_id, roles(name)")
    .eq("org_id", access.orgId)
    .order("full_name");

  // Last sign-in time lives in Supabase Auth (not in profiles). The page is
  // already gated by team.view above, so reading it with the service client
  // is safe; we only keep the ids of this org's members.
  const memberIds = new Set((members ?? []).map((m: any) => m.id));
  const lastSignIn = new Map<string, string | null>();
  try {
    const admin = createAdminClient();
    const PER_PAGE = 1000;
    for (let page = 1; page <= 20; page++) {
      const { data, error } = await admin.auth.admin.listUsers({ page, perPage: PER_PAGE });
      if (error || !data) break;
      for (const u of data.users) {
        if (memberIds.has(u.id)) lastSignIn.set(u.id, u.last_sign_in_at ?? null);
      }
      if (data.users.length < PER_PAGE) break;
    }
  } catch {
    // Non-fatal: the list still renders, just without login times.
  }

  const { data: roles } = await supabase
    .from("roles")
    .select("id, name")
    .eq("org_id", access.orgId)
    .order("name");

  const canInvite = can(access, "team.invite");
  const canManageStatus = can(access, "team.manage_status");
  const canChangeRole = can(access, "team.manage_roles");

  return (
    <>
      {canInvite && (
        <>
          <h2
            className="text-sm font-semibold uppercase tracking-wide mb-3"
            style={{ color: "var(--ch-sub)" }}
          >
            Add a team member
          </h2>
          <NewMemberForm roles={roles ?? []} />
        </>
      )}

      <h2
        className="text-sm font-semibold uppercase tracking-wide mb-3 mt-8"
        style={{ color: "var(--ch-sub)" }}
      >
        Team ({(members ?? []).length})
      </h2>
      <div className="space-y-3">
        {(members ?? []).map((m: any) => (
          <MemberRow
            key={m.id}
            member={{ id: m.id, full_name: m.full_name, status: m.status, roleId: m.role_id ?? null, roleName: m.roles?.name ?? "—", lastSignInAt: lastSignIn.get(m.id) ?? null }}
            isSelf={m.id === user.id}
            canManageStatus={canManageStatus}
            canChangeRole={canChangeRole}
            roles={roles ?? []}
          />
        ))}
      </div>
    </>
  );
}
