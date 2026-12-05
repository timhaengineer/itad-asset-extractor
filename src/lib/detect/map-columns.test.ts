import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ColumnMapping } from "../contract";
import { readFile } from "../read/read-file";
import { findTable } from "./find-table";
import { columnLabels, mapColumns } from "./map-columns";
import type { Table } from "./types";

const FIXTURES = join(__dirname, "..", "..", "..", "fixtures");
const SAMPLES = join(__dirname, "..", "..", "..", "..", "problem");

/** A table from a header and rows, as find table would give it. */
function table(headers: string[] | null, rows: string[][], headerConfidence = 0.9): Table {
  const width = Math.max(headers?.length ?? 0, ...rows.map((r) => r.length));
  const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  return {
    sheet: "S",
    headerRow: headers ? 1 : null,
    headerConfidence: headers ? headerConfidence : 0.4,
    columns: Array.from({ length: width }, (_, i) => ({ index: i, letter: letters[i] ?? "?", header: headers?.[i] ?? "" })),
    rows: rows.map((cells, i) => ({ row: i + 2, cells: Array.from({ length: width }, (_, c) => cells[c] ?? "") })),
    skipped: [],
    warnings: [],
  };
}

function map(t: Table): ColumnMapping[] {
  const result = mapColumns(t);
  for (const m of result) ColumnMapping.parse(m);
  return result;
}

const fields = (m: ColumnMapping[]) => m.map((c) => c.field);
const one = (header: string, values: string[] = []) => map(table([header], values.map((v) => [v])))[0];

function tableFrom(path: string, sheetIndex = 0): Table {
  const r = readFile(path, new Uint8Array(readFileSync(path)));
  if (!r.ok) throw new Error(r.error.message);
  const sheet = r.sheets[sheetIndex];
  if (!sheet) throw new Error("no sheet");
  const found = findTable(sheet);
  if (!found.found) throw new Error(found.message);
  return found.table;
}

describe("columnLabels", () => {
  it("uses the header, 'Column X' when it is empty, and the letter when a header repeats", () => {
    const cols = [
      { letter: "A", header: "Serial" },
      { letter: "B", header: "" },
      { letter: "C", header: "Notes" },
      { letter: "D", header: "notes" },
    ];
    expect(columnLabels(cols)).toEqual(["Serial", "Column B", "Notes", "notes (D)"]);
  });
});

describe("step 1: header names", () => {
  it.each([
    ["Asset Tag", "assetTag"],
    ["Asset #", "assetTag"],
    ["Device Type", "type"],
    ["Make", "brand"],
    ["Manufacturer", "brand"],
    ["Model Name", "model"],
    ["S/N", "serial"],
    ["Serial No.", "serial"],
    ["Service Tag", "serial"],
    ["Processor", "cpu"],
    ["Memory", "ramGb"],
    ["RAM (GB)", "ramGb"],
    ["HDD/SSD", "storage"],
    ["Display", "screenInch"],
    ["Purchased", "purchaseDate"],
    ["Assigned To", "assignedTo"],
    ["Location", "location"],
    ["Notes", "notes"],
    ["Item Description", "description"],
    ["Equipment", "description"],
  ])("%s is %s, an exact match (0.95)", (header, field) => {
    expect(one(header)).toMatchObject({ field, source: "header", confidence: 0.95 });
  });

  it.each([
    ["Seriel Numbr", "serial"],
    ["Modle", "model"],
    ["Proccessor", "cpu"],
    ["Memmory", "ramGb"],
    ["Manufactuer", "brand"],
  ])("%s is %s, a near name (0.85)", (header, field) => {
    expect(one(header)).toMatchObject({ field, source: "fuzzy", confidence: 0.85, note: expect.any(String) });
  });

  it.each([
    ["Primary user", "assignedTo"],
    ["Memory (MB)", "ramGb"],
    ["Purchase date (AU)", "purchaseDate"],
    ["Tag Number", "assetTag"],
  ])("%s contains a name for %s (0.85)", (header, field) => {
    expect(one(header)).toMatchObject({ field, source: "fuzzy", confidence: 0.85 });
  });

  it.each(["CPU / RAM / Disk", "Make/Model", "Specs"])("%s names several fields, so it is a description", (header) => {
    expect(one(header)).toMatchObject({ field: "description", source: "header", confidence: 0.95 });
  });

  it("doesn't match a name in a header that names two fields without a separator", () => {
    expect(one("Storage location")).toMatchObject({ field: null, source: "none" });
  });

  it("doesn't take a short name for a typo of another word", () => {
    expect(one("ROM")).toMatchObject({ field: null });
  });

  it("leaves an unknown header with values that fit nothing unmapped", () => {
    expect(one("Cost Centre", ["FIN", "EXEC", "OPS"])).toMatchObject({ field: null, source: "none", confidence: 0 });
  });
});

