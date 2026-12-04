import { Field } from "../model";
import { normalizeName } from "../vocab/text";

/** Header names for each field (SPEC §5, step 1). Compared after `normalizeName`. */
const NAMES: Record<Field, string[]> = {
  assetTag: ["asset tag", "asset #", "asset no", "asset number", "asset id", "tag", "inventory number", "it number", "barcode"],
  type: ["type", "device type", "asset type", "category", "class", "kind", "device", "form factor", "equipment type"],
  brand: ["brand", "make", "manufacturer", "mfr", "vendor", "oem"],
  model: ["model", "model name", "model number", "product", "product name"],
  serial: ["serial", "serial number", "serial no", "serial #", "s n", "sn", "service tag"],
  cpu: ["cpu", "processor", "proc", "chip"],
  ramGb: ["ram", "memory", "mem", "system memory", "ram gb"],
  storage: ["storage", "disk", "disks", "drive", "drives", "hdd", "ssd", "hdd ssd", "hard drive", "disk size", "capacity"],
  screenInch: ["screen", "screen size", "display", "display size", "monitor size"],
  purchaseDate: ["purchase date", "purchased", "date purchased", "bought", "acquired", "acquisition date", "invoice date"],
  assignedTo: ["assigned to", "assignee", "user", "owner", "employee", "staff", "custodian", "used by"],
  location: ["location", "site", "office", "building", "room"],
  notes: ["notes", "note", "comments", "comment", "remarks"],
  description: [
    "description",
    "item description",
    "item",
    "equipment",
    "details",
    "specs",
    "specification",
    "configuration",
    "config",
    "hardware",
  ],
};

/** Every (field, name) pair, names normalized. */
export const FIELD_NAMES: readonly { field: Field; name: string }[] = Field.options.flatMap((field) =>
  NAMES[field].map((name) => ({ field, name: normalizeName(name) })),
);

/** Display names, for notes ("Most values don't look like RAM"). The UI has its own. */
export const FIELD_LABELS: Record<Field, string> = {
  assetTag: "an asset tag",
  type: "a type",
  brand: "a brand",
  model: "a model",
  serial: "a serial number",
  cpu: "a CPU",
  ramGb: "RAM",
  storage: "storage",
  screenInch: "a screen size",
  purchaseDate: "a date",
  assignedTo: "a person",
  location: "a location",
  notes: "notes",
  description: "a description",
};
