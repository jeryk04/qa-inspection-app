const db = require("../db");

// A "blank" Data Sheet: opened (still in_progress, never signed) but nothing
// recorded on it -- no measurements, 100% tallies, sample-log rows, photos
// or certs. Header fields alone don't count. `i` must be the inspections
// alias in scope.
const IS_BLANK_SQL = `(
  i.status = 'in_progress'
  AND NOT EXISTS (SELECT 1 FROM signatures x WHERE x.inspection_id = i.id)
  AND NOT EXISTS (SELECT 1 FROM measurements x WHERE x.inspection_id = i.id)
  AND NOT EXISTS (SELECT 1 FROM inspection_point_summaries x WHERE x.inspection_id = i.id)
  AND NOT EXISTS (SELECT 1 FROM inspection_sample_rows x WHERE x.inspection_id = i.id)
  AND NOT EXISTS (SELECT 1 FROM inspection_photos x WHERE x.inspection_id = i.id)
  AND NOT EXISTS (SELECT 1 FROM inspection_certs x WHERE x.inspection_id = i.id)
)`;

// How many Data Sheets with something recorded a part, or a whole
// customer/supplier folder, has. Deleting either one must be refused while
// this isn't 0: the foreign keys cascade all the way down (part -> sheets ->
// measurements, signatures), so the database itself does NOT stop it.
const countForPart = db.prepare(
  `SELECT COUNT(*) AS n FROM inspections i WHERE i.part_id = ? AND NOT ${IS_BLANK_SQL}`
);
const countForClient = db.prepare(
  `SELECT COUNT(*) AS n FROM inspections i JOIN parts p ON p.id = i.part_id WHERE p.client_id = ? AND NOT ${IS_BLANK_SQL}`
);
const recordedSheetsForPart = (partId) => countForPart.get(partId).n;
const recordedSheetsForClient = (clientId) => countForClient.get(clientId).n;

module.exports = { IS_BLANK_SQL, recordedSheetsForPart, recordedSheetsForClient };
