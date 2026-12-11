const express = require("express");
const db = require("../db");
const { hasRole } = require("../lib/roles");
const { isAssignedToClient } = require("../lib/operatorAccess");
const { recordAudit } = require("../lib/audit");
const { templateFingerprints, templateFingerprint } = require("../lib/templateFingerprint");

const router = express.Router();

// Template Review: Admin reviews any customer's Data Sheet Templates; a
// Supervisor reviews only the customers assigned to them (Admin > Users >
// "Assigned customers", the user_clients table) -- even a Supervisor who
// also holds a role that can see every customer. Everyone else can only
// see a template's review status (GET /drawing/:id).
function isAdmin(user) {
  return hasRole(user, "admin");
}
function isSupervisor(user) {
  return hasRole(user, "supervisor");
}
function canReviewClient(user, clientId) {
  return isAdmin(user) || (isSupervisor(user) && isAssignedToClient(user.id, clientId));
}

const SCOPE_LABELS = {
  setup: "Set-up",
  in_process_operator: "Operator In-Process",
  in_process_qc: "QC In-Process",
  samples: "Samples",
};
const SCOPE_ORDER = { setup: 1, in_process_operator: 2, in_process_qc: 3, samples: 4 };

// The inspection type a template row is for. A part's own (non-operation)
// template is its Final Inspection Data Sheet -- or, under a supplier
// folder, its Incoming Inspection one (same template, see CLAUDE.md).
function inspectionTypeLabel(row) {
  if (row.operation_id == null) return row.incoming_category ? "Incoming Inspection" : "Final Inspection";
  return SCOPE_LABELS[row.scope] ?? row.scope;
}

// Fills in changed_since_review by comparing each reviewed template's
// current fingerprint with the one stored when it was reviewed.
function withChangeFlags(rows) {
  const reviewed = rows.filter((r) => r.drawing_id && r.review_status);
  const current = templateFingerprints(reviewed.map((r) => r.drawing_id));
  return rows.map((r) => ({
    ...r,
    changed_since_review: !!r.review_status && !!r.content_fingerprint && current.get(r.drawing_id) !== r.content_fingerprint,
    content_fingerprint: undefined,
  }));
}

// GET /api/template-reviews?view=customers|suppliers  -- one row per
// inspection type every part needs a template for: the part's own Final
// (Incoming, for a supplier) template, plus each of its operations'
// (Set-up, Operator/QC In-Process, Samples) -- the latest revision of each,
// with its review. A part or operation with no template yet still gets a
// row (drawing_id null, "No template yet"), so nothing goes unreviewed.
// Admin: every customer/supplier; Supervisor: assigned ones only.
router.get("/", (req, res) => {
  if (!isAdmin(req.user) && !isSupervisor(req.user)) {
    return res.status(403).json({ error: "Only Admins and Supervisors can review templates." });
  }
  const viewFilter =
    req.query.view === "suppliers" ? "c.incoming_category IS NOT NULL" : "c.incoming_category IS NULL";
  const assignedFilter = isAdmin(req.user)
    ? ""
    : "AND c.id IN (SELECT client_id FROM user_clients WHERE user_id = @userId)";
  const rows = db
    .prepare(
      `WITH latest AS (
         SELECT d.*, ROW_NUMBER() OVER (
           PARTITION BY d.part_id, COALESCE(d.operation_id, 0) ORDER BY d.version DESC, d.id DESC
         ) AS rn
         FROM balloon_drawings d
       ),
       part_drawing AS (
         SELECT * FROM (
           SELECT d.id, d.part_id, d.revision_label,
                  ROW_NUMBER() OVER (PARTITION BY d.part_id ORDER BY d.version DESC, d.id DESC) AS rn
           FROM balloon_drawings d
           WHERE d.operation_id IS NULL AND d.image_path IS NOT NULL AND d.image_path <> ''
         ) WHERE rn = 1
       ),
       slots AS (
         SELECT p.id AS part_id, NULL AS operation_id FROM parts p
         UNION ALL
         SELECT o.part_id, o.id FROM operations o
       )
       SELECT l.id AS drawing_id, s.part_id, s.operation_id, l.revision_label,
              p.part_number, c.id AS client_id, c.name AS client_name, c.incoming_category,
              o.name AS operation_name, o.scope,
              (SELECT COUNT(*) FROM balloon_points bp WHERE bp.drawing_id = l.id AND bp.retired_at IS NULL) AS find_count,
              -- The part drawing (one per part, on every inspection type's
              -- Data Sheets): the newest Final/Incoming revision with a file.
              pd.revision_label AS part_drawing_rev,
              (pd.id IS NOT NULL) AS has_drawing,
              r.status AS review_status, r.notes AS review_notes, r.reviewed_at, r.content_fingerprint,
              u.full_name AS reviewed_by_name
       FROM slots s
       JOIN parts p ON p.id = s.part_id
       JOIN clients c ON c.id = p.client_id
       LEFT JOIN operations o ON o.id = s.operation_id
       LEFT JOIN latest l ON l.rn = 1 AND l.part_id = s.part_id
         AND COALESCE(l.operation_id, 0) = COALESCE(s.operation_id, 0)
       LEFT JOIN part_drawing pd ON pd.part_id = s.part_id
       LEFT JOIN template_reviews r ON r.drawing_id = l.id
       LEFT JOIN users u ON u.id = r.reviewed_by
       WHERE ${viewFilter} ${assignedFilter}`
    )
    .all({ userId: req.user.id });

  rows.sort(
    (a, b) =>
      a.client_name.localeCompare(b.client_name, undefined, { sensitivity: "base" }) ||
      a.part_number.localeCompare(b.part_number, undefined, { sensitivity: "base", numeric: true }) ||
      (a.operation_id == null ? 0 : SCOPE_ORDER[a.scope] ?? 9) - (b.operation_id == null ? 0 : SCOPE_ORDER[b.scope] ?? 9) ||
      String(a.operation_name ?? "").localeCompare(String(b.operation_name ?? ""), undefined, { sensitivity: "base" })
  );

  res.json(withChangeFlags(rows.map((r) => ({ ...r, inspection_type: inspectionTypeLabel(r) }))));
});

