"use client";

import { useMemo, useState } from "react";
import Link from "next/link";

export type CrewListItem = {
  id: string;
  crew_code: string | null;
  employee_code: string | null;
  full_name: string;
  employment_status: string;
  nationality: string | null;
  availability_date: string | null;
  photo_url: string | null;
  role_name: string | null;
};

const STATUS_STYLE: Record<string, { bg: string; fg: string }> = {
  candidate: { bg: "#f3f4f6", fg: "#6b7280" },
  active: { bg: "var(--ch-pass-bg)", fg: "var(--ch-pass)" },
  inactive: { bg: "#f3f4f6", fg: "#9ca3af" },
  suspended: { bg: "#fef3e2", fg: "#b45309" },
  terminated: { bg: "var(--ch-fail-bg)", fg: "var(--ch-fail)" },
};

export default function CrewList({
  crew,
  initialQuery,
  initialStatus,
  totalCrew,
}: {
  crew: CrewListItem[];
  initialQuery: string;
  initialStatus: string;
  totalCrew: number;
}) {
  const [q, setQ] = useState(initialQuery);
  const [status, setStatus] = useState(initialStatus);

  // Live search: runs on every keystroke, entirely in the browser. Every
  // word typed must match somewhere on the person — name, crew code (CRW…),
  // employee code, nationality or rank.
  const filtered = useMemo(() => {
    const terms = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return crew.filter((c) => {
      if (status && c.employment_status !== status) return false;
      if (terms.length === 0) return true;
      const hay = [c.full_name, c.crew_code, c.employee_code, c.nationality, c.role_name]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return terms.every((t) => hay.includes(t));
    });
  }, [crew, q, status]);

  const isFiltered = !!(q.trim() || status);

  return (
    <>
      <span
        className="text-xs font-semibold px-3 py-1.5 rounded-full border"
        style={{ borderColor: "var(--ch-line)", color: "var(--ch-navy)", background: "var(--ch-pass-bg, #f3f4f6)" }}
      >
        {totalCrew} crew member{totalCrew === 1 ? "" : "s"}
        {isFiltered && ` · ${filtered.length} matching filter`}
      </span>

      <div className="basis-full flex items-center gap-2 flex-wrap mt-5 mb-4">
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search by name, crew code or employee code"
          autoComplete="off"
          className="border rounded-lg px-3 py-2 text-sm flex-1 min-w-[200px]"
          style={{ borderColor: "var(--ch-line)" }}
        />
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          className="border rounded-lg px-3 py-2 text-sm"
          style={{ borderColor: "var(--ch-line)" }}
        >
          <option value="">All statuses</option>
          <option value="candidate">Candidate</option>
          <option value="active">Active</option>
          <option value="inactive">Inactive</option>
          <option value="suspended">Suspended</option>
          <option value="terminated">Terminated</option>
        </select>
        {isFiltered && (
          <button
            type="button"
            onClick={() => {
              setQ("");
              setStatus("");
            }}
            className="text-xs"
            style={{ color: "var(--ch-sub)" }}
          >
            Clear
          </button>
        )}
      </div>

      <div className="basis-full space-y-2">
        {filtered.length === 0 && (
          <div className="text-sm" style={{ color: "var(--ch-sub)" }}>No crew profiles match.</div>
        )}
        {filtered.map((c) => {
          const tone = STATUS_STYLE[c.employment_status] ?? STATUS_STYLE.candidate;
          return (
            <Link
              key={c.id}
              href={`/crew/profiles/${c.id}`}
              className="block bg-white border rounded-xl p-4 hover:shadow-sm transition"
              style={{ borderColor: "var(--ch-line)" }}
            >
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div className="flex items-center gap-3">
                  {c.photo_url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={c.photo_url} alt="" className="w-9 h-9 rounded-full object-cover border flex-shrink-0" style={{ borderColor: "var(--ch-line)" }} />
                  ) : null}
                  <div>
                    <div className="font-semibold text-sm" style={{ color: "var(--ch-ink)" }}>
                      {c.full_name}
                      {c.crew_code && <span className="text-xs ml-2 font-mono" style={{ color: "var(--ch-navy)" }}>{c.crew_code}</span>}
                      {c.employee_code && <span className="text-xs ml-2" style={{ color: "var(--ch-sub)" }}>{c.employee_code}</span>}
                    </div>
                    <div className="text-xs mt-0.5" style={{ color: "var(--ch-sub)" }}>
                      {c.role_name ?? "No role set"} {c.nationality ? `· ${c.nationality}` : ""}
                      {c.availability_date ? ` · Available ${c.availability_date}` : ""}
                    </div>
                  </div>
                </div>
                <span
                  className="text-xs font-semibold px-2 py-1 rounded-full uppercase tracking-wide"
                  style={{ background: tone.bg, color: tone.fg }}
                >
                  {c.employment_status}
                </span>
              </div>
            </Link>
          );
        })}
      </div>
    </>
  );
}