describe("step 2: contents", () => {
  const byContent = (values: string[]) => map(table([""], values.map((v) => [v])))[0];

  it.each([
    ["serial", ["7HKQ2M3", "PF3XA9B1", "C02FK8ZTMD6R", "5CG1234XYZ"], 0.7],
    ["assetTag", ["IT-0001", "IT-0002", "IT-0003", "IT-0004"], 0.7],
    ["cpu", ["Intel Core i7-1185G7", "i5-1245U", "Apple M2 Pro", "Xeon Silver 4314"], 0.8],
    ["brand", ["Dell", "HP", "Lenovo", "Apple"], 0.8],
    ["type", ["Laptop", "Desktop PC", "Server", "notebook"], 0.8],
    ["ramGb", ["16GB", "8 GB", "32GB", "16384 MB"], 0.75],
    ["storage", ["512GB SSD", "1TB", "256 GB NVMe", "2x 1TB SSD"], 0.75],
    ["screenInch", ['14"', "15.6 inch", "13.3in", "24-inch"], 0.75],
    ["purchaseDate", ["2021-08-19", "12/03/2021", "3 Apr 2021", "2020-11-02"], 0.6],
    [
      "description",
      ["HP EliteBook 840 G8 / i5 / 16GB / 256GB SSD / 14in", "Dell Lat 5420 i7 16GB", "Apple MacBook Pro 16in M1 Max 64GB 2TB"],
      0.75,
    ],
  ] as const)("values like %s map to it (%d)", (field, values, confidence) => {
    expect(byContent([...values])).toMatchObject({ field, source: "content", confidence, note: expect.any(String) });
  });

  it("takes bare CPU model numbers as a CPU, not a serial", () => {
    expect(byContent(["i5-1145G7", "i7-1265U", "i5-10500", "i7-10700"])).toMatchObject({ field: "cpu", confidence: 0.8 });
  });

  it("maps a CPU column next to a serial column when there is no header row", () => {
    const t = table(null, [
      ["Dell", "7HKQ2M3", "i5-1145G7", "16GB"],
      ["Lenovo", "PF3XA9B1", "i7-1265U", "16GB"],
      ["HP", "4CE0471ABC", "i5-10500", "8GB"],
    ]);
    expect(fields(map(t))).toEqual(["brand", "serial", "cpu", "ramGb"]);
  });

  it("needs 70% of values to fit, ignoring empty ones", () => {
    expect(byContent(["16GB", "8GB", "32GB", "N/A", "", "-", "Sydney"])).toMatchObject({ field: "ramGb" });
    expect(byContent(["16GB", "Sydney", "Melbourne"])).toMatchObject({ field: null });
  });

  it("needs at least two values", () => {
    expect(byContent(["16GB"])).toMatchObject({ field: null });
  });

  it("is unsure between RAM and storage when sizes fit both", () => {
    expect(byContent(["256GB", "384GB", "128 GB"])).toMatchObject({ confidence: 0.6, note: expect.stringMatching(/storage|RAM/) });
  });

  it("maps every column by contents when there is no header row", () => {
    const t = table(null, [
      ["HP EliteBook 840 G8", "5CG1234XYZ", "16GB"],
      ["Dell Latitude 5420", "7HKQ2M3", "8GB"],
      ["Lenovo ThinkPad T14", "PF3XA9B1", "16GB"],
    ]);
    expect(fields(map(t))).toEqual([null, "serial", "ramGb"]);
  });
});

