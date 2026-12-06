import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readFile } from "../read/read-file";
import type { Sheet } from "../read/types";
import { columnLetter, findTable } from "./find-table";
import { FindTableResult, type Table } from "./types";

const FIXTURES = join(__dirname, "..", "..", "..", "fixtures");
const SAMPLES = join(__dirname, "..", "..", "..", "..", "problem");

function sheetsOf(path: string): Sheet[] {
  const r = readFile(path, new Uint8Array(readFileSync(path)));
  if (!r.ok) throw new Error(r.error.message);
  return r.sheets;
}

function sheet(rows: string[][], name = "S"): Sheet {
  return { name, hidden: false, rows };
}

function tableOf(s: Sheet, headerRow?: number): Table {
  const result = findTable(s, headerRow);
  expect(FindTableResult.parse(result)).toEqual(result);
  if (!result.found) throw new Error(`no table: ${result.message}`);
  return result.table;
}

const dataRowNumbers = (t: Table) => t.rows.map((r) => r.row);
const skips = (t: Table) => t.skipped.map((s) => [s.row, s.reason]);

describe("columnLetter", () => {
  it.each([
    [0, "A"],
    [25, "Z"],
    [26, "AA"],
    [701, "ZZ"],
    [702, "AAA"],
  ])("%d is %s", (i, letter) => {
    expect(columnLetter(i)).toBe(letter);
  });
});

describe("finding the header row", () => {
  it("picks a header below a title block", () => {
    const t = tableOf(
      sheet([
        ["Asset register"],
        ["Exported 03/09/2026"],
        [],
        ["Serial", "Make", "Model", "RAM"],
        ["7HKQ2M3", "Dell", "Latitude 5420", "16GB"],
      ]),
    );
    expect(t.headerRow).toBe(4);
    expect(t.columns.map((c) => c.header)).toEqual(["Serial", "Make", "Model", "RAM"]);
    expect(t.headerConfidence).toBeGreaterThanOrEqual(0.7);
    expect(skips(t)).toEqual([
      [1, "above_header"],
      [2, "above_header"],
    ]);
  });

  it("finds a header made only of misspelt words if some are right", () => {
    const t = tableOf(
      sheet([
        ["Seriel", "Modle", "Memmory", "Storage"],
        ["7HKQ2M3", "Latitude 5420", "16GB", "512GB"],
      ]),
    );
    expect(t.headerRow).toBe(1);
  });

  it("is less sure, and says so, when only one header name is known", () => {
    const t = tableOf(
      sheet([
        ["Thing", "Whatsit", "Gizmo", "Model"],
        ["7HKQ2M3", "Latitude 5420", "16GB", "x"],
      ]),
    );
    expect(t.headerRow).toBe(1);
    expect(t.headerConfidence).toBeLessThan(0.7);
    expect(t.warnings).toContainEqual(expect.objectContaining({ code: "HEADER_ROW_UNSURE", row: 1 }));
  });

  it("prefers the header row over a title that also has a header word", () => {
    const t = tableOf(sheet([["IT asset list"], ["Description"], ["Dell Lat 5420 i7 16GB"], ["HP EliteBook 840 G8"]]));
    expect(t.headerRow).toBe(2);
  });

  it("cleans header text: trims and joins lines", () => {
    const t = tableOf(sheet([["  Serial\nNumber ", "RAM"], ["X1", "8GB"]]));
    expect(t.columns.map((c) => c.header)).toEqual(["Serial Number", "RAM"]);
  });

  it("reads a file with no header row, and warns", () => {
    const t = tableOf(
      sheet([
        ["HP EliteBook 840 G8", "5CG1234XYZ", "16GB"],
        ["Dell Latitude 5420", "7HKQ2M3", "8GB"],
      ]),
    );
    expect(t.headerRow).toBeNull();
    expect(t.columns.map((c) => c.header)).toEqual(["", "", ""]);
    expect(dataRowNumbers(t)).toEqual([1, 2]);
    expect(t.warnings).toContainEqual(expect.objectContaining({ code: "NO_HEADER_ROW" }));
  });
});

