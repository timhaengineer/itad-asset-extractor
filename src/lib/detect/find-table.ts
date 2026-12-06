import type { Warning } from "../model";
import type { Sheet } from "../read/types";
import { hasHeaderWord } from "./header-words";
import type { Column, DataRow, FindTableResult, SkippedRow, Table } from "./types";

/**
 * Finds the table in a sheet: the header row, the data rows under it, and
 * the rows skipped (with a reason for each).
 *
 * The header is the row that looks most like column names: short text cells,
 * several of them words common in asset lists. If two rows look about as
 * good, the first wins, and a later one ends the table as a second table.
 * Scores are ranked rules of thumb, not probabilities.
 */
export function findTable(sheet: Sheet, chosenHeaderRow?: number): FindTableResult {
  const rows = sheet.rows.map((r) => r.map(clean));
  // A row the user picked is trusted as it is; past the end of the sheet, it's ignored.
  if (chosenHeaderRow !== undefined && chosenHeaderRow <= rows.length) {
    return { found: true, table: readTable(sheet.name, rows, chosenHeaderRow - 1, true) };
  }
  const header = chooseHeaderRow(rows);
  if (header !== null) return { found: true, table: readTable(sheet.name, rows, header, false) };

  const headerless = readHeaderless(sheet.name, rows);
  if (headerless) return { found: true, table: headerless };
  return {
    found: false,
    sheet: sheet.name,
    message: `No table was found in "${sheet.name}": no row looks like column names, and no rows look like asset data.`,
  };
}

/** Excel's column letter for a 0-based index: 0 → A, 26 → AA. */
export function columnLetter(index: number): string {
  let n = index + 1;
  let letters = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return letters;
}

// ---------------------------------------------------------------------------
// Scoring rows

/** A share of a row's cells that must be labels for it to be a header. */
const MIN_LABEL_RATIO = 0.6;
/** A row within this share of the best score counts as "about as good". */
const NEAR_BEST = 0.75;
/** A second header must have mostly label cells, to not mistake data for one. */
const SECOND_HEADER_LABEL_RATIO = 0.8;

/** A token mixing letters and digits: "16GB", "i7", "G8", "5CG1234XYZ". Data, not a name. */
const MIXED_TOKEN = /(?=[\p{L}\-]*\p{N})(?=[\p{N}\-]*\p{L})[\p{L}\p{N}\-]+/u;

