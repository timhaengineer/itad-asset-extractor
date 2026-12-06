/**
 * One Asset per data row (SPEC §8). Each mapped column's value goes through
 * its field's normalizer; columns with no field are kept in `extras`.
 *
 * Description columns are read by describe; their values fill fields the
 * columns left empty, and are checked against the ones they didn't (§8).
 */
import type { ColumnMapping } from "../contract";
import type { DataRow } from "../detect/types";
import { FIELD_LABELS } from "../detect/field-names";
import type { Asset, Extracted, Field, Storage, Warning } from "../model";
import { normalizeBrand } from "../normalize/brand";
import { normalizeCpu } from "../normalize/cpu";
import { type DateOrder, dateOrderOf, normalizeDate } from "../normalize/date";
import { normalizeRam } from "../normalize/ram";
import type { Normalized } from "../normalize/result";
import { normalizeScreen } from "../normalize/screen";
import { formatStorage, normalizeStorage, storageTotalGb } from "../normalize/storage";
import { normalizeModel, normalizeSerial, normalizeText } from "../normalize/text";
import { normalizeType } from "../normalize/type";
import { type HeaderUnit, unitFromHeader } from "../normalize/unit";
import { compactName } from "../vocab/text";
import { ASSET_TYPES } from "../vocab/types";
import { type Described, type Piece, describe } from "./describe";

/** What a column needs beyond its own cell: the header's unit, and its date order. */
export type ColumnContext = {
  sheet: string;
  units: Record<string, HeaderUnit | undefined>;
  dates: Record<string, DateOrder>;
};

/**
 * Works out each column's context once per table: the unit in its header,
 * and, for date columns, the day/month order from all its values (SPEC §6).
 * Warns once per date column whose dates are written both ways.
 */
export function columnContext(
  sheet: string,
  columns: ColumnMapping[],
  rows: string[][],
  userDateOrders: Record<string, "dmy" | "mdy"> = {},
): { context: ColumnContext; warnings: Warning[] } {
  const units: ColumnContext["units"] = {};
  const dates: ColumnContext["dates"] = {};
  const warnings: Warning[] = [];
  columns.forEach((c, i) => {
    units[c.letter] = unitFromHeader(c.header);
    if (c.field !== "purchaseDate") return;
    const order = dateOrderOf(
      rows.map((r) => r[i] ?? ""),
      userDateOrders[c.letter],
    );
    dates[c.letter] = order;
    if (order.why === "conflict") {
      warnings.push({
        code: "DATE_ORDER_CONFLICT",
        message: `Column ${c.letter} has dates written day first (like 25/03) and month first (like 03/25). Day first was used where it's unclear: check them, or set the order in Columns.`,
        sheet,
        column: c.letter,
      });
    }
  });
  return { context: { sheet, units, dates }, warnings };
}

/** The value fields a column can fill. `description` is read by describe instead. */
type ValueField = Exclude<Field, "description">;

export function buildAsset(row: DataRow, columns: ColumnMapping[], context: ColumnContext): Asset {
  const asset: Asset = {
    rowRef: { sheet: context.sheet, row: row.row },
    isComputer: true,
    unreadable: {},
    extras: {},
    warnings: [],
  };

  // Brand first: the model drops it from its front ("Dell Latitude" → "Latitude").
  const order = columns
    .map((column, i) => ({ column, raw: row.cells[i] ?? "" }))
    .sort((a, b) => Number(b.column.field === "brand") - Number(a.column.field === "brand"));

  const descriptions: { column: ColumnMapping; raw: string }[] = [];
  for (const { column, raw } of order) {
    if (column.ignored) continue;
    const field = column.field;
    // A description's own text is kept too, so it can be checked against what was read from it.
    if (field === null || field === "description") {
      if (raw.trim() !== "") asset.extras[column.label] = raw;
      if (field === "description" && raw.trim() !== "") descriptions.push({ column, raw });
      continue;
    }
    apply(asset, field, raw, column, context);
  }
  for (const { column, raw } of descriptions) mergeDescription(asset, describe(raw), column, columns);
  if (row.longerThanHeader) flagLongerThanHeader(asset);
  return asset;
}

