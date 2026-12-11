import { ROLE_LABELS } from "./format";

// A user can hold more than one role (main role + additional ones, see
// backend/src/lib/roles.js) and gets the permissions of all of them.
// user.roles is the full set; user.role is the highest one, which picks the
// Home screen. Permission checks should go through hasAnyRole, not user.role.
export function rolesOf(user) {
  return user?.roles?.length ? user.roles : user?.role ? [user.role] : [];
}

export function hasAnyRole(user, allowed) {
  return rolesOf(user).some((r) => allowed.includes(r));
}

// hasAnyRole, except an Admin previewing another role ("Switch view",
// AuthContext's viewAs) gets that role's screen.
export function viewHasAnyRole(user, viewAs, allowed) {
  if (user?.role === "admin" && viewAs) return allowed.includes(viewAs);
  return hasAnyRole(user, allowed);
}

// Mirror backend/src/routes/drawings.js: who can upload the part drawing /
// edit its Rev, and who can remove one of its files.
export const PART_DRAWING_EDIT_ROLES = ["admin", "qc", "engineer", "supervisor", "qa_manager"];
export const PART_DRAWING_REMOVE_ROLES = ["admin", "qc", "supervisor", "qa_manager"];

// Mirrors backend/src/routes/inspections.js's DELETE /:id: Admin, Supervisor
// and QA Manager can delete any Data Sheet; anyone else only one they
// created that's still open and has never been signed (`inspection` is a row
// from GET /api/inspections -- signed_by_id is its latest signer, if any).
export const DELETE_ANY_INSPECTION_ROLES = ["admin", "supervisor", "qa_manager"];

export function canDeleteInspection(user, inspection) {
  if (!user || !inspection) return false;
  if (hasAnyRole(user, DELETE_ANY_INSPECTION_ROLES)) return true;
  return inspection.status === "in_progress" && !inspection.signed_by_id && inspection.created_by === user.id;
}

// "QC Inspector + Operator" -- main/highest role first.
export function rolesLabel(user) {
  const roles = rolesOf(user);
  const ordered = user?.role ? [user.role, ...roles.filter((r) => r !== user.role)] : roles;
  return ordered.map((r) => ROLE_LABELS[r] ?? r).join(" + ");
}
