import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api/client";
import { useAuth } from "../context/AuthContext";
import { hasAnyRole } from "../lib/roles";
import PageNav from "../components/PageNav";
import {
  REVIEW_LABELS,
  REVIEW_PILL_CLASS,
  inspectionTypeLabel,
  reviewByLine,
  reviewStatusKey,
  templateHref,
} from "../lib/templateReview";

// Admin / assigned-Supervisor sign-off on every Data Sheet Template, laid
// out Customer (or Supplier) -> Part # -> each inspection type the part has
// a template for: Final (Incoming, for a supplier), then each Set-up,
// Operator In-Process, QC In-Process and Samples operation. A part or
// operation with no template yet still shows, as "No template yet", so
// nothing is missed. See backend/src/routes/templateReviews.js.
const VIEWS = [
  { key: "customers", label: "Customers" },
  { key: "suppliers", label: "Suppliers" },
];

// Row status for filtering: a review status, or "missing" (no template).
function rowStatus(r) {
  return r.drawing_id ? reviewStatusKey(r.review_status) : "missing";
}

function progress(templates) {
  const withTemplate = templates.filter((r) => r.drawing_id);
  return {
    approved: withTemplate.filter((r) => r.review_status === "approved").length,
    total: templates.length,
    missing: templates.length - withTemplate.length,
    needsChanges: withTemplate.filter((r) => r.review_status === "needs_changes").length,
  };
}

function ProgressText({ p }) {
  return (
    <span className="review-progress">
      <strong>{p.approved}</strong>/{p.total} approved
      {p.needsChanges > 0 && <span className="review-progress-warn"> · {p.needsChanges} need changes</span>}
      {p.missing > 0 && <span className="review-progress-muted"> · {p.missing} no template</span>}
    </span>
  );
}

