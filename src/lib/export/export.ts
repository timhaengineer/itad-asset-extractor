/**
 * Export to CSV and JSON (SPEC §11). Both keep what was guessed: JSON keeps
 * every value's confidence, source, raw text and note; CSV adds
 * `needs_review` and `review_notes`.
 */
import { assetNeedsReview } from "../checks/checks";
import type { Summary } from "../contract";
import { type Asset, type Extracted, type Field, needsReview } from "../model";
import { formatStorage, storageTotalGb } from "../normalize/storage";

/** `assets_FINAL_v3.xlsx` → `assets_FINAL_v3-assets.csv`. */
export function exportName(fileName: string, ext: "csv" | "json"): string {
  return `${fileName.replace(/\.[^.]+$/, "")}-assets.${ext}`;
}

/**
 * One CSV cell. Text starting with `= + - @`, a tab or a carriage return gets
 * a leading `'`, so Excel shows it instead of running it as a formula.
 */
export function csvCell(value: string | number): string {
  let text = String(value);
  if (typeof value === "string" && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

type Column = { name: string; get: (a: Asset) => string | number | undefined };

const text = (v: Extracted<string> | undefined) => v?.value;

const COLUMNS: Column[] = [
  { name: "sheet", get: (a) => a.rowRef.sheet },
  { name: "row", get: (a) => a.rowRef.row },
  { name: "asset_tag", get: (a) => text(a.assetTag) },
  { name: "type", get: (a) => text(a.type) },
  { name: "is_computer", get: (a) => (a.isComputer ? "yes" : "no") },
  { name: "brand", get: (a) => text(a.brand) },
  { name: "model", get: (a) => text(a.model) },
  { name: "product_line", get: (a) => text(a.productLine) },
  { name: "serial", get: (a) => text(a.serial) },
  { name: "cpu", get: (a) => text(a.cpu) },
  { name: "ram_gb", get: (a) => a.ramGb?.value },
  { name: "storage", get: (a) => (a.storage ? formatStorage(a.storage.value) : undefined) },
  { name: "storage_gb", get: (a) => (a.storage ? storageTotalGb(a.storage.value) : undefined) },
  { name: "screen_in", get: (a) => a.screenInch?.value },
  { name: "purchase_date", get: (a) => text(a.purchaseDate) },
  { name: "assigned_to", get: (a) => text(a.assignedTo) },
  { name: "location", get: (a) => text(a.location) },
  { name: "notes", get: (a) => text(a.notes) },
  { name: "needs_review", get: (a) => (assetNeedsReview(a) ? "yes" : "no") },
  { name: "review_notes", get: reviewNotes },
];

/** Fields in the order of the CSV's columns, with the name used in `review_notes`. */
const NOTE_FIELDS: [Exclude<Field, "description"> | "productLine", string][] = [
  ["assetTag", "asset tag"],
  ["type", "type"],
  ["brand", "brand"],
  ["model", "model"],
  ["productLine", "product line"],
  ["serial", "serial"],
  ["cpu", "cpu"],
  ["ramGb", "ram"],
  ["storage", "storage"],
  ["screenInch", "screen"],
  ["purchaseDate", "purchase date"],
  ["assignedTo", "assigned to"],
  ["location", "location"],
  ["notes", "notes"],
];

/**
 * Each flagged field and why: its warnings, or else its note. Warnings not
 * about one field come last.
 */
function reviewNotes(asset: Asset): string {
  const notes: string[] = [];
  for (const [field, name] of NOTE_FIELDS) {
    const warnings = asset.warnings.filter((w) => w.field === field);
    if (warnings.length > 0) {
      for (const w of warnings) notes.push(`${name}: ${w.message}`);
      continue;
    }
    const v: Extracted<unknown> | undefined = asset[field];
    if (v && needsReview(v)) notes.push(`${name}: ${v.note ?? `confidence ${v.confidence.toFixed(2)}`}`);
  }
  for (const w of asset.warnings) if (w.field === undefined) notes.push(w.message);
  return notes.join("; ");
}

/** UTF-8 with a byte order mark (so Excel reads `é` right), CRLF line ends. */
export function toCsv(assets: Asset[]): string {
  const extras = [...new Set(assets.flatMap((a) => Object.keys(a.extras)))];
  const header = [...COLUMNS.map((c) => c.name), ...extras.map((e) => `extra: ${e}`)];
  const lines = [header.map(csvCell).join(",")];
  for (const a of assets) {
    const cells = [...COLUMNS.map((c) => c.get(a)), ...extras.map((e) => a.extras[e])];
    lines.push(cells.map((v) => (v === undefined ? "" : csvCell(v))).join(","));
  }
  return `﻿${lines.join("\r\n")}\r\n`;
}

/** Compact, not indented: for a 10 MB file, indenting took it from about 160 MB to 250 MB. */
export function toJson(fileName: string, summary: Summary, assets: Asset[]): string {
  return JSON.stringify({ schemaVersion: 1, file: { name: fileName }, summary, assets });
}