describe("reading the rows under the header", () => {
  it("keeps data rows, padded to the table's width", () => {
    const t = tableOf(sheet([["Serial", "Model", "RAM"], ["X1"], ["X2", "Latitude 5420", "8GB"]]));
    expect(t.rows).toEqual([
      { row: 2, cells: ["X1", "", ""] },
      { row: 3, cells: ["X2", "Latitude 5420", "8GB"] },
    ]);
  });

  it("keeps a column that has data but no header, and names nothing", () => {
    const t = tableOf(sheet([["Serial", "", "RAM"], ["X1", "Desk 4", "8GB", "extra"]]));
    expect(t.columns).toEqual([
      { index: 0, letter: "A", header: "Serial" },
      { index: 1, letter: "B", header: "" },
      { index: 2, letter: "C", header: "RAM" },
      { index: 3, letter: "D", header: "" },
    ]);
    expect(t.rows[0]?.cells).toEqual(["X1", "Desk 4", "8GB", "extra"]);
  });

  it.each(["Total", "TOTAL", "Totals", "Subtotal", "Sub-total", "Grand Total", "Total:", "Sum", "Count"])(
    "skips a %s row",
    (label) => {
      const t = tableOf(sheet([["Serial", "Model", "RAM"], ["X1", "M", "8GB"], [label, "", "1"]]));
      expect(skips(t)).toEqual([[3, "total"]]);
    },
  );

  it("doesn't take an asset for a total because a cell says total", () => {
    const t = tableOf(sheet([["Serial", "Model", "Notes"], ["X1", "Latitude 5420", "Total loss, water damage"]]));
    expect(dataRowNumbers(t)).toEqual([2]);
  });

  it("skips blank rows inside the table and keeps reading", () => {
    const t = tableOf(sheet([["Serial", "RAM"], ["X1", "8GB"], [], ["  ", ""], ["X2", "16GB"]]));
    expect(dataRowNumbers(t)).toEqual([2, 5]);
    expect(skips(t)).toEqual([
      [3, "blank"],
      [4, "blank"],
    ]);
  });

  it("skips a lone section label or comment, but keeps a lone description", () => {
    const t = tableOf(
      sheet([
        ["Serial", "Description", "RAM"],
        ["Sydney office"],
        ["Note: 2 laptops on loan"],
        ["", "Dell Lat 5420 i7 16GB"],
      ]),
    );
    expect(skips(t)).toEqual([
      [2, "note"],
      [3, "note"],
    ]);
    expect(dataRowNumbers(t)).toEqual([4]);
  });

  it("keeps every row of a one-column table", () => {
    const t = tableOf(sheet([["Description"], ["MacBook Air"], ["Dell Lat 5420 i7 16GB"]]));
    expect(dataRowNumbers(t)).toEqual([2, 3]);
  });

  it("skips a repeated header and keeps reading", () => {
    const h = ["Serial", "Model", "RAM"];
    const t = tableOf(sheet([h, ["X1", "M", "8GB"], [...h], ["X2", "M", "8GB"]]));
    expect(dataRowNumbers(t)).toEqual([2, 4]);
    expect(skips(t)).toEqual([[3, "repeated_header"]]);
  });

  it("stops at a second table, with a warning", () => {
    const t = tableOf(
      sheet([
        ["Serial", "Model", "RAM"],
        ["X1", "M", "8GB"],
        [],
        ["Serial", "Monitor Model", "Size", "Location"],
        ["CN1", "P2422H", "24in", "Sydney"],
      ]),
    );
    expect(dataRowNumbers(t)).toEqual([2]);
    expect(t.columns).toHaveLength(3);
    expect(t.warnings).toContainEqual(expect.objectContaining({ code: "SECOND_TABLE", row: 4 }));
  });

  it("doesn't take a data row with a few header words for a second table", () => {
    const t = tableOf(
      sheet([
        ["Asset Tag", "Serial", "Model", "CPU", "RAM", "Location", "Notes"],
        ["A1", "X1", "Latitude 5420", "i5", "8GB", "Storage room", "RAM upgrade due"],
        ["A2", "X2", "Latitude 5420", "i5", "8GB", "Sydney", ""],
      ]),
    );
    expect(dataRowNumbers(t)).toEqual([2, 3]);
    expect(t.warnings).toEqual([]);
  });
});

