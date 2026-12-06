import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ParseResult, Progress, type SheetResult, type UserChoices } from "./contract";
import { createParseSession, parseFile } from "./pipeline";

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

describe("parseFile", () => {
  it("returns the read error when the whole file can't be read", () => {
    const result = parse("broken.xlsx", bytesOf(join(FIXTURES, "broken/encrypted.xlsx")));
    expect(result).toEqual({ ok: false, error: expect.objectContaining({ code: "ENCRYPTED" }) });
  });

  it("flags a row an unquoted comma has shifted, instead of reading its values as sure", () => {
    const csv = "Serial,Model,RAM,Screen,Notes\n5CG1,Dell Latitude 5420,16GB,15,6,Box 1\n5CG2,HP EliteBook 840,8GB,14,Box 3\n";
    const [shifted, fine] = ok(parse("a.csv", utf8(csv))).assets;
    expect(shifted?.screenInch).toMatchObject({ value: 15, confidence: 0.6 });
    expect(shifted?.notes).toMatchObject({ value: "6", confidence: 0.6 });
    expect(shifted?.warnings).toEqual([expect.objectContaining({ code: "ROW_LONGER_THAN_HEADER", row: 2 })]);
    expect(fine?.screenInch?.confidence).toBe(0.9);
    expect(fine?.warnings).toEqual([]);
  });

  it("makes one asset per data row: mapped columns into fields, the rest in extras", () => {
    const csv = "Serial,,RAM\n7HKQ2M3,Desk 4,16GB\nPF3XA9B1,,8GB\n";
    const r = ok(parse("a.csv", utf8(csv)));
    expect(r.file).toEqual({ name: "a.csv", sizeBytes: csv.length });
    expect(r.assets).toEqual([
      {
        rowRef: { sheet: "a", row: 2 },
        isComputer: true,
        serial: { value: "7HKQ2M3", confidence: 0.95, source: "column", raw: "7HKQ2M3" },
        ramGb: { value: 16, confidence: 0.95, source: "column", raw: "16GB" },
        unreadable: {},
        extras: { "Column B": "Desk 4" },
        // No type and no model to infer one from (task 11).
        warnings: [expect.objectContaining({ code: "TYPE_UNKNOWN", field: "type", row: 2 })],
      },
      {
        rowRef: { sheet: "a", row: 3 },
        isComputer: true,
        serial: { value: "PF3XA9B1", confidence: 0.95, source: "column", raw: "PF3XA9B1" },
        ramGb: { value: 8, confidence: 0.95, source: "column", raw: "8GB" },
        unreadable: {},
        extras: {},
        warnings: [expect.objectContaining({ code: "TYPE_UNKNOWN", field: "type", row: 3 })],
      },
    ]);
    const sheet = tableSheet(r.sheets, "a");
    expect(sheet.columns).toEqual([
      { letter: "A", header: "Serial", label: "Serial", field: "serial", confidence: 0.95, source: "header", samples: ["7HKQ2M3", "PF3XA9B1"] },
      { letter: "B", header: "", label: "Column B", field: null, confidence: 0, source: "none", samples: ["Desk 4"] },
      { letter: "C", header: "RAM", label: "RAM", field: "ramGb", confidence: 0.95, source: "header", samples: ["16GB", "8GB"] },
    ]);
    expect(sheet.assetCount).toBe(2);
  });

  it("reads the other sheets when one has no table, and says why", () => {
    const r = ok(parse("demo.xlsx", bytesOf(join(ROOT, "public/demo.xlsx"))));
    const readMe = r.sheets.find((s) => s.name === "Read me");
    expect(readMe).toEqual({
      status: "no_table",
      name: "Read me",
      hidden: false,
      message: expect.any(String),
      preview: expect.any(Array),
    });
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

  describe("the user's choices", () => {
    const csv = utf8("IT asset list\nSerial,Thing,RAM\n7HKQ2M3,Desk 4,16GB\nPF3XA9B1,Desk 9,8GB\n");

    it("reads from the header row the user picked, trusting it fully", () => {
      const r = ok(parse("a.csv", csv, { sheets: { a: { headerRow: 2 } } }));
      expect(tableSheet(r.sheets, "a")).toMatchObject({ headerRow: 2, headerConfidence: 1, assetCount: 2 });
    });

    it("still stops at a header-like row under a picked header, and says so", () => {
      // Picking the title: the real header below it looks like a second table.
      const r = ok(parse("a.csv", csv, { sheets: { a: { headerRow: 1 } } }));
      expect(tableSheet(r.sheets, "a")).toMatchObject({ headerRow: 1, assetCount: 0 });
      expect(r.warnings).toContainEqual(expect.objectContaining({ code: "SECOND_TABLE", row: 2 }));
    });

    it("drops an ignored column, and keeps a 'none' column as an extra", () => {
      const r = ok(parse("a.csv", csv, { sheets: { a: { columns: { B: "none", C: "ignore" } } } }));
      expect(r.assets[0]?.extras).toEqual({ Thing: "Desk 4" });
      expect(r.assets[0]?.serial?.value).toBe("7HKQ2M3");
      expect(r.assets[0]?.ramGb).toBeUndefined();
      expect(tableSheet(r.sheets, "a").columns[2]).toMatchObject({ field: null, source: "user", ignored: true });
    });

    it("previews the first filled rows, to choose a header from", () => {
      const r = ok(parse("a.csv", csv));
      expect(tableSheet(r.sheets, "a").preview.slice(0, 2)).toEqual([
        { row: 1, text: "IT asset list" },
        { row: 2, text: "Serial · Thing · RAM" },
      ]);
    });

    it("lets a sheet with no table found become one, with a preview to choose from", () => {
      const bytes = bytesOf(join(FIXTURES, "broken/no-table.xlsx"));
      const before = ok(parse("n.xlsx", bytes)).sheets[0];
      expect(before).toMatchObject({ status: "no_table", preview: [{ row: 1 }, { row: 2 }, { row: 4 }] });
      const after = ok(parse("n.xlsx", bytes, { sheets: { "Read me": { headerRow: 1 } } }));
      expect(after.sheets[0]).toMatchObject({ status: "table", headerRow: 1 });
    });
  });

  it("a session gives the same results as parseFile, choice after choice", () => {
    const bytes = bytesOf(join(ROOT, "public/demo.xlsx"));
    const session = createParseSession("demo.xlsx", bytes);
    const runs: UserChoices[] = [
      {},
      { sheets: { Assets: { columns: { D: "serial" } } } },
      { sheets: { Assets: { headerRow: 1 } } },
      { sheets: { "Old list": { ignore: true } } },
      {},
    ];
    for (const choices of runs) expect(session(choices)).toEqual(parseFile("demo.xlsx", bytes, choices));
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
      type: { value: "Laptop" },
      brand: { value: "Dell" },
      model: { value: "Latitude 5420" },
      serial: { value: "7HKQ2M3" },
      cpu: { value: "Intel Core i7-1185G7" },
      ramGb: { value: 16 },
      storage: { value: [{ count: 1, size: 512, unit: "GB", type: "SSD" }] },
      screenInch: { value: 14 },
      extras: {},
    });
    expect(r.summary).toEqual({
      assets: 19,
      computers: 19,
      notComputers: 0,
      needsReview: 0,
      duplicateSerials: 0,
      skippedRows: 5,
      // Sheet1 (2) has no type column: 3 of its 4 types come from its descriptions,
      // and "Lenovo ThinkCentre M720q" is a Desktop by its product line.
      byType: { Laptop: 8, Desktop: 4, Workstation: 2, Server: 4, "Mini PC": 1 },
    });
    // A row with no value columns but two descriptions.
    expect(r.assets.find((a) => a.rowRef.sheet === "Sheet1 (2)")).toMatchObject({
      brand: { value: "Dell", source: "text", confidence: 0.8 },
      model: { value: "Latitude 7400", source: "text", confidence: 0.7 },
      type: { value: "Laptop", source: "text" },
      cpu: { value: "Intel Core i5-8365U", source: "text" },
      ramGb: { value: 8, source: "text", confidence: 0.7 },
      storage: { value: [{ count: 1, size: 256, unit: "GB" }], confidence: 0.7 },
      warnings: [],
    });
  });

  it("multi-sheet.xlsx: a copied sheet is warned about and counted once (SPEC §10)", () => {
    const r = ok(parse("multi-sheet.xlsx", bytesOf(join(FIXTURES, "multi-sheet.xlsx"))));
    expect(tableSheet(r.sheets, "Sheet1 (2)").copyOf).toBe("Sheet1");
    expect(tableSheet(r.sheets, "Sheet1").copyOf).toBeUndefined();
    expect(r.warnings).toContainEqual(expect.objectContaining({ code: "SHEET_COPY", sheet: "Sheet1 (2)" }));
    // 7 in Sheet1, 1 new in its copy, 2 in the hidden Old sheet. The copy's 4 repeats count once.
    expect(r.assets).toHaveLength(7 + 5 + 2);
    expect(r.summary).toEqual({
      assets: 10,
      computers: 9,
      notComputers: 1,
      // The two rows sharing a serial, and the computer with none.
      needsReview: 3,
      duplicateSerials: 1,
      skippedRows: 0,
      byType: { Laptop: 5, Desktop: 2, Monitor: 1, Server: 1, Workstation: 1 },
    });
    const at = (sheet: string, row: number) => r.assets.find((a) => a.rowRef.sheet === sheet && a.rowRef.row === row);
    expect(at("Sheet1", 3)?.warnings).toEqual([
      expect.objectContaining({ code: "DUPLICATE_SERIAL", message: "This serial is also on Sheet1, row 7." }),
    ]);
    expect(at("Sheet1", 8)?.warnings).toEqual([expect.objectContaining({ code: "MISSING_SERIAL" })]);
    // Repeating its source is what a copy does: not a duplicate.
    expect(at("Sheet1 (2)", 3)?.warnings).toEqual([]);
    expect(r.sheets.find((s) => s.name === "Notes")?.status).toBe("no_table");
  });

  it("sample_assets_2.csv: 16 assets, none skipped", () => {
    const r = ok(parse("sample_assets_2.csv", bytesOf(join(SAMPLES, "sample_assets_2.csv"))));
    expect(r.assets).toHaveLength(16);
    expect(r.assets[10]).toMatchObject({
      assetTag: { value: "IT-0011" },
      purchaseDate: { value: "2023-04-04", confidence: 0.95 },
      extras: { "Item Description": "Logitech MX Keys keyboard", "Cost Centre": "SALES" },
    });
    expect(r.assets[10]?.serial).toBeUndefined();
    expect(r.summary.skippedRows).toBe(0);
    // 12/03/2021 and 05/11/2021 could be either order, and no date in the column settles it.
    expect(r.assets[0]?.purchaseDate).toMatchObject({ value: "2021-03-12", confidence: 0.6, note: "Could also be 3 Dec 2021." });
    expect(r.summary.needsReview).toBe(2);
  });
});
