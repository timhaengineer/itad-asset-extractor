import { describe, expect, it } from "vitest";
import {
  Asset,
  Drive,
  Extracted,
  IsoDate,
  REVIEW_THRESHOLD,
  Source,
  Storage,
  Warning,
  needsReview,
} from "./model";
import { z } from "zod";

const rowRef = { sheet: "Sheet1", row: 2 };

describe("Source", () => {
  it("accepts the four kinds", () => {
    for (const s of ["column", "text", "inferred", "user"]) {
      expect(Source.safeParse(s).success).toBe(true);
    }
  });

  it("rejects anything else", () => {
    expect(Source.safeParse("guess").success).toBe(false);
  });
});

describe("Extracted", () => {
  const ExtractedString = Extracted(z.string());

  it("accepts a value with confidence and source", () => {
    const r = ExtractedString.safeParse({ value: "Dell", confidence: 0.95, source: "column", raw: "x" });
    expect(r.success).toBe(true);
  });

  it("keeps an optional note", () => {
    const r = ExtractedString.parse({
      value: "Dell",
      confidence: 0.6,
      source: "inferred",
      raw: "ThinkPad",
      note: "Brand guessed from model name",
    });
    expect(r.note).toBe("Brand guessed from model name");
  });

  it("rejects confidence outside 0–1", () => {
    expect(ExtractedString.safeParse({ value: "x", confidence: 1.2, source: "column", raw: "x" }).success).toBe(false);
    expect(ExtractedString.safeParse({ value: "x", confidence: -0.1, source: "column", raw: "x" }).success).toBe(false);
  });

  it("rejects an unknown source", () => {
    expect(ExtractedString.safeParse({ value: "x", confidence: 0.9, source: "llm", raw: "x" }).success).toBe(false);
  });

  it("needs the raw text", () => {
    expect(ExtractedString.safeParse({ value: "Dell", confidence: 0.95, source: "column" }).success).toBe(false);
  });

  it("checks the value with the inner schema", () => {
    const ExtractedNumber = Extracted(z.number());
    expect(ExtractedNumber.safeParse({ value: "16", confidence: 0.9, source: "column", raw: "x" }).success).toBe(false);
  });
});

describe("needsReview", () => {
  it("uses a threshold of 0.7", () => {
    expect(REVIEW_THRESHOLD).toBe(0.7);
  });

  it("flags values below the threshold", () => {
    expect(needsReview({ value: 16, confidence: 0.69, source: "text", raw: "x" })).toBe(true);
  });

  it("does not flag values at or above the threshold", () => {
    expect(needsReview({ value: 16, confidence: 0.7, source: "text", raw: "x" })).toBe(false);
    expect(needsReview({ value: 16, confidence: 0.95, source: "column", raw: "x" })).toBe(false);
  });

  it("never flags a value the user set", () => {
    expect(needsReview({ value: 16, confidence: 0.1, source: "user", raw: "x" })).toBe(false);
  });
});

describe("IsoDate", () => {
  it("accepts yyyy-mm-dd", () => {
    expect(IsoDate.safeParse("2021-04-03").success).toBe(true);
    expect(IsoDate.safeParse("2024-02-29").success).toBe(true);
  });

  it("rejects other formats", () => {
    expect(IsoDate.safeParse("03/04/2021").success).toBe(false);
    expect(IsoDate.safeParse("2021-4-3").success).toBe(false);
    expect(IsoDate.safeParse("2021-04-03T00:00:00Z").success).toBe(false);
  });

  it("rejects dates that don't exist", () => {
    expect(IsoDate.safeParse("2021-02-30").success).toBe(false);
    expect(IsoDate.safeParse("2023-02-29").success).toBe(false);
    expect(IsoDate.safeParse("2021-13-01").success).toBe(false);
  });
});

describe("Drive", () => {
  it("accepts count, size, unit and optional type", () => {
    expect(Drive.safeParse({ count: 1, size: 512, unit: "GB", type: "SSD" }).success).toBe(true);
    expect(Drive.safeParse({ count: 2, size: 1, unit: "TB" }).success).toBe(true);
    expect(Drive.safeParse({ count: 1, size: 1, unit: "TiB", type: "NVMe" }).success).toBe(true);
  });

  it("rejects an unknown unit or type", () => {
    expect(Drive.safeParse({ count: 1, size: 512, unit: "MB" }).success).toBe(false);
    expect(Drive.safeParse({ count: 1, size: 512, unit: "GB", type: "Floppy" }).success).toBe(false);
  });

  it("rejects a size that is not positive, or a count that is not a whole number above 0", () => {
    expect(Drive.safeParse({ count: 1, size: 0, unit: "GB" }).success).toBe(false);
    expect(Drive.safeParse({ count: 0, size: 1, unit: "TB" }).success).toBe(false);
    expect(Drive.safeParse({ count: 1.5, size: 1, unit: "TB" }).success).toBe(false);
  });
});

