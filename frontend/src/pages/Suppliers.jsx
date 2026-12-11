import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api/client";
import PageNav from "../components/PageNav";
import Tabs from "../components/Tabs";
import { INCOMING_CATEGORY_LABELS } from "../lib/incoming";
import { useAuth } from "../context/AuthContext";
import { hasAnyRole } from "../lib/roles";

const CATEGORIES = ["subcomponent", "subcontractor"];
const TABS = [
  { key: "all", label: "All" },
  ...CATEGORIES.map((c) => ({ key: c, label: INCOMING_CATEGORY_LABELS[c] })),
];
// Same roles the backend's POST /api/clients allows.
const CAN_ADD_SUPPLIER_ROLES = ["admin", "qc", "engineer", "supervisor", "qa_manager"];

// Browse Suppliers: the Subcomponent and Subcontractor folders from
// Incoming Inspection (lib/incoming.js) -- Incoming Material is left out,
// it's a list of material numbers, not suppliers -- browsed the same way as
// Browse Customers. A folder named after a customer (e.g. Siemens) is that
// same customer record, so its parts list is the customer's whole list.
// Each supplier shows how many of its parts have the Incoming template and
// a drawing. "Add supplier" files a new one under Subcomponent or
// Subcontractor -- same as IncomingFolders.jsx's form; typing an existing
// customer's name files that customer instead of making a duplicate.
export default function Suppliers() {
  const [clients, setClients] = useState([]);
  const [summary, setSummary] = useState({});
  const [tab, setTab] = useState("all");
  const [query, setQuery] = useState("");
  const [error, setError] = useState(null);
  const { user, viewAs } = useAuth();
  // An Admin previewing another role sees that role's screen.
  const canAddSupplier =
    user?.role === "admin" && viewAs
      ? CAN_ADD_SUPPLIER_ROLES.includes(viewAs)
      : hasAnyRole(user, CAN_ADD_SUPPLIER_ROLES);
  const [newName, setNewName] = useState("");
  const [newCategory, setNewCategory] = useState("");
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState(null);

  const load = () =>
    api
      .getClients()
      .then((all) => {
        const suppliers = all.filter((c) => CATEGORIES.includes(c.incoming_category));
        setClients(suppliers);
        if (suppliers.length) return api.getSetupSummary(suppliers.map((c) => c.id)).then(setSummary);
      })
      .catch((e) => setError(e.message));

  useEffect(() => {
    load();
  }, []);

  // The type picker follows the open tab, so adding from the Subcontractor
  // tab files it there without an extra click.
  const handleTabChange = (key) => {
    setTab(key);
    if (CATEGORIES.includes(key)) setNewCategory(key);
  };

  const handleAdd = async (e) => {
    e.preventDefault();
    const name = newName.trim();
    if (!name || !newCategory || saving) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const created = await api.createClient({ name, incoming_category: newCategory });
      setNewName("");
      setNotice(`Added "${created.name}" to ${INCOMING_CATEGORY_LABELS[newCategory]}.`);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const trimmedQuery = query.trim().toLowerCase();
  const visible = clients
    .filter((c) => tab === "all" || c.incoming_category === tab)
    .filter((c) => !trimmedQuery || c.name.toLowerCase().includes(trimmedQuery))
    .sort((a, b) => a.name.localeCompare(b.name));

  return (
    <div className="page">
      <PageNav backTo="/" backLabel="Back to Home" items={[{ label: "Home", to: "/" }, { label: "Suppliers" }]} />
      <h1>Suppliers</h1>
      <p className="muted">
        Subcomponent and Subcontractor suppliers from Incoming Inspection. Click one to see its parts, their Incoming
        templates and drawings.
      </p>

      <Tabs tabs={TABS} active={tab} onChange={handleTabChange} />

      <div className="search-bar">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5" />
        </svg>
        <input
          type="search"
          placeholder="Search suppliers..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>

      {canAddSupplier && (
        <form className="inline-form" onSubmit={handleAdd}>
          <input placeholder="Supplier name" value={newName} onChange={(e) => setNewName(e.target.value)} />
          <select value={newCategory} onChange={(e) => setNewCategory(e.target.value)} aria-label="Supplier type">
            <option value="">Type...</option>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {INCOMING_CATEGORY_LABELS[c]}
              </option>
            ))}
          </select>
          <button type="submit" disabled={saving || !newName.trim() || !newCategory}>
            Add supplier
          </button>
        </form>
      )}

      {notice && <p className="muted">{notice}</p>}
      {error && <p className="error">{error}</p>}
      <ul className="card-list">
        {visible.map((c) => {
          const s = summary[c.id];
          return (
            <li key={c.id} className="card">
              <Link to={`/clients/${c.id}/parts?browse=1&supplier=1`} className="supplier-card-link">
                <span>
                  <strong>{c.name}</strong>
                  <span className="supplier-category muted"> · {INCOMING_CATEGORY_LABELS[c.incoming_category]}</span>
                </span>
                {s && (
                  <span className="supplier-counts muted">
                    {s.parts} part{s.parts === 1 ? "" : "s"}
                    {s.parts > 0 && (
                      <>
                        {" · "}
                        <span className={s.templates === s.parts ? "supplier-count-ok" : undefined}>
                          {s.templates} with template
                        </span>
                        {" · "}
                        <span className={s.drawings === s.parts ? "supplier-count-ok" : undefined}>
                          {s.drawings} with drawing
                        </span>
                      </>
                    )}
                  </span>
                )}
              </Link>
            </li>
          );
        })}
        {clients.length > 0 && visible.length === 0 && (
          <p className="muted">{trimmedQuery ? `No suppliers match "${query.trim()}".` : "No suppliers here."}</p>
        )}
      </ul>
    </div>
  );
}