describe("step 3: checks and conflicts", () => {
  it("lowers a header match whose values mostly don't fit", () => {
    expect(one("RAM", ["Sydney", "Melbourne", "16GB"])).toMatchObject({
      field: "ramGb",
      confidence: 0.6,
      note: expect.stringMatching(/don't look like/),
    });
  });

  it("accepts bare numbers and blanks in a header-matched size column", () => {
    expect(one("Display", ['14"', "14", "N/A", "", "15.6 inch"])).toMatchObject({ confidence: 0.95 });
    expect(one("RAM", ["16", "8", "32"])).toMatchObject({ confidence: 0.95 });
  });

  it("keeps the better of two columns for one field, then the leftmost", () => {
    const m = map(table(["Serial", "Seriel"], [["X1", "X2"]]));
    expect(m[0]).toMatchObject({ field: "serial", confidence: 0.95 });
    expect(m[1]).toMatchObject({ field: null, source: "none", note: expect.stringMatching(/column A/) });
    const m2 = map(table(["Serial", "S/N"], [["X1", "X2"]]));
    expect(fields(m2)).toEqual(["serial", null]);
  });

  it("allows several description columns", () => {
    expect(fields(map(table(["Equipment", "Specs"], [["a", "b"]])))).toEqual(["description", "description"]);
  });

  it("caps every mapping at 0.6 when the header row is unsure", () => {
    const m = map(table(["Serial", "RAM"], [["X1", "8GB"]], 0.6));
    expect(m.map((c) => c.confidence)).toEqual([0.6, 0.6]);
    expect(m[0]?.note).toMatch(/header row/);
  });

  it("labels every column", () => {
    expect(map(table(["Serial", "", "notes", "Notes"], [["X1"]])).map((c) => c.label)).toEqual([
      "Serial",
      "Column B",
      "notes",
      "Notes (D)",
    ]);
  });
});

describe("the user's choices", () => {
  const t = () => table(["Serial", "Thing", "RAM"], [["X1", "7HKQ2M3", "8GB"], ["X2", "PF3XA9B1", "16GB"]]);

  it("sets a column's field, fully trusted", () => {
    const m = mapColumns(t(), { B: "serial" });
    expect(m[1]).toMatchObject({ field: "serial", source: "user", confidence: 1 });
  });

  it("wins over an automatic match for the same field", () => {
    const m = mapColumns(t(), { B: "serial" });
    expect(m[0]).toMatchObject({ field: null, source: "none", note: expect.stringMatching(/column B/) });
  });

  it("'none' keeps the column as an extra; 'ignore' drops it", () => {
    const m = mapColumns(t(), { A: "none", C: "ignore" });
    expect(m[0]).toMatchObject({ field: null, source: "user", confidence: 1 });
    expect(m[0]?.ignored).toBeUndefined();
    expect(m[2]).toMatchObject({ field: null, source: "user", ignored: true });
  });

  it("ignores a choice for a column the table doesn't have", () => {
    expect(fields(mapColumns(t(), { Z: "cpu" }))).toEqual(fields(mapColumns(t())));
  });
});

describe("samples", () => {
  it("shows up to 3 different filled values per column", () => {
    const m = map(table(["Make"], [["Dell"], ["Dell"], ["N/A"], ["HP"], ["Lenovo"], ["Apple"]].map((r) => r)));
    expect(m[0]?.samples).toEqual(["Dell", "HP", "Lenovo"]);
  });
});

describe("fixtures", () => {
  it("messy-headers.xlsx: misspelt headers by near name, the empty header left unmapped", () => {
    const m = map(tableFrom(join(FIXTURES, "messy-headers.xlsx")));
    expect(m.map((c) => [c.header, c.field, c.source])).toEqual([
      ["Asset #", "assetTag", "header"],
      ["Manufacturer", "brand", "header"],
      ["Modle", "model", "fuzzy"],
      ["Seriel Numbr", "serial", "fuzzy"],
      ["", null, "none"],
      ["Proccessor", "cpu", "fuzzy"],
      ["Ram", "ramGb", "header"],
      ["Storage", "storage", "header"],
      ["Screen Size", "screenInch", "header"],
    ]);
  });

  it("description-only.csv: one description column", () => {
    expect(fields(map(tableFrom(join(FIXTURES, "description-only.csv"))))).toEqual(["description"]);
  });
});

describe.skipIf(!existsSync(SAMPLES))("the brief's sample files", () => {
  it("sample_assets_1.xlsx, Assets: every column by its header, 0.95", () => {
    const m = map(tableFrom(join(SAMPLES, "sample_assets_1.xlsx"), 0));
    expect(fields(m)).toEqual([
      "type", "brand", "model", "serial", "cpu", "ramGb", "storage", "screenInch", "assignedTo", "location",
    ]);
    expect(m.every((c) => c.source === "header" && c.confidence === 0.95)).toBe(true);
  });

  it("sample_assets_1.xlsx, Sheet1 (2): serial, two descriptions, screen", () => {
    const m = map(tableFrom(join(SAMPLES, "sample_assets_1.xlsx"), 1));
    expect(fields(m)).toEqual(["serial", "description", "description", "screenInch"]);
  });

  it("sample_assets_2.csv: Cost Centre is not a field", () => {
    const m = map(tableFrom(join(SAMPLES, "sample_assets_2.csv")));
    expect(fields(m)).toEqual(["assetTag", "description", "serial", null, "purchaseDate", "notes"]);
    expect(m.find((c) => c.field === "purchaseDate")?.confidence).toBe(0.95);
  });
});
