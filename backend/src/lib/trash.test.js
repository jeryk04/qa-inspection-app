const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const Database = require("better-sqlite3");
const { archivePart, archiveInspection, restoreEntity } = require("./trash");

const TABLES = [
  "parts",
  "operations",
  "balloon_drawings",
  "balloon_drawing_files",
  "balloon_points",
  "template_reviews",
  "inspections",
  "measurements",
  "inspection_photos",
  "inspection_certs",
  "signatures",
  "inspection_required_operations",
];
const dump = (db) => Object.fromEntries(TABLES.map((t) => [t, db.prepare(`SELECT * FROM ${t} ORDER BY 1`).all()]));

// Isolated in-memory DB per test run -- never touches backend/data.db. One
// part with an operation, a drawing, and a Final that was rejected, reopened
// and then approved.
function makeTestDb() {
  const db = new Database(":memory:");
  db.pragma("foreign_keys = ON");
  db.exec(fs.readFileSync(path.join(__dirname, "..", "schema.sql"), "utf8"));
  db.exec(`
    INSERT INTO users (id, username, password_hash, full_name) VALUES (1, 'qc', 'x', 'QC');
    INSERT INTO clients (id, name, incoming_category) VALUES (1, 'Kawasaki', 'subcomponent');
    INSERT INTO parts (id, client_id, part_number, description) VALUES (1, 1, 'PN-1', 'Bracket');
    INSERT INTO operations (id, part_id, name, scope) VALUES (1, 1, 'Bending', 'in_process_operator');
    INSERT INTO balloon_drawings (id, part_id, image_path, revision_label) VALUES (1, 1, '/uploads/a.pdf', 'B');
    INSERT INTO balloon_drawings (id, part_id, operation_id) VALUES (2, 1, 1);
    INSERT INTO balloon_drawing_files (drawing_id, file_path) VALUES (1, '/uploads/sheet2.pdf');
    INSERT INTO balloon_points (id, drawing_id, balloon_number, max_spec) VALUES (1, 1, '1', 2.5);
    INSERT INTO template_reviews (drawing_id, status, reviewed_by) VALUES (1, 'approved', 1);
    INSERT INTO inspections (id, part_id, drawing_id, type, revision, cert_required) VALUES (1, 1, 1, 'final', 'C', 1);
    INSERT INTO inspection_required_operations (inspection_id, operation_id) VALUES (1, 1);
    INSERT INTO measurements (inspection_id, balloon_point_id, measured_value, within_tolerance) VALUES (1, 1, 2.1, 1);
    INSERT INTO inspection_photos (inspection_id, image_path) VALUES (1, '/uploads/p.jpg');
    INSERT INTO inspection_certs (inspection_id, file_path, original_name) VALUES (1, '/uploads/c.pdf', 'cert.pdf');
    INSERT INTO signatures (inspection_id, user_id, action) VALUES (1, 1, 'rejected');
    UPDATE inspections SET status = 'rejected' WHERE id = 1;
    UPDATE inspections SET status = 'in_progress' WHERE id = 1;
    INSERT INTO signatures (inspection_id, user_id, action) VALUES (1, 1, 'approved');
    UPDATE inspections SET status = 'approved' WHERE id = 1;
  `);
  return db;
}

const deletePart = (db) => {
  archivePart(db, db.prepare("SELECT * FROM parts WHERE id = 1").get(), 1);
  db.prepare("DELETE FROM parts WHERE id = 1").run();
  return db.prepare("SELECT * FROM deleted_items ORDER BY id DESC LIMIT 1").get();
};

test("a deleted part comes back with its templates and every Data Sheet exactly as it was", () => {
  const db = makeTestDb();
  const before = dump(db);
  const item = deletePart(db);
  assert.equal(item.label, "PN-1 — Kawasaki (Subcomponent) · 1 operation, 1 Data Sheet");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM measurements").get().n, 0);

  restoreEntity(db, item, 1);
  assert.deepEqual(dump(db), before);
  assert.ok(db.prepare("SELECT restored_at FROM deleted_items WHERE id = ?").get(item.id).restored_at);
});

test("a part can't be restored over a new one with the same number", () => {
  const db = makeTestDb();
  const item = deletePart(db);
  db.prepare("INSERT INTO parts (client_id, part_number) VALUES (1, 'PN-1')").run();
  assert.throws(() => db.transaction(() => restoreEntity(db, item, 1))(), { status: 409, message: /already has a part/ });
});

test("a part whose folder was deleted brings the folder back", () => {
  const db = makeTestDb();
  const item = deletePart(db);
  db.prepare("DELETE FROM clients WHERE id = 1").run();
  restoreEntity(db, item, 1);
  assert.equal(db.prepare("SELECT incoming_category FROM clients WHERE id = 1").get().incoming_category, "subcomponent");
});

test("a Data Sheet rejected, reopened and then approved can be restored", () => {
  const db = makeTestDb();
  const before = dump(db);
  archiveInspection(db, 1, "Final", 1);
  db.prepare("DELETE FROM inspections WHERE id = 1").run();
  restoreEntity(db, db.prepare("SELECT * FROM deleted_items").get(), 1);
  assert.deepEqual(dump(db), before);
});

test("a Data Sheet deleted before its part needs the part restored first", () => {
  const db = makeTestDb();
  archiveInspection(db, 1, "Final", 1);
  db.prepare("DELETE FROM inspections WHERE id = 1").run();
  const sheet = db.prepare("SELECT * FROM deleted_items").get();
  const part = deletePart(db);
  assert.throws(() => restoreEntity(db, sheet, 1), { status: 409, message: /restore the part first/ });
  restoreEntity(db, part, 1);
  restoreEntity(db, sheet, 1);
  assert.equal(db.prepare("SELECT status FROM inspections WHERE id = 1").get().status, "approved");
});
