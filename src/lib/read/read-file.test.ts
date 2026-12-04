import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { MAX_FILE_BYTES, readFile } from "./read-file";
import { ReadResult, type Sheet } from "./types";

const FIXTURES = join(__dirname, "..", "..", "..", "fixtures");
/** The brief's sample files live outside the repo, next to it. */
const SAMPLES = join(__dirname, "..", "..", "..", "..", "problem");

const fixture = (rel: string) => new Uint8Array(readFileSync(join(FIXTURES, rel)));
const utf8 = (s: string) => new TextEncoder().encode(s);

function readOk(name: string, bytes: Uint8Array) {
  const result = readFile(name, bytes);
  expect(ReadResult.parse(result)).toEqual(result);
  if (!result.ok) throw new Error(`expected ok, got ${result.error.code}: ${result.error.message}`);
  return result;
}

function readErr(name: string, bytes: Uint8Array) {
  const result = readFile(name, bytes);
  if (result.ok) throw new Error("expected an error");
  expect(result.error.message.length).toBeGreaterThan(20);
  return result.error;
}

/** Cell by 1-based row and column letter, as the user sees it in Excel. */
function cell(sheet: Sheet | undefined, row: number, col: string): string {
  const c = col.charCodeAt(0) - 65;
  return sheet?.rows[row - 1]?.[c] ?? "";
}

function sheetNamed(sheets: Sheet[], name: string): Sheet {
  const s = sheets.find((x) => x.name === name);
  if (!s) throw new Error(`no sheet ${name}`);
  return s;
}

/** Column B of the date fixtures, by the label in column A. */
function byCase(sheet: Sheet): Record<string, string> {
  return Object.fromEntries(sheet.rows.slice(1).map((r) => [r[0] ?? "", r[1] ?? ""]));
}

const EXPECTED_CASES = {
  "date dd/mm/yyyy": "2021-04-03",
  "date m/d/yyyy": "2021-04-03",
  "date and time, evening": "2021-04-03",
  "date and time, 23:59:59": "2021-04-03",
  "time only": "12:00",
  "long number, General": "123456789012",
  "decimal, 0.0": "15.6",
  "decimal, General": "15.6",
  "number with a unit format": "16 GB",
  "date typed as text": "03/04/2021",
  boolean: "TRUE",
  error: "#N/A",
};

describe("real Excel date cells", () => {
  const originalTz = process.env.TZ;
  afterAll(() => {
    process.env.TZ = originalTz;
  });

  describe.each(["Australia/Sydney", "America/Los_Angeles", "UTC"])("in %s time", (tz) => {
    it("1900 system: dates come out as exact ISO dates; other cells as shown", () => {
      process.env.TZ = tz;
      const { sheets } = readOk("excel-dates.xlsx", fixture("excel-dates.xlsx"));
      expect(byCase(sheetNamed(sheets, "Dates"))).toMatchObject(EXPECTED_CASES);
    });

    it("1904 system (old Mac Excel): the same dates", () => {
      process.env.TZ = tz;
      const { sheets } = readOk("mac-1904.xlsx", fixture("mac-1904.xlsx"));
      expect(byCase(sheetNamed(sheets, "Dates"))).toEqual(EXPECTED_CASES);
    });
  });

  it("keeps Excel's fake 29 Feb 1900 as shown, with a warning", () => {
    const { sheets, warnings } = readOk("excel-dates.xlsx", fixture("excel-dates.xlsx"));
    expect(byCase(sheetNamed(sheets, "Dates"))["fake leap day 29/02/1900"]).toBe("29/02/1900");
    expect(warnings).toContainEqual(
      expect.objectContaining({ code: "EXCEL_DATE_INVALID", sheet: "Dates", row: 14, column: "B" }),
    );
  });
});

describe("xlsx sheets", () => {
  const { sheets } = readOk("excel-dates.xlsx", fixture("excel-dates.xlsx"));

  it("reads every sheet, in order, and marks hidden ones", () => {
    expect(sheets.map((s) => [s.name, s.hidden])).toEqual([
      ["Dates", false],
      ["Offset", false],
      ["Lookup", true],
      ["Secret", true],
    ]);
  });

  it("keeps row and column numbers when data doesn't start at A1", () => {
    const offset = sheetNamed(sheets, "Offset");
    expect(cell(offset, 3, "C")).toBe("starts at C3");
    expect(cell(offset, 4, "D")).toBe("last cell");
    expect(offset.rows).toHaveLength(4);
    expect(offset.rows[0]).toEqual([]);
  });

  it("reads uppercase extensions", () => {
    expect(readFile("ASSETS.XLSX", fixture("excel-dates.xlsx")).ok).toBe(true);
  });
});

