"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createCrewDocument, updateCrewDocument } from "../profiles/actions";
import { computeDocumentStatus, DOCUMENT_STATUS_COLORS, DOCUMENT_STATUS_LABELS, type DocumentStatus } from "@/lib/document-status";
import { tempId } from "@/lib/use-optimistic-list";
import { orderDocumentColumns, groupByCategory, buildCategoryColorMap, formatCategoryLabel, UNCATEGORIZED_KEY } from "@/lib/staffing-plan-shared";

type CrewRow = {
  id: string;
  fullName: string;
  employmentStatus: string;
  roleName: string | null;
  siteId: string | null;
  siteName: string | null;
};
type DocumentType = {
  id: string;
  name: string;
  category: string | null;
  tracks_number: boolean;
  warning_threshold_days: number | null;
  is_active: boolean;
};
type CellRecord = {
  id: string;
  crew_id: string;
  document_type_id: string;
  document_number: string | null;
  sponsor: string | null;
  issue_date: string | null;
  expiry_date: string | null;
  entry_date: string | null;
  extension_date: string | null;
  dose_number: string | null;
  reliever_crew_id: string | null;
  notes: string | null;
  custom_fields: Record<string, unknown> | null;
};
type SiteRef = { id: string; name: string };

const inputCls = "border rounded-lg px-3 py-2 text-sm";
const inputStyle = { borderColor: "var(--ch-line)" };

// Minimum width for a document-type column in the matrix, in px. Sized to
// fit the longest header label ("COVID VACCINATION") plus its status line
// ("Expired · -20d") on one line each, so no column is narrower than that
// and cell text never wraps.
const COL_MIN_WIDTH = 132;

// Height (px) of the category-band header row, and the `top` offset the
// column-header row below it sticks to once the band row is pinned above
// it — keeping both in one constant means they can't drift out of sync.
const BAND_ROW_HEIGHT = 26;

const STATUS_PILLS: { key: "all" | "expiring" | "expired"; label: string }[] = [
  { key: "all", label: "All" },
  { key: "expiring", label: "Expiring soon" },
  { key: "expired", label: "Expired" },
];

function cellKey(crewId: string, documentTypeId: string) {
  return `${crewId}:${documentTypeId}`;
}

