/**
 * Builds the test files in `fixtures/` that stand in for files we haven't
 * seen. Run with `npm run fixtures`. Both this script and its output are
 * committed, so the files can be rebuilt and reviewed.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as XLSX from "xlsx";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "fixtures");

function save(relPath: string, bytes: Uint8Array): void {
  const path = join(ROOT, relPath);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, bytes);
  console.log(`wrote fixtures/${relPath} (${bytes.length} bytes)`);
}

type SheetSpec = { name: string; cells: Record<string, XLSX.CellObject>; hidden?: 0 | 1 | 2 };

function workbook(sheets: SheetSpec[], date1904 = false): Uint8Array {
  const wb = XLSX.utils.book_new();
  for (const s of sheets) {
    const ws: XLSX.WorkSheet = { ...s.cells };
    const addrs = Object.keys(s.cells).map((a) => XLSX.utils.decode_cell(a));
    if (addrs.length > 0) {
      ws["!ref"] = XLSX.utils.encode_range({
        s: { r: Math.min(...addrs.map((a) => a.r)), c: Math.min(...addrs.map((a) => a.c)) },
        e: { r: Math.max(...addrs.map((a) => a.r)), c: Math.max(...addrs.map((a) => a.c)) },
      });
    }
    XLSX.utils.book_append_sheet(wb, ws, s.name);
  }
  wb.Workbook = {
    WBProps: { date1904 },
    Sheets: sheets.map((s) => ({ name: s.name, Hidden: s.hidden ?? 0 })),
  };
  // Fixed dates in the file's properties, so rebuilding gives the same bytes.
  wb.Props = { CreatedDate: new Date(Date.UTC(2026, 0, 1)), ModifiedDate: new Date(Date.UTC(2026, 0, 1)) };
  const out: unknown = XLSX.write(wb, { type: "array", bookType: "xlsx" });
  if (!(out instanceof ArrayBuffer)) throw new Error("SheetJS did not return an ArrayBuffer");
  return new Uint8Array(out);
}

const text = (v: string): XLSX.CellObject => ({ t: "s", v });
const num = (v: number, z?: string): XLSX.CellObject => (z ? { t: "n", v, z } : { t: "n", v });

/** 3 April 2021 in the 1900 date system. */
const APR_3_2021 = 44289;
/** Days between the 1900 and 1904 systems' day 0. */
const SHIFT_1904 = 1462;

/**
 * One row per case: column A says what the case is, column B holds the cell.
 * The same calendar dates are written in both date systems.
 */
function dateCases(date1904: boolean): Record<string, XLSX.CellObject> {
  const d = (serial1900: number) => (date1904 ? serial1900 - SHIFT_1904 : serial1900);
  const cases: [string, XLSX.CellObject][] = [
    ["date dd/mm/yyyy", num(d(APR_3_2021), "dd/mm/yyyy")],
    ["date m/d/yyyy", num(d(APR_3_2021), "m/d/yyyy")],
    ["date and time, evening", num(d(APR_3_2021) + 0.75, "yyyy-mm-dd hh:mm")],
    ["date and time, 23:59:59", num(d(APR_3_2021) + 86399 / 86400, "d mmm yyyy hh:mm:ss")],
    ["time only", num(0.5, "h:mm")],
    ["long number, General", num(123456789012)],
    ["decimal, 0.0", num(15.6, "0.0")],
    ["decimal, General", num(15.6)],
    ["number with a unit format", num(16, '0" GB"')],
    ["date typed as text", text("03/04/2021")],
    ["boolean", { t: "b", v: true }],
    ["error", { t: "e", v: 0x2a, w: "#N/A" }],
  ];
  if (!date1904) cases.push(["fake leap day 29/02/1900", num(60, "dd/mm/yyyy")]);

  const cells: Record<string, XLSX.CellObject> = { A1: text("Case"), B1: text("Value") };
  cases.forEach(([label, cell], i) => {
    cells[`A${i + 2}`] = text(label);
    cells[`B${i + 2}`] = cell;
  });
  return cells;
}

// Real Excel date cells, 1900 system, plus hidden sheets and a sheet that doesn't start at A1.
save(
  "excel-dates.xlsx",
  workbook([
    { name: "Dates", cells: dateCases(false) },
    { name: "Offset", cells: { C3: text("starts at C3"), D4: text("last cell") } },
    { name: "Lookup", cells: { A1: text("hidden") }, hidden: 1 },
    { name: "Secret", cells: { A1: text("very hidden") }, hidden: 2 },
  ]),
);

// The same dates in the 1904 system, as saved by old Mac Excel.
save("mac-1904.xlsx", workbook([{ name: "Dates", cells: dateCases(true) }], true));

// Files that can't be read.
save("broken/empty.csv", new Uint8Array());
save("broken/empty-workbook.xlsx", workbook([{ name: "Sheet1", cells: {} }]));
save(
  "broken/picture.xlsx",
  new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52]),
);
save("broken/corrupt.xlsx", workbook([{ name: "Sheet1", cells: { A1: text("cut short") } }]).subarray(0, 200));

// A password-protected .xlsx is an OLE container holding EncryptionInfo and
// EncryptedPackage streams. This one has the streams but no real content.
{
  const cfb = XLSX.CFB.utils.cfb_new();
  XLSX.CFB.utils.cfb_add(cfb, "/EncryptionInfo", new Uint8Array([4, 0, 4, 0, 0x40, 0, 0, 0]));
  XLSX.CFB.utils.cfb_add(cfb, "/EncryptedPackage", new Uint8Array(64));
  const out: unknown = XLSX.CFB.write(cfb, { type: "array" });
  if (!(out instanceof Array || out instanceof Uint8Array || out instanceof ArrayBuffer)) {
    throw new Error("CFB.write did not return bytes");
  }
  save("broken/encrypted.xlsx", new Uint8Array(out));
}
