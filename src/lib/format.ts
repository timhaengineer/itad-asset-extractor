/**
 * How a field's value reads in the table (SPEC §12): RAM `16 GB`, storage
 * `2 × 1 TB SSD + 1 TB HDD`, screen `14"`, dates `3 Apr 2021`.
 */
import type { ColumnMapping } from "./contract";
import type { Asset, Extracted, Field } from "./model";
import { formatDate } from "./normalize/date";
import { formatStorage } from "./normalize/storage";

export type FieldValue =
  | { status: "ok"; text: string; value: Extracted<unknown> }
  | { status: "unreadable"; text: string };

export function fieldValue(asset: Asset, field: Field): FieldValue | undefined {
  const found = read(asset, field);
  if (found) return { status: "ok", ...found };
  const raw = asset.unreadable[field];
  return raw === undefined ? undefined : { status: "unreadable", text: raw };
}

function read(a: Asset, field: Field): { text: string; value: Extracted<unknown> } | undefined {
  const text = <T>(v: Extracted<T> | undefined, show: (value: T) => string) =>
    v ? { text: show(v.value), value: v } : undefined;
  const plain = (v: Extracted<string> | undefined) => text(v, (s) => s);
  switch (field) {
    case "ramGb":
      return text(a.ramGb, (n) => `${n} GB`);
    case "storage":
      return text(a.storage, formatStorage);
    case "screenInch":
      return text(a.screenInch, (n) => `${n}"`);
    case "purchaseDate":
      return text(a.purchaseDate, formatDate);
    case "type":
      return plain(a.type);
    case "brand":
      return plain(a.brand);
    case "model":
      return plain(a.model);
    case "serial":
      return plain(a.serial);
    case "cpu":
      return plain(a.cpu);
    case "assetTag":
      return plain(a.assetTag);
    case "assignedTo":
      return plain(a.assignedTo);
    case "location":
      return plain(a.location);
    case "notes":
      return plain(a.notes);
    case "description":
      return undefined;
  }
}

const HOW: Record<ColumnMapping["source"], string> = {
  header: "exact name",
  fuzzy: "near name",
  content: "by contents",
  user: "set by you",
  none: "not used",
};

/** How a column was matched, in a few words, for the Columns panel. */
export function howMatched(mapping: ColumnMapping): string {
  if (mapping.ignored) return "ignored";
  if (mapping.field === null) return "not used";
  return HOW[mapping.source];
}