const getDrawingWithClient = db.prepare(
  `SELECT d.id, d.part_id, p.client_id
   FROM balloon_drawings d JOIN parts p ON p.id = d.part_id
   WHERE d.id = ?`
);

function reviewFor(drawingId) {
  const review = db
    .prepare(
      `SELECT r.status, r.notes, r.reviewed_at, r.content_fingerprint, u.full_name AS reviewed_by_name
       FROM template_reviews r LEFT JOIN users u ON u.id = r.reviewed_by
       WHERE r.drawing_id = ?`
    )
    .get(drawingId);
  if (!review) return null;
  const changed = !!review.content_fingerprint && templateFingerprint(drawingId) !== review.content_fingerprint;
  return { ...review, content_fingerprint: undefined, changed_since_review: changed };
}

// GET /api/template-reviews/drawing/:id  -- one template's review (null =
// Not reviewed) and whether the current user may review it. Shown on the
// Data Sheet Template page to anyone who can open that page.
router.get("/drawing/:id", (req, res) => {
  const drawing = getDrawingWithClient.get(req.params.id);
  if (!drawing) return res.status(404).json({ error: "Template not found" });
  res.json({ review: reviewFor(drawing.id), can_review: canReviewClient(req.user, drawing.client_id) });
});

// PUT /api/template-reviews/drawing/:id  body: { status: "approved" | "needs_changes", notes }
router.put("/drawing/:id", (req, res) => {
  const drawing = getDrawingWithClient.get(req.params.id);
  if (!drawing) return res.status(404).json({ error: "Template not found" });
  if (!canReviewClient(req.user, drawing.client_id)) {
    return res.status(403).json({
      error: "Only an Admin, or a Supervisor assigned to this customer, can review this template.",
    });
  }
  const { status } = req.body;
  if (!["approved", "needs_changes"].includes(status)) {
    return res.status(400).json({ error: "status must be approved or needs_changes" });
  }
  const notes = typeof req.body.notes === "string" && req.body.notes.trim() ? req.body.notes.trim() : null;
  if (status === "needs_changes" && !notes) {
    return res.status(400).json({ error: "Say what needs to change, so whoever fixes the template knows what to do." });
  }
  db.prepare(
    `INSERT INTO template_reviews (drawing_id, status, notes, content_fingerprint, reviewed_by, reviewed_at)
     VALUES (@drawingId, @status, @notes, @fingerprint, @userId, datetime('now'))
     ON CONFLICT(drawing_id) DO UPDATE SET
       status = excluded.status, notes = excluded.notes, content_fingerprint = excluded.content_fingerprint,
       reviewed_by = excluded.reviewed_by, reviewed_at = excluded.reviewed_at`
  ).run({
    drawingId: drawing.id,
    status,
    notes,
    fingerprint: templateFingerprint(drawing.id),
    userId: req.user.id,
  });
  recordAudit("template", drawing.id, `template_${status}`, req.user.id, { notes });
  res.json({ review: reviewFor(drawing.id), can_review: true });
});

// DELETE /api/template-reviews/drawing/:id  -- back to Not reviewed.
router.delete("/drawing/:id", (req, res) => {
  const drawing = getDrawingWithClient.get(req.params.id);
  if (!drawing) return res.status(404).json({ error: "Template not found" });
  if (!canReviewClient(req.user, drawing.client_id)) {
    return res.status(403).json({
      error: "Only an Admin, or a Supervisor assigned to this customer, can review this template.",
    });
  }
  db.prepare("DELETE FROM template_reviews WHERE drawing_id = ?").run(drawing.id);
  recordAudit("template", drawing.id, "template_review_cleared", req.user.id, null);
  res.json({ review: null, can_review: true });
});

module.exports = router;