describe("rows longer than the header", () => {
  const header = ["Serial", "Model", "RAM", "Screen"];
  const flagged = (t: Table) => t.rows.filter((r) => r.longerThanHeader).map((r) => r.row);

  it("flags a row with cells past the header's last name, as an unquoted comma makes", () => {
    const t = tableOf(sheet([header, ["5CG1", "Latitude 5420", "16GB", "15", "6"], ["5CG2", "EliteBook 840", "8GB", "14"]]));
    expect(flagged(t)).toEqual([2]);
  });

  it("takes cells past the header in most rows as an unnamed column, not a shift", () => {
    const t = tableOf(
      sheet([header, ["5CG1", "Latitude 5420", "16GB", "14", "Desk 4"], ["5CG2", "EliteBook 840", "8GB", "14", "Desk 5"], ["5CG3", "ThinkPad T14", "16GB", "14"]]),
    );
    expect(flagged(t)).toEqual([]);
  });

  it("doesn't flag rows when the sheet has no header row", () => {
    const t = tableOf(sheet([["5CG1", "16GB"], ["5CG2", "8GB", "SSD 256GB"], ["5CG3", "8GB"]]));
    expect(flagged(t)).toEqual([]);
  });
});

describe("a header row chosen by the user", () => {
  const rows = [["Asset register"], ["Serial", "Model"], ["X1", "Latitude 5420"], ["X2", "EliteBook 840"]];

  it("uses that row, fully trusted, with no unsure warning", () => {
    const t = tableOf(sheet([["Thing", "Gizmo"], ["7HKQ2M3", "16GB"], ["PF3XA9B1", "8GB"]]), 1);
    expect(t.headerRow).toBe(1);
    expect(t.headerConfidence).toBe(1);
    expect(t.warnings).toEqual([]);
  });

  it("can pick a row the app didn't, even the title", () => {
    const t = tableOf(sheet(rows), 1);
    expect(t.headerRow).toBe(1);
    expect(t.columns.map((c) => c.header)).toEqual(["Asset register"]);
  });

  it("turns a sheet with no table found into a table", () => {
    const s = sheet([["Kept by the finance team."], ["Who", "Where"], ["Sam", "Level 2"]]);
    expect(findTable(s).found).toBe(false);
    expect(tableOf(s, 2).rows.map((r) => r.row)).toEqual([3]);
  });

  it("falls back to finding the header when the row is past the end of the sheet", () => {
    expect(tableOf(sheet(rows), 99).headerRow).toBe(2);
  });
});

describe("sheets without a table", () => {
  it.each([
    ["empty", []],
    ["only blank rows", [[], [""]]],
    ["only sentences", [["Kept by the finance team."], ["Please do not edit it."]]],
  ])("%s: not found, with a reason", (_, rows) => {
    const result = findTable(sheet(rows, "Notes"));
    expect(result).toEqual({ found: false, sheet: "Notes", message: expect.stringMatching(/.{20,}/) });
  });
});