/** The fields whose values can sit in the wrong column when a row is shifted. */
const VALUE_FIELDS = [
  "assetTag", "type", "brand", "model", "serial", "cpu", "ramGb",
  "storage", "screenInch", "purchaseDate", "assignedTo", "location", "notes",
] as const satisfies readonly ValueField[];

/**
 * A row with more cells than the header's names (SPEC §8): any of its values
 * may be in the wrong column, so all are capped at 0.6 for review.
 */
function flagLongerThanHeader(asset: Asset) {
  for (const field of VALUE_FIELDS) {
    const value = asset[field];
    if (value && value.source !== "user") value.confidence = Math.min(value.confidence, 0.6);
  }
  asset.warnings.push({
    code: "ROW_LONGER_THAN_HEADER",
    message: `Row ${asset.rowRef.row} has more cells than the header has names, so its values may be in the wrong columns (an unquoted comma in a CSV does this). Check the row against the file.`,
    sheet: asset.rowRef.sheet,
    row: asset.rowRef.row,
  });
}

/** What each field is called in a conflict message. */
const NAMES = { brand: "brand", model: "model", type: "type", cpu: "CPU", ramGb: "RAM", storage: "storage", screenInch: "screen" } as const;

/**
 * Adds a description's values (SPEC §8): a field the columns left empty
 * takes it; a field they filled is checked against it.
 */
function mergeDescription(asset: Asset, d: Described, column: ColumnMapping, columns: ColumnMapping[]) {
  const text = (a: string, b: string) => {
    const x = compactName(a);
    const y = compactName(b);
    return x.includes(y) || y.includes(x);
  };
  const ctx = { asset, column, columns };
  merge(ctx, "brand", d.brand, asset.brand, (e) => (asset.brand = e), (a, b) => a.toLowerCase() === b.toLowerCase(), String);
  // Leftover text is a model only so far: surer when a brand says whose model it is.
  merge(ctx, "model", d.model, asset.model, (e) => (asset.model = e), text, String, asset.brand || d.brand ? 0.7 : 0.6);
  merge(ctx, "type", d.type, asset.type, (e) => (asset.type = e), sameTypeGroup, String);
  merge(ctx, "cpu", d.cpu, asset.cpu, (e) => (asset.cpu = e), text, String);
  merge(ctx, "ramGb", d.ramGb, asset.ramGb, (e) => (asset.ramGb = e), (a, b) => a === b, (n) => `${n} GB`);
  merge(ctx, "storage", d.storage, asset.storage, (e) => (asset.storage = e), sameStorage, formatStorage);
  merge(ctx, "screenInch", d.screenInch, asset.screenInch, (e) => (asset.screenInch = e), (a, b) => a === b, (n) => `${n}"`);

  for (const note of d.notes) {
    asset.warnings.push({
      code: "SIZE_UNCLEAR",
      message: `In the description in column ${column.letter}, ${note}`,
      sheet: asset.rowRef.sheet,
      row: asset.rowRef.row,
      column: column.letter,
    });
  }
}

function merge<T>(
  ctx: { asset: Asset; column: ColumnMapping; columns: ColumnMapping[] },
  field: keyof typeof NAMES,
  piece: Piece<T> | undefined,
  current: Extracted<T> | undefined,
  set: (value: Extracted<T>) => void,
  same: (a: T, b: T) => boolean,
  show: (value: T) => string,
  base = 0.8,
) {
  if (!piece) return;
  const { asset, column } = ctx;
  if (!current) {
    // A column that says something unreadable leaves the description's value unconfirmed.
    const unread = asset.unreadable[field];
    const note = [
      `From the description in column ${column.letter}.`,
      piece.note,
      unread === undefined ? undefined : `The ${NAMES[field]} column says "${unread}", which couldn't be read.`,
    ]
      .filter(Boolean)
      .join(" ");
    set({
      value: piece.value,
      confidence: Math.min(column.confidence, base, piece.cap ?? 1, unread === undefined ? 1 : 0.6),
      source: "text",
      raw: piece.raw,
      note,
    });
    return;
  }
  if (current.source === "user" || same(current.value, piece.value)) return;

  const said = `the description says ${show(piece.value)}`;
  const from = ctx.columns.find((c) => c.field === field && !c.ignored);
  set({
    ...current,
    confidence: Math.min(current.confidence, 0.6),
    note: [current.note, `But ${said}.`].filter(Boolean).join(" "),
  });
  const warning: Warning = {
    code: "VALUE_CONFLICT",
    message: `The ${NAMES[field]} column says ${show(current.value)}; ${said}.`,
    sheet: asset.rowRef.sheet,
    row: asset.rowRef.row,
    field,
  };
  if (from) warning.column = from.letter;
  asset.warnings.push(warning);
}

