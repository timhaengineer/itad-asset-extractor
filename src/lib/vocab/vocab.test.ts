import { describe, expect, it } from "vitest";
import { knownBrand } from "./brands";
import { CPU_FAMILY, findSizes, inches, looksLikeDate, specPieces } from "./specs";
import { compactName, editDistance, isEmptyValue, normalizeName } from "./text";
import { knownType } from "./types";

describe("text", () => {
  it.each([
    ["S/N", "s n", "sn"],
    ["RAM (GB)", "ram gb", "ramgb"],
    ["  Serial No. ", "serial no", "serialno"],
    ["Asset #", "asset #", "asset#"],
    ["HDD/SSD", "hdd ssd", "hddssd"],
  ])("%s → %s, %s", (raw, norm, compact) => {
    expect(normalizeName(raw)).toBe(norm);
    expect(compactName(raw)).toBe(compact);
  });

  it.each(["", " ", "-", "—", "N/A", "n/a", "NA", "none", "Unknown", "TBC", "?"])("%j is empty", (v) => {
    expect(isEmptyValue(v)).toBe(true);
  });

  it.each(["0", "Dell", "No"])("%j is not empty", (v) => {
    expect(isEmptyValue(v)).toBe(false);
  });

  it.each([
    ["model", "model", 0],
    ["modle", "model", 1],
    ["proccessor", "processor", 1],
    ["memmory", "memory", 1],
    ["seriel numbr", "serial number", 2],
    ["", "abc", 3],
    ["kitten", "sitting", 3],
  ])("editDistance(%s, %s) = %d", (a, b, d) => {
    expect(editDistance(a, b)).toBe(d);
  });
});

describe("brands and types", () => {
  it.each([
    ["Dell", "Dell"],
    ["DELL", "Dell"],
    ["Dell Inc.", "Dell"],
    ["hewlett-packard", "HP"],
    ["Hewlett Packard Enterprise", "HPE"],
    ["Apple Inc", "Apple"],
    ["Framework", null],
  ])("brand %s → %s", (v, brand) => {
    expect(knownBrand(v)).toBe(brand);
  });

  it.each([
    ["Laptop", "Laptop"],
    ["notebook", "Laptop"],
    ["Desktop PC", "Desktop"],
    ["Rack Server", "Server"],
    ["Mini PC", "Mini PC"],
    ["All-in-one", "All-in-one"],
    ["2-in-1", "Tablet"],
    ["Kiosk", null],
  ])("type %s → %s", (v, type) => {
    expect(knownType(v)).toBe(type);
  });
});

describe("specs", () => {
  it.each([
    "Intel Core i7-1185G7",
    "i5-1245U",
    "i7",
    "Core i5 11th gen",
    "2 x Xeon Silver 4210",
    "Apple M2 Pro",
    "M1 Max",
    "Ryzen 5 5625U",
    "Snapdragon X Elite",
  ])("%s names a CPU family", (v) => {
    expect(CPU_FAMILY.test(v)).toBe(true);
  });

  it.each(["Latitude 5420", "EliteBook 840 G8", "16GB", "Sydney"])("%s doesn't", (v) => {
    expect(CPU_FAMILY.test(v)).toBe(false);
  });

  it("finds sizes in GB", () => {
    expect(findSizes("16GB")).toEqual([{ count: 1, gb: 16, unit: "gb" }]);
    expect(findSizes("16 gig")).toEqual([{ count: 1, gb: 16, unit: "gig" }]);
    expect(findSizes("32768 MB")).toEqual([{ count: 1, gb: 32, unit: "mb" }]);
    expect(findSizes("2x 1TB SSD")).toEqual([{ count: 2, gb: 1024, unit: "tb" }]);
    expect(findSizes("EliteBook 840 G8")).toEqual([]);
  });

  it("reads inches", () => {
    expect(inches('14"')).toBe(14);
    expect(inches("15.6 inch")).toBe(15.6);
    expect(inches("24-inch")).toBe(24);
    expect(inches("14.2in")).toBe(14.2);
    expect(inches("14")).toBeNull();
  });

  it.each(["2021-08-19", "12/03/2021", "3/4/21", "3 Apr 2021", "03-Apr-21", "April 3, 2021"])("%s is a date", (v) => {
    expect(looksLikeDate(v)).toBe(true);
  });

  it.each(["44289", "Apr 2021", "IT-0001", "16GB"])("%s is not", (v) => {
    expect(looksLikeDate(v)).toBe(false);
  });

  it("counts spec pieces", () => {
    expect(specPieces("Dell Lat 5420 i7 16GB")).toBe(3);
    expect(specPieces("HP EliteBook 840 G8 / i5 / 16GB / 256GB SSD / 14in")).toBe(4);
    expect(specPieces("Sydney office")).toBe(0);
  });
});
