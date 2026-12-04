/**
 * One Asset per data row (SPEC §8). Each mapped column's value goes through
 * its field's normalizer; columns with no field are kept in `extras`.
 *
 * Description columns are kept in `extras` until describe (task 9) and the
 * merge of column and description values (task 10) are built.
 */
import type { ColumnMapping } from "../contract";
import type { DataRow } from "../detect/types";
import { FIELD_LABELS } from "../detect/field-names";
import type { Asset, Extracted, Field, Warning } from "../model";
import { normalizeBrand } from "../normalize/brand";
import { normalizeCpu } from "../normalize/cpu";
import { type DateOrder, dateOrderOf, normalizeDate } from "../normalize/date";
import { normalizeRam } from "../normalize/ram";
import type { Normalized } from "../normalize/result";
import { normalizeScreen } from "../normalize/screen";
import { normalizeStorage } from "../normalize/storage";
import { normalizeModel, normalizeSerial, normalizeText } from "../normalize/text";
import { normalizeType } from "../normalize/type";
import { type HeaderUnit, unitFromHeader } from "../normalize/unit";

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

  for (const { column, raw } of order) {
    if (column.ignored) continue;
    const field = column.field;
    if (field === null || field === "description") {
      if (raw.trim() !== "") asset.extras[column.label] = raw;
      continue;
    }
    apply(asset, field, raw, column, context);
  }
  return asset;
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