/** Types in the same group don't conflict (SPEC §6): Workstation and Desktop. */
function sameTypeGroup(a: string, b: string): boolean {
  if (a === b) return true;
  const ga = ASSET_TYPES[a]?.group;
  return ga !== undefined && ga === ASSET_TYPES[b]?.group;
}

/** The same total, ignoring a drive type one side doesn't state. */
function sameStorage(a: Storage, b: Storage): boolean {
  return storageTotalGb(a) === storageTotalGb(b);
}

function apply(asset: Asset, field: ValueField, raw: string, column: ColumnMapping, context: ColumnContext) {
  const unit = context.units[column.letter];
  switch (field) {
    case "ramGb":
      return put(asset, field, normalizeRam(raw, unit), raw, column, (e) => (asset.ramGb = e));
    case "storage":
      return put(asset, field, normalizeStorage(raw, unit), raw, column, (e) => (asset.storage = e));
    case "screenInch":
      return put(asset, field, normalizeScreen(raw, unit), raw, column, (e) => (asset.screenInch = e));
    case "cpu":
      return put(asset, field, normalizeCpu(raw), raw, column, (e) => (asset.cpu = e));
    case "brand":
      return put(asset, field, normalizeBrand(raw), raw, column, (e) => (asset.brand = e));
    case "type":
      return put(asset, field, normalizeType(raw), raw, column, (e) => (asset.type = e));
    case "model":
      return put(asset, field, normalizeModel(raw, asset.brand?.value), raw, column, (e) => (asset.model = e));
    case "serial":
      return put(asset, field, normalizeSerial(raw), raw, column, (e) => (asset.serial = e));
    case "purchaseDate": {
      const order = context.dates[column.letter] ?? { order: "dmy", why: "default" };
      return put(asset, field, normalizeDate(raw, order), raw, column, (e) => (asset.purchaseDate = e));
    }
    case "assetTag":
      return put(asset, field, normalizeText(raw), raw, column, (e) => (asset.assetTag = e));
    case "assignedTo":
      return put(asset, field, normalizeText(raw), raw, column, (e) => (asset.assignedTo = e));
    case "location":
      return put(asset, field, normalizeText(raw), raw, column, (e) => (asset.location = e));
    case "notes":
      return put(asset, field, normalizeText(raw), raw, column, (e) => (asset.notes = e));
  }
}

/**
 * Stores a normalized value. Its confidence is the lowest limit on its path
 * (SPEC §2): the column's match, then the normalizer's cap.
 */
function put<T>(
  asset: Asset,
  field: ValueField,
  result: Normalized<T>,
  raw: string,
  column: ColumnMapping,
  set: (value: Extracted<T>) => void,
) {
  if (result.status === "empty") return;
  if (result.status === "failed") {
    asset.unreadable[field] = raw;
    asset.warnings.push({
      code: "VALUE_UNREADABLE",
      message: `"${raw}" in column ${column.letter} couldn't be read as ${FIELD_LABELS[field]}: ${result.reason}`,
      sheet: asset.rowRef.sheet,
      row: asset.rowRef.row,
      column: column.letter,
      field,
    });
    return;
  }
  const cap = result.cap ?? 1;
  const notes = [result.note];
  if (column.confidence < 0.7 && column.confidence <= cap) notes.push("The column match is unsure: check it in Columns.");
  const value: Extracted<T> = {
    value: result.value,
    confidence: Math.min(column.confidence, cap),
    source: result.byUser ? "user" : "column",
    raw,
  };
  const note = notes.filter(Boolean).join(" ");
  if (note) value.note = note;
  set(value);
}
