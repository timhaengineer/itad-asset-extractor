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

  it("keeps unmapped and description columns in extras; ignored ones nowhere", () => {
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
