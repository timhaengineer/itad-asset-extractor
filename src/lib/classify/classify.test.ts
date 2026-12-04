import { describe, expect, it } from "vitest";
import { Asset, type Extracted } from "../model";
import { classify, productLineOf } from "./classify";

const ex = <T>(value: T, source: Extracted<T>["source"] = "column", confidence = 0.95): Extracted<T> => ({
  value,
  confidence,
  source,
  raw: String(value),
});

function asset(fields: Partial<Asset>): Asset {
  return Asset.parse({ rowRef: { sheet: "S", row: 2 }, ...fields });
}

describe("productLineOf", () => {
  it.each([
    ["Latitude 5420", undefined, { line: "Latitude", brand: "Dell", type: "Laptop" }],
    ["OptiPlex 3080 Micro", "Dell", { line: "OptiPlex", brand: "Dell", type: "Desktop" }],
    ["Precision 3660", undefined, { line: "Precision", brand: "Dell", type: "Workstation" }],
    ["PowerEdge R650", undefined, { line: "PowerEdge", brand: "Dell", type: "Server" }],
    ["EliteBook 840 G8", undefined, { line: "EliteBook", brand: "HP", type: "Laptop" }],
    ["Z2 G5 Tower", "HP", { line: "Z2", brand: "HP", type: "Workstation" }],
    ["ProLiant DL360 Gen10 Plus", undefined, { line: "ProLiant", brand: "HPE", type: "Server" }],
    ["ThinkCentre M720q", undefined, { line: "ThinkCentre", brand: "Lenovo", type: "Desktop" }],
    ["ThinkPad X1 Carbon Gen 9", undefined, { line: "ThinkPad", brand: "Lenovo", type: "Laptop" }],
    ["MacBook Pro", undefined, { line: "MacBook", brand: "Apple", type: "Laptop" }],
    ["Mac mini", undefined, { line: "Mac mini", brand: "Apple", type: "Mini PC" }],
    ["iMac 24", undefined, { line: "iMac", brand: "Apple", type: "All-in-one" }],
    ["Surface Pro 9", undefined, { line: "Surface Pro", brand: "Microsoft", type: "Tablet" }],
    ["Surface Laptop 5", undefined, { line: "Surface Laptop", brand: "Microsoft", type: "Laptop" }],
    ["ExpertBook B9", undefined, { line: "ExpertBook", brand: "ASUS", type: "Laptop" }],
    ["Veriton X2680G", undefined, { line: "Veriton", brand: "Acer", type: "Desktop" }],
    ["RS1221+", "Synology", { line: "RackStation", brand: "Synology", type: "NAS" }],
    ["DS920+", "Synology", { line: "DiskStation", brand: "Synology", type: "NAS" }],
    ["Inspiron 15 3520", undefined, { line: "Inspiron", brand: "Dell" }],
    ["Dell Latitude 7400", undefined, { line: "Latitude", brand: "Dell", type: "Laptop" }],
  ])("%s (brand %s)", (model, brand, expected) => {
    expect(productLineOf(model, brand)).toEqual(expected);
  });

  it("needs the brand for a short code like Z2 or RS1221+", () => {
    expect(productLineOf("Z2 G5", undefined)).toBeNull();
    expect(productLineOf("RS1221+", undefined)).toBeNull();
  });

  it("knows nothing of other models", () => {
    expect(productLineOf("P2422H", "Dell")).toBeNull();
    expect(productLineOf("MX Keys", "Logitech")).toBeNull();
    // `Mac Pro` is a line; `MacBook Pro` is a MacBook.
    expect(productLineOf("MacBook Pro 16", undefined)?.line).toBe("MacBook");
  });
});

describe("classify", () => {
  it("fills a missing brand, type and product line from the model, as inferred 0.85", () => {
    const a = classify(asset({ model: ex("Latitude 5420") }));
    expect(a.brand).toMatchObject({ value: "Dell", source: "inferred", confidence: 0.85, raw: "Latitude 5420" });
    expect(a.type).toMatchObject({ value: "Laptop", source: "inferred", confidence: 0.85 });
    expect(a.productLine).toMatchObject({ value: "Latitude", source: "inferred", confidence: 0.85 });
    expect(a.isComputer).toBe(true);
    expect(a.warnings).toEqual([]);
  });

  it("never replaces a value; a type in the same group is not a conflict", () => {
    const a = classify(asset({ brand: ex("Apple"), model: ex("iMac 24"), type: ex("Desktop") }));
    expect(a.type).toMatchObject({ value: "Desktop", confidence: 0.95 });
    expect(a.warnings).toEqual([]);
  });

  it("a type in another group: capped at 0.6, with VALUE_CONFLICT", () => {
    const a = classify(asset({ brand: ex("Dell"), model: ex("Latitude 5420"), type: ex("Desktop") }));
    expect(a.type).toMatchObject({ value: "Desktop", confidence: 0.6, note: expect.stringMatching(/Latitude.*Laptop/) });
    expect(a.warnings).toEqual([
      expect.objectContaining({ code: "VALUE_CONFLICT", field: "type", row: 2, message: "The type says Desktop, but Latitude is a Dell Laptop line." }),
    ]);
  });

  it("a different brand: capped at 0.6, with VALUE_CONFLICT", () => {
    const a = classify(asset({ brand: ex("HP"), model: ex("Latitude 5420") }));
    expect(a.brand).toMatchObject({ value: "HP", confidence: 0.6 });
    expect(a.type).toMatchObject({ value: "Laptop", source: "inferred" });
    expect(a.warnings).toEqual([expect.objectContaining({ code: "VALUE_CONFLICT", field: "brand" })]);
  });

  it("a value the user set is not questioned", () => {
    const a = classify(asset({ model: ex("Latitude 5420"), type: ex("Desktop", "user", 1) }));
    expect(a.type?.confidence).toBe(1);
    expect(a.warnings).toEqual([]);
  });

  it("a line sold as both laptop and desktop gives the brand only", () => {
    const a = classify(asset({ model: ex("Inspiron 15 3520") }));
    expect(a.brand?.value).toBe("Dell");
    expect(a.type).toBeUndefined();
    expect(a.warnings.map((w) => w.code)).toEqual(["TYPE_UNKNOWN"]);
  });

  it.each([
    ["Monitor", false],
    ["Keyboard", false],
    ["NAS", true],
    ["Laptop", true],
  ])("a %s is a computer: %s", (type, computer) => {
    expect(classify(asset({ type: ex(type) })).isComputer).toBe(computer);
  });

  it("no type: counted as a computer, with TYPE_UNKNOWN on the type", () => {
    const a = classify(asset({ serial: ex("ABC123") }));
    expect(a.isComputer).toBe(true);
    expect(a.warnings).toEqual([expect.objectContaining({ code: "TYPE_UNKNOWN", field: "type", sheet: "S", row: 2 })]);
  });

  it("a type not in the list: counted as a computer, with TYPE_UNKNOWN", () => {
    const a = classify(asset({ type: ex("Gadget", "column", 0.6) }));
    expect(a.isComputer).toBe(true);
    expect(a.warnings.map((w) => w.code)).toEqual(["TYPE_UNKNOWN"]);
  });
});
