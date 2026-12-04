import { describe, expect, it } from "vitest";
import type { ColumnMapping } from "../contract";
import type { Field } from "../model";
import { Asset } from "../model";
import { buildAsset, columnContext } from "./build";

function col(letter: string, header: string, field: Field | null, confidence = 0.95, extra: Partial<ColumnMapping> = {}): ColumnMapping {
  return {
    letter,
    header,
    label: header || `Column ${letter}`,
    field,
    confidence,
    source: field ? "header" : "none",
    samples: [],
    ...extra,
  };
}

function build(columns: ColumnMapping[], cells: string[], rows: string[][] = [cells], dateOrders = {}) {
  const ctx = columnContext("S", columns, rows, dateOrders);
  const asset = buildAsset({ row: 5, cells }, columns, ctx.context);
  expect(Asset.parse(asset)).toEqual(asset);
  return { asset, warnings: ctx.warnings };
}

describe("buildAsset from columns", () => {
  it("normalizes each mapped column into its field, keeping the raw text", () => {
    const { asset } = build(
      [col("A", "Make", "brand"), col("B", "Model", "model"), col("C", "Memory", "ramGb"), col("D", "Disk", "storage")],
      ["Dell Inc.", "Dell Latitude 5420", "16384 MB", "512GB SSD"],
    );
    expect(asset.rowRef).toEqual({ sheet: "S", row: 5 });
    expect(asset.brand).toEqual({ value: "Dell", confidence: 0.95, source: "column", raw: "Dell Inc." });
    expect(asset.model).toEqual({ value: "Latitude 5420", confidence: 0.95, source: "column", raw: "Dell Latitude 5420" });
    expect(asset.ramGb).toEqual({ value: 16, confidence: 0.95, source: "column", raw: "16384 MB" });
    expect(asset.storage?.value).toEqual([{ count: 1, size: 512, unit: "GB", type: "SSD" }]);
  });

  it("takes the lowest confidence: the column's match or the value's own limit", () => {
    const { asset } = build([col("A", "RAM", "ramGb", 0.85), col("B", "CPU", "cpu", 0.6)], ["16", "i5"]);
    expect(asset.ramGb).toMatchObject({ value: 16, confidence: 0.8, note: "No unit; GB assumed." });
    expect(asset.cpu).toMatchObject({ value: "Intel Core i5", confidence: 0.6, note: expect.stringMatching(/column match/i) });
  });

  it("uses a unit in the header", () => {
    expect(build([col("A", "RAM (GB)", "ramGb")], ["16"]).asset.ramGb).toMatchObject({ value: 16, confidence: 0.95 });
  });

  it("keeps a value it can't read, with a warning, and leaves the field empty", () => {
    const { asset } = build([col("C", "RAM", "ramGb")], ["lots"]);
    expect(asset.ramGb).toBeUndefined();
    expect(asset.unreadable).toEqual({ ramGb: "lots" });
    expect(asset.warnings).toEqual([
      expect.objectContaining({ code: "VALUE_UNREADABLE", sheet: "S", row: 5, column: "C", message: expect.stringContaining("lots") }),
    ]);
  });

  it("leaves empty values out, with no warning", () => {
    const { asset } = build([col("A", "RAM", "ramGb"), col("B", "Screen", "screenInch")], ["N/A", "-"]);
    expect(asset.ramGb).toBeUndefined();
    expect(asset.screenInch).toBeUndefined();
    expect(asset.warnings).toEqual([]);
  });

  it("keeps unmapped columns in extras, and description text too; ignored ones nowhere", () => {
    const { asset } = build(
      [col("A", "Cost Centre", null), col("B", "Item Description", "description"), col("C", "Junk", null, 1, { ignored: true, source: "user" })],
      ["FIN", "HP EliteBook 840 G8", "x"],
    );
    expect(asset.extras).toEqual({ "Cost Centre": "FIN", "Item Description": "HP EliteBook 840 G8" });
  });
});

describe("dates, per column", () => {
  const date = col("E", "Purchased", "purchaseDate");

  it("reads day first when another date in the column shows it", () => {
    const rows = [["12/03/2021"], ["25/03/2021"]];
    const { asset } = build([date], ["12/03/2021"], rows);
    expect(asset.purchaseDate).toMatchObject({ value: "2021-03-12", confidence: 0.9 });
  });

  it("flags a date nothing settles", () => {
    const { asset } = build([date], ["12/03/2021"], [["12/03/2021"], ["2021-08-19"]]);
    expect(asset.purchaseDate).toMatchObject({ value: "2021-03-12", confidence: 0.6, note: "Could also be 3 Dec 2021." });
  });

  it("follows the user's order, as the user's value", () => {
    const { asset } = build([date], ["12/03/2021"], [["12/03/2021"]], { E: "mdy" });
    expect(asset.purchaseDate).toMatchObject({ value: "2021-12-03", source: "user", confidence: 0.95 });
  });

  it("warns once per column whose dates are written both ways", () => {
    const { warnings } = build([date], ["12/03/2021"], [["25/03/2021"], ["03/25/2021"]]);
    expect(warnings).toEqual([expect.objectContaining({ code: "DATE_ORDER_CONFLICT", sheet: "S", column: "E" })]);
  });
});

