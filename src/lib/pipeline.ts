import type { ColumnMapping, ParseResult, Progress, SheetResult, Summary, UserChoices } from "./contract";
import { findTable } from "./detect/find-table";
import type { Table } from "./detect/types";
import { type Asset, type Extracted, needsReview, type Warning } from "./model";
import { readFile } from "./read/read-file";

/**
 * The one function the UI calls (SPEC §1). Pure: the same input gives the
 * same output, and it returns errors as values instead of throwing. When the
 * user fixes something, the UI calls it again with their choices.
 *
 * `onProgress`, if given, is told how far each step has got (about 100 times
 * a step at most). It doesn't change the result.
 *
 * Today it reads the file and finds each sheet's table; every column is
 * kept in `extras`. Later steps map, normalize and classify.
 */
export function parseFile(
  fileName: string,
  bytes: Uint8Array,
  choices: UserChoices = {},
  onProgress: (progress: Progress) => void = () => {},
): ParseResult {
  onProgress({ step: "read", done: 0, total: 0 });
  const read = readFile(fileName, bytes);
  onProgress({ step: "read", done: 0, total: 0 });
  if (!read.ok) return { ok: false, error: read.error };

  const warnings: Warning[] = [...read.warnings];

  // Find every sheet's table first, so building knows how many rows there are.
  const found: (SheetResult | { status: "found"; table: Table; hidden: boolean })[] = [];
  const findProgress = reporter("find", read.sheets.length, onProgress);
  read.sheets.forEach((sheet, i) => {
    const base = { name: sheet.name, hidden: sheet.hidden };
    if (choices.sheets?.[sheet.name]?.ignore) {
      found.push({ status: "ignored", ...base });
    } else {
      const result = findTable(sheet);
      if (result.found) {
        found.push({ status: "found", table: result.table, hidden: sheet.hidden });
        warnings.push(...result.table.warnings);
      } else {
        found.push({ status: "no_table", ...base, message: result.message });
      }
    }
    findProgress(i + 1);
  });

  const totalRows = found.reduce((n, f) => n + (f.status === "found" ? f.table.rows.length : 0), 0);
  const buildProgress = reporter("build", totalRows, onProgress);
  let built = 0;
  const assets: Asset[] = [];
  const sheets: SheetResult[] = found.map((f) => {
    if (f.status !== "found") return f;
    const { table } = f;
    const labels = columnLabels(table.columns);
    const columns: ColumnMapping[] = table.columns.map((c, i) => ({
      letter: c.letter,
      header: c.header,
      label: labels[i] ?? c.letter,
      field: null,
      confidence: 0,
      source: "none",
    }));

    for (const row of table.rows) {
      const extras: Record<string, string> = {};
      columns.forEach((c, i) => {
        const value = row.cells[i] ?? "";
        if (value !== "") extras[c.label] = value;
      });
      assets.push({
        rowRef: { sheet: table.sheet, row: row.row },
        isComputer: true,
        unreadable: {},
        extras,
        warnings: [],
      });
      buildProgress(++built);
    }

    return {
      status: "table",
      name: table.sheet,
      hidden: f.hidden,
      headerRow: table.headerRow,
      headerConfidence: table.headerConfidence,
      columns,
      skipped: table.skipped,
      assetCount: table.rows.length,
    };
  });

  return {
    ok: true,
    file: { name: fileName, sizeBytes: bytes.length },
    sheets,
    assets,
    summary: summarize(assets, sheets),
    warnings,
  };
}

/**
 * Reports a step's start at once, then about every 1% of `total`, and the end.
 * Returns the function to call with the count done so far.
 */
function reporter(step: Progress["step"], total: number, onProgress: (p: Progress) => void) {
  const every = Math.max(1, Math.floor(total / 100));
  onProgress({ step, done: 0, total });
  if (total === 0) return () => {};
  return (done: number) => {
    if (done % every === 0 || done === total) onProgress({ step, done, total });
  };
}

/**
 * The name each column's values go under in `Asset.extras`: the header;
 * `Column F` when it is empty; `Notes (G)` when the header was already used
 * (compared ignoring case), so no column overwrites another.
 */
export function columnLabels(columns: { letter: string; header: string }[]): string[] {
  const seen = new Set<string>();
  return columns.map(({ letter, header }) => {
    const base = header === "" ? `Column ${letter}` : header;
    const label = seen.has(base.toLowerCase()) ? `${base} (${letter})` : base;
    seen.add(label.toLowerCase());
    return label;
  });
}

const EXTRACTED_FIELDS = [
  "brand",
  "model",
  "type",
  "productLine",
  "cpu",
  "ramGb",
  "storage",
  "screenInch",
  "serial",
  "assetTag",
  "purchaseDate",
  "assignedTo",
  "location",
  "notes",
] as const satisfies readonly (keyof Asset)[];

function assetNeedsReview(asset: Asset): boolean {
  if (Object.keys(asset.unreadable).length > 0) return true;
  return EXTRACTED_FIELDS.some((f) => {
    const v: Extracted<unknown> | undefined = asset[f];
    return v !== undefined && needsReview(v);
  });
}

function summarize(assets: Asset[], sheets: SheetResult[]): Summary {
  const byType: Record<string, number> = {};
  for (const a of assets) {
    const type = a.type?.value ?? "Unknown";
    byType[type] = (byType[type] ?? 0) + 1;
  }
  const computers = assets.filter((a) => a.isComputer).length;
  return {
    assets: assets.length,
    computers,
    notComputers: assets.length - computers,
    needsReview: assets.filter(assetNeedsReview).length,
    // Duplicate serials and copied sheets are counted by the checks (task 12).
    duplicateSerials: 0,
    skippedRows: sheets.reduce((n, s) => n + (s.status === "table" ? s.skipped.length : 0), 0),
    byType,
  };
}
