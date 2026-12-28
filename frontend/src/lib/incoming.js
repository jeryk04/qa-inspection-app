// Incoming Inspection isn't organized by real customer like Final/Set-up/
// In-Process -- its "folders" were imported from three different source
// folders (F:\Inspection data\Incoming Inspection, \Subcontractor &
// Subcomponents\Subcomponent, and \...\Subcontractor) and are grouped into
// 3 categories for the /incoming picker (see IncomingInspection.jsx /
// IncomingFolders.jsx). The category is stored in clients.incoming_category.
//
// A clients row is EITHER a customer (incoming_category NULL: Final, Set-up,
// In-Process, Samples) OR an Incoming folder (set) -- never both. A supplier
// and a customer can share a name (e.g. Siemens) but are two separate rows
// with separate parts, so deleting a part from one never touches the other.
export const INCOMING_CATEGORY_LABELS = {
  material: "Incoming Material",
  subcomponent: "Subcomponent",
  subcontractor: "Subcontractor",
};

export const isCustomer = (client) => !client.incoming_category;

// For lists that mix customers and Incoming folders, where the same name can
// appear twice: "Siemens" vs "Siemens (Subcomponent)".
export function clientLabel(client) {
  if (isCustomer(client) || client.incoming_category === "material") return client.name;
  return `${client.name} (${INCOMING_CATEGORY_LABELS[client.incoming_category]})`;
}

// Where the "back" link from a client's Parts page should go when reached
// via the Incoming Inspection flow -- the material bucket has no sub-list
// page (see IncomingInspection.jsx), so it returns straight to the picker.
// Takes the client's incoming_category.
export function incomingBackHref(category) {
  if (category === "material" || !category) return "/incoming";
  return `/incoming/${category}`;
}