describe("Storage", () => {
  it("holds one or more drives: 256GB SSD + 1TB HDD", () => {
    const s = [
      { count: 1, size: 256, unit: "GB", type: "SSD" },
      { count: 1, size: 1, unit: "TB", type: "HDD" },
    ];
    expect(Storage.parse(s)).toEqual(s);
  });

  it("rejects no drives", () => {
    expect(Storage.safeParse([]).success).toBe(false);
  });
});

describe("Warning", () => {
  it("needs a code and message, place is optional", () => {
    expect(Warning.safeParse({ code: "duplicate_serial", message: "Serial seen twice" }).success).toBe(true);
    expect(
      Warning.safeParse({ code: "bad_date", message: "Can't read date", sheet: "Sheet1", row: 4, column: "Purchase" })
        .success,
    ).toBe(true);
    expect(Warning.safeParse({ message: "no code" }).success).toBe(false);
  });
});

describe("Asset", () => {
  it("accepts a full asset from the brief's example", () => {
    const asset = Asset.parse({
      rowRef,
      isComputer: true,
      brand: { value: "Dell", confidence: 0.95, source: "column", raw: "x" },
      model: { value: "Latitude 5420", confidence: 0.95, source: "column", raw: "x" },
      type: { value: "Laptop", confidence: 0.9, source: "inferred", raw: "x" },
      productLine: { value: "Latitude", confidence: 0.9, source: "inferred", raw: "x" },
      cpu: { value: "Intel Core i5-1145G7", confidence: 0.8, source: "text", raw: "x" },
      ramGb: { value: 16, confidence: 0.8, source: "text", raw: "16384 MB", note: "16384 MB converted to 16 GB" },
      storage: { value: [{ count: 1, size: 512, unit: "GB", type: "SSD" }], confidence: 0.8, source: "text", raw: "512GB SSD" },
      screenInch: { value: 14, confidence: 0.8, source: "text", raw: "x" },
      serial: { value: "ABC1234", confidence: 0.95, source: "column", raw: "x" },
      assetTag: { value: "IT-0042", confidence: 0.95, source: "column", raw: "x" },
      purchaseDate: { value: "2021-04-03", confidence: 0.95, source: "column", raw: "x" },
      assignedTo: { value: "Jane Smith", confidence: 0.95, source: "column", raw: "x" },
      location: { value: "Sydney", confidence: 0.95, source: "column", raw: "x" },
      notes: { value: "Battery worn", confidence: 0.95, source: "column", raw: "x" },
      extras: { "Cost Centre": "CC-100" },
      warnings: [],
    });
    expect(asset.ramGb?.value).toBe(16);
    expect(asset.storage?.value[0]?.unit).toBe("GB");
  });

  it("accepts a row with only the row reference", () => {
    const asset = Asset.parse({ rowRef });
    expect(asset.brand).toBeUndefined();
    expect(asset.extras).toEqual({});
    expect(asset.unreadable).toEqual({});
    expect(asset.warnings).toEqual([]);
    expect(asset.isComputer).toBe(true);
  });

  it("keeps raw text it couldn't read, by field", () => {
    const asset = Asset.parse({ rowRef, unreadable: { ramGb: "lots", serial: "1.23457E+11" } });
    expect(asset.unreadable.ramGb).toBe("lots");
    expect(Asset.safeParse({ rowRef, unreadable: { colour: "red" } }).success).toBe(false);
  });

  it("needs a row reference", () => {
    expect(Asset.safeParse({}).success).toBe(false);
  });

  it("rejects a purchase date that is not yyyy-mm-dd", () => {
    const r = Asset.safeParse({
      rowRef,
      purchaseDate: { value: "03/04/2021", confidence: 0.9, source: "column", raw: "x" },
    });
    expect(r.success).toBe(false);
  });

  it("rejects RAM that is not a positive number", () => {
    const r = Asset.safeParse({ rowRef, ramGb: { value: -8, confidence: 0.9, source: "column", raw: "x" } });
    expect(r.success).toBe(false);
  });
});
