import { describe, expect, it } from "vitest";
import { fieldValue } from "./format";
import type { Asset } from "./model";

const base: Asset = { rowRef: { sheet: "S", row: 2 }, isComputer: true, unreadable: {}, extras: {}, warnings: [] };
const ex = <T>(value: T, raw = "x") => ({ value, confidence: 0.95, source: "column" as const, raw });

describe("fieldValue, for the table", () => {
  it("formats each field as SPEC §12 shows", () => {
    const a: Asset = {
      ...base,
      ramGb: ex(16),
      storage: ex([
        { count: 2, size: 1, unit: "TB" as const, type: "SSD" as const },
        { count: 1, size: 1, unit: "TB" as const, type: "HDD" as const },
      ]),
      screenInch: ex(14),
      purchaseDate: ex("2021-04-03"),
      brand: ex("Dell"),
    };
    expect(fieldValue(a, "ramGb")?.text).toBe("16 GB");
    expect(fieldValue(a, "storage")?.text).toBe("2 × 1 TB SSD + 1 TB HDD");
    expect(fieldValue(a, "screenInch")?.text).toBe('14"');
    expect(fieldValue(a, "purchaseDate")?.text).toBe("3 Apr 2021");
    expect(fieldValue(a, "brand")?.text).toBe("Dell");
  });

  it("gives the raw text of a value it couldn't read, and nothing for an empty one", () => {
    const a: Asset = { ...base, unreadable: { ramGb: "lots" } };
    expect(fieldValue(a, "ramGb")).toEqual({ status: "unreadable", text: "lots" });
    expect(fieldValue(a, "cpu")).toBeUndefined();
  });
});