export default function DocumentsMatrix({
  crew,
  documentTypes,
  cellMap,
  offshoreSites,
  canManage,
}: {
  crew: CrewRow[];
  documentTypes: DocumentType[];
  cellMap: Record<string, Record<string, CellRecord>>;
  offshoreSites: SiteRef[];
  canManage: boolean;
}) {
  const router = useRouter();
  const [, startTransition] = useTransition();

  // Optimistic overlay on top of the server-provided cellMap: edits show up
  // immediately, the real write happens in the background, and this resyncs
  // from `cellMap` once a background `router.refresh()` lands fresh data.
  const [localCellMap, setLocalCellMap] = useState(cellMap);
  useEffect(() => {
    setLocalCellMap(cellMap);
  }, [cellMap]);

  const [pendingCell, setPendingCell] = useState<string | null>(null);
  const [bgError, setBgError] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [siteFilter, setSiteFilter] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [docTypeFilter, setDocTypeFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "expiring" | "expired">("all");
  const [popover, setPopover] = useState<{ crewId: string; crewName: string; documentTypeId: string } | null>(null);
  // Drawing every crew row at once (hundreds of rows x dozens of document
  // columns) makes the page heavy to render and send. Draw the first batch and
  // let people reveal more; search / filters still work across everyone.
  const ROW_BATCH = 40;
  const [visibleRows, setVisibleRows] = useState(ROW_BATCH);

  // Filters survive the round trip to a crew profile (name link → upload →
  // Back to Crew Documents): saved in this browser tab, restored on return.
  const FILTER_KEY = "crew-documents-filters";
  const [filtersRestored, setFiltersRestored] = useState(false);
  useEffect(() => {
    try {
      // Only restore when coming back from a crew profile opened via a name
      // link here (flag set on click below) — a fresh visit starts unfiltered.
      const cameBack = sessionStorage.getItem(FILTER_KEY + ":return") === "1";
      sessionStorage.removeItem(FILTER_KEY + ":return");
      const raw = cameBack ? sessionStorage.getItem(FILTER_KEY) : null;
      if (raw) {
        const f = JSON.parse(raw);
        if (typeof f.search === "string") setSearch(f.search);
        if (typeof f.siteFilter === "string") setSiteFilter(f.siteFilter);
        if (typeof f.roleFilter === "string") setRoleFilter(f.roleFilter);
        if (typeof f.docTypeFilter === "string") setDocTypeFilter(f.docTypeFilter);
        if (f.statusFilter === "all" || f.statusFilter === "expiring" || f.statusFilter === "expired") setStatusFilter(f.statusFilter);
        if (typeof f.visibleRows === "number" && f.visibleRows >= ROW_BATCH) setVisibleRows(f.visibleRows);
      }
    } catch {}
    setFiltersRestored(true);
  }, []);
  useEffect(() => {
    if (!filtersRestored) return;
    try {
      sessionStorage.setItem(FILTER_KEY, JSON.stringify({ search, siteFilter, roleFilter, docTypeFilter, statusFilter, visibleRows }));
    } catch {}
  }, [filtersRestored, search, siteFilter, roleFilter, docTypeFilter, statusFilter, visibleRows]);

  const setCellOptimistic = (crewId: string, documentTypeId: string, record: CellRecord | null) => {
    setLocalCellMap((prev) => {
      const next = { ...prev, [crewId]: { ...prev[crewId] } };
      if (record) {
        next[crewId][documentTypeId] = record;
      } else {
        delete next[crewId][documentTypeId];
      }
      return next;
    });
  };

  // Ordered by category (then name within it, uncategorized last) via the
  // same canonical helper the Staffing Plan screen and its Excel export
  // use, so this matrix's column order and category bands agree with
  // those exports instead of drifting into their own layout.
  const filteredTypes = docTypeFilter ? documentTypes.filter((t) => t.id === docTypeFilter) : documentTypes;
  const columns = orderDocumentColumns(documentTypes, new Set(filteredTypes.map((t) => t.id)));
  const { groups: categoryGroups } = groupByCategory(columns);
  const categoryColorMap = buildCategoryColorMap(columns);

  // Roles derived from the crew already on this page (rather than a
  // separate job_roles query) — this stays in sync with whatever's
  // actually shown and needs no extra server-side plumbing.
  const roles = useMemo(() => {
    return Array.from(new Set(crew.map((c) => c.roleName).filter((r): r is string => !!r))).sort((a, b) => a.localeCompare(b));
  }, [crew]);

  const statusFor = (crewId: string, docTypeId: string) => {
    const type = documentTypes.find((t) => t.id === docTypeId);
    const cell = localCellMap[crewId]?.[docTypeId];
    return computeDocumentStatus(cell?.expiry_date ?? null, type?.warning_threshold_days ?? null, type?.category ?? null).status;
  };

  const rows = useMemo(() => {
    return crew.filter((c) => {
      if (search && !c.fullName.toLowerCase().includes(search.toLowerCase())) return false;
      if (siteFilter && c.siteId !== siteFilter) return false;
      if (roleFilter && c.roleName !== roleFilter) return false;
      if (statusFilter !== "all") {
        const matches = columns.some((col) => {
          const s = statusFor(c.id, col.id);
          return statusFilter === "expired" ? s === "expired" : s === "warning" || s === "critical";
        });
        if (!matches) return false;
      }
      return true;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [crew, search, siteFilter, roleFilter, statusFilter, columns, localCellMap, documentTypes]);

  const exportCsv = () => {
    const header = ["Crew member", "Role", "Vessel", ...columns.map((c) => c.name)];
    const lines = [header];
    for (const c of rows) {
      const cells = columns.map((col) => {
        const cell = localCellMap[c.id]?.[col.id];
        if (!cell?.expiry_date) return "";
        const { status, daysRemaining } = computeDocumentStatus(cell.expiry_date, col.warning_threshold_days, col.category);
        return `${cell.expiry_date} (${DOCUMENT_STATUS_LABELS[status]}${daysRemaining != null ? `, ${daysRemaining}d` : ""})`;
      });
      lines.push([c.fullName, c.roleName ?? "", c.siteName ?? "", ...cells]);
    }
    const csv = lines.map((row) => row.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "crew-documents.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  const submitCell = (
    crewId: string,
    crewName: string,
    documentType: DocumentType,
    existing: CellRecord | undefined,
    fd: FormData,
    patch: Omit<CellRecord, "id" | "crew_id" | "document_type_id">
  ) => {
    setBgError(null);
    const key = cellKey(crewId, documentType.id);
    const previous = existing ?? null;
    const optimisticRecord: CellRecord = {
      id: existing?.id ?? tempId(),
      crew_id: crewId,
      document_type_id: documentType.id,
      ...patch,
    };
    setCellOptimistic(crewId, documentType.id, optimisticRecord);
    setPendingCell(key);
    setPopover(null);

    startTransition(async () => {
      const res = existing ? await updateCrewDocument(existing.id, crewId, fd) : await createCrewDocument(crewId, fd);
      setPendingCell((p) => (p === key ? null : p));
      if (res?.error) {
        setCellOptimistic(crewId, documentType.id, previous);
        setBgError(`Couldn't save ${documentType.name} for ${crewName}: ${res.error}`);
        return;
      }
      router.refresh();
    });
  };

  return (
    <div>
      {bgError && (
        <div className="text-sm mb-4 rounded-lg px-3 py-2" style={{ background: "var(--ch-fail-bg)", color: "var(--ch-fail)" }}>
          {bgError}
        </div>
      )}

      {/* Toolbar */}
      <div className="flex items-center gap-2 flex-wrap mb-4">
        <input
          className={`${inputCls} w-56`}
          style={inputStyle}
          placeholder="Search crew…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select className={inputCls} style={inputStyle} value={siteFilter} onChange={(e) => setSiteFilter(e.target.value)}>
          <option value="">All vessels</option>
          {offshoreSites.map((s) => (
            <option key={s.id} value={s.id}>{s.name}</option>
          ))}
        </select>
        <select className={inputCls} style={inputStyle} value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)}>
          <option value="">All roles</option>
          {roles.map((r) => (
            <option key={r} value={r}>{r}</option>
          ))}
        </select>
        <select className={inputCls} style={inputStyle} value={docTypeFilter} onChange={(e) => setDocTypeFilter(e.target.value)}>
          <option value="">All document types</option>
          {documentTypes.map((t) => (
            <option key={t.id} value={t.id}>{t.name}</option>
          ))}
        </select>
        <div className="flex items-center gap-1 rounded-lg border p-1" style={{ borderColor: "var(--ch-line)" }}>
          {STATUS_PILLS.map((p) => (
            <button
              key={p.key}
              onClick={() => setStatusFilter(p.key)}
              className="px-3 py-1.5 rounded-md text-xs font-semibold"
              style={statusFilter === p.key ? { background: "var(--ch-navy)", color: "#fff" } : { color: "var(--ch-sub)" }}
            >
              {p.label}
            </button>
          ))}
        </div>
        <button onClick={exportCsv} className="ml-auto rounded-lg px-3 py-2 text-xs font-semibold border" style={{ borderColor: "var(--ch-line)", color: "var(--ch-navy)" }}>
          Export CSV
        </button>
      </div>

      {/* Legend */}
      <div className="flex items-center gap-4 mb-3 text-xs" style={{ color: "var(--ch-sub)" }}>
        {(["ok", "warning", "critical", "expired"] as DocumentStatus[]).map((s) => (
          <span key={s} className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full inline-block" style={{ background: DOCUMENT_STATUS_COLORS[s].fg }} />
            {DOCUMENT_STATUS_LABELS[s]}
          </span>
        ))}
      </div>

      {/* Matrix */}
      <div className="rounded-xl border overflow-auto" style={{ borderColor: "var(--ch-line)", maxHeight: "70vh" }}>
        <table className="text-sm border-collapse w-full">
          <thead>
            <tr>
              <th
                className="sticky left-0 top-0 z-30 bg-white border-b border-r"
                style={{ borderColor: "var(--ch-line)", minWidth: 200, height: BAND_ROW_HEIGHT }}
              />
              {categoryGroups.map((g, i) => (
                <th
                  key={i}
                  colSpan={g.count}
                  className="sticky top-0 z-20 text-center px-2 text-[10px] font-bold uppercase tracking-wide border-b"
                  style={{
                    borderColor: "var(--ch-line)",
                    color: "var(--ch-navy)",
                    background: categoryColorMap.get(g.category ?? UNCATEGORIZED_KEY),
                    height: BAND_ROW_HEIGHT,
                  }}
                >
                  {formatCategoryLabel(g.category)}
                </th>
              ))}
            </tr>
            <tr>
              <th
                className="sticky left-0 z-20 bg-white text-left px-3 py-2 border-b border-r text-xs font-bold uppercase tracking-wide"
                style={{ borderColor: "var(--ch-line)", color: "var(--ch-sub)", minWidth: 200, top: BAND_ROW_HEIGHT }}
              >
                Crew member
              </th>
              {columns.map((col) => (
                <th
                  key={col.id}
                  className="sticky z-10 bg-white text-left px-3 py-2 border-b text-xs font-bold uppercase tracking-wide whitespace-nowrap"
                  style={{ borderColor: "var(--ch-line)", color: "var(--ch-sub)", minWidth: COL_MIN_WIDTH, top: BAND_ROW_HEIGHT }}
                >
                  {col.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={columns.length + 1} className="px-3 py-6 text-center text-sm" style={{ color: "var(--ch-sub)" }}>
                  No crew match the current filters.
                </td>
              </tr>
            )}
            {rows.slice(0, visibleRows).map((c) => (
              <tr key={c.id}>
                <td
                  className="sticky left-0 z-10 bg-white px-3 py-2 border-b border-r"
                  style={{ borderColor: "var(--ch-line)" }}
                >
                  <Link
                    href={`/crew/profiles/${c.id}?tab=documents&returnTo=${encodeURIComponent("/crew/documents")}`}
                    onClick={() => {
                      try {
                        sessionStorage.setItem(FILTER_KEY + ":return", "1");
                      } catch {}
                    }}
                    className="font-semibold hover:underline"
                    style={{ color: "var(--ch-ink)" }}
                    title="Open this crew member's Documents (upload / fix), then come straight back here"
                  >
                    {c.fullName}
                  </Link>
                  <div className="text-xs" style={{ color: "var(--ch-sub)" }}>
                    {c.roleName ?? "—"}{c.siteName ? ` · ${c.siteName}` : ""}
                  </div>
                </td>
                {columns.map((col) => {
                  const cell = localCellMap[c.id]?.[col.id];
                  const { status, daysRemaining } = computeDocumentStatus(cell?.expiry_date ?? null, col.warning_threshold_days, col.category);
                  const colors = DOCUMENT_STATUS_COLORS[status];
                  const isPending = pendingCell === cellKey(c.id, col.id);
                  return (
                    <td key={col.id} className="border-b px-2 py-1.5" style={{ borderColor: "var(--ch-line)", minWidth: COL_MIN_WIDTH }}>
                      <button
                        onClick={() => setPopover({ crewId: c.id, crewName: c.fullName, documentTypeId: col.id })}
                        disabled={isPending}
                        className="w-full text-left rounded-lg px-2 py-1.5 text-xs font-semibold disabled:opacity-60 whitespace-nowrap"
                        style={{ background: colors.bg, color: colors.fg }}
                      >
                        {cell?.expiry_date ? (
                          <>
                            {cell.expiry_date}
                            <span className="block font-normal opacity-80">
                              {isPending ? "Saving…" : `${DOCUMENT_STATUS_LABELS[status]}${daysRemaining != null ? ` · ${daysRemaining}d` : ""}`}
                            </span>
                          </>
                        ) : (
                          <span className="opacity-70">{isPending ? "Saving…" : DOCUMENT_STATUS_LABELS[status]}</span>
                        )}
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > visibleRows && (
        <div className="flex items-center justify-center gap-3 py-3 text-sm" style={{ color: "var(--ch-sub)" }}>
          <span>Showing {visibleRows} of {rows.length} crew</span>
          <button
            onClick={() => setVisibleRows((n) => n + ROW_BATCH)}
            className="rounded border px-3 py-1 font-semibold"
            style={{ borderColor: "var(--ch-line)", color: "var(--ch-navy)" }}
          >
            Show {Math.min(ROW_BATCH, rows.length - visibleRows)} more
          </button>
          <button
            onClick={() => setVisibleRows(rows.length)}
            className="rounded border px-3 py-1 font-semibold"
            style={{ borderColor: "var(--ch-line)", color: "var(--ch-navy)" }}
          >
            Show all
          </button>
        </div>
      )}

      {popover && (
        <CellEditor
          crewId={popover.crewId}
          crewName={popover.crewName}
          documentType={documentTypes.find((t) => t.id === popover.documentTypeId)!}
          existing={localCellMap[popover.crewId]?.[popover.documentTypeId]}
          canManage={canManage}
          onSubmit={(fd, patch) =>
            submitCell(
              popover.crewId,
              popover.crewName,
              documentTypes.find((t) => t.id === popover.documentTypeId)!,
              localCellMap[popover.crewId]?.[popover.documentTypeId],
              fd,
              patch
            )
          }
          onClose={() => setPopover(null)}
        />
      )}
    </div>
  );
}

function CellEditor({
  crewId,
  crewName,
  documentType,
  existing,
  canManage,
  onSubmit,
  onClose,
}: {
  crewId: string;
  crewName: string;
  documentType: DocumentType;
  existing?: CellRecord;
  canManage: boolean;
  onSubmit: (fd: FormData, patch: Omit<CellRecord, "id" | "crew_id" | "document_type_id">) => void;
  onClose: () => void;
}) {
  const [documentNumber, setDocumentNumber] = useState(existing?.document_number ?? "");
  const [sponsor, setSponsor] = useState(existing?.sponsor ?? "");
  const [issueDate, setIssueDate] = useState(existing?.issue_date ?? "");
  const [expiryDate, setExpiryDate] = useState(existing?.expiry_date ?? "");
  const [submitted, setSubmitted] = useState(false);

  const isVisa = documentType.category === "visa";

  const save = () => {
    if (submitted) return;
    const fd = new FormData();
    fd.set("documentTypeId", documentType.id);
    fd.set("documentNumber", documentNumber.trim());
    fd.set("sponsor", sponsor.trim());
    fd.set("issueDate", issueDate);
    fd.set("expiryDate", expiryDate);
    // Fields not editable from this quick view are passed through unchanged
    // so a matrix-cell edit never clobbers data entered on the crew profile.
    fd.set("entryDate", existing?.entry_date ?? "");
    fd.set("extensionDate", existing?.extension_date ?? "");
    fd.set("doseNumber", existing?.dose_number ?? "");
    fd.set("relieverCrewId", existing?.reliever_crew_id ?? "");
    fd.set("notes", existing?.notes ?? "");
    fd.set("customFields", JSON.stringify(existing?.custom_fields ?? {}));
    setSubmitted(true);
    onSubmit(fd, {
      document_number: documentNumber.trim() || null,
      sponsor: sponsor.trim() || null,
      issue_date: issueDate || null,
      expiry_date: expiryDate || null,
      entry_date: existing?.entry_date ?? null,
      extension_date: existing?.extension_date ?? null,
      dose_number: existing?.dose_number ?? null,
      reliever_crew_id: existing?.reliever_crew_id ?? null,
      notes: existing?.notes ?? null,
      custom_fields: existing?.custom_fields ?? null,
    });
  };

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center p-4" style={{ background: "rgba(15,23,42,0.35)" }} onClick={onClose}>
      <div className="bg-white rounded-xl border w-full max-w-md p-5" style={{ borderColor: "var(--ch-line)" }} onClick={(e) => e.stopPropagation()}>
        <div className="text-xs font-semibold uppercase tracking-wide mb-1" style={{ color: "var(--ch-sub)" }}>
          {documentType.name}
        </div>
        <div className="text-sm font-bold mb-4" style={{ color: "var(--ch-ink)" }}>{crewName}</div>

        {documentType.tracks_number && (
          <div className="mb-3">
            <label className="text-xs" style={{ color: "var(--ch-sub)" }}>
              Document number
              <input className={`${inputCls} w-full mt-1`} style={inputStyle} value={documentNumber} onChange={(e) => setDocumentNumber(e.target.value)} disabled={!canManage} />
            </label>
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-2 mb-3">
          <label className="text-xs" style={{ color: "var(--ch-sub)" }}>
            Issue date
            <input type="date" className={`${inputCls} w-full mt-1`} style={inputStyle} value={issueDate} onChange={(e) => setIssueDate(e.target.value)} disabled={!canManage} />
          </label>
          <label className="text-xs" style={{ color: "var(--ch-sub)" }}>
            Expiry date
            <input type="date" className={`${inputCls} w-full mt-1`} style={inputStyle} value={expiryDate} onChange={(e) => setExpiryDate(e.target.value)} disabled={!canManage} />
          </label>
        </div>
        {isVisa && (
          <div className="mb-3">
            <label className="text-xs" style={{ color: "var(--ch-sub)" }}>
              Sponsor
              <input className={`${inputCls} w-full mt-1`} style={inputStyle} value={sponsor} onChange={(e) => setSponsor(e.target.value)} disabled={!canManage} />
            </label>
          </div>
        )}

        <div className="flex items-center gap-2 mt-2">
          {canManage && (
            <button onClick={save} disabled={submitted} className="ch-btn-primary rounded-lg px-4 py-2 text-sm font-semibold disabled:opacity-50">
              Save
            </button>
          )}
          <button onClick={onClose} className="rounded-lg px-4 py-2 text-sm font-semibold border" style={{ borderColor: "var(--ch-line)" }}>
            {canManage ? "Cancel" : "Close"}
          </button>
        </div>
      </div>
    </div>
  );
}
