// Incoming Inspection groups its client "folders" into 3 categories that
// match the real source folders on disk (F:\Inspection data\Incoming
// Inspection, \Subcontractor & Subcomponents\Subcomponent, and
// \...\Subcontractor). Stored per client in clients.incoming_category
// (NULL = not an Incoming folder, i.e. a plain customer), so new suppliers
// can be added from the app (IncomingFolders.jsx's "Add supplier").
const INCOMING_CATEGORIES = ["material", "subcomponent", "subcontractor"];

// The folders that existed when the category moved from a hardcoded
// frontend list into the database -- only used once, by db.js, to backfill
// the new column. Edit categories in the app, not here.
const LEGACY_INCOMING_CATEGORY_CLIENTS = {
  material: ["Incoming Material"],
  subcomponent: [
    "Subcomponent Part Numbers",
    "Alstom",
    "Environment One Corp",
    "Kawasaki",
    "Liberty Pumps",
    "PMI",
    "Shaw Development",
    "Siemens",
    "Stadler",
    "Westcode",
    "Carbology Precision Fit",
    "Carrier - Carlyle",
    "Customer supply",
    "Daniels Mfg",
    "Elkhart ETL LLC",
    "Enfield - Eppendorf",
    "Rolen Tech",
    "Sanitary fitting",
  ],
  subcontractor: [
    "Alcaro & Alcaro Plating Co Inc",
    "Bodycote",
    "Bodycote Thermal",
    "Boyko's Metals Finishing",
    "Braddock",
    "Control Electropolishing",
    "Dhanya Eng S",
    "Die-Tech",
    "Electromax",
    "Form Cut",
    "Fusion Coatings",
    "Glyne Mfg",
    "H&M",
    "International Tool & Machine",
    "ITM",
    "KCM",
    "Litron",
    "Mechanical Precision Inc",
    "Metaline",
    "Northeast Coating Tech",
    "Precision Finishing",
    "Qindao",
    "Solar",
    "TRB",
    "Trinity",
    "Weldlogic",
    "Welton.J",
  ],
};

module.exports = { INCOMING_CATEGORIES, LEGACY_INCOMING_CATEGORY_CLIENTS };
