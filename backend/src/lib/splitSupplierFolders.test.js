const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const Database = require("better-sqlite3");
const { splitSupplierFolders } = require("./splitSupplierFolders");

const CUSTOMER_IMPORT = "2026-08-11 20:52:00";
const SUPPLIER_IMPORT = "2026-08-24 20:30:52";
const LATER = "2026-10-01 12:00:00";

// Isolated in-memory DB per test run -- never touches backend/data.db.
// Siemens is the mixed folder: customer and Subcomponent supplier in one row.
function makeTestDb() {
  const db = new Database(":memory:");
  db.pragma("foreign_keys = ON");
  db.exec(fs.readFileSync(path.join(__dirname, "..", "schema.sql"), "utf8"));
  db.prepare("INSERT INTO users (id, username, password_hash, full_name) VALUES (1, 'sup', 'x', 'Sup')").run();
  const client = db.prepare("INSERT INTO clients (id, name, incoming_category, created_at) VALUES (?, ?, ?, ?)");
  client.run(1, "Siemens", "subcomponent", CUSTOMER_IMPORT);
  client.run(2, "TRB", "subcontractor", SUPPLIER_IMPORT);
  client.run(3, "Pace", null, CUSTOMER_IMPORT);
  client.run(4, "Customer supply", "subcomponent", CUSTOMER_IMPORT);
  db.prepare("INSERT INTO user_clients (user_id, client_id) VALUES (1, 1)").run();
  return db;
}

const addPart = (db, clientId, number, createdAt) =>
  db.prepare("INSERT INTO parts (client_id, part_number, created_at) VALUES (?, ?, ?)").run(clientId, number, createdAt)
    .lastInsertRowid;
const partsOf = (db, clientId) =>
  db.prepare("SELECT part_number FROM parts WHERE client_id = ? ORDER BY part_number").all(clientId).map((p) => p.part_number);
const supplierRow = (db, name) =>
  db.prepare("SELECT * FROM clients WHERE name = ? AND incoming_category IS NOT NULL").get(name);

test("each part goes to the side it belongs to, and the customer keeps its row", () => {
  const db = makeTestDb();
  addPart(db, 1, "A818", CUSTOMER_IMPORT);
  const moved = addPart(db, 1, "GJ2801-M04", SUPPLIER_IMPORT);
  addPart(db, 2, "99001", SUPPLIER_IMPORT);

  splitSupplierFolders(db);

  const supplier = supplierRow(db, "Siemens");
  assert.notEqual(supplier.id, 1);
  assert.equal(supplier.incoming_category, "subcomponent");
  assert.equal(db.prepare("SELECT incoming_category FROM clients WHERE id = 1").get().incoming_category, null);
  assert.deepEqual(partsOf(db, 1), ["A818"]);
  assert.deepEqual(partsOf(db, supplier.id), ["GJ2801-M04"]);
  assert.equal(db.prepare("SELECT client_id FROM parts WHERE id = ?").get(moved).client_id, supplier.id);
  // Assigned users keep access to both.
  assert.ok(db.prepare("SELECT 1 FROM user_clients WHERE user_id = 1 AND client_id = ?").get(supplier.id));
  assert.ok(db.prepare("SELECT 1 FROM user_clients WHERE user_id = 1 AND client_id = 1").get());
});

test("suppliers, customers and buckets that were never mixed are left alone", () => {
  const db = makeTestDb();
  addPart(db, 2, "99001", SUPPLIER_IMPORT);
  splitSupplierFolders(db);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM clients WHERE name IN ('TRB', 'Pace', 'Customer supply')").get().n, 3);
  assert.equal(supplierRow(db, "TRB").id, 2);
});

test("a part used on both sides is split, and deleting the customer's leaves the supplier's", () => {
  const db = makeTestDb();
  const part = addPart(db, 1, "PN-1", CUSTOMER_IMPORT);
  const drawing = db
    .prepare("INSERT INTO balloon_drawings (part_id, image_path, revision_label) VALUES (?, '/uploads/a.pdf', 'B')")
    .run(part).lastInsertRowid;
  const point = db
    .prepare("INSERT INTO balloon_points (drawing_id, balloon_number, max_spec) VALUES (?, '1', 2.5)")
    .run(drawing).lastInsertRowid;
  const sheet = (type) => {
    const id = db.prepare("INSERT INTO inspections (part_id, drawing_id, type) VALUES (?, ?, ?)").run(part, drawing, type)
      .lastInsertRowid;
    db.prepare("INSERT INTO measurements (inspection_id, balloon_point_id, measured_value) VALUES (?, ?, 1.5)").run(id, point);
    return id;
  };
  const final = sheet("final");
  const incoming = sheet("incoming");

  const report = splitSupplierFolders(db);
  assert.deepEqual(report[0].both, ["PN-1"]);

  const supplierPart = db.prepare("SELECT * FROM parts WHERE client_id = ?").get(supplierRow(db, "Siemens").id);
  assert.equal(supplierPart.part_number, "PN-1");
  assert.equal(db.prepare("SELECT part_id FROM inspections WHERE id = ?").get(final).part_id, part);

  // Delete the customer's part the way the app does (its Data Sheet first).
  db.prepare("DELETE FROM inspections WHERE id = ?").run(final);
  db.prepare("DELETE FROM parts WHERE id = ?").run(part);

  const row = db
    .prepare(
      `SELECT i.part_id, d.part_id AS drawing_part_id, d.revision_label, bp.max_spec, m.measured_value
       FROM inspections i JOIN balloon_drawings d ON d.id = i.drawing_id
       JOIN measurements m ON m.inspection_id = i.id JOIN balloon_points bp ON bp.id = m.balloon_point_id AND bp.drawing_id = d.id
       WHERE i.id = ?`
    )
    .get(incoming);
  assert.deepEqual(row, {
    part_id: supplierPart.id,
    drawing_part_id: supplierPart.id,
    revision_label: "B",
    max_spec: 2.5,
    measured_value: 1.5,
  });
  assert.deepEqual(db.pragma("foreign_key_check"), []);
});

test("a later part with no inspections to go by is kept on both sides", () => {
  const db = makeTestDb();
  addPart(db, 1, "NEW-1", LATER);
  splitSupplierFolders(db);
  assert.deepEqual(partsOf(db, 1), ["NEW-1"]);
  assert.deepEqual(partsOf(db, supplierRow(db, "Siemens").id), ["NEW-1"]);
});

test("running it again changes nothing", () => {
  const db = makeTestDb();
  addPart(db, 1, "A818", CUSTOMER_IMPORT);
  addPart(db, 1, "GJ2801-M04", SUPPLIER_IMPORT);
  splitSupplierFolders(db);
  assert.deepEqual(splitSupplierFolders(db), []);
});
