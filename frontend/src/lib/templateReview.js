import { formatDate } from "./format";

// Template Review status (backend/src/routes/templateReviews.js). No review
// row = Not reviewed.
export const REVIEW_LABELS = {
  not_reviewed: "Not reviewed",
  approved: "Approved",
  needs_changes: "Needs changes",
};

// Reuses the inspection status pill colors.
export const REVIEW_PILL_CLASS = {
  not_reviewed: "status status-not_reviewed",
  approved: "status status-approved",
  needs_changes: "status status-rejected",
};

export function reviewStatusKey(status) {
  return status || "not_reviewed";
}

// "Approved by Jeryk Coto · 12/10/2026"
export function reviewByLine(review) {
  if (!review?.status) return "";
  const verb = review.status === "approved" ? "Approved" : "Marked Needs changes";
  return `${verb} by ${review.reviewed_by_name || "unknown"} · ${formatDate(review.reviewed_at)}`;
}

// The inspection type a template row is for, with who performs it. A part's
// own (non-operation) template is its Final Inspection Data Sheet -- or,
// under a supplier folder, its Incoming Inspection one (same template).
const SCOPE_TYPE_LABELS = {
  setup: "Set-up (QC)",
  in_process_operator: "In-Process (Operator)",
  in_process_qc: "In-Process (QC)",
  samples: "Samples (QC)",
};

export function inspectionTypeLabel(row) {
  if (row.operation_id == null) return row.incoming_category ? "Incoming Inspection (QC)" : "Final Inspection (QC)";
  return SCOPE_TYPE_LABELS[row.scope] ?? row.scope ?? "Operation";
}

// The Data Sheet Template page for one template row.
export function templateHref(row) {
  if (row.operation_id == null) {
    return `/parts/${row.part_id}/template${row.incoming_category ? "?type=incoming" : ""}`;
  }
  const type = row.scope === "setup" ? "setup" : row.scope === "samples" ? "samples" : "in_process";
  return `/parts/${row.part_id}/template?operation_id=${row.operation_id}&type=${type}`;
}