function clean(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function nonEmpty(row: string[]): string[] {
  return row.filter((c) => c !== "");
}

/** Text that could be a column name: short words, not a value. */
function isLabel(text: string): boolean {
  if (text.length === 0 || text.length > 60) return false;
  if (!/\p{L}/u.test(text)) return false;
  const digits = text.replace(/\D/g, "").length;
  if (digits / text.length >= 0.3) return false;
  return !text.split(/[\s/,;|()]+/).some((t) => MIXED_TOKEN.test(t) && /^[\p{L}\p{N}\-]+$/u.test(t));
}

type RowScore = { cells: number; labels: number; hits: number; score: number };

function scoreRow(row: string[]): RowScore {
  const cells = nonEmpty(row);
  const labels = cells.filter(isLabel);
  const hits = labels.filter(hasHeaderWord).length;
  return { cells: cells.length, labels: labels.length, hits, score: labels.length + 2 * hits };
}

/** Could be a header: mostly labels, and at least one known header word. */
function isCandidate(s: RowScore): boolean {
  return s.cells > 0 && s.hits > 0 && s.labels / s.cells >= MIN_LABEL_RATIO;
}

/** 0-based index of the header row, or null if no row looks like one. */
function chooseHeaderRow(rows: string[][]): number | null {
  const scores = rows.map(scoreRow);
  const adjusted = scores.map((s, i) => {
    if (!isCandidate(s)) return 0;
    // A title just above the real header ("IT asset list" over "Description")
    // can score the same. A header has data under it, not another header.
    const next = scores.slice(i + 1).find((x) => x.cells > 0);
    if (next && isCandidate(next) && next.cells >= s.cells) return s.score / 2;
    return s.score;
  });
  const best = adjusted.reduce((a, b) => Math.max(a, b), 0);
  if (best === 0) return null;
  const index = adjusted.findIndex((score) => score >= best * NEAR_BEST);
  return index === -1 ? null : index;
}

// ---------------------------------------------------------------------------
// Reading the rows

const TOTAL = /^(grand[\s-]*)?(sub[\s-]*)?totals?\b|^(sum|count)\b/i;
const NOTE_PREFIX = /^(note|nb|n\.b\.|comment|please|source|exported|generated|printed|page\b|\*|#|-{2,})/i;

function rowText(row: string[]): string {
  return nonEmpty(row).join(" | ");
}

function sameRow(a: string[], b: string[]): boolean {
  const trim = (r: string[]) => {
    const out = [...r];
    while (out.length > 0 && out[out.length - 1] === "") out.pop();
    return out;
  };
  const x = trim(a);
  const y = trim(b);
  return x.length === y.length && x.every((v, i) => v.toLowerCase() === y[i]?.toLowerCase());
}

function isTotal(row: string[], width: number): boolean {
  const cells = nonEmpty(row);
  const first = cells[0];
  return first !== undefined && TOTAL.test(first) && cells.length <= Math.max(2, width / 2);
}

/**
 * One cell of text in a table of 3 or more columns: a section label
 * ("Sydney office") or a comment. A lone cell with a digit is kept, as it
 * may be a description ("Dell Lat 5420 i7 16GB"), unless it reads as a note.
 */
function isNote(row: string[], width: number): boolean {
  const cells = nonEmpty(row);
  const only = cells[0];
  if (cells.length !== 1 || only === undefined || width < 3) return false;
  return NOTE_PREFIX.test(only) || !/\d/.test(only);
}

function readTable(sheet: string, rows: string[][], headerIndex: number, chosen: boolean): Table {
  const headerCells = rows[headerIndex] ?? [];
  const header = scoreRow(headerCells);
  const headerRow = headerIndex + 1;
  const warnings: Warning[] = [];
  const skipped: SkippedRow[] = [];
  const kept: { row: number; cells: string[] }[] = [];

  rows.slice(0, headerIndex).forEach((r, i) => {
    if (nonEmpty(r).length > 0) skipped.push({ row: i + 1, reason: "above_header", text: rowText(r) });
  });

  const headerWidth = headerCells.length;
  const minSecondHits = Math.max(2, Math.ceil(header.hits / 2));

  for (let i = headerIndex + 1; i < rows.length; i++) {
    const r = rows[i] ?? [];
    const row = i + 1;
    if (nonEmpty(r).length === 0) {
      skipped.push({ row, reason: "blank", text: "" });
      continue;
    }
    if (sameRow(r, headerCells)) {
      skipped.push({ row, reason: "repeated_header", text: rowText(r) });
      continue;
    }
    const s = scoreRow(r);
    if (s.cells >= 2 && s.hits >= minSecondHits && s.labels / s.cells >= SECOND_HEADER_LABEL_RATIO) {
      const range = rows.length > row ? `${row}–${rows.length}` : `${row}`;
      warnings.push({
        code: "SECOND_TABLE",
        message: `Rows ${range} look like a second table, with its own header on row ${row}. Only the first table (from row ${headerRow}) was read. To read the second one, move it to its own sheet.`,
        sheet,
        row,
      });
      break;
    }
    if (isTotal(r, headerWidth)) {
      skipped.push({ row, reason: "total", text: rowText(r) });
      continue;
    }
    if (isNote(r, headerWidth)) {
      skipped.push({ row, reason: "note", text: rowText(r) });
      continue;
    }
    kept.push({ row, cells: r });
  }

  const confident = chosen || header.hits >= 3 || header.hits / header.cells >= 0.5;
  if (!confident) {
    warnings.push({
      code: "HEADER_ROW_UNSURE",
      message: `Row ${headerRow} was taken as the header, but few of its names are usual column names. Check that the columns are right.`,
      sheet,
      row: headerRow,
    });
  }

  return {
    sheet,
    headerRow,
    headerConfidence: chosen ? 1 : confident ? 0.9 : 0.6,
    ...shape(headerCells, kept),
    skipped,
    warnings,
  };
}

/**
 * A sheet with no header row: the table is every row that looks like asset
 * data (has a token like "16GB" or "5CG1234XYZ"). Needs at least two.
 */
function readHeaderless(sheet: string, rows: string[][]): Table | null {
  const kept: { row: number; cells: string[] }[] = [];
  const skipped: SkippedRow[] = [];
  const width = rows.reduce((w, r) => Math.max(w, r.length), 0);

  rows.forEach((r, i) => {
    const row = i + 1;
    const cells = nonEmpty(r);
    if (cells.length === 0) skipped.push({ row, reason: "blank", text: "" });
    else if (isTotal(r, width)) skipped.push({ row, reason: "total", text: rowText(r) });
    else if (isNote(r, width) || !cells.some((c) => MIXED_TOKEN.test(c))) {
      skipped.push({ row, reason: "note", text: rowText(r) });
    } else kept.push({ row, cells: r });
  });
  if (kept.length < 2) return null;

  return {
    sheet,
    headerRow: null,
    headerConfidence: 0.4,
    ...shape([], kept),
    // Blank rows before the first data row are just margin, not worth listing.
    skipped: skipped.filter((s) => s.reason !== "blank" || s.row > (kept[0]?.row ?? 0)),
    warnings: [
      {
        code: "NO_HEADER_ROW",
        message: `No header row was found in "${sheet}", so every column will be matched by what is in it. Check that the columns are right.`,
        sheet,
      },
    ],
  };
}

/** Columns cover the header and every kept row; each row is padded to that width. */
function shape(headerCells: string[], kept: { row: number; cells: string[] }[]): { columns: Column[]; rows: DataRow[] } {
  const lastUsed = (r: string[]) => {
    let n = r.length;
    while (n > 0 && r[n - 1] === "") n--;
    return n;
  };
  const width = kept.reduce((w, k) => Math.max(w, lastUsed(k.cells)), lastUsed(headerCells));
  const columns = Array.from({ length: width }, (_, index) => ({
    index,
    letter: columnLetter(index),
    header: headerCells[index] ?? "",
  }));
  const rows: DataRow[] = kept.map((k) => ({
    row: k.row,
    cells: Array.from({ length: width }, (_, c) => k.cells[c] ?? ""),
  }));
  // Rows longer than the header are flagged only when they are at most half: when most
  // rows use the cells past the header, that is an unnamed column, not a shift.
  const named = lastUsed(headerCells);
  const longer = rows.filter((r, i) => named > 0 && lastUsed(kept[i]?.cells ?? []) > named);
  if (longer.length * 2 <= rows.length) for (const r of longer) r.longerThanHeader = true;
  return { columns, rows };
}
