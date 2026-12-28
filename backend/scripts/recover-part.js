// Brings back ONE deleted part -- its templates, operations, Data Sheets,
// readings, signatures and attached files -- from a backup, into the live
// database. Everything else in the live database stays as it is (unlike
// restore.js, which replaces all of it with the backup).
//
// Usage, from backend/:
//   node scripts/recover-part.js <part number>                        look for it in every backup (changes nothing)
//   node scripts/recover-part.js <part number> --from <backup>        show what would come back (changes nothing)
//   node scripts/recover-part.js <part number> --from <backup> --apply
// Options:
//   --part-id <id>     pick one, when several folders have that part number
//   --client-id <id>   put it in this customer/supplier folder instead
//   --backups <dir>    look here instead of backend/backups
//
// <backup> is a folder name from backups/, or a path to a .db/.bak file. Run
// it as the user that owns the app, so file ownership doesn't change. Safe
// while the app is running. Self-contained, so it can be copied to a server
// on its own.
const fs = require("fs");
const os = require("os");
const path = require("path");
const Database = require("better-sqlite3");

const BACKEND = path.join(__dirname, "..");
const DB_PATH = process.env.DATA_DB_PATH || path.join(BACKEND, "data.db");
const UPLOADS_DIR = process.env.UPLOADS_DIR || path.join(BACKEND, "uploads");

const args = process.argv.slice(2);
const takeOption = (name) => {
  const i = args.indexOf(name);
  return i === -1 ? null : args.splice(i, 2)[1];
};
const from = takeOption("--from");
const partIdArg = takeOption("--part-id");
const clientIdArg = takeOption("--client-id");
const BACKUP_DIR = takeOption("--backups") || process.env.BACKUP_DIR || path.join(BACKEND, "backups");
const apply = args.includes("--apply");
const partNumber = args.find((a) => !a.startsWith("--"));

function fail(message) {
  console.error(message);
  process.exit(1);
}

// Opens a temporary copy, so the backup itself is never touched (even just
// opening a WAL database can write next to it).
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "qa-recover-"));
let copies = 0;
const opened = [];
process.on("exit", () => {
  opened.forEach((db) => db.close());
  fs.rmSync(tempDir, { recursive: true, force: true });
});
function openCopy(file) {
  const copy = path.join(tempDir, `${copies++}.db`);
  fs.copyFileSync(file, copy);
  if (fs.existsSync(`${file}-wal`)) fs.copyFileSync(`${file}-wal`, `${copy}-wal`);
  const db = new Database(copy);
  opened.push(db);
  return db;
}

function listBackups() {
  const found = [];
  if (fs.existsSync(BACKUP_DIR)) {
    for (const name of fs.readdirSync(BACKUP_DIR)) {
      const file = path.join(BACKUP_DIR, name, "data.db");
      if (fs.existsSync(file)) found.push({ name, file });
    }
  }
  for (const name of fs.readdirSync(BACKEND)) {
    if (/^data\..*(\.bak|backup.*\.db)$/.test(name)) found.push({ name: path.join(BACKEND, name), file: path.join(BACKEND, name) });
  }
  return found.sort((a, b) => fs.statSync(b.file).mtimeMs - fs.statSync(a.file).mtimeMs);
}

const findParts = (db) =>
  db
    .prepare(
      `SELECT p.*, c.name AS client_name,
              (SELECT COUNT(*) FROM inspections i WHERE i.part_id = p.id) AS sheets,
              (SELECT COUNT(*) FROM measurements m JOIN inspections i ON i.id = m.inspection_id WHERE i.part_id = p.id) AS readings
       FROM parts p JOIN clients c ON c.id = p.client_id
       WHERE lower(trim(p.part_number)) = lower(trim(?))`
    )
    .all(partNumber);

const hasTable = (db, table) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table);

function rowsWhere(db, table, column, ids) {
  if (!ids.length || !hasTable(db, table)) return [];
  return db.prepare(`SELECT * FROM ${table} WHERE ${column} IN (SELECT value FROM json_each(?))`).all(JSON.stringify(ids));
}

// Keeps the original id, and only the columns the live table has (an older
// backup can lack the newer ones; those get their defaults).
function insertRow(db, table, row) {
  const columns = db
    .prepare(`PRAGMA table_info(${table})`)
    .all()
    .map((c) => c.name)
    .filter((c) => c in row);
  db.prepare(`INSERT INTO ${table} (${columns.join(", ")}) VALUES (${columns.map((c) => `@${c}`).join(", ")})`).run(
    Object.fromEntries(columns.map((c) => [c, row[c]]))
  );
}

const SHEET_TABLES = [
  "measurements",
  "inspection_point_summaries",
  "inspection_sample_rows",
  "inspection_photos",
  "inspection_certs",
  "signatures",
  "inspection_required_operations",
];