export default function TemplateReview() {
  const { user } = useAuth();
  const isAdmin = hasAnyRole(user, ["admin"]);
  const [view, setView] = useState("customers");
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [clientFilter, setClientFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [search, setSearch] = useState("");
  const [openClients, setOpenClients] = useState(() => new Set());
  // Row whose "Needs changes" note is open: { drawingId, notes }
  const [noteDraft, setNoteDraft] = useState(null);
  const [savingId, setSavingId] = useState(null);

  useEffect(() => {
    setLoading(true);
    setError(null);
    setClientFilter("");
    setOpenClients(new Set());
    api
      .getTemplateReviews(view)
      .then(setRows)
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [view]);

  const groupNoun = view === "suppliers" ? "supplier" : "customer";

  const clients = useMemo(() => {
    const seen = new Map();
    rows.forEach((r) => seen.set(r.client_id, r.client_name));
    return [...seen].map(([id, name]) => ({ id, name }));
  }, [rows]);

  const inClient = clientFilter ? rows.filter((r) => String(r.client_id) === clientFilter) : rows;
  const overall = progress(inClient);
  const counts = {
    notReviewed: inClient.filter((r) => rowStatus(r) === "not_reviewed").length,
    changed: inClient.filter((r) => r.changed_since_review).length,
  };
  const withTemplateCount = overall.total - overall.missing;
  const percentApproved = withTemplateCount ? Math.round((overall.approved / withTemplateCount) * 100) : 0;

  const term = search.trim().toLowerCase();
  const filtering = !!(statusFilter || term);
  const visible = inClient.filter((r) => {
    if (statusFilter === "changed" ? !r.changed_since_review : statusFilter && rowStatus(r) !== statusFilter) {
      return false;
    }
    if (term && !`${r.part_number} ${inspectionTypeLabel(r)} ${r.operation_name ?? ""}`.toLowerCase().includes(term)) {
      return false;
    }
    return true;
  });

  // Customer -> Part # -> templates, keeping the server's order. Each
  // group's progress counts all its templates, not just the filtered ones.
  const groups = useMemo(() => {
    const byClient = new Map();
    for (const r of visible) {
      if (!byClient.has(r.client_id)) byClient.set(r.client_id, { id: r.client_id, name: r.client_name, parts: new Map() });
      const parts = byClient.get(r.client_id).parts;
      if (!parts.has(r.part_id)) parts.set(r.part_id, { id: r.part_id, number: r.part_number, rows: [] });
      parts.get(r.part_id).rows.push(r);
    }
    return [...byClient.values()].map((c) => ({
      ...c,
      parts: [...c.parts.values()],
      progress: progress(rows.filter((r) => r.client_id === c.id)),
    }));
  }, [visible, rows]);

  const partProgress = (partId) => progress(rows.filter((r) => r.part_id === partId));

  // One customer picked, or a status/search filter on: show everything open.
  const isOpen = (clientId) => filtering || !!clientFilter || openClients.has(clientId);
  const toggleClient = (clientId, open) => {
    setOpenClients((prev) => {
      const next = new Set(prev);
      if (open) next.add(clientId);
      else next.delete(clientId);
      return next;
    });
  };

  const applyResult = (drawingId, result) => {
    const review = result.review;
    setRows((prev) =>
      prev.map((r) =>
        r.drawing_id === drawingId
          ? {
              ...r,
              review_status: review?.status ?? null,
              review_notes: review?.notes ?? null,
              reviewed_at: review?.reviewed_at ?? null,
              reviewed_by_name: review?.reviewed_by_name ?? null,
              changed_since_review: !!review?.changed_since_review,
            }
          : r
      )
    );
  };

  const save = async (row, status, notes = "") => {
    setSavingId(row.drawing_id);
    setError(null);
    try {
      applyResult(row.drawing_id, await api.setTemplateReview(row.drawing_id, status, notes));
      setNoteDraft(null);
    } catch (e) {
      setError(e.message);
    } finally {
      setSavingId(null);
    }
  };

  const clear = async (row) => {
    setSavingId(row.drawing_id);
    setError(null);
    try {
      applyResult(row.drawing_id, await api.clearTemplateReview(row.drawing_id));
    } catch (e) {
      setError(e.message);
    } finally {
      setSavingId(null);
    }
  };

  const renderActions = (r) => {
    if (!r.drawing_id) {
      return (
        <Link to={templateHref(r)} className="review-setup-link">
          Set up template
        </Link>
      );
    }
    const busy = savingId === r.drawing_id;
    if (noteDraft?.drawingId === r.drawing_id) {
      return (
        <div className="review-note-form">
          <textarea
            id={`review-note-${r.drawing_id}`}
            aria-label="What needs to change?"
            rows={2}
            placeholder="What needs to change?"
            value={noteDraft.notes}
            onChange={(e) => setNoteDraft({ drawingId: r.drawing_id, notes: e.target.value })}
          />
          <div className="row-actions">
            <button
              type="button"
              className="reject"
              disabled={busy || !noteDraft.notes.trim()}
              onClick={() => save(r, "needs_changes", noteDraft.notes)}
            >
              Save
            </button>
            <button type="button" className="secondary-btn" onClick={() => setNoteDraft(null)}>
              Cancel
            </button>
          </div>
        </div>
      );
    }
    return (
      <div className="row-actions">
        {(r.review_status !== "approved" || r.changed_since_review) && (
          <button type="button" disabled={busy} onClick={() => save(r, "approved")}>
            Approve
          </button>
        )}
        <button
          type="button"
          className="secondary-btn"
          disabled={busy}
          onClick={() => setNoteDraft({ drawingId: r.drawing_id, notes: r.review_notes || "" })}
        >
          Needs changes
        </button>
        {r.review_status && (
          <button type="button" className="secondary-btn" disabled={busy} onClick={() => clear(r)}>
            Reset
          </button>
        )}
      </div>
    );
  };

  // Yes / No for the template's own drawing file. An operation template
  // without one shows the part's Final drawing on its Data Sheets, so that
  // case says so instead of a plain No.
  // The part drawing -- one per part, on every inspection type's Data Sheets.
  const renderDrawing = (r) => {
    if (!r.drawing_id) return "—";
    if (r.has_drawing) {
      return <span className="review-drawing-yes">Yes{r.part_drawing_rev ? ` · Rev ${r.part_drawing_rev}` : ""}</span>;
    }
    return <span className="review-drawing-no">No</span>;
  };

  const renderStatus = (r) => {
    if (!r.drawing_id) return <span className="status status-not_reviewed">No template yet</span>;
    const key = reviewStatusKey(r.review_status);
    return (
      <>
        <div className="review-status-cell">
          <span className={REVIEW_PILL_CLASS[key]}>{REVIEW_LABELS[key]}</span>
          {r.changed_since_review && <span className="status status-conditionally_approved">Changed since review</span>}
        </div>
        {r.review_status && (
          <div className="muted review-by">
            {reviewByLine({ status: r.review_status, reviewed_by_name: r.reviewed_by_name, reviewed_at: r.reviewed_at })}
          </div>
        )}
        {r.review_notes && <div className="review-notes">{r.review_notes}</div>}
      </>
    );
  };

  return (
    <div className="page">
      <PageNav backTo="/" backLabel="Back to Home" items={[{ label: "Home", to: "/" }, { label: "Template Review" }]} />
      <h1>Template Review</h1>
      <p className="muted">
        Every part needs an approved template for each inspection type it uses. Check each one's Find# columns and
        specs against the drawing, then approve it. A new drawing revision starts as Not reviewed.
        {!isAdmin && " You see the customers assigned to you."}
      </p>

      <div className="review-view-toggle" role="group" aria-label="Show">
        {VIEWS.map((v) => (
          <button
            key={v.key}
            type="button"
            className={view === v.key ? "" : "secondary-btn"}
            aria-pressed={view === v.key}
            onClick={() => setView(v.key)}
          >
            {v.label}
          </button>
        ))}
      </div>

      {error && <p className="error">{error}</p>}

      {!loading && rows.length > 0 && (
        <div className="review-summary">
          <span>
            <strong>{overall.approved}</strong> of {withTemplateCount} templates approved ({percentApproved}%)
          </span>
          <span>
            <strong>{overall.needsChanges}</strong> need changes
          </span>
          <span>
            <strong>{counts.notReviewed}</strong> not reviewed
          </span>
          {counts.changed > 0 && (
            <span>
              <strong>{counts.changed}</strong> changed since review
            </span>
          )}
          {overall.missing > 0 && (
            <span>
              <strong>{overall.missing}</strong> with no template yet
            </span>
          )}
        </div>
      )}

      <div className="filter-form">
        <select aria-label={groupNoun} value={clientFilter} onChange={(e) => setClientFilter(e.target.value)}>
          <option value="">All {groupNoun}s</option>
          {clients.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <select aria-label="Status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="">Any status</option>
          <option value="not_reviewed">Not reviewed</option>
          <option value="needs_changes">Needs changes</option>
          <option value="approved">Approved</option>
          <option value="changed">Changed since review</option>
          <option value="missing">No template yet</option>
        </select>
        <input
          aria-label="Search part # or inspection type"
          placeholder="Search part # or inspection type"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        {!filtering && !clientFilter && groups.length > 1 && (
          <>
            <button type="button" className="secondary-btn" onClick={() => setOpenClients(new Set(groups.map((g) => g.id)))}>
              Expand all
            </button>
            <button type="button" className="secondary-btn" onClick={() => setOpenClients(new Set())}>
              Collapse all
            </button>
          </>
        )}
      </div>

      {loading ? (
        <p>Loading...</p>
      ) : rows.length === 0 ? (
        <p className="muted">
          {isAdmin
            ? `No ${groupNoun}s with parts yet.`
            : `No ${groupNoun}s assigned to you. Ask an admin to assign them in Admin > Users.`}
        </p>
      ) : groups.length === 0 ? (
        <p className="muted">Nothing matches these filters.</p>
      ) : (
        <div className="review-groups">
          {groups.map((g) => (
            <details
              key={g.id}
              className="review-client"
              open={isOpen(g.id)}
              onToggle={(e) => {
                if (!filtering && !clientFilter && e.currentTarget.open !== openClients.has(g.id)) {
                  toggleClient(g.id, e.currentTarget.open);
                }
              }}
            >
              <summary>
                <span className="review-client-name">{g.name}</span>
                <span className="muted review-client-parts">
                  {g.parts.length} part{g.parts.length === 1 ? "" : "s"}
                </span>
                <ProgressText p={g.progress} />
              </summary>
              {isOpen(g.id) && (
                <div className="table-scroll">
                  <table className="review-table">
                    <thead>
                      <tr>
                        <th>Inspection type</th>
                        <th>Operation</th>
                        <th>Rev</th>
                        <th>Find#s</th>
                        <th>Drawing</th>
                        <th>Status</th>
                        <th aria-label="Actions" />
                      </tr>
                    </thead>
                    {g.parts.map((p) => (
                      <tbody key={p.id} className="review-part">
                        <tr className="review-part-row">
                          <th colSpan={7} scope="rowgroup">
                            <span className="review-part-number">{p.number}</span>
                            <ProgressText p={partProgress(p.id)} />
                          </th>
                        </tr>
                        {p.rows.map((r) => (
                          <tr key={r.drawing_id ?? `${r.part_id}-${r.operation_id ?? "part"}`}>
                            <td>
                              {r.drawing_id ? (
                                <Link to={templateHref(r)}>{inspectionTypeLabel(r)}</Link>
                              ) : (
                                inspectionTypeLabel(r)
                              )}
                            </td>
                            <td>{r.operation_name || "—"}</td>
                            <td>{r.revision_label || "—"}</td>
                            <td>{r.drawing_id ? r.find_count : "—"}</td>
                            <td>{renderDrawing(r)}</td>
                            <td>{renderStatus(r)}</td>
                            <td>{renderActions(r)}</td>
                          </tr>
                        ))}
                      </tbody>
                    ))}
                  </table>
                </div>
              )}
            </details>
          ))}
        </div>
      )}
    </div>
  );
}
