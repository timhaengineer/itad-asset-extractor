/**
 * Words that often appear in the header of an IT asset list. Used only to
 * tell a header row from a data row, not to decide what a column means
 * (that is column mapping's job). Misspelt headers don't need to be here:
 * a header row is recognised from the words it gets right.
 */
const HEADER_WORDS = new Set([
  // identity
  "asset", "tag", "id", "number", "#", "serial", "sn", "imei", "hostname", "host", "barcode",
  "sku", "part",
  // what it is
  "type", "device", "category", "class", "kind", "item", "equipment", "hardware", "product",
  "description", "desc", "details", "spec", "specs", "specification", "specifications", "config",
  "configuration", "name",
  // who made it
  "make", "brand", "manufacturer", "mfr", "vendor", "supplier", "oem", "model",
  // specs
  "cpu", "processor", "proc", "ram", "memory", "mem", "storage", "disk", "drive", "hdd", "ssd",
  "capacity", "screen", "display", "size", "os",
  // where and who
  "location", "site", "office", "room", "building", "department", "dept", "owner", "user",
  "assigned", "assignee", "employee", "staff", "custodian", "cost", "centre", "center",
  // dates, money and status
  "purchase", "purchased", "bought", "acquired", "date", "warranty", "price", "value", "status",
  "condition", "grade", "qty", "quantity",
  // free text
  "notes", "note", "comments", "comment", "remarks",
]);

/** True if the text contains a word that is common in asset list headers. */
export function hasHeaderWord(text: string): boolean {
  const lower = text.toLowerCase();
  const tokens = lower.split(/[^\p{L}\p{N}#]+/u).filter(Boolean);
  if (tokens.some((t) => HEADER_WORDS.has(t))) return true;
  // "S/N", "S.N." → "sn"
  return HEADER_WORDS.has(lower.replace(/[^\p{L}\p{N}]/gu, ""));
}
