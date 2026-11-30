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
