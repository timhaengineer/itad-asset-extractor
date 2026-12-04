import { describe as group, expect, it } from "vitest";
import { describe } from "./describe";

/** The value and confidence cap of each piece found, for short expectations. */
function found(text: string) {
  const d = describe(text);
  const pick = <T>(p: { value: T; cap?: number } | undefined) => (p ? [p.value, p.cap ?? 1] : undefined);
  return {
    brand: pick(d.brand),
    model: pick(d.model),
    type: pick(d.type),
    cpu: pick(d.cpu),
    ramGb: pick(d.ramGb),
    storage: pick(d.storage),
    screenInch: pick(d.screenInch),
  };
}

const drive = (count: number, size: number, unit: "GB" | "TB", type?: "SSD" | "HDD") =>
  type ? { count, size, unit, type } : { count, size, unit };

group("describe: the brief's examples", () => {
  it("HP EliteBook 840 G8 / i5 / 16GB / 256GB SSD / 14in", () => {
    expect(found("HP EliteBook 840 G8 / i5 / 16GB / 256GB SSD / 14in")).toEqual({
      brand: ["HP", 1],
      model: ["EliteBook 840 G8", 1],
      type: undefined,
      cpu: ["Intel Core i5", 1],
      ramGb: [16, 0.7],
      storage: [[drive(1, 256, "GB", "SSD")], 1],
      screenInch: [14, 1],
    });
  });

  it("Dell Lat 5420 i7 16GB", () => {
    expect(found("Dell Lat 5420 i7 16GB")).toEqual({
      brand: ["Dell", 1],
      model: ["Latitude 5420", 0.6],
      type: undefined,
      cpu: ["Intel Core i7", 1],
      ramGb: [16, 0.6],
      storage: undefined,
      screenInch: undefined,
    });
    expect(describe("Dell Lat 5420 i7 16GB").model?.note).toMatch(/Lat/);
  });
});

group("describe: SPEC §7 examples", () => {
  it("Lenovo ThinkPad X1 Carbon Gen 9, Core i7-1165G7, 16 GB RAM, 1TB SSD, 14 inch", () => {
    expect(found("Lenovo ThinkPad X1 Carbon Gen 9, Core i7-1165G7, 16 GB RAM, 1TB SSD, 14 inch")).toMatchObject({
      brand: ["Lenovo", 1],
      model: ["ThinkPad X1 Carbon Gen 9", 1],
      cpu: ["Intel Core i7-1165G7", 1],
      ramGb: [16, 1],
      storage: [[drive(1, 1, "TB", "SSD")], 1],
      screenInch: [14, 1],
    });
  });

  it("Apple MacBook Pro 16in M1 Max 64GB 2TB", () => {
    expect(found("Apple MacBook Pro 16in M1 Max 64GB 2TB")).toEqual({
      brand: ["Apple", 1],
      model: ["MacBook Pro", 1],
      type: undefined,
      cpu: ["Apple M1 Max", 1],
      ramGb: [64, 0.7],
      storage: [[drive(1, 2, "TB")], 0.7],
      screenInch: [16, 1],
    });
  });

  it("Dell OptiPlex 3080 Micro i5-10500T 8GB 256GB", () => {
    expect(found("Dell OptiPlex 3080 Micro i5-10500T 8GB 256GB")).toMatchObject({
      model: ["OptiPlex 3080 Micro", 1],
      cpu: ["Intel Core i5-10500T", 1],
      ramGb: [8, 0.7],
      storage: [[drive(1, 256, "GB")], 0.7],
    });
  });

  it("Dell P2422H 24in Monitor", () => {
    expect(found("Dell P2422H 24in Monitor")).toMatchObject({
      brand: ["Dell", 1],
      model: ["P2422H", 1],
      type: ["Monitor", 1],
      screenInch: [24, 1],
    });
  });

  it("Dell PowerEdge R650 (2x Xeon Gold 5318Y, 512GB, 6x 3.84TB SSD)", () => {
    expect(found("Dell PowerEdge R650 (2x Xeon Gold 5318Y, 512GB, 6x 3.84TB SSD)")).toMatchObject({
      model: ["PowerEdge R650", 1],
      cpu: ["2 × Intel Xeon Gold 5318Y", 1],
      storage: [[{ count: 6, size: 3.84, unit: "TB", type: "SSD" }], 1],
      ramGb: [512, 0.7],
    });
  });

  it("HPE ProLiant DL360 Gen10 Plus - 2 x Xeon Silver 4310 - 128 GB - 2 x 960GB SSD", () => {
    expect(found("HPE ProLiant DL360 Gen10 Plus - 2 x Xeon Silver 4310 - 128 GB - 2 x 960GB SSD")).toMatchObject({
      brand: ["HPE", 1],
      model: ["ProLiant DL360 Gen10 Plus", 1],
      cpu: ["2 × Intel Xeon Silver 4310", 1],
      storage: [[drive(2, 960, "GB", "SSD")], 1],
      ramGb: [128, 0.7],
    });
  });

  it('ASUS ExpertBook B9 i7-1255U/32GB/1TB 14"', () => {
    expect(found('ASUS ExpertBook B9 i7-1255U/32GB/1TB 14"')).toMatchObject({
      brand: ["ASUS", 1],
      model: ["ExpertBook B9", 1],
      cpu: ["Intel Core i7-1255U", 1],
      ramGb: [32, 0.7],
      storage: [[drive(1, 1, "TB")], 0.7],
      screenInch: [14, 1],
    });
  });

  it("Synology RS1221+ NAS (Ryzen V1500B, 4GB, 8x 8TB)", () => {
    expect(found("Synology RS1221+ NAS (Ryzen V1500B, 4GB, 8x 8TB)")).toMatchObject({
      brand: ["Synology", 1],
      model: ["RS1221+", 1],
      type: ["NAS", 1],
      cpu: ["AMD Ryzen V1500B", 1],
      storage: [[drive(8, 8, "TB")], 1],
      ramGb: [4, 0.7],
    });
  });

  it("Logitech MX Keys keyboard", () => {
    expect(found("Logitech MX Keys keyboard")).toMatchObject({
      brand: ["Logitech", 1],
      model: ["MX Keys", 1],
      type: ["Keyboard", 1],
    });
  });

  it("i5-8365U / 8GB / 256GB", () => {
    expect(found("i5-8365U / 8GB / 256GB")).toEqual({
      brand: undefined,
      model: undefined,
      type: undefined,
      cpu: ["Intel Core i5-8365U", 1],
      ramGb: [8, 0.7],
      storage: [[drive(1, 256, "GB")], 0.7],
      screenInch: undefined,
    });
  });
});

