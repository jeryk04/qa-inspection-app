import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../api/client";
import { clientLabel } from "../lib/incoming";
import { useAuth } from "../context/AuthContext";
import { hasAnyRole, canDeleteInspection } from "../lib/roles";
import { useConfirm } from "../hooks/useConfirm";
import PageNav from "../components/PageNav";
import { resultStatus, resultLabel, formatDate, orderRefLabel } from "../lib/format";

// Admin/Supervisor/QA Manager can delete or unlock any sheet. Anyone else
// can delete an open, never-signed sheet they created (see lib/roles.js's
// canDeleteInspection, mirroring DELETE /:id), and PUT /:id/unlock also lets
// QC reopen a sheet they signed themselves (signed_by_id) -- the right-click
// menu shows whichever of those actions apply to the row.
const CAN_MANAGE_ROLES = ["admin", "supervisor", "qa_manager"];

export default function InspectionHistory() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const canManage = hasAnyRole(user, CAN_MANAGE_ROLES);
  const isQc = hasAnyRole(user, ["qc"]);
  const canUnlockRow = (i) => i.status !== "in_progress" && (canManage || (isQc && i.signed_by_id === user?.id));
  const canDeleteRow = (i) => canDeleteInspection(user, i);
  const [contextMenu, setContextMenu] = useState(null); // { inspection, x, y }
  const [confirm, confirmDialog] = useConfirm();
  const [clients, setClients] = useState([]);
  const [parts, setParts] = useState([]);
  const [inspections, setInspections] = useState([]);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);

  const [clientId, setClientId] = useState("");
  const [partId, setPartId] = useState("");
  const [status, setStatus] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [jobNumber, setJobNumber] = useState("");

  useEffect(() => {
    api.getClients().then(setClients).catch((e) => setError(e.message));
  }, []);

  useEffect(() => {
    setPartId("");
    if (!clientId) {
      setParts([]);
      return;
    }
    api.getParts(clientId).then(setParts).catch((e) => setError(e.message));
  }, [clientId]);

  const search = () => {
    setLoading(true);
    setError(null);
    const params = {};
    if (clientId) params.client_id = clientId;
    if (partId) params.part_id = partId;
    if (status) params.status = status;
    if (dateFrom) params.date_from = dateFrom;
    if (dateTo) params.date_to = dateTo;
    if (jobNumber.trim()) params.job_number = jobNumber.trim();

    api
      .getInspections(params)
      .then(setInspections)
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  };

  useEffect(search, []);

  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    window.addEventListener("click", close);
    window.addEventListener("scroll", close, true);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("scroll", close, true);
    };
  }, [contextMenu]);

  const handleContextMenu = (e, inspection) => {
    e.preventDefault();
    setContextMenu({ inspection, x: e.clientX, y: e.clientY });
  };

  const handleDelete = async (inspection) => {
    setContextMenu(null);
    if (!(await confirm("Are you sure you want to delete this inspection?"))) return;
    try {
      await api.deleteInspection(inspection.id);
      search();
    } catch (e) {
      setError(e.message);
    }
  };

  const handleUnlock = async (inspection) => {
    setContextMenu(null);
    if (
      !(await confirm(
        "Reopen this signed Data Sheet for editing? It will go back to \"In Progress\" and need to be re-signed once corrected."
      ))
    )
      return;
    try {
      await api.unlockInspection(inspection.id);
      navigate(`/inspections/${inspection.id}`);
    } catch (e) {
      setError(e.message);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    search();
  };

  const clearFilters = () => {
    setClientId("");
    setPartId("");
    setStatus("");
    setDateFrom("");
    setDateTo("");
    setJobNumber("");
  };

  return (
    <div className="page">
      <PageNav backTo="/" backLabel="Back to Home" items={[{ label: "Home", to: "/" }, { label: "Inspection History" }]} />
      <h1>Inspection History</h1>

      <form className="filter-form" onSubmit={handleSubmit}>
        <input
          placeholder="Work Order #"
          value={jobNumber}
          onChange={(e) => setJobNumber(e.target.value)}
        />

        <select value={clientId} onChange={(e) => setClientId(e.target.value)}>
          <option value="">All customers</option>
          {clients.map((c) => (
            <option key={c.id} value={c.id}>
              {clientLabel(c)}
            </option>
          ))}
        </select>

        <select value={partId} onChange={(e) => setPartId(e.target.value)} disabled={!clientId}>
          <option value="">All parts</option>
          {parts.map((p) => (
            <option key={p.id} value={p.id}>
              {p.part_number}
            </option>
          ))}
        </select>

        <select value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">Any status</option>
          <option value="in_progress">In progress</option>
          <option value="approved">Approved</option>
          <option value="conditionally_approved">Conditionally approved</option>
          <option value="rejected">Rejected</option>
        </select>

        <input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} />
        <span className="muted">to</span>
        <input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} />

        <button type="submit">Search</button>
        <button type="button" className="secondary-btn" onClick={clearFilters}>
          Clear
        </button>
      </form>

      {error && <p className="error">{error}</p>}
      {canManage && !loading && (
        <p className="muted">Right-click an inspection to delete it, or to reopen a signed one for editing.</p>
      )}
      {!canManage && !loading && (
        <p className="muted">
          Right-click an open inspection you created to delete it
          {isQc ? ", or one you signed to reopen it for editing" : ""}.
        </p>
      )}
      {loading ? (
        <p>Loading...</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Customer</th>
              <th>Part</th>
              <th>WO# / PO#</th>
              <th>Type</th>
              <th>Date</th>
              <th>By</th>
              <th>Status</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {inspections.map((i) => (
              <tr
                key={i.id}
                onContextMenu={canDeleteRow(i) || canUnlockRow(i) ? (e) => handleContextMenu(e, i) : undefined}
              >
                <td>{i.client_name}</td>
                <td>{i.part_number}</td>
                <td>{orderRefLabel(i) ?? "—"}</td>
                <td>{i.type}</td>
                <td>{formatDate(i.date)}</td>
                <td>{i.performed_by_name || i.created_by_name || "—"}</td>
                <td>
                  <span className={`status status-${resultStatus(i)}`}>{resultLabel(resultStatus(i))}</span>
                </td>
                <td>
                  <Link to={`/inspections/${i.id}`}>Open</Link>
                  {" · "}
                  <Link to={`/inspections/${i.id}/sheet`}>Sheet</Link>
                </td>
              </tr>
            ))}
            {inspections.length === 0 && (
              <tr>
                <td colSpan={8} className="muted">
                  No inspections match these filters.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      )}

      {contextMenu && (
        <ul className="context-menu" style={{ top: contextMenu.y, left: contextMenu.x }}>
          {canUnlockRow(contextMenu.inspection) && (
            <li onClick={() => handleUnlock(contextMenu.inspection)}>Unlock for editing</li>
          )}
          {canDeleteRow(contextMenu.inspection) && (
            <li className="context-menu-danger" onClick={() => handleDelete(contextMenu.inspection)}>
              Delete
            </li>
          )}
        </ul>
      )}
      {confirmDialog}
    </div>
  );
}
