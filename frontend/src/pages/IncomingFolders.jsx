import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api } from "../api/client";
import { useAuth } from "../context/AuthContext";
import PageNav from "../components/PageNav";
import { INCOMING_CATEGORY_LABELS } from "../lib/incoming";

// Same roles the backend's POST /api/clients allows.
const CAN_ADD_SUPPLIER_ROLES = new Set(["admin", "qc", "engineer", "supervisor", "qa_manager"]);

// Lists the client "folders" within one Incoming Inspection category
// (Subcomponent or Subcontractor) -- see IncomingInspection.jsx for the
// category picker and lib/incoming.js for how a client gets its category.
export default function IncomingFolders() {
  const { category } = useParams();
  const { effectiveRole } = useAuth();
  const canAddSupplier = CAN_ADD_SUPPLIER_ROLES.has(effectiveRole);
  const [clients, setClients] = useState([]);
  const [query, setQuery] = useState("");
  const [newName, setNewName] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  const load = () => api.getClients().then(setClients).catch((e) => setError(e.message));

  useEffect(() => {
    load();
  }, []);

  const folders = clients
    .filter((c) => c.incoming_category === category)
    .sort((a, b) => a.name.localeCompare(b.name));

  const trimmedQuery = query.trim().toLowerCase();
  const visibleFolders = trimmedQuery
    ? folders.filter((c) => c.name.toLowerCase().includes(trimmedQuery))
    : folders;

  const handleAdd = async (e) => {
    e.preventDefault();
    const name = newName.trim();
    if (!name || saving) return;
    setSaving(true);
    setError(null);
    try {
      // An existing customer with this name (e.g. Siemens) is filed under
      // this category as-is instead of creating a duplicate client.
      await api.createClient({ name, incoming_category: category });
      setNewName("");
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="page">
      <PageNav
        backTo="/incoming"
        backLabel="Back to Incoming Inspection"
        items={[
          { label: "Home", to: "/" },
          { label: "Incoming Inspection", to: "/incoming" },
          { label: INCOMING_CATEGORY_LABELS[category] ?? category },
        ]}
      />
      <h1>{INCOMING_CATEGORY_LABELS[category] ?? category}</h1>

      <div className="search-bar">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5" />
        </svg>
        <input
          type="search"
          placeholder="Search folders..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>

      {canAddSupplier && (
        <form className="inline-form" onSubmit={handleAdd}>
          <input placeholder="Supplier name" value={newName} onChange={(e) => setNewName(e.target.value)} />
          <button type="submit" disabled={saving || !newName.trim()}>
            Add supplier
          </button>
        </form>
      )}

      {error && <p className="error">{error}</p>}
      <ul className="card-list">
        {visibleFolders.map((c) => (
          <li key={c.id} className="card">
            <Link to={`/clients/${c.id}/parts?type=incoming`}>
              <strong>{c.name}</strong>
            </Link>
          </li>
        ))}
        {folders.length === 0 && <p className="muted">No folders yet.</p>}
        {folders.length > 0 && visibleFolders.length === 0 && (
          <p className="muted">No folders match "{query.trim()}".</p>
        )}
      </ul>
    </div>
  );
}
