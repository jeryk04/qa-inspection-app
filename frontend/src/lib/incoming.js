// Incoming Inspection isn't organized by real customer like Final/Set-up/
// In-Process -- its client "folders" were imported from three different
// source folders (F:\Inspection data\Incoming Inspection, \Subcontractor &
// Subcomponents\Subcomponent, and \...\Subcontractor) and are grouped into
// 3 categories for the /incoming picker (see IncomingInspection.jsx /
// IncomingFolders.jsx). The category is stored per client in
// clients.incoming_category (NULL = plain customer), so new suppliers can be
// added from the app. A handful of Subcomponent entries reuse a real existing
// customer client (e.g. Kawasaki) rather than creating a duplicate, so those
// clients serve double duty.
export const INCOMING_MATERIAL_CLIENT_NAME = "Incoming Material";

export const INCOMING_CATEGORY_LABELS = {
  material: "Incoming Material",
  subcomponent: "Subcomponent",
  subcontractor: "Subcontractor",
};

// Specific parts filed under a "double duty" Incoming Inspection client
// (see clients.incoming_category) purely as a browsing marker for where
// material was sourced from, not a real part to inspect -- e.g. "BOYD"
// under TRB represents material sourced from the separate real customer
// "Boyd", filed here instead of creating a duplicate client. Deliberately
// hand-verified (checked each candidate's part_number against a real
// part-number pattern, cross-referenced against known company names), NOT
// algorithmically detected by matching against the Incoming folder names or
// by "has zero inspections" -- almost every part in this database has zero
// inspections regardless of whether it's real, so neither signal actually
// distinguishes "browsing marker" from "real part nobody's inspected yet".
// Keyed by "ClientName:PartNumber" since IDs aren't stable/readable for a
// hand-curated list like this.
export const INCOMING_ONLY_PARTS = new Set([
  "Customer supply:E-one",
  "Customer supply:Kawasaki",
  "Customer supply:Shaw Devlopment",
  "TRB:BOYD",
]);

// Clients that exist PURELY as Incoming Inspection categorization buckets --
// not real companies, so unlike a "double duty" client (Kawasaki, TRB, etc.,
// which has real manufacturing parts too and stays visible in Final/Set-up/
// In-Process), these are hidden from that picker entirely. Confirmed by
// checking real data, not guessed: "Incoming Material"'s only actual
// inspections are all type='incoming'; "Subcomponent Part Numbers" and
// "Customer supply" are plain categorization labels (not company names)
// with zero real manufacturing usage.
export const INCOMING_ONLY_CLIENT_NAMES = new Set([
  INCOMING_MATERIAL_CLIENT_NAME,
  "Subcomponent Part Numbers",
  "Customer supply",
]);

// Where the "back" link from a client's Parts page should go when reached
// via the Incoming Inspection flow -- the material bucket has no sub-list
// page (see IncomingInspection.jsx), so it returns straight to the picker.
// Takes the client's incoming_category.
export function incomingBackHref(category) {
  if (category === "material" || !category) return "/incoming";
  return `/incoming/${category}`;
}
