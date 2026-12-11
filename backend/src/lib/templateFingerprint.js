const crypto = require("crypto");
const db = require("../db");

// A short hash of what a Data Sheet Template actually specifies: its active
// Find# columns, in column order, with their specs and capture settings.
// Stored on a template review when it's given (see routes/templateReviews.js)
// and compared later, so an approved template that's edited afterward shows
// "Changed since review" -- and editing it back to how it was clears that.
const POINT_FIELDS = [
  "balloon_number",
  "max_spec",
  "min_spec",
  "mean_value",
  "decimal_places",
  "is_check_column",
  "is_reference",
];

const listActivePoints = db.prepare(
  `SELECT drawing_id, ${POINT_FIELDS.join(", ")}
   FROM balloon_points
   WHERE retired_at IS NULL AND drawing_id IN (SELECT value FROM json_each(?))
   ORDER BY drawing_id, sort_order, id`
);

// drawingIds -> Map(drawingId -> fingerprint). One query for any number of
// templates, so the review list can fingerprint every template at once.
function templateFingerprints(drawingIds) {
  const byDrawing = new Map(drawingIds.map((id) => [id, []]));
  for (const p of listActivePoints.all(JSON.stringify(drawingIds))) {
    byDrawing.get(p.drawing_id)?.push(POINT_FIELDS.map((f) => p[f] ?? null));
  }
  const result = new Map();
  for (const [id, points] of byDrawing) {
    result.set(id, crypto.createHash("sha1").update(JSON.stringify(points)).digest("hex"));
  }
  return result;
}

function templateFingerprint(drawingId) {
  return templateFingerprints([drawingId]).get(drawingId);
}

module.exports = { templateFingerprints, templateFingerprint };
