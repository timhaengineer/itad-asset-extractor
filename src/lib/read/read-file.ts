import * as XLSX from "xlsx";
import type { Warning } from "../model";
import { isDateFormat, serialToIsoDate } from "./excel-date";
import type { ReadError, ReadErrorCode, ReadResult, Sheet } from "./types";

export const MAX_FILE_BYTES = 10 * 1024 * 1024;

const EXCEL_EXTENSIONS = new Set(["xlsx", "xlsm", "xls"]);
const CSV_EXTENSIONS = new Set(["csv"]);

/** How much of a text file is checked for binary content. */
const SNIFF_BYTES = 64 * 1024;

const MESSAGES: Record<ReadErrorCode, string> = {
  EMPTY_FILE: "This file is empty. Check that you picked the right file, or export it again.",
  TOO_LARGE: `This file is over ${MAX_FILE_BYTES / 1024 / 1024} MB. Remove sheets or rows you don't need, or split it into smaller files, then try again.`,
  UNSUPPORTED_TYPE:
    "Only Excel (.xlsx, .xls) and CSV files can be read. In Excel or Google Sheets, use Save As or Download to get one of these.",
  ENCRYPTED:
    "This file is password-protected. Open it in Excel, remove the password (File › Info › Protect Workbook), save it, and upload it again.",
  UNREADABLE:
    "This file can't be read as a spreadsheet. It may be damaged, or not really a spreadsheet. Open it in Excel, save it again as .xlsx or .csv, and upload that.",
  NO_DATA: "This file has no data in it. Check that you picked the right file.",
};

function fail(code: ReadErrorCode): ReadResult {
  const error: ReadError = { code, message: MESSAGES[code] };
  return { ok: false, error };
}

/**
 * Reads an uploaded file into one text grid per sheet.
 *
 * The file's content decides how it is read, not its name: a CSV saved as
 * `.xls` is read as CSV, with a warning. Every cell becomes text as the user
 * sees it, except real Excel date cells, which become exact `yyyy-mm-dd`
 * dates, and General numbers, which are written out in full. CSV values are
 * kept exactly as typed: nothing is turned into a number or date here.
 */
export function readFile(fileName: string, bytes: Uint8Array): ReadResult {
  if (bytes.length === 0) return fail("EMPTY_FILE");
  if (bytes.length > MAX_FILE_BYTES) return fail("TOO_LARGE");

  const ext = /\.([^./\\]+)$/.exec(fileName)?.[1]?.toLowerCase() ?? "";
  const namedExcel = EXCEL_EXTENSIONS.has(ext);
  if (!namedExcel && !CSV_EXTENSIONS.has(ext)) return fail("UNSUPPORTED_TYPE");

  const warnings: Warning[] = [];
  let sheets: Sheet[];

  const container = sniffContainer(bytes);
  if (container) {
    if (!namedExcel) {
      warnings.push({
        code: "FILE_TYPE_MISMATCH",
        message: `"${fileName}" is an Excel file with a .${ext} name. It was read as Excel.`,
      });
    }
    let wb: XLSX.WorkBook;
    try {
      wb = XLSX.read(bytes, { type: "array", cellNF: true, cellDates: false, cellHTML: false, cellFormula: false });
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      // Only an OLE container can hold an encrypted workbook. A damaged zip
      // can also make SheetJS say "encryption", so don't trust that alone.
      if (container === "ole" && /password|encrypt/i.test(message)) return fail("ENCRYPTED");
      return fail("UNREADABLE");
    }
    sheets = workbookSheets(wb, warnings);
  } else {
    const decoded = decodeText(bytes);
    if (!decoded) return fail("UNREADABLE");
    if (decoded.guessed) {
      warnings.push({
        code: "CSV_ENCODING_GUESSED",
        message:
          "This file isn't saved as UTF-8, so it was read as Windows-1252 (older Excel on Windows). If letters like é or ü look wrong, save it from Excel as \"CSV UTF-8\" and upload it again.",
      });
    }
    if (namedExcel) {
      warnings.push({
        code: "FILE_TYPE_MISMATCH",
        message: `"${fileName}" is a text (CSV) file with an Excel name. It was read as CSV.`,
      });
    }
    let wb: XLSX.WorkBook;
    try {
      // raw: keep every value as typed; don't turn text into numbers or dates.
      wb = XLSX.read(decoded.text, { type: "string", raw: true });
    } catch {
      return fail("UNREADABLE");
    }
    const baseName = fileName.replace(/^.*[/\\]/, "").replace(/\.[^.]*$/, "") || "Sheet1";
    sheets = workbookSheets(wb, warnings)
      .slice(0, 1)
      .map((s) => ({ ...s, name: baseName }));
  }

  const hasData = sheets.some((s) => s.rows.some((r) => r.some((c) => c.trim() !== "")));
  if (!hasData) return fail("NO_DATA");
  return { ok: true, sheets, warnings };
}

