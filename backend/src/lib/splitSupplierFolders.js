// One-time data fix: separates customers from same-named supplier folders.
//
// Until 2026-12 a supplier folder named after a customer (Siemens, Kawasaki,
// PMI...) WAS that customer's clients row with incoming_category set, so
// Final/Set-up/In-Process and Incoming Inspection showed one shared parts
// list -- deleting a part from one deleted it from the other. A clients row
// is now either a customer (incoming_category NULL) or an Incoming folder
// (set), never both. This gives each mixed row its own supplier row and
// files every part on the side it belongs to. Run once by db.js.

// Category buckets, not companies -- never customers, whatever is in them.
const BUCKET_NAMES = new Set(["Subcomponent Part Numbers", "Customer supply"]);

// Every Subcomponent/Subcontractor folder and part on the F: drive was
// imported in one batch, 20:30-20:31 UTC on 2026-08-24 (checked against the
// folders themselves). Customers and their parts came from other imports.
const SUPPLIER_IMPORT_START = "2026-08-24 20:30:00";
const SUPPLIER_IMPORT_END = "2026-08-24 20:32:00";
const fromSupplierImport = (row) =>
  row.created_at >= SUPPLIER_IMPORT_START && row.created_at < SUPPLIER_IMPORT_END;

// Copies a row under a new id, with some columns replaced. Reads the
// table's columns from the row itself, so later columns are carried too.
function copyRow(db, table, row, changes) {
  const copy = { ...row, ...changes };
  delete copy.id;
  const columns = Object.keys(copy);
  return db
    .prepare(`INSERT INTO ${table} (${columns.join(", ")}) VALUES (${columns.map((c) => `@${c}`).join(", ")})`)
    .run(copy).lastInsertRowid;
}

// "supplier" | "customer" | "both" | "unknown"
function classifyPart(db, part) {
  const customerWork = db
    .prepare(
      `SELECT EXISTS (SELECT 1 FROM operations WHERE part_id = @id)
           OR EXISTS (SELECT 1 FROM inspections WHERE part_id = @id AND type <> 'incoming') AS found`
    )
    .get({ id: part.id }).found;
  const supplierWork =
    fromSupplierImport(part) ||
    !!db.prepare("SELECT 1 FROM inspections WHERE part_id = ? AND type = 'incoming' LIMIT 1").get(part.id);
  if (customerWork && supplierWork) return "both";
  if (customerWork) return "customer";
  if (supplierWork) return "supplier";
  return part.created_at < SUPPLIER_IMPORT_START ? "customer" : "unknown";
}

// The supplier's own copy of a part used on both sides: same part number,
// its own Incoming template (every revision), and the part's Incoming Data
// Sheets moved onto it. The customer keeps the original part, its template,
// its operations and every other Data Sheet. Drawing files on disk are
// shared by path, which is safe: the app never deletes an uploaded file.
function splitPart(db, part, supplierId) {
  const newPartId = copyRow(db, "parts", part, { client_id: supplierId });
  const updateMeasurements = db.prepare(
    `UPDATE measurements SET balloon_point_id = @newId
     WHERE balloon_point_id = @oldId
       AND inspection_id IN (SELECT id FROM inspections WHERE part_id = @partId AND type = 'incoming')`
  );
  const updateSummaries = db.prepare(
    `UPDATE inspection_point_summaries SET balloon_point_id = @newId
     WHERE balloon_point_id = @oldId
       AND inspection_id IN (SELECT id FROM inspections WHERE part_id = @partId AND type = 'incoming')`
  );

  const drawings = db
    .prepare("SELECT * FROM balloon_drawings WHERE part_id = ? AND operation_id IS NULL ORDER BY id")
    .all(part.id);
  for (const drawing of drawings) {
    const newDrawingId = copyRow(db, "balloon_drawings", drawing, { part_id: newPartId });
    for (const f of db.prepare("SELECT * FROM balloon_drawing_files WHERE drawing_id = ? ORDER BY id").all(drawing.id)) {
      copyRow(db, "balloon_drawing_files", f, { drawing_id: newDrawingId });
    }
    for (const p of db.prepare("SELECT * FROM balloon_points WHERE drawing_id = ? ORDER BY id").all(drawing.id)) {
      const newId = copyRow(db, "balloon_points", p, { drawing_id: newDrawingId });
      updateMeasurements.run({ newId, oldId: p.id, partId: part.id });
      updateSummaries.run({ newId, oldId: p.id, partId: part.id });
    }
    const review = db.prepare("SELECT * FROM template_reviews WHERE drawing_id = ?").get(drawing.id);
    if (review) copyRow(db, "template_reviews", review, { drawing_id: newDrawingId });
    db.prepare("UPDATE inspections SET drawing_id = ? WHERE drawing_id = ? AND part_id = ? AND type = 'incoming'").run(
      newDrawingId,
      drawing.id,
      part.id
    );
  }
  db.prepare("UPDATE inspections SET part_id = ? WHERE part_id = ? AND type = 'incoming'").run(newPartId, part.id);
}

// Returns one entry per folder it split: how many parts stayed with the
// customer, moved to the supplier, or were copied to both (and which).
function splitSupplierFolders(db) {
  const folders = db
    .prepare("SELECT * FROM clients WHERE incoming_category IN ('subcomponent', 'subcontractor') ORDER BY id")
    .all()
    .filter((c) => !BUCKET_NAMES.has(c.name));
  const movePart = db.prepare("UPDATE parts SET client_id = ? WHERE id = ?");
  const report = [];

  for (const client of folders) {
    const parts = db
      .prepare("SELECT * FROM parts WHERE client_id = ? ORDER BY id")
      .all(client.id)
      .map((part) => ({ part, side: classifyPart(db, part) }));

    // A customer existed before the supplier import, or has real customer
    // work. Anything else is only a supplier and already separate.
    const isCustomer =
      client.created_at < SUPPLIER_IMPORT_START || parts.some((p) => p.side === "customer" || p.side === "both");
    if (!isCustomer) continue;

    // The customer keeps the original row (and id), so its Data Sheets,
    // links and user assignments don't change. Operators/Supervisors who
    // could open the shared folder can still open both.
    const { now } = db.prepare("SELECT datetime('now') AS now").get();
    const supplierId = copyRow(db, "clients", client, { created_at: now });
    db.prepare("UPDATE clients SET incoming_category = NULL WHERE id = ?").run(client.id);
    db.prepare("INSERT INTO user_clients (user_id, client_id) SELECT user_id, ? FROM user_clients WHERE client_id = ?").run(
      supplierId,
      client.id
    );

    const entry = { name: client.name, customer_id: client.id, supplier_id: Number(supplierId), kept: 0, moved: 0, both: [] };
    for (const { part, side } of parts) {
      if (side === "customer") {
        entry.kept += 1;
      } else if (side === "supplier") {
        movePart.run(supplierId, part.id);
        entry.moved += 1;
      } else {
        // Used on both sides, or added later and never inspected so there's
        // no telling which: each side gets its own. The extra one can now be
        // deleted without touching the other.
        splitPart(db, part, supplierId);
        entry.both.push(part.part_number);
      }
    }
    report.push(entry);
  }
  return report;
}

module.exports = { splitSupplierFolders };