function search(live) {
  console.log(`Looking for "${partNumber}" in the backups (newest first)...\n`);
  const liveParts = findParts(live);
  for (const p of liveParts) console.log(`  in the live app now: part id ${p.id}, ${p.client_name}, ${p.sheets} Data Sheet(s)`);
  const liveIds = new Set(liveParts.map((p) => p.id));
  let found = 0;
  const backups = listBackups();
  for (const b of backups) {
    let parts;
    try {
      parts = findParts(openCopy(b.file)).filter((p) => !liveIds.has(p.id));
    } catch (err) {
      console.log(`  ${b.name}: couldn't be read (${err.message})`);
      continue;
    }
    for (const p of parts) {
      found += 1;
      console.log(`  ${b.name}: part id ${p.id}, ${p.client_name}, ${p.sheets} Data Sheet(s), ${p.readings} reading(s)`);
    }
  }
  if (found) console.log(`\nNext: node scripts/recover-part.js "${partNumber}" --from <backup>`);
  else console.log(`\nNo deleted part with that number in the ${backups.length} backup(s) checked.`);
}

// Where it goes: its old folder, unless the live app has since separated
// customers from same-named suppliers (src/lib/splitSupplierFolders.js) and
// this part was only ever used for Incoming -- then the supplier's folder.
function destinationClient(live, part, operations, inspections) {
  if (clientIdArg) return Number(clientIdArg);
  const incomingOnly =
    operations.length === 0 && inspections.length > 0 && inspections.every((i) => i.type === "incoming");
  if (incomingOnly && hasTable(live, "data_migrations")) {
    const row = live.prepare("SELECT details FROM data_migrations WHERE name = 'split-supplier-folders'").get();
    const split = JSON.parse(row?.details || "[]").find((e) => e.customer_id === part.client_id);
    if (split) return split.supplier_id;
  }
  return part.client_id;
}

