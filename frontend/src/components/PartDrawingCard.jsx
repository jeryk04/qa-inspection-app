import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api/client";
import { useAuth } from "../context/AuthContext";
import { useConfirm } from "../hooks/useConfirm";
import { formatDate } from "../lib/format";
import { PART_DRAWING_EDIT_ROLES, PART_DRAWING_REMOVE_ROLES, viewHasAnyRole } from "../lib/roles";

const API_ORIGIN = (
  import.meta.env.VITE_API_URL || `${window.location.protocol}//${window.location.hostname}:3001/api`
).replace(/\/api$/, "");

const isPdf = (p) => p?.toLowerCase().endsWith(".pdf");

// The part drawing: ONE drawing per part, shown on the Data Sheets of every
// inspection type (Final, Incoming, Set-up, In-Process, Samples) -- see
// backend drawings.js's getPartDrawing. It's uploaded and changed only on
// the part's setup page (PartSetup.jsx, `editable`); everywhere else (the
// Data Sheet Template page) shows it read-only with a link there
// (`setupHref`).
export default function PartDrawingCard({ partId, editable = false, setupHref, onChange }) {
  const { user, viewAs } = useAuth();
  const canEdit = editable && viewHasAnyRole(user, viewAs, PART_DRAWING_EDIT_ROLES);
  const canRemove = editable && viewHasAnyRole(user, viewAs, PART_DRAWING_REMOVE_ROLES);
  const [confirm, confirmDialog] = useConfirm();

  const [drawing, setDrawing] = useState(undefined); // undefined = loading, null = none
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [revEdit, setRevEdit] = useState("");
  const [newFile, setNewFile] = useState(null);
  const [newRev, setNewRev] = useState("");
  const [newInputKey, setNewInputKey] = useState(0);
  const [extraFiles, setExtraFiles] = useState([]);
  const [extraInputKey, setExtraInputKey] = useState(0);

  const apply = (d) => {
    setDrawing(d);
    setRevEdit(d?.revision_label ?? "");
  };

  useEffect(() => {
    api
      .getPartDrawing(partId)
      .then((r) => apply(r.drawing))
      .catch((e) => setError(e.message));
  }, [partId]);

  const run = async (fn) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      onChange?.();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const handleUploadNew = (e) => {
    e.preventDefault();
    if (!newFile) return;
    run(async () => {
      const formData = new FormData();
      formData.append("image", newFile);
      if (newRev.trim()) formData.append("revision_label", newRev.trim());
      const r = await api.uploadPartDrawing(partId, formData);
      apply(r.drawing);
      setNewFile(null);
      setNewRev("");
      setNewInputKey((k) => k + 1);
    });
  };

  // One request per file, in the order picked, so they keep that order.
  const handleAddFiles = (e) => {
    e.preventDefault();
    if (extraFiles.length === 0) return;
    run(async () => {
      for (const f of extraFiles) {
        const formData = new FormData();
        formData.append("image", f);
        await api.addDrawingFile(drawing.id, formData);
      }
      const r = await api.getPartDrawing(partId);
      apply(r.drawing);
      setExtraFiles([]);
      setExtraInputKey((k) => k + 1);
    });
  };

  const handleRemove = async (fileId, label) => {
    if (!(await confirm(`Remove ${label} from Rev ${drawing.revision_label || "(no Rev)"}?`, { confirmLabel: "Remove" })))
      return;
    run(async () => {
      await api.deleteDrawingFile(drawing.id, fileId);
      const r = await api.getPartDrawing(partId);
      apply(r.drawing);
    });
  };

  const handleSaveRev = () =>
    run(async () => {
      await api.updateDrawing(drawing.id, { revision_label: revEdit });
      const r = await api.getPartDrawing(partId);
      apply(r.drawing);
    });

  const files = drawing?.files ?? [];

  return (
    <section className="card part-drawing-card">
      {confirmDialog}
      <div className="part-setup-type-header">
        <h2>Part Drawing</h2>
        {drawing === undefined ? null : drawing ? (
          <span className="setup-pill setup-pill-ok">✓ Rev {drawing.revision_label || "not set"}</span>
        ) : (
          <span className="setup-pill setup-pill-missing">✗ No drawing</span>
        )}
        {!editable && setupHref && (
          <Link to={setupHref} className="part-drawing-manage-link">
            Change the drawing on the part's page
          </Link>
        )}
      </div>
      <p className="muted part-drawing-hint">
        One drawing per part, shown on the Data Sheets of every inspection type (Final, Incoming, Set-up, In-Process,
        Samples).
        {editable &&
          " A new Rev is used by Data Sheets started from then on; earlier sheets keep the Rev they were done with."}
      </p>

      {error && <p className="error">{error}</p>}
      {drawing === undefined && !error && <p className="muted">Loading…</p>}

      {drawing && (
        <div className="actions-row drawing-files">
          {files.map((f, i) => {
            const label = files.length > 1 ? `Drawing ${i + 1}` : "Drawing";
            return (
              <span key={f.id} className="drawing-file">
                <button
                  type="button"
                  title={f.original_name || undefined}
                  onClick={() => window.open(`${API_ORIGIN}${f.file_path}`, "_blank", "noopener,noreferrer")}
                >
                  View {label} {isPdf(f.file_path) ? "(PDF)" : ""}
                </button>
                {canRemove && files.length > 1 && (
                  <button
                    type="button"
                    className="secondary-btn drawing-file-remove"
                    title={`Remove ${label}`}
                    aria-label={`Remove ${label}`}
                    disabled={busy}
                    onClick={() => handleRemove(f.id, label)}
                  >
                    ✕
                  </button>
                )}
              </span>
            );
          })}
          <span className="muted part-drawing-date">Uploaded {formatDate(drawing.created_at)}</span>
        </div>
      )}

      {canEdit && drawing && (
        <>
          <div className="inline-form">
            <label>
              Rev (as printed on the drawing):{" "}
              <input
                className="spec-input"
                value={revEdit}
                onChange={(e) => setRevEdit(e.target.value)}
                placeholder="e.g. B"
              />
            </label>
            <button
              type="button"
              onClick={handleSaveRev}
              disabled={busy || revEdit.trim() === (drawing.revision_label ?? "")}
            >
              Save Rev
            </button>
          </div>
          <form className="inline-form" onSubmit={handleAddFiles}>
            <input
              key={extraInputKey}
              type="file"
              multiple
              accept="image/*,application/pdf"
              onChange={(e) => setExtraFiles(Array.from(e.target.files))}
            />
            <button type="submit" className="secondary-btn" disabled={busy || extraFiles.length === 0}>
              Add sheet to this Rev
            </button>
            <span className="muted part-drawing-form-hint">For a drawing in more than one file (sheet 2, a detail…).</span>
          </form>
        </>
      )}

      {canEdit && drawing !== undefined && (
        <form className="inline-form part-drawing-upload" onSubmit={handleUploadNew}>
          <strong>{drawing ? "Upload a new Rev:" : "Upload the drawing:"}</strong>
          <input
            key={newInputKey}
            type="file"
            accept="image/*,application/pdf"
            onChange={(e) => setNewFile(e.target.files?.[0] ?? null)}
          />
          <input
            className="spec-input"
            placeholder="Rev (e.g. C)"
            value={newRev}
            onChange={(e) => setNewRev(e.target.value)}
            aria-label="Rev of the new drawing"
          />
          <button type="submit" disabled={busy || !newFile}>
            {busy ? "Uploading…" : drawing ? "Upload new Rev" : "Upload drawing"}
          </button>
        </form>
      )}
    </section>
  );
}
