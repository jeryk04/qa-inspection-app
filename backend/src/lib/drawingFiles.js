const db = require("../db");

// Every drawing file on one template revision, in display order: image_path
// first (id "primary"), then the extra files from balloon_drawing_files
// (sheet 2, a detail drawing...).
function getDrawingFiles(drawing) {
  const extras = db
    .prepare("SELECT id, file_path, original_name FROM balloon_drawing_files WHERE drawing_id = ? ORDER BY sort_order, id")
    .all(drawing.id);
  return [
    ...(drawing.image_path ? [{ id: "primary", file_path: drawing.image_path, original_name: null }] : []),
    ...extras,
  ];
}

// The part drawing is normally uploaded once, on the Final template, but
// Set-up, In-Process and Samples each have their own template with a
// separate (almost always empty) drawing slot. An operation template with
// no file of its own borrows the part's Final drawing instead -- these pick
// which Final revision.

// The newest Final revision that has a drawing file: what the template
// editor shows, and what a brand-new Data Sheet will get.
const latestFinalWithFile = db.prepare(
  `SELECT * FROM balloon_drawings
   WHERE part_id = ? AND operation_id IS NULL AND image_path IS NOT NULL AND image_path <> ''
   ORDER BY version DESC LIMIT 1`
);

// For one Data Sheet dated `asOf`: the newest Final revision with a file
// that existed by that day, so an old (signed) sheet keeps the drawing and
// Rev it was done against after a newer Final revision is uploaded -- the
// same way a Final sheet stays on its own revision. A drawing attached to a
// revision later still counts (the revision existed). If every revision
// with a file is newer than the sheet, the oldest of them.
const finalWithFileAsOf = db.prepare(
  `SELECT * FROM balloon_drawings
   WHERE part_id = @partId AND operation_id IS NULL AND image_path IS NOT NULL AND image_path <> ''
   ORDER BY date(created_at, 'localtime') <= date(@asOf) DESC,
            CASE WHEN date(created_at, 'localtime') <= date(@asOf) THEN -version ELSE version END
   LIMIT 1`
);

function latestFinalDrawingWithFile(partId) {
  return latestFinalWithFile.get(partId) ?? null;
}

function finalDrawingWithFileAsOf(partId, asOf) {
  return finalWithFileAsOf.get({ partId, asOf: asOf || new Date().toISOString() }) ?? null;
}

module.exports = { getDrawingFiles, latestFinalDrawingWithFile, finalDrawingWithFileAsOf };