async function recover(live) {
  const named = path.join(BACKUP_DIR, from, "data.db");
  const file = fs.existsSync(named) ? named : from;
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) fail(`Backup not found: ${from}`);
  const backup = openCopy(file);

  let candidates = findParts(backup).filter((p) => !live.prepare("SELECT 1 FROM parts WHERE id = ?").get(p.id));
  if (partIdArg) candidates = candidates.filter((p) => p.id === Number(partIdArg));
  if (candidates.length === 0) fail(`That backup has no deleted part "${partNumber}" (or it's still in the live app).`);
  if (candidates.length > 1) {
    fail(
      `More than one match -- add --part-id:\n` +
        candidates.map((p) => `  ${p.id}: ${p.client_name}, ${p.sheets} Data Sheet(s)`).join("\n")
    );
  }
  const part = candidates[0];

  const operations = rowsWhere(backup, "operations", "part_id", [part.id]);
  const drawings = rowsWhere(backup, "balloon_drawings", "part_id", [part.id]);
  const drawingIds = drawings.map((d) => d.id);
  const points = rowsWhere(backup, "balloon_points", "drawing_id", drawingIds);
  const drawingFiles = rowsWhere(backup, "balloon_drawing_files", "drawing_id", drawingIds);
  const reviews = rowsWhere(backup, "template_reviews", "drawing_id", drawingIds);
  const inspections = rowsWhere(backup, "inspections", "part_id", [part.id]);
  const inspectionIds = inspections.map((i) => i.id);
  const children = Object.fromEntries(SHEET_TABLES.map((t) => [t, rowsWhere(backup, t, "inspection_id", inspectionIds)]));

  const clientId = destinationClient(live, part, operations, inspections);
  const client = live.prepare("SELECT * FROM clients WHERE id = ?").get(clientId);
  if (!client) fail(`Its folder (${part.client_name}, id ${clientId}) isn't in the live app. Add --client-id <id>.`);
  const clash = live.prepare("SELECT id FROM parts WHERE client_id = ? AND part_number = ?").get(clientId, part.part_number);
  if (clash) {
    fail(
      `${client.name} already has a part "${part.part_number}" (added again after the delete?). Rename that one in the app, then run this again.`
    );
  }

  const folder = client.incoming_category ? `${client.name} (${client.incoming_category})` : client.name;
  console.log(`Part "${part.part_number}" (id ${part.id}) -> ${folder}`);
  console.log(`  ${drawings.length} template revision(s), ${points.length} Find# column(s), ${operations.length} operation(s)`);
  for (const i of inspections) {
    const readings = children.measurements.filter((m) => m.inspection_id === i.id).length;
    const certs = children.inspection_certs.filter((c) => c.inspection_id === i.id).length;
    console.log(
      `  Data Sheet ${i.id}: ${i.type}, ${String(i.date).slice(0, 10)}, ${i.status}, ${readings} reading(s)` +
        (i.po_number ? `, PO ${i.po_number}` : "") +
        (i.job_number ? `, WO ${i.job_number}` : "") +
        (certs ? `, ${certs} cert(s)` : "")
    );
  }

  // The live audit log outlives the delete, so it shows what this backup is
  // too old to have.
  const lastAudit = backup.prepare("SELECT COALESCE(MAX(id), 0) AS id FROM audit_log").get().id;
  const later = live
    .prepare("SELECT * FROM audit_log WHERE entity_type = 'inspection' AND id > ? ORDER BY id")
    .all(lastAudit)
    .filter((a) => {
      if (inspectionIds.includes(a.entity_id)) return true;
      if (a.action !== "created") return false;
      try {
        return JSON.parse(a.details || "{}").part_id === part.id;
      } catch {
        return false;
      }
    });
  if (later.length) {
    console.log(`\n  WARNING: this backup is older than some of the work on this part. These won't come back from it:`);
    for (const a of later) console.log(`    ${a.created_at} UTC, Data Sheet ${a.entity_id}: ${a.action}`);
    console.log(`  Use a newer backup if there is one.`);
  }

  // Uploaded files normally outlive the delete too; fill in any that don't.
  const files = [
    ...drawings.map((d) => d.image_path),
    ...drawingFiles.map((f) => f.file_path),
    ...children.inspection_photos.map((p) => p.image_path),
    ...children.inspection_certs.map((c) => c.file_path),
  ]
    .filter(Boolean)
    .map((p) => path.basename(p));
  const missing = [...new Set(files)].filter((f) => !fs.existsSync(path.join(UPLOADS_DIR, f)));
  const backupUploads = path.join(path.dirname(file), "uploads");
  const copyable = missing.filter((f) => fs.existsSync(path.join(backupUploads, f)));
  const lost = missing.filter((f) => !copyable.includes(f));
  if (lost.length) console.log(`\n  WARNING: attached file(s) not found anywhere: ${lost.join(", ")}`);

  if (!apply) {
    console.log(`\nNothing changed yet. Add --apply to bring it back.`);
    return;
  }

  // A plain safety copy, not backup.js: that one deletes the oldest backup,
  // which could be the one that's needed here.
  const safety = `${DB_PATH}.pre-recover-${new Date().toISOString().replace(/:/g, "-").replace(/\..+/, "")}.bak`;
  await live.backup(safety);

  const userExists = live.prepare("SELECT 1 FROM users WHERE id = ?");
  const keepUser = (id) => (id != null && userExists.get(id) ? id : null);
  live
    .transaction(() => {
      insertRow(live, "parts", { ...part, client_id: clientId });
      operations.forEach((o) => insertRow(live, "operations", o));
      drawings.forEach((d) => insertRow(live, "balloon_drawings", d));
      points.forEach((p) => insertRow(live, "balloon_points", p));
      drawingFiles.forEach((f) => insertRow(live, "balloon_drawing_files", f));
      reviews.forEach((r) => insertRow(live, "template_reviews", { ...r, reviewed_by: keepUser(r.reviewed_by) }));
      // In as in_progress, then signatures, then the real status: the order
      // schema.sql's signature triggers require.
      inspections.forEach((i) =>
        insertRow(live, "inspections", {
          ...i,
          status: "in_progress",
          created_by: keepUser(i.created_by),
          updated_by: keepUser(i.updated_by),
        })
      );
      for (const table of SHEET_TABLES) {
        for (const row of children[table]) {
          insertRow(live, table, "uploaded_by" in row ? { ...row, uploaded_by: keepUser(row.uploaded_by) } : row);
        }
      }
      for (const i of inspections) {
        live.prepare("UPDATE inspections SET status = ? WHERE id = ?").run(i.status, i.id);
        live
          .prepare("INSERT INTO audit_log (entity_type, entity_id, action, user_id, details) VALUES ('inspection', ?, 'restored', NULL, NULL)")
          .run(i.id);
      }
    })
    .immediate();
  copyable.forEach((f) => fs.copyFileSync(path.join(backupUploads, f), path.join(UPLOADS_DIR, f)));

  console.log(`\nDone: "${part.part_number}" is back in ${folder}, with ${inspections.length} Data Sheet(s).`);
  console.log(`The database as it was before this is saved at ${safety}`);
}

async function main() {
  if (!partNumber) fail("Usage: node scripts/recover-part.js <part number> [--from <backup>] [--apply]");
  if (!fs.existsSync(DB_PATH)) fail(`No database found at ${DB_PATH}`);
  const live = new Database(DB_PATH, { fileMustExist: true, readonly: !apply });
  live.pragma("busy_timeout = 10000");
  live.pragma("foreign_keys = ON");
  opened.push(live);
  if (from) await recover(live);
  else search(live);
}

main().catch((err) => fail(`Failed, nothing was changed: ${err.message}`));