/** Excel's two file containers: zip (.xlsx, .xlsm) and OLE (.xls, and encrypted .xlsx). */
function sniffContainer(b: Uint8Array): "zip" | "ole" | null {
  if (b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04) return "zip";
  if (b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0) return "ole";
  return null;
}

/**
 * Decodes a text file. UTF-16 with a byte order mark, then UTF-8 (a BOM is
 * dropped), then Windows-1252 as a guess. Returns null for binary content.
 */
function decodeText(b: Uint8Array): { text: string; guessed: boolean } | null {
  if (b[0] === 0xff && b[1] === 0xfe) return { text: new TextDecoder("utf-16le").decode(b), guessed: false };
  if (b[0] === 0xfe && b[1] === 0xff) return { text: new TextDecoder("utf-16be").decode(b), guessed: false };

  const head = b.subarray(0, SNIFF_BYTES);
  // Text has no NUL bytes and few control characters other than tab, CR, LF.
  let control = 0;
  for (const byte of head) {
    if (byte === 0) return null;
    if (byte < 0x20 && byte !== 0x09 && byte !== 0x0a && byte !== 0x0d) control++;
  }
  if (control > head.length / 100) return null;

  try {
    return { text: new TextDecoder("utf-8", { fatal: true }).decode(b), guessed: false };
  } catch {
    return { text: new TextDecoder("windows-1252").decode(b), guessed: true };
  }
}

function isCell(x: unknown): x is XLSX.CellObject {
  return typeof x === "object" && x !== null && "t" in x;
}

function workbookSheets(wb: XLSX.WorkBook, warnings: Warning[]): Sheet[] {
  const date1904 = wb.Workbook?.WBProps?.date1904 === true;
  return wb.SheetNames.map((name, i) => {
    const props = wb.Workbook?.Sheets?.find((s) => s.name === name) ?? wb.Workbook?.Sheets?.[i];
    const ws = wb.Sheets[name];
    return {
      name,
      hidden: (props?.Hidden ?? 0) !== 0,
      rows: ws ? sheetRows(name, ws, date1904, warnings) : [],
    };
  });
}

/**
 * Builds the grid from the cells that exist, not from the sheet's stated
 * range, which can claim far more rows than there are (e.g. A1:XFD1048576).
 */
function sheetRows(sheetName: string, ws: XLSX.WorkSheet, date1904: boolean, warnings: Warning[]): string[][] {
  const rows: string[][] = [];
  for (const addr of Object.keys(ws)) {
    if (addr.startsWith("!")) continue;
    const value: unknown = ws[addr];
    if (!isCell(value)) continue;
    const { r, c } = XLSX.utils.decode_cell(addr);
    const text = cellText(value, date1904, () =>
      warnings.push({
        code: "EXCEL_DATE_INVALID",
        message: `This cell is formatted as a date but holds ${String(value.v)}, which isn't a real date. It was kept as shown: "${value.w ?? ""}".`,
        sheet: sheetName,
        row: r + 1,
        column: XLSX.utils.encode_col(c),
      }),
    );
    if (text === "") continue;
    const row = (rows[r] ??= []);
    row[c] = text;
  }
  // Fill the holes left by missing cells, and drop trailing empty rows.
  const filled = Array.from(rows, (row) => Array.from(row ?? [], (t) => t ?? ""));
  while (filled.length > 0 && filled[filled.length - 1]?.length === 0) filled.pop();
  return filled;
}

function cellText(cell: XLSX.CellObject, date1904: boolean, onBadDate: () => void): string {
  switch (cell.t) {
    case "s":
      return typeof cell.v === "string" ? cell.v : (cell.w ?? "");
    case "b":
      return cell.v === true ? "TRUE" : "FALSE";
    case "e":
      return cell.w ?? "#ERROR!";
    case "n": {
      if (typeof cell.v !== "number") return cell.w ?? "";
      const format = typeof cell.z === "string" ? cell.z : "General";
      if (isDateFormat(format)) {
        const iso = serialToIsoDate(cell.v, date1904);
        if (iso) return iso;
        // A time of day on its own is fine as shown; anything else is a bad date.
        if (cell.v < 0 || cell.v >= 1) onBadDate();
        return cell.w ?? numberText(cell.v);
      }
      // General shows long numbers as 1.23457E+11, losing digits (serials!).
      if (format === "General") return numberText(cell.v);
      return cell.w ?? numberText(cell.v);
    }
    default:
      // "z" (an empty cell with only formatting) and "d" (not produced, as
      // cellDates is off) have no text worth keeping.
      return cell.w ?? "";
  }
}

/** A number in full, as Excel stores it: at most 15 significant digits. */
function numberText(n: number): string {
  return Number.isInteger(n) ? String(n) : String(Number(n.toPrecision(15)));
}
