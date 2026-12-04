import { describe, expect, it } from "vitest";
import { parseFile } from "../pipeline";
import { Asset, type Extracted } from "../model";
import { csvCell, exportName, toCsv, toJson } from "./export";

const ex = <T>(value: T, confidence = 0.95, note?: string): Extracted<T> => ({
  value,
  confidence,
  source: "column",
  raw: String(value),
  ...(note ? { note } : {}),
});
const summary = {
  assets: 1,
  computers: 1,
  notComputers: 0,
  needsReview: 0,
  duplicateSerials: 0,
  skippedRows: 0,
  byType: {},
};

function rows(csv: string): string[] {
  return csv.replace(/^﻿/, "").split("\r\n").filter(Boolean);
}

describe("csvCell", () => {
  it("quotes commas, quotes and line breaks", () => {
    expect(csvCell("plain")).toBe("plain");
    expect(csvCell("a, b")).toBe('"a, b"');
    expect(csvCell('14" screen')).toBe('"14"" screen"');
    expect(csvCell("two\nlines")).toBe('"two\nlines"');
  });

  it.each(["=SUM(A1)", "+1", "-1+2", "@cmd", "\tx", "\rx"])("escapes %j so Excel won't run it", (text) => {
    expect(csvCell(text).replace(/^"|"$/g, "").startsWith("'")).toBe(true);
  });

  it("leaves numbers alone", () => {
    expect(csvCell(-5)).toBe("-5");
    expect(csvCell(16)).toBe("16");
  });
});

describe("exportName", () => {
  it("names files after the upload", () => {
    expect(exportName("assets_FINAL_v3.xlsx", "csv")).toBe("assets_FINAL_v3-assets.csv");
    expect(exportName("list.csv", "json")).toBe("list-assets.json");
    expect(exportName("noext", "csv")).toBe("noext-assets.csv");
  });
});

describe("toCsv", () => {
  const asset = Asset.parse({
    rowRef: { sheet: "Assets", row: 5 },
    type: ex("Laptop"),
    brand: ex("Dell"),
    model: ex("Latitude 5420"),
    productLine: { value: "Latitude", confidence: 0.85, source: "inferred", raw: "Latitude 5420" },
    serial: ex("7HKQ2M3"),
    cpu: ex("Intel Core i5"),
    ramGb: ex(16, 0.6, "A lone size without a marker; taken as RAM."),
    storage: ex([
      { count: 2, size: 1, unit: "TB", type: "SSD" },
      { count: 1, size: 512, unit: "GB" },
    ]),
    screenInch: ex(14),
    purchaseDate: ex("2021-04-03"),
    location: ex('=HYPERLINK("x")'),
    unreadable: { assetTag: "??" },
    extras: { "Cost Centre": "FIN" },
    warnings: [
      { code: "DUPLICATE_SERIAL", message: "This serial is also on Assets, row 7.", field: "serial" },
      { code: "VALUE_UNREADABLE", message: '"??" in column A couldn\'t be read as an asset tag', field: "assetTag" },
    ],
  });

  it("starts with a byte order mark and uses CRLF", () => {
    const csv = toCsv([asset]);
    expect(csv.startsWith("﻿")).toBe(true);
    expect(csv).toContain("\r\n");
  });

  it("has the columns of SPEC §11, then one per extra column", () => {
    expect(rows(toCsv([asset]))[0]).toBe(
      "sheet,row,asset_tag,type,is_computer,brand,model,product_line,serial,cpu,ram_gb,storage,storage_gb,screen_in,purchase_date,assigned_to,location,notes,needs_review,review_notes,extra: Cost Centre",
    );
  });

  it("writes plain values, with what needs review and why", () => {
    const line = rows(toCsv([asset]))[1];
    expect(line).toBe(
      [
        "Assets",
        "5",
        "",
        "Laptop",
        "yes",
        "Dell",
        "Latitude 5420",
        "Latitude",
        "7HKQ2M3",
        "Intel Core i5",
        "16",
        "2 × 1 TB SSD + 512 GB",
        "2512",
        "14",
        "2021-04-03",
        "",
        `"'=HYPERLINK(""x"")"`,
        "",
        "yes",
        `"asset tag: ""??"" in column A couldn't be read as an asset tag; serial: This serial is also on Assets, row 7.; ram: A lone size without a marker; taken as RAM."`,
        "FIN",
      ].join(","),
    );
  });

  it("an asset with nothing to review has needs_review no and empty notes", () => {
    const clean = Asset.parse({ rowRef: { sheet: "S", row: 2 }, type: ex("Monitor"), isComputer: false });
    const cells = rows(toCsv([clean]))[1]?.split(",");
    expect(cells?.[4]).toBe("no");
    expect(cells?.slice(-2)).toEqual(["no", ""]);
  });
});

describe("toJson", () => {
  it("keeps confidence, source, raw and note for every value", () => {
    const asset = Asset.parse({ rowRef: { sheet: "S", row: 2 }, ramGb: ex(16, 0.6, "Guessed.") });
    const json = JSON.parse(toJson("list.csv", summary, [asset]));
    expect(json).toEqual({
      schemaVersion: 1,
      file: { name: "list.csv" },
      summary,
      assets: [
        expect.objectContaining({
          ramGb: { value: 16, confidence: 0.6, source: "column", raw: "16", note: "Guessed." },
        }),
      ],
    });
  });
});

describe("export of a whole file", () => {
  it("has one CSV row per asset, matching the table", () => {
    const csv = "Serial,RAM,Cost Centre\nA1,16GB,FIN\nA2,lots,OPS\n";
    const r = parseFile("a.csv", new TextEncoder().encode(csv));
    if (!r.ok) throw new Error("not ok");
    const lines = rows(toCsv(r.assets));
    expect(lines).toHaveLength(3);
    expect(lines[0]?.endsWith(",extra: Cost Centre")).toBe(true);
    // The unreadable RAM is kept in the notes, never dropped.
    expect(lines[2]).toContain('ram: ""lots"" in column B');
  });
});
