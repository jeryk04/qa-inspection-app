const express = require("express");
const db = require("../db");
const attachRole = require("../middleware/attachRole");
const requireRole = require("../middleware/requireRole");
const { isAssignedToClient, isCustomerRestricted } = require("../lib/operatorAccess");
const { INCOMING_CATEGORIES } = require("../lib/incomingCategories");
const { recordedSheetsForClient } = require("../lib/recordedWork");

const router = express.Router();

// GET /api/clients -- Operators/Supervisors (see isCustomerRestricted) only see customers an admin has assigned
// them to (Admin > Users' "Assigned customers", see user_clients in
// schema.sql); every other role sees every customer, unfiltered.
router.get("/", attachRole, (req, res) => {
  const clients =
    isCustomerRestricted(req.user)
      ? db
          .prepare(
            `SELECT c.* FROM clients c
             JOIN user_clients uc ON uc.client_id = c.id
             WHERE uc.user_id = ?
             ORDER BY c.name`
          )
          .all(req.user.id)
      : db.prepare("SELECT * FROM clients ORDER BY name").all();
  res.json(clients);
});

// GET /api/clients/:id
router.get("/:id", attachRole, (req, res) => {
  const client = db.prepare("SELECT * FROM clients WHERE id = ?").get(req.params.id);
  if (!client) return res.status(404).json({ error: "Client not found" });
  if (isCustomerRestricted(req.user) && !isAssignedToClient(req.user.id, client.id)) {
    return res.status(403).json({ error: "You're not assigned to this customer." });
  }
  res.json(client);
});

// POST /api/clients -- catalog maintenance, submitted from the Browse
// Customers screen (see frontend Clients.jsx's isBrowseMode) and, with an
// `incoming_category`, from an Incoming Inspection folder list's "Add
// supplier" (IncomingFolders.jsx); this is still the real enforcement,
// that's just UI.
router.post("/", attachRole, requireRole("qc", "admin", "engineer", "supervisor", "qa_manager"), (req, res) => {
  const name = typeof req.body.name === "string" ? req.body.name.trim() : "";
  const incomingCategory = req.body.incoming_category ?? null;
  if (!name) return res.status(400).json({ error: "name is required" });
  if (incomingCategory !== null && !INCOMING_CATEGORIES.includes(incomingCategory)) {
    return res.status(400).json({ error: "Invalid incoming_category" });
  }

  if (incomingCategory) {
    // Only other Incoming folders count as duplicates: a supplier named
    // after a customer (e.g. Siemens) is its own separate folder, with its
    // own parts -- never the customer's row (see lib/splitSupplierFolders.js).
    const existing = db
      .prepare("SELECT * FROM clients WHERE lower(trim(name)) = lower(?) AND incoming_category IS NOT NULL LIMIT 1")
      .get(name);
    if (existing) {
      return res.status(409).json({
        error: `"${existing.name}" is already in Incoming Inspection (${existing.incoming_category}).`,
      });
    }
  }

  const result = db
    .prepare("INSERT INTO clients (name, incoming_category) VALUES (?, ?)")
    .run(name, incomingCategory);

  const client = db.prepare("SELECT * FROM clients WHERE id = ?").get(result.lastInsertRowid);
  res.status(201).json(client);
});

// PUT /api/clients/:id
router.put("/:id", attachRole, requireRole("qc", "admin", "supervisor", "qa_manager"), (req, res) => {
  const { name } = req.body;
  const result = db
    .prepare("UPDATE clients SET name = COALESCE(?, name) WHERE id = ?")
    .run(name, req.params.id);

  if (result.changes === 0) return res.status(404).json({ error: "Client not found" });
  const client = db.prepare("SELECT * FROM clients WHERE id = ?").get(req.params.id);
  res.json(client);
});

// DELETE /api/clients/:id  (cascades to its parts/drawings/blank Data Sheets;
// blocked if any Data Sheet has something recorded, to protect quality records)
router.delete("/:id", attachRole, requireRole("qc", "admin", "supervisor", "qa_manager"), (req, res) => {
  const recorded = recordedSheetsForClient(req.params.id);
  if (recorded > 0) {
    return res.status(409).json({
      error: `This folder can't be deleted because its parts have ${recorded} Data Sheet${recorded === 1 ? "" : "s"} with recorded data.`,
    });
  }
  try {
    const result = db.prepare("DELETE FROM clients WHERE id = ?").run(req.params.id);
    if (result.changes === 0) return res.status(404).json({ error: "Client not found" });
    res.status(204).send();
  } catch (err) {
    if (err.code === "SQLITE_CONSTRAINT_FOREIGNKEY" || err.code === "SQLITE_CONSTRAINT_TRIGGER") {
      return res.status(409).json({
        error:
          "This customer can't be deleted because one of its parts already has recorded inspection measurements.",
      });
    }
    throw err;
  }
});

module.exports = router;
