"use client";

import { useState, useTransition } from "react";
import { setUserStatus, setUserRole } from "./actions";

export default function MemberRow({
  member,
  isSelf,
  canManageStatus,
  canChangeRole,
  roles,
}: {
  member: { id: string; full_name: string | null; roleId: string | null; roleName: string; status: string; lastSignInAt: string | null };
  isSelf: boolean;
  canManageStatus: boolean;
  canChangeRole: boolean;
  roles: { id: string; name: string }[];
}) {
  const [roleName, setRoleName] = useState(member.roleName);
  const [roleId, setRoleId] = useState(member.roleId ?? "");
  const [editing, setEditing] = useState(false);
  const [draftRoleId, setDraftRoleId] = useState(member.roleId ?? "");
  const [rolePending, startRoleTransition] = useTransition();

  const saveRole = () => {
    if (!draftRoleId || draftRoleId === roleId) {
      setEditing(false);
      return;
    }
    setError(null);
    startRoleTransition(async () => {
      const res = await setUserRole(member.id, draftRoleId);
      if (res?.error) {
        setError(res.error);
      } else {
        setRoleId(draftRoleId);
        setRoleName(roles.find((r) => r.id === draftRoleId)?.name ?? roleName);
        setEditing(false);
      }
    });
  };

  const [status, setStatus] = useState(member.status);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const toggle = () => {
    const next = status === "active" ? "inactive" : "active";
    setError(null);
    startTransition(async () => {
      const res = await setUserStatus(member.id, next);
      if (res?.error) {
        setError(res.error);
      } else {
        setStatus(next);
      }
    });
  };

  return (
    <div
      className="bg-white border rounded-xl p-4 flex items-center justify-between gap-4 flex-wrap"
      style={{ borderColor: "var(--ch-line)" }}
    >
      <div>
        <div className="font-semibold" style={{ color: "var(--ch-ink)" }}>
          {member.full_name || "—"} {isSelf && <span style={{ color: "var(--ch-sub)" }}>(you)</span>}
        </div>
        {editing ? (
          <div className="flex items-center gap-2 mt-1">
            <select
              value={draftRoleId}
              onChange={(e) => setDraftRoleId(e.target.value)}
              disabled={rolePending}
              className="text-sm border rounded-lg px-2 py-1"
              style={{ borderColor: "var(--ch-line)" }}
            >
              {roles.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
            <button
              onClick={saveRole}
              disabled={rolePending}
              className="text-xs font-semibold rounded-lg px-3 py-1.5 text-white disabled:opacity-50"
              style={{ background: "var(--ch-navy)" }}
            >
              {rolePending ? "Saving…" : "Save"}
            </button>
            <button
              onClick={() => {
                setEditing(false);
                setDraftRoleId(roleId);
                setError(null);
              }}
              disabled={rolePending}
              className="text-xs font-semibold border rounded-lg px-3 py-1.5"
              style={{ borderColor: "var(--ch-line)", color: "var(--ch-sub)" }}
            >
              Cancel
            </button>
          </div>
        ) : (
          <div className="text-sm" style={{ color: "var(--ch-sub)" }}>
            {roleName}
          </div>
        )}
        <div className="text-xs mt-0.5" style={{ color: "var(--ch-sub)" }}>
          {member.lastSignInAt
            ? `Last login: ${new Intl.DateTimeFormat("en-GB", {
                day: "numeric",
                month: "short",
                year: "numeric",
                hour: "2-digit",
                minute: "2-digit",
                timeZone: "Asia/Dubai",
              }).format(new Date(member.lastSignInAt))} (UAE)`
            : "Never logged in"}
        </div>
        {error && (
          <div className="text-xs mt-1" style={{ color: "var(--ch-fail)" }}>
            {error}
          </div>
        )}
      </div>
      <div className="flex items-center gap-3">
        <span
          className="text-xs font-bold uppercase rounded-full px-3 py-1"
          style={
            status === "active"
              ? { background: "var(--ch-pass-bg)", color: "var(--ch-pass)" }
              : { background: "var(--ch-fail-bg)", color: "var(--ch-fail)" }
          }
        >
          {status}
        </span>
        {canChangeRole && !isSelf && !editing && (
          <button
            onClick={() => {
              setDraftRoleId(roleId);
              setEditing(true);
            }}
            className="text-xs font-semibold border rounded-lg px-3 py-1.5"
            style={{ borderColor: "var(--ch-line)", color: "var(--ch-navy)" }}
          >
            Edit role
          </button>
        )}
        {canManageStatus && !isSelf && (
          <button
            onClick={toggle}
            disabled={pending}
            className="text-xs font-semibold border rounded-lg px-3 py-1.5 disabled:opacity-50"
            style={{ borderColor: "var(--ch-line)", color: "var(--ch-navy)" }}
          >
            {pending ? "…" : status === "active" ? "Deactivate" : "Reactivate"}
          </button>
        )}
      </div>
    </div>
  );
}