describe("buildAsset with a description column (SPEC §8)", () => {
  const desc = col("B", "Item Description", "description");

  it("fills fields from the description, as source text, at most 0.8", () => {
    const { asset } = build([desc], ["HP EliteBook 840 G8 / i5 / 16GB / 256GB SSD / 14in"]);
    expect(asset.brand).toMatchObject({ value: "HP", source: "text", confidence: 0.8, raw: "HP" });
    expect(asset.cpu).toMatchObject({ value: "Intel Core i5", confidence: 0.8 });
    expect(asset.ramGb).toMatchObject({ value: 16, confidence: 0.7, raw: "16GB" });
    expect(asset.storage).toMatchObject({ value: [{ count: 1, size: 256, unit: "GB", type: "SSD" }], confidence: 0.8 });
    expect(asset.screenInch).toMatchObject({ value: 14, confidence: 0.8 });
    expect(asset.ramGb?.note).toMatch(/column B/);
  });

  it("a model from leftover text: 0.7 with a brand, else 0.6", () => {
    expect(build([desc], ["HP EliteBook 840 G8"]).asset.model).toMatchObject({ value: "EliteBook 840 G8", confidence: 0.7 });
    expect(build([desc], ["EliteBook 840 G8 i5"]).asset.model).toMatchObject({ value: "EliteBook 840 G8", confidence: 0.6 });
  });

  it("is never surer than the description column's own match", () => {
    const { asset } = build([col("B", "", "description", 0.6, { source: "content" })], ["Dell OptiPlex 7090 16GB RAM"]);
    expect(asset.ramGb).toMatchObject({ value: 16, confidence: 0.6 });
  });

  it("a column and the description agree: the column's value, unchanged", () => {
    const { asset } = build([col("A", "RAM", "ramGb"), col("C", "CPU", "cpu"), desc], ["16 GB", "i5", "HP EliteBook 840 G8 i5-1145G7 16GB RAM"]);
    expect(asset.ramGb).toMatchObject({ value: 16, source: "column", confidence: 0.95 });
    // `Intel Core i5` and `Intel Core i5-1145G7` agree: one says more than the other.
    expect(asset.cpu).toMatchObject({ value: "Intel Core i5", source: "column", confidence: 0.95 });
    expect(asset.warnings).toEqual([]);
  });

  it("they disagree: the column's value, capped at 0.6, with VALUE_CONFLICT on the field", () => {
    const { asset } = build([col("A", "RAM", "ramGb"), desc], ["16 GB", "Dell Latitude 5420 8GB RAM"]);
    expect(asset.ramGb).toMatchObject({ value: 16, source: "column", confidence: 0.6, note: expect.stringMatching(/description says 8 GB/) });
    expect(asset.warnings).toEqual([
      expect.objectContaining({
        code: "VALUE_CONFLICT",
        field: "ramGb",
        row: 5,
        column: "A",
        message: "The RAM column says 16 GB; the description says 8 GB.",
      }),
    ]);
  });

  it("types in the same group don't conflict", () => {
    const { asset } = build([col("A", "Type", "type"), desc], ["Workstation", "Dell Precision 3660 Tower"]);
    expect(asset.type).toMatchObject({ value: "Workstation", confidence: 0.95 });
    expect(asset.warnings).toEqual([]);
  });

  it("a column value it couldn't read is filled from the description, and still warned", () => {
    const { asset } = build([col("A", "RAM", "ramGb"), desc], ["lots", "Dell Latitude 5420 16GB RAM"]);
    // The column says something it couldn't read, so nothing backs the description's value: 0.6.
    expect(asset.ramGb).toMatchObject({
      value: 16,
      source: "text",
      confidence: 0.6,
      note: expect.stringContaining('The RAM column says "lots", which couldn\'t be read.'),
    });
    expect(asset.unreadable).toEqual({ ramGb: "lots" });
    expect(asset.warnings.map((w) => w.code)).toEqual(["VALUE_UNREADABLE"]);
  });

  it("a size it left out is warned, not guessed", () => {
    const { asset } = build([desc], ["Dell OptiPlex 7090 96GB"]);
    expect(asset.ramGb).toBeUndefined();
    expect(asset.storage).toBeUndefined();
    expect(asset.warnings).toEqual([expect.objectContaining({ code: "SIZE_UNCLEAR", column: "B", message: expect.stringContaining("96GB") })]);
  });

  it("an ignored description column is not read", () => {
    const { asset } = build([col("B", "Item Description", "description", 1, { ignored: true, source: "user" })], ["Dell Latitude 5420 16GB RAM"]);
    expect(asset.ramGb).toBeUndefined();
  });

  it("warnings on a value say which field", () => {
    const { asset } = build([col("C", "RAM", "ramGb")], ["lots"]);
    expect(asset.warnings[0]?.field).toBe("ramGb");
  });
});