describe("fixtures", () => {
  it("messy-headers.xlsx: header on row 6, every skip has its reason", () => {
    const [s] = sheetsOf(join(FIXTURES, "messy-headers.xlsx"));
    if (!s) throw new Error("no sheet");
    const t = tableOf(s);
    expect(t.headerRow).toBe(6);
    expect(t.columns.map((c) => c.header)).toEqual([
      "Asset #", "Manufacturer", "Modle", "Seriel Numbr", "", "Proccessor", "Ram", "Storage", "Screen Size",
    ]);
    expect(dataRowNumbers(t)).toEqual([7, 8, 10, 13]);
    expect(skips(t)).toEqual([
      [1, "above_header"],
      [2, "above_header"],
      [4, "above_header"],
      [9, "note"],
      [11, "blank"],
      [12, "repeated_header"],
      [14, "total"],
      [15, "note"],
      [16, "total"],
    ]);
    expect(t.skipped.find((x) => x.row === 15)?.text).toBe("Note: A-104 is on order");
    expect(t.warnings).toEqual([]);
  });

  it("two-tables.xlsx: reads the first table and warns about the second", () => {
    const [s] = sheetsOf(join(FIXTURES, "two-tables.xlsx"));
    if (!s) throw new Error("no sheet");
    const t = tableOf(s);
    expect(t.headerRow).toBe(1);
    expect(dataRowNumbers(t)).toEqual([2, 3, 4]);
    expect(skips(t)).toEqual([
      [5, "blank"],
      [6, "note"],
    ]);
    expect(t.warnings).toEqual([
      expect.objectContaining({ code: "SECOND_TABLE", sheet: "Equipment", row: 7, message: expect.stringContaining("7–9") }),
    ]);
  });

  it("description-only.csv: one column, header on row 1", () => {
    const [s] = sheetsOf(join(FIXTURES, "description-only.csv"));
    if (!s) throw new Error("no sheet");
    const t = tableOf(s);
    expect(t.headerRow).toBe(1);
    expect(t.columns.map((c) => c.header)).toEqual(["Description"]);
    expect(dataRowNumbers(t)).toEqual([2, 3, 4, 5]);
  });

  it("broken/no-table.xlsx: no table found", () => {
    const [s] = sheetsOf(join(FIXTURES, "broken/no-table.xlsx"));
    if (!s) throw new Error("no sheet");
    expect(findTable(s).found).toBe(false);
  });
});

describe.skipIf(!existsSync(SAMPLES))("the brief's sample files", () => {
  it("sample_assets_1.xlsx, Assets: header on row 4, title, blank and total rows skipped", () => {
    const sheets = sheetsOf(join(SAMPLES, "sample_assets_1.xlsx"));
    const t = tableOf(sheets[0] ?? sheet([]));
    expect(t.headerRow).toBe(4);
    expect(t.headerConfidence).toBeGreaterThanOrEqual(0.7);
    expect(t.columns).toHaveLength(10);
    expect(dataRowNumbers(t)).toEqual([5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19]);
    expect(skips(t)).toEqual([
      [1, "above_header"],
      [2, "above_header"],
      [20, "blank"],
      [21, "total"],
    ]);
    expect(t.warnings).toEqual([]);
  });

  it("sample_assets_1.xlsx, Sheet1 (2): header on row 3", () => {
    const sheets = sheetsOf(join(SAMPLES, "sample_assets_1.xlsx"));
    const t = tableOf(sheets[1] ?? sheet([]));
    expect(t.headerRow).toBe(3);
    expect(t.columns.map((c) => c.header)).toEqual(["Serial", "Equipment", "CPU / RAM / Disk", "Screen"]);
    expect(dataRowNumbers(t)).toEqual([4, 5, 6, 7]);
    expect(skips(t)).toEqual([[1, "above_header"]]);
  });

  it("sample_assets_2.csv: header on row 1, all 16 rows kept", () => {
    const [s] = sheetsOf(join(SAMPLES, "sample_assets_2.csv"));
    const t = tableOf(s ?? sheet([]));
    expect(t.headerRow).toBe(1);
    expect(t.columns.map((c) => c.header)).toEqual([
      "Asset Tag", "Item Description", "Serial No.", "Cost Centre", "Purchased", "Notes",
    ]);
    expect(t.rows).toHaveLength(16);
    expect(t.skipped).toEqual([]);
    expect(t.warnings).toEqual([]);
  });
});
