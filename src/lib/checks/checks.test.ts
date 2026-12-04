import { describe, expect, it } from "vitest";
import { Asset, type Extracted } from "../model";
import { assetNeedsReview, runChecks, serialKey } from "./checks";

const ex = <T>(value: T, confidence = 0.95): Extracted<T> => ({ value, confidence, source: "column", raw: String(value) });

function asset(sheet: string, row: number, serial?: string, fields: Partial<Asset> = {}): Asset {
  return Asset.parse({
    rowRef: { sheet, row },
    type: ex("Laptop"),
    ...(serial ? { serial: ex(serial) } : {}),
    ...fields,
  });
}

const codes = (a: Asset) => a.warnings.map((w) => w.code);

describe("serialKey", () => {
  it("compares serials in upper case without spaces, - or .", () => {
    expect(serialKey("5cg-1234 xyz")).toBe(serialKey("5CG1234XYZ"));
    expect(serialKey("AB.12")).toBe("AB12");
  });
});

describe("runChecks: duplicate serials", () => {
  it("warns on each asset with the same serial, naming the others", () => {
    const assets = [asset("Assets", 2, "ABC123"), asset("Assets", 7, "abc-123"), asset("Assets", 8, "XYZ999")];
    const r = runChecks(assets, ["Assets"]);
    expect(assets[0]?.warnings).toEqual([
      expect.objectContaining({ code: "DUPLICATE_SERIAL", field: "serial", sheet: "Assets", row: 2, message: "This serial is also on Assets, row 7." }),
    ]);
    expect(codes(assets[1] as Asset)).toEqual(["DUPLICATE_SERIAL"]);
    expect(codes(assets[2] as Asset)).toEqual([]);
    expect(r.summary.duplicateSerials).toBe(1);
  });
});

describe("runChecks: copied sheets", () => {
  const source = ["S1", "S2", "S3", "S4", "S5"].map((s, i) => asset("Assets", i + 2, s));

  it("a sheet with 3+ serials, 60% or more in an earlier sheet, is a copy", () => {
    const copy = [asset("Assets (2)", 2, "S1"), asset("Assets (2)", 3, "S2"), asset("Assets (2)", 4, "S3"), asset("Assets (2)", 5, "NEW1")];
    const r = runChecks([...source, ...copy], ["Assets", "Assets (2)"]);
    expect(r.copies).toEqual({ "Assets (2)": "Assets" });
    expect(r.warnings).toEqual([
      expect.objectContaining({ code: "SHEET_COPY", sheet: "Assets (2)", message: expect.stringContaining('"Assets (2)" looks like a copy of "Assets"') }),
    ]);
    // A copy repeating its source is not a duplicate; its repeated assets are counted once.
    expect([...source, ...copy].flatMap(codes)).toEqual([]);
    expect(r.summary.assets).toBe(6);
    expect(r.summary.computers).toBe(6);
    expect(r.summary.byType).toEqual({ Laptop: 6 });
    expect(r.summary.duplicateSerials).toBe(0);
  });

  it("under 60% shared is not a copy, and its shared serials are duplicates", () => {
    const other = [asset("Old", 2, "S1"), asset("Old", 3, "N1"), asset("Old", 4, "N2"), asset("Old", 5, "N3")];
    const r = runChecks([...source, ...other], ["Assets", "Old"]);
    expect(r.copies).toEqual({});
    expect(r.warnings).toEqual([]);
    expect(codes(other[0] as Asset)).toEqual(["DUPLICATE_SERIAL"]);
    expect(r.summary.assets).toBe(9);
    expect(r.summary.duplicateSerials).toBe(1);
  });

  it("fewer than 3 serials prove nothing", () => {
    const r = runChecks([...source, asset("Two", 2, "S1"), asset("Two", 3, "S2")], ["Assets", "Two"]);
    expect(r.copies).toEqual({});
  });

  it("only an earlier sheet can be the source", () => {
    const copy = ["S1", "S2", "S3"].map((s, i) => asset("Copy", i + 2, s));
    const r = runChecks([...copy, ...source], ["Copy", "Assets"]);
    expect(r.copies).toEqual({ Assets: "Copy" });
  });
});

describe("runChecks: missing serials", () => {
  it("warns on a computer with no serial, not on a monitor", () => {
    const pc = asset("S", 2);
    const monitor = asset("S", 3, undefined, { type: ex("Monitor"), isComputer: false });
    runChecks([pc, monitor], ["S"]);
    expect(pc.warnings).toEqual([expect.objectContaining({ code: "MISSING_SERIAL", field: "serial", row: 2 })]);
    expect(monitor.warnings).toEqual([]);
  });

  it("a serial it couldn't read is already warned about", () => {
    const a = asset("S", 2, undefined, { unreadable: { serial: "1.23E+11" } });
    runChecks([a], ["S"]);
    expect(codes(a)).toEqual([]);
  });
});

describe("assetNeedsReview", () => {
  it("a value below 0.7, an unreadable value, or any warning", () => {
    expect(assetNeedsReview(asset("S", 2, "A1"))).toBe(false);
    expect(assetNeedsReview(asset("S", 2, "A1", { ramGb: ex(16, 0.6) }))).toBe(true);
    expect(assetNeedsReview(asset("S", 2, "A1", { unreadable: { ramGb: "lots" } }))).toBe(true);
    const warned = asset("S", 2, "A1");
    warned.warnings.push({ code: "TYPE_UNKNOWN", message: "x" });
    expect(assetNeedsReview(warned)).toBe(true);
  });

  it("a value the user set is never flagged", () => {
    expect(assetNeedsReview(asset("S", 2, "A1", { purchaseDate: { value: "2021-03-12", confidence: 0.6, source: "user", raw: "" } }))).toBe(false);
  });
});

describe("summary", () => {
  it("counts by type, Unknown for none, and needs review", () => {
    const a = [asset("S", 2, "A1"), asset("S", 3, "A2", { type: undefined, ramGb: ex(8, 0.6) })];
    const r = runChecks(a, ["S"]);
    expect(r.summary).toMatchObject({ assets: 2, computers: 2, notComputers: 0, needsReview: 1, byType: { Laptop: 1, Unknown: 1 } });
  });
});
