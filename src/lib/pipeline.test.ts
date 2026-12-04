import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ParseResult, Progress, type SheetResult } from "./contract";
import { columnLabels, parseFile } from "./pipeline";

const ROOT = join(__dirname, "..", "..");
const FIXTURES = join(ROOT, "fixtures");
const SAMPLES = join(ROOT, "..", "problem");

const bytesOf = (path: string) => new Uint8Array(readFileSync(path));
const utf8 = (s: string) => new TextEncoder().encode(s);

/** parseFile, checked against the contract and for plain data (it must survive postMessage and JSON). */
function parse(name: string, bytes: Uint8Array, choices?: Parameters<typeof parseFile>[2]) {
  const result = parseFile(name, bytes, choices);
  expect(ParseResult.parse(result)).toEqual(result);
  expect(JSON.parse(JSON.stringify(result))).toEqual(result);
  return result;
}

function ok(result: ParseResult) {
  if (!result.ok) throw new Error(`expected ok, got ${result.error.code}`);
  return result;
}

function tableSheet(sheets: SheetResult[], name: string) {
  const s = sheets.find((x) => x.name === name);
  if (s?.status !== "table") throw new Error(`${name} is not a table`);
  return s;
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

describe("parseFile", () => {
  it("returns the read error when the whole file can't be read", () => {
    const result = parse("broken.xlsx", bytesOf(join(FIXTURES, "broken/encrypted.xlsx")));
    expect(result).toEqual({ ok: false, error: expect.objectContaining({ code: "ENCRYPTED" }) });
  });

  it("makes one asset per data row, every column kept in extras until columns are mapped", () => {
    const csv = "Serial,,RAM\n7HKQ2M3,Desk 4,16GB\nPF3XA9B1,,8GB\n";
    const r = ok(parse("a.csv", utf8(csv)));
    expect(r.file).toEqual({ name: "a.csv", sizeBytes: csv.length });
    expect(r.assets).toEqual([
      {
        rowRef: { sheet: "a", row: 2 },
        isComputer: true,
        unreadable: {},
        extras: { Serial: "7HKQ2M3", "Column B": "Desk 4", RAM: "16GB" },
        warnings: [],
      },
      {
        rowRef: { sheet: "a", row: 3 },
        isComputer: true,
        unreadable: {},
        extras: { Serial: "PF3XA9B1", RAM: "8GB" },
        warnings: [],
      },
    ]);
    const sheet = tableSheet(r.sheets, "a");
    expect(sheet.columns).toEqual([
      { letter: "A", header: "Serial", label: "Serial", field: null, confidence: 0, source: "none" },
      { letter: "B", header: "", label: "Column B", field: null, confidence: 0, source: "none" },
      { letter: "C", header: "RAM", label: "RAM", field: null, confidence: 0, source: "none" },
    ]);
    expect(sheet.assetCount).toBe(2);
  });

  it("reads the other sheets when one has no table, and says why", () => {
    const r = ok(parse("demo.xlsx", bytesOf(join(ROOT, "public/demo.xlsx"))));
    const readMe = r.sheets.find((s) => s.name === "Read me");
    expect(readMe).toEqual({ status: "no_table", name: "Read me", hidden: false, message: expect.any(String) });
    expect(r.sheets.filter((s) => s.status === "table").length).toBeGreaterThanOrEqual(2);
    expect(r.assets.length).toBeGreaterThan(0);
  });

  it("is ok, with no assets, when no sheet has a table", () => {
    const r = ok(parse("no-table.xlsx", bytesOf(join(FIXTURES, "broken/no-table.xlsx"))));
    expect(r.sheets.map((s) => s.status)).toEqual(["no_table"]);
    expect(r.assets).toEqual([]);
    expect(r.summary.assets).toBe(0);
  });

  it("leaves out a sheet the user ignores", () => {
    const bytes = bytesOf(join(FIXTURES, "excel-dates.xlsx"));
    const r = ok(parse("excel-dates.xlsx", bytes, { sheets: { Dates: { ignore: true } } }));
    expect(r.sheets[0]).toEqual({ status: "ignored", name: "Dates", hidden: false });
    expect(r.assets.some((a) => a.rowRef.sheet === "Dates")).toBe(false);
  });

  it("passes on file and sheet warnings", () => {
    const r = ok(parse("two-tables.xlsx", bytesOf(join(FIXTURES, "two-tables.xlsx"))));
    expect(r.warnings).toContainEqual(expect.objectContaining({ code: "SECOND_TABLE", sheet: "Equipment" }));
    const r2 = ok(parse("export.xls", utf8("Serial,RAM\nX1,8GB\nX2,8GB\n")));
    expect(r2.warnings).toContainEqual(expect.objectContaining({ code: "FILE_TYPE_MISMATCH" }));
  });

  describe("progress", () => {
    const csv = ["Serial,RAM", ...Array.from({ length: 1000 }, (_, i) => `X${i},8GB`)].join("\n");

    function run(bytes: Uint8Array, name = "a.csv") {
      const events: Progress[] = [];
      const result = parseFile(name, bytes, {}, (p) => events.push(Progress.parse(p)));
      return { events, result };
    }

    it("reports each step in order, each starting at 0 and ending done", () => {
      const { events } = run(utf8(csv));
      const steps = events.map((e) => e.step).filter((s, i, a) => s !== a[i - 1]);
      expect(steps).toEqual(["read", "find", "build"]);
      for (const step of steps) {
        const mine = events.filter((e) => e.step === step);
        expect(mine[0]?.done).toBe(0);
        const last = mine[mine.length - 1];
        expect(last?.done).toBe(last?.total);
      }
    });

    it("can't measure reading, so its total is 0; finding counts sheets; building counts rows", () => {
      const { events } = run(utf8(csv));
      expect(events.filter((e) => e.step === "read").every((e) => e.total === 0)).toBe(true);
      expect(events.find((e) => e.step === "find")?.total).toBe(1);
      expect(events.find((e) => e.step === "build")?.total).toBe(1000);
    });

    it("counts up and reports about 100 times a step at most", () => {
      const { events } = run(utf8(csv));
      const build = events.filter((e) => e.step === "build");
      expect(build.length).toBeLessThanOrEqual(102);
      expect(build.every((e, i) => i === 0 || e.done >= (build[i - 1]?.done ?? 0))).toBe(true);
    });

    it("gives the same result with or without a progress callback", () => {
      expect(run(utf8(csv)).result).toEqual(parseFile("a.csv", utf8(csv)));
    });

    it("stops after reading when the file can't be read", () => {
      const { events, result } = run(new Uint8Array(), "empty.csv");
      expect(result.ok).toBe(false);
      expect(events.every((e) => e.step === "read")).toBe(true);
    });
  });

  it("gives the same result for the same input", () => {
    const bytes = bytesOf(join(FIXTURES, "messy-headers.xlsx"));
    expect(parseFile("m.xlsx", bytes)).toEqual(parseFile("m.xlsx", bytes));
  });
});

describe.skipIf(!existsSync(SAMPLES))("the brief's sample files", () => {
  it("sample_assets_1.xlsx: 15 + 4 assets, 5 skipped rows", () => {
    const r = ok(parse("sample_assets_1.xlsx", bytesOf(join(SAMPLES, "sample_assets_1.xlsx"))));
    expect(tableSheet(r.sheets, "Assets")).toMatchObject({ headerRow: 4, assetCount: 15 });
    expect(tableSheet(r.sheets, "Sheet1 (2)")).toMatchObject({ headerRow: 3, assetCount: 4 });
    expect(r.assets[0]).toMatchObject({
      rowRef: { sheet: "Assets", row: 5 },
      extras: { "Device Type": "Laptop", Make: "Dell", "S/N": "7HKQ2M3", Memory: "16GB" },
    });
    expect(r.summary).toEqual({
      assets: 19,
      computers: 19,
      notComputers: 0,
      needsReview: 0,
      duplicateSerials: 0,
      skippedRows: 5,
      byType: { Unknown: 19 },
    });
  });

  it("sample_assets_2.csv: 16 assets, none skipped", () => {
    const r = ok(parse("sample_assets_2.csv", bytesOf(join(SAMPLES, "sample_assets_2.csv"))));
    expect(r.assets).toHaveLength(16);
    expect(r.assets[10]?.extras).toEqual({
      "Asset Tag": "IT-0011",
      "Item Description": "Logitech MX Keys keyboard",
      "Cost Centre": "SALES",
      Purchased: "2023-04-04",
    });
    expect(r.summary.skippedRows).toBe(0);
  });
});