group("describe: edge cases", () => {
  it("keeps the raw piece each value came from", () => {
    const d = describe("HP EliteBook 840 G8 / i5 / 16GB / 256GB SSD / 14in");
    expect(d.storage?.raw).toBe("256GB SSD");
    expect(d.screenInch?.raw).toBe("14in");
    expect(d.ramGb?.raw).toBe("16GB");
  });

  it("a CPU stops before a size written with a space (`8 GB`)", () => {
    expect(found("Acer Veriton X2680G i3-10105 8 GB 1 TB HDD")).toMatchObject({
      model: ["Veriton X2680G", 1],
      cpu: ["Intel Core i3-10105", 1],
      ramGb: [8, 0.7],
      storage: [[drive(1, 1, "TB", "HDD")], 1],
    });
  });

  it("RAM with a DDR marker, and two drives", () => {
    expect(found("Dell Precision 3660 i9 64GB DDR5 512GB NVMe SSD + 2TB HDD")).toMatchObject({
      ramGb: [64, 1],
      storage: [[{ count: 1, size: 512, unit: "GB", type: "NVMe" }, { count: 1, size: 2, unit: "TB", type: "HDD" }], 1],
    });
  });

  it("one lone size alone: ≥ 128 GB is storage, unsure", () => {
    expect(found("Lenovo ThinkCentre M70q 512GB").storage).toEqual([[drive(1, 512, "GB")], 0.6]);
  });

  it("a lone size between 64 and 128 GB is left out, with a note", () => {
    const d = describe("Dell OptiPlex 7090 96GB");
    expect(d.ramGb).toBeUndefined();
    expect(d.storage).toBeUndefined();
    expect(d.notes.join(" ")).toMatch(/96GB/);
  });

  it("a large lone size on a server is left out, with a note", () => {
    const d = describe("Dell PowerEdge R750 server 256GB");
    expect(d.ramGb).toBeUndefined();
    expect(d.storage).toBeUndefined();
    expect(d.type?.value).toBe("Server");
    expect(d.notes.join(" ")).toMatch(/256GB/);
  });

  it('"display" and "screen" are not types here', () => {
    expect(found("Lenovo Yoga 7 14in display").type).toBeUndefined();
  });

  it("text with nothing in it finds nothing, and never throws", () => {
    expect(describe("")).toEqual({ notes: [] });
    expect(describe("   ")).toEqual({ notes: [] });
    expect(describe("spare parts box").model?.value).toBe("spare parts box");
  });

  it("a screen size out of range is not a screen", () => {
    expect(found("Surface Pro 2 in 1").screenInch).toBeUndefined();
  });
});
