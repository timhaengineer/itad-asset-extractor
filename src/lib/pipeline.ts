import type { ParseResult, PreviewRow, Progress, SheetResult, Summary, UserChoices } from "./contract";
import { findTable } from "./detect/find-table";
import { mapColumns } from "./detect/map-columns";
import type { FindTableResult, Table } from "./detect/types";
import { type Asset, type Extracted, needsReview, type Warning } from "./model";
import { readFile } from "./read/read-file";
import type { ReadResult, Sheet } from "./read/types";

/**
 * The one function the UI calls (SPEC §1). Pure: the same input gives the
 * same output, and it returns errors as values instead of throwing. When the
 * user fixes something, the UI calls it again with their choices.
 *
 * `onProgress`, if given, is told how far each step has got (about 100 times
 * a step at most). It doesn't change the result.
 *
 * Today it reads the file, finds each sheet's table and maps its columns;
 * every column's raw text is still kept in `extras`. Later steps normalize,
 * build and classify.
 */
export function parseFile(
  fileName: string,
  bytes: Uint8Array,
  choices: UserChoices = {},
  onProgress: (progress: Progress) => void = () => {},
): ParseResult {
  return createParseSession(fileName, bytes)(choices, onProgress);
}

type Parse = (choices?: UserChoices, onProgress?: (progress: Progress) => void) => ParseResult;

/**
 * `parseFile` for one file, run as often as the user changes their choices.
 * Reading the file and finding each table (the slow steps) are done once per
 * file and header row, then reused, so a change of mapping is quick. Each
 * run gives exactly what `parseFile` would.
 */
export function createParseSession(fileName: string, bytes: Uint8Array): Parse {
  let read: ReadResult | null = null;
  const tables = new Map<string, FindTableResult>();
  const previews = new Map<string, PreviewRow[]>();

  return (choices = {}, onProgress = () => {}) => {
    onProgress({ step: "read", done: 0, total: 0 });
    read ??= readFile(fileName, bytes);
    onProgress({ step: "read", done: 0, total: 0 });
    if (!read.ok) return { ok: false, error: read.error };

    const warnings: Warning[] = [...read.warnings];

    // Find every sheet's table first, so building knows how many rows there are.
    const found: (SheetResult | { status: "found"; table: Table; hidden: boolean; preview: PreviewRow[] })[] = [];
    const findProgress = reporter("find", read.sheets.length, onProgress);
    read.sheets.forEach((sheet, i) => {
      const base = { name: sheet.name, hidden: sheet.hidden };
      const choice = choices.sheets?.[sheet.name];
      if (choice?.ignore) {
        found.push({ status: "ignored", ...base });
      } else {
        const key = `${sheet.name}\u0000${choice?.headerRow ?? ""}`;
        const result = tables.get(key) ?? findTable(sheet, choice?.headerRow);
        tables.set(key, result);
        const preview = previews.get(sheet.name) ?? previewRows(sheet);
        previews.set(sheet.name, preview);
        if (result.found) {
          found.push({ status: "found", table: result.table, hidden: sheet.hidden, preview });
          warnings.push(...result.table.warnings);
        } else {
          found.push({ status: "no_table", ...base, message: result.message, preview });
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
      const columns = mapColumns(table, choices.sheets?.[table.sheet]?.columns);

      // Until values are normalized and built into fields (tasks 8–10), every
      // column's raw text stays in extras, under its label. Ignored columns don't.
      for (const row of table.rows) {
        const extras: Record<string, string> = {};
        columns.forEach((c, i) => {
          const value = row.cells[i] ?? "";
          if (value !== "" && !c.ignored) extras[c.label] = value;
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
        preview: f.preview,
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
  };
}

/** How many rows, and cells per row, the header-row choice shows. */
const PREVIEW_ROWS = 20;
const PREVIEW_CELLS = 4;

/** The first filled rows of a sheet, each as its first few filled cells. */
function previewRows(sheet: Sheet): PreviewRow[] {
  const out: PreviewRow[] = [];
  for (let r = 0; r < sheet.rows.length && out.length < PREVIEW_ROWS; r++) {
    const cells = (sheet.rows[r] ?? []).map((c) => c.replace(/\s+/g, " ").trim()).filter(Boolean);
    if (cells.length === 0) continue;
    const text = cells.slice(0, PREVIEW_CELLS).join(" · ");
    out.push({ row: r + 1, text: text.length > 80 ? `${text.slice(0, 79)}…` : text });
  }
  return out;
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