describe("csv", () => {
  it("keeps every value as typed: dates, leading zeros, numbers, formulas", () => {
    const csv = "Serial,Bought,RAM,Link\n0012,03/04/2021,16384,=HYPERLINK(\"x\")\n";
    const { sheets } = readOk("assets.csv", utf8(csv));
    expect(sheets).toEqual([
      {
        name: "assets",
        hidden: false,
        rows: [
          ["Serial", "Bought", "RAM", "Link"],
          ["0012", "03/04/2021", "16384", '=HYPERLINK("x")'],
        ],
      },
    ]);
  });

  it("handles quoted commas and line breaks", () => {
    const { sheets } = readOk("a.csv", utf8('Desc,Notes\n"Dell, Inc","line 1\nline 2"\n'));
    expect(sheets[0]?.rows[1]).toEqual(["Dell, Inc", "line 1\nline 2"]);
  });

  it.each([
    ["semicolons", "a;b\n1;2\n"],
    ["tabs", "a\tb\n1\t2\n"],
  ])("reads %s as the separator", (_, csv) => {
    expect(readOk("a.csv", utf8(csv)).sheets[0]?.rows).toEqual([
      ["a", "b"],
      ["1", "2"],
    ]);
  });

  it("strips a UTF-8 byte order mark", () => {
    const bytes = new Uint8Array([0xef, 0xbb, 0xbf, ...utf8("Asset Tag,Serial\n")]);
    expect(readOk("a.csv", bytes).sheets[0]?.rows[0]).toEqual(["Asset Tag", "Serial"]);
  });

  it("reads UTF-16 text, as Excel's 'Unicode Text' saves it", () => {
    const s = "Name\tCity\nZoë\tMünchen\n";
    const bytes = new Uint8Array(2 + s.length * 2);
    bytes.set([0xff, 0xfe]);
    for (let i = 0; i < s.length; i++) {
      bytes[2 + i * 2] = s.charCodeAt(i) & 0xff;
      bytes[3 + i * 2] = s.charCodeAt(i) >> 8;
    }
    expect(readOk("a.txt.csv", bytes).sheets[0]?.rows[1]).toEqual(["Zoë", "München"]);
  });

  it("falls back to Windows-1252 for old Excel CSVs, with a warning", () => {
    // "Café,Müller" in Windows-1252: é = 0xE9, ü = 0xFC. Not valid UTF-8.
    const bytes = new Uint8Array([...utf8("Caf"), 0xe9, 0x2c, 0x4d, 0xfc, ...utf8("ller\n")]);
    const { sheets, warnings } = readOk("old.csv", bytes);
    expect(sheets[0]?.rows[0]).toEqual(["Café", "Müller"]);
    expect(warnings).toContainEqual(expect.objectContaining({ code: "CSV_ENCODING_GUESSED" }));
  });

  it("reads a CSV saved with an Excel name, with a warning", () => {
    const { sheets, warnings } = readOk("export.xls", utf8("a,b\n1,2\n"));
    expect(sheets[0]?.rows[1]).toEqual(["1", "2"]);
    expect(warnings).toContainEqual(expect.objectContaining({ code: "FILE_TYPE_MISMATCH" }));
  });

  it("reads an Excel file saved with a .csv name, with a warning", () => {
    const { sheets, warnings } = readOk("export.csv", fixture("excel-dates.xlsx"));
    expect(sheets[0]?.name).toBe("Dates");
    expect(warnings).toContainEqual(expect.objectContaining({ code: "FILE_TYPE_MISMATCH" }));
  });
});

describe("files that can't be read", () => {
  it.each([
    ["empty.csv", "broken/empty.csv", "EMPTY_FILE"],
    ["picture.xlsx", "broken/picture.xlsx", "UNREADABLE"],
    ["corrupt.xlsx", "broken/corrupt.xlsx", "UNREADABLE"],
    ["encrypted.xlsx", "broken/encrypted.xlsx", "ENCRYPTED"],
    ["empty-workbook.xlsx", "broken/empty-workbook.xlsx", "NO_DATA"],
  ])("%s gives %s", (name, rel, code) => {
    expect(readErr(name, fixture(rel)).code).toBe(code);
  });

  it("refuses files over 10 MB before parsing", () => {
    expect(readErr("big.csv", new Uint8Array(MAX_FILE_BYTES + 1)).code).toBe("TOO_LARGE");
    expect(MAX_FILE_BYTES).toBe(10 * 1024 * 1024);
  });

  it.each(["report.pdf", "notes.docx", "photo.png", "no-extension"])("refuses %s by its type", (name) => {
    expect(readErr(name, utf8("a,b\n1,2\n")).code).toBe("UNSUPPORTED_TYPE");
  });

  it("refuses binary bytes with a .csv name", () => {
    expect(readErr("picture.csv", fixture("broken/picture.xlsx")).code).toBe("UNREADABLE");
  });

  it("gives NO_DATA for a CSV with only separators and spaces", () => {
    expect(readErr("blank.csv", utf8(",,\n , ,\n\n")).code).toBe("NO_DATA");
  });
});

describe.skipIf(!existsSync(SAMPLES))("the brief's sample files", () => {
  it("sample_assets_1.xlsx: both sheets, header on row 4", () => {
    const { sheets } = readOk("sample_assets_1.xlsx", new Uint8Array(readFileSync(join(SAMPLES, "sample_assets_1.xlsx"))));
    expect(sheets.map((s) => s.name)).toEqual(["Assets", "Sheet1 (2)"]);
    const assets = sheetNamed(sheets, "Assets");
    expect(cell(assets, 4, "A")).toBe("Device Type");
    expect(cell(assets, 4, "J")).toBe("Location");
    expect(cell(assets, 21, "J")).toBe("15");
  });

  it("sample_assets_2.csv: one sheet named after the file, values as typed", () => {
    const { sheets } = readOk("sample_assets_2.csv", new Uint8Array(readFileSync(join(SAMPLES, "sample_assets_2.csv"))));
    expect(sheets).toHaveLength(1);
    const s = sheets[0];
    expect(s?.name).toBe("sample_assets_2");
    expect(s?.rows[0]).toEqual(["Asset Tag", "Item Description", "Serial No.", "Cost Centre", "Purchased", "Notes"]);
    expect(cell(s, 2, "E")).toBe("12/03/2021");
    expect(cell(s, 11, "C")).toBe("0F9876543210");
    expect(cell(s, 8, "A")).toBe("IT-0007");
    expect(cell(s, 8, "B")).toBe('ASUS ExpertBook B9 i7-1255U/32GB/1TB 14"');
  });
});
