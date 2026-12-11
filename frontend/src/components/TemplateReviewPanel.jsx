import { useEffect, useState } from "react";
import { api } from "../api/client";
import { REVIEW_LABELS, REVIEW_PILL_CLASS, reviewByLine, reviewStatusKey } from "../lib/templateReview";

// Review status of one Data Sheet Template revision, shown on the Data Sheet
// Template page. Everyone who can open that page sees the status; an Admin,
// or a Supervisor assigned to this customer, also gets the Approve / Needs
// changes buttons (see backend/src/routes/templateReviews.js).
// `refreshKey` changes whenever the template is saved, so "Changed since
// review" updates without a page reload.
export default function TemplateReviewPanel({ drawingId, refreshKey }) {
  const [state, setState] = useState(null); // { review, can_review }
  const [error, setError] = useState(null);
  const [notesOpen, setNotesOpen] = useState(false);
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setState(null);
    setNotesOpen(false);
    setError(null);
    if (!drawingId) return;
    api.getTemplateReview(drawingId).then(setState).catch((e) => setError(e.message));
  }, [drawingId, refreshKey]);

  if (!drawingId || (!state && !error)) return null;

  const review = state?.review;
  const key = reviewStatusKey(review?.status);

  const save = async (status) => {
    setSaving(true);
    setError(null);
    try {
      setState(await api.setTemplateReview(drawingId, status, status === "needs_changes" ? notes : ""));
      setNotesOpen(false);
      setNotes("");
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  const clear = async () => {
    setSaving(true);
    setError(null);
    try {
      setState(await api.clearTemplateReview(drawingId));
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="template-review-panel">
      <div className="template-review-status">
        <span className="muted">Template review:</span>
        <span className={REVIEW_PILL_CLASS[key]}>{REVIEW_LABELS[key]}</span>
        {review?.changed_since_review && (
          <span className="status status-conditionally_approved">Changed since review</span>
        )}
        {review && <span className="muted">{reviewByLine(review)}</span>}
      </div>
      {review?.notes && <p className="template-review-notes">{review.notes}</p>}
      {review?.changed_since_review && (
        <p className="muted template-review-hint">
          The Find# columns or specs were edited after this review. Review the template again.
        </p>
      )}
      {error && <p className="error">{error}</p>}

      {state?.can_review && !notesOpen && (
        <div className="actions-row">
          <button type="button" disabled={saving} onClick={() => save("approved")}>
            {review?.status === "approved" ? "Approve again" : "Approve"}
          </button>
          <button type="button" className="secondary-btn" disabled={saving} onClick={() => setNotesOpen(true)}>
            Needs changes
          </button>
          {review && (
            <button type="button" className="secondary-btn" disabled={saving} onClick={clear}>
              Reset to Not reviewed
            </button>
          )}
        </div>
      )}
      {state?.can_review && notesOpen && (
        <div className="template-review-notes-form">
          <label htmlFor={`review-notes-${drawingId}`} className="muted">
            What needs to change?
          </label>
          <textarea
            id={`review-notes-${drawingId}`}
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="e.g. Find# 4 max spec should be 0.505"
          />
          <div className="actions-row">
            <button type="button" className="reject" disabled={saving || !notes.trim()} onClick={() => save("needs_changes")}>
              Mark Needs changes
            </button>
            <button type="button" className="secondary-btn" disabled={saving} onClick={() => setNotesOpen(false)}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
