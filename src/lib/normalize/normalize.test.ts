/** The example tables in SPEC §6, one case per row. */
import { describe, expect, it } from "vitest";
import { Drive } from "../model";
import { normalizeBrand } from "./brand";
import { normalizeCpu } from "./cpu";
import { dateOrderOf, formatDate, normalizeDate } from "./date";
import { normalizeRam } from "./ram";
import { normalizeScreen } from "./screen";
import { formatStorage, normalizeStorage, storageTotalGb } from "./storage";
import { normalizeModel, normalizeSerial, normalizeText } from "./text";
import { normalizeType } from "./type";
import { unitFromHeader } from "./unit";


const ok = (value: unknown, extra: object = {}) => ({ status: "ok", value, ...extra });
const failed = (reason: RegExp | string) => ({ status: "failed", reason: expect.stringMatching(reason) });
const EMPTY = { status: "empty" };

describe("empty values, for every field", () => {
  it.each(["", "  ", "-", "—", "N/A", "n/a", "NA", "none", "unknown", "TBC", "?"])("%j is empty", (v) => {
    for (const n of [normalizeRam, normalizeStorage, normalizeScreen, normalizeCpu, normalizeBrand, normalizeType, normalizeSerial, normalizeText]) {
      expect(n(v)).toEqual(EMPTY);
    }
    expect(normalizeDate(v, { order: "dmy", why: "default" })).toEqual(EMPTY);
  });
});

describe("unitFromHeader", () => {
  it.each([
    ["RAM (GB)", "gb"],
    ["Memory (MB)", "mb"],
    ["Disk TB", "tb"],
    ["Screen (in)", "in"],
    ["Screen size (cm)", "cm"],
    ["RAM", undefined],
  ])("%s → %s", (h, u) => {
    expect(unitFromHeader(h)).toBe(u);
  });
});

describe("RAM", () => {
  it.each(["16GB", "16 GB", "16gb", "16 gig", "16384 MB", "16G"])("%s → 16, sure", (v) => {
    expect(normalizeRam(v)).toEqual(ok(16));
  });
  it("32768 MB → 32", () => expect(normalizeRam("32768 MB")).toEqual(ok(32)));
  it("2x 8GB → 16, with a note", () => expect(normalizeRam("2x 8GB")).toEqual(ok(16, { note: "2 × 8 GB" })));
  it("16GB DDR4 3200 → 16", () => expect(normalizeRam("16GB DDR4 3200")).toEqual(ok(16)));
  it("1TB → 1024", () => expect(normalizeRam("1TB")).toEqual(ok(1024)));
  it("16 under a RAM (GB) header → 16, sure", () => expect(normalizeRam("16", "gb")).toEqual(ok(16)));
  it("16384 under a RAM (MB) header → 16", () => expect(normalizeRam("16384", "mb")).toEqual(ok(16)));
  it("16, no unit → 16, GB assumed", () =>
    expect(normalizeRam("16")).toEqual(ok(16, { cap: 0.8, note: "No unit; GB assumed." })));
  it("16384, no unit → 16, taken as MB", () =>
    expect(normalizeRam("16384")).toEqual(ok(16, { cap: 0.8, note: expect.stringMatching(/taken as MB/) })));
  it("lots → failed", () => expect(normalizeRam("lots")).toEqual(failed(/Not a memory size/)));
  it("too large → failed", () => expect(normalizeRam("99999 GB")).toEqual(failed(/memory size/)));
});

describe("storage", () => {
  const drive = (count: number, size: number, unit: string, type?: string) =>
    type ? { count, size, unit, type } : { count, size, unit };

  it.each([
    ["512GB SSD", [drive(1, 512, "GB", "SSD")]],
    ["512 GB SSD", [drive(1, 512, "GB", "SSD")]],
    ["1 TB HDD", [drive(1, 1, "TB", "HDD")]],
    ["256 GB NVMe", [drive(1, 256, "GB", "NVMe")]],
    ["1TB M.2 NVMe", [drive(1, 1, "TB", "NVMe")]],
    ["512GB NVMe SSD", [drive(1, 512, "GB", "NVMe")]],
    ["64GB eMMC", [drive(1, 64, "GB", "eMMC")]],
    ["2x 1TB SSD", [drive(2, 1, "TB", "SSD")]],
    ["2 x 960GB SSD", [drive(2, 960, "GB", "SSD")]],
    ["256GB SSD + 1TB HDD", [drive(1, 256, "GB", "SSD"), drive(1, 1, "TB", "HDD")]],
    ["1TB", [drive(1, 1, "TB")]],
    ["256GB", [drive(1, 256, "GB")]],
    ["1.92 TiB", [drive(1, 1.92, "TiB")]],
  ])("%s", (v, drives) => {
    expect(normalizeStorage(v)).toEqual(ok(drives));
  });

  it("keeps RAID as a note", () =>
    expect(normalizeStorage("4 x 1.92TB SSD (RAID 5)")).toEqual(ok([drive(4, 1.92, "TB", "SSD")], { note: "RAID 5" })));
  it("SAS: type not stated", () =>
    expect(normalizeStorage("8x 2.4TB SAS")).toEqual(
      ok([drive(8, 2.4, "TB")], { note: "SAS drives: SSD or HDD not stated." }),
    ));
  it("512, no unit → GB assumed", () =>
    expect(normalizeStorage("512")).toEqual(ok([drive(1, 512, "GB")], { cap: 0.8, note: "No unit; GB assumed." })));
  it("2, under a Disk (TB) header → TB", () => expect(normalizeStorage("2", "tb")).toEqual(ok([drive(1, 2, "TB")])));
  it("SSD → failed, no size", () => expect(normalizeStorage("SSD")).toEqual(failed(/No size/)));

  it("formats drives for the table", () => {
    expect(formatStorage([drive(2, 1, "TB", "SSD"), drive(1, 1, "TB", "HDD")].map(asDrive))).toBe("2 × 1 TB SSD + 1 TB HDD");
    expect(formatStorage([asDrive(drive(1, 512, "GB"))])).toBe("512 GB");
  });

  it("works out a total in GB: TB × 1000, GiB × 1.074, TiB × 1100", () => {
    expect(storageTotalGb([asDrive(drive(2, 1, "TB", "SSD")), asDrive(drive(1, 256, "GB"))])).toBe(2256);
    expect(storageTotalGb([asDrive(drive(1, 1, "TiB"))])).toBe(1100);
    expect(storageTotalGb([asDrive(drive(1, 100, "GiB"))])).toBeCloseTo(107.4);
  });
});

function asDrive(d: unknown): Drive {
  return Drive.parse(d);
}

describe("screen", () => {
  it.each([
    ['14"', 14],
    ["14 inch", 14],
    ["14in", 14],
    ["24-inch", 24],
    ['13.5"', 13.5],
    ["15.6 inch", 15.6],
    ["14.2in", 14.2],
    ["13.3”", 13.3],
  ])("%s → %d", (v, n) => {
    expect(normalizeScreen(v)).toEqual(ok(n));
  });
  it("14 → inches assumed", () =>
    expect(normalizeScreen("14")).toEqual(ok(14, { cap: 0.9, note: "No unit; inches assumed." })));
  it("14 under a Screen (in) header → sure", () => expect(normalizeScreen("14", "in")).toEqual(ok(14)));
  it("35.6 cm → 14", () =>
    expect(normalizeScreen("35.6 cm")).toEqual(ok(14, { cap: 0.8, note: "Converted from 35.6 cm." })));
  it("1920x1080 → failed", () => expect(normalizeScreen("1920x1080")).toEqual(failed(/resolution/)));
  it("140 → failed", () => expect(normalizeScreen("140")).toEqual(failed(/Too large/)));
});

describe("CPU", () => {
  it.each([
    ["Intel Core i7-1185G7", "Intel Core i7-1185G7"],
    ["i5-1245U", "Intel Core i5-1245U"],
    ["i7", "Intel Core i7"],
    ["Intel i7-10700", "Intel Core i7-10700"],
    ["Core i5 11th gen", "Intel Core i5 11th gen"],
    ["Xeon Silver 4314", "Intel Xeon Silver 4314"],
    ["Intel Xeon W-1350", "Intel Xeon W-1350"],
    ["2 x Xeon Silver 4210", "2 × Intel Xeon Silver 4210"],
    ["2x Intel Xeon Gold 6230", "2 × Intel Xeon Gold 6230"],
    ["Apple M2 Pro", "Apple M2 Pro"],
    ["M1 Max", "Apple M1 Max"],
    ["Ryzen 5 5625U", "AMD Ryzen 5 5625U"],
    ["AMD Ryzen 7 PRO 5850U", "AMD Ryzen 7 PRO 5850U"],
    ["Snapdragon X Elite", "Qualcomm Snapdragon X Elite"],
    ["  intel   core i3-10105 ", "Intel Core i3-10105"],
  ])("%s → %s", (v, out) => {
    expect(normalizeCpu(v)).toEqual(ok(out));
  });
  it("Quantum 9000 → kept, unsure", () =>
    expect(normalizeCpu("Quantum 9000")).toEqual(ok("Quantum 9000", { cap: 0.6, note: "Not a CPU family we know." })));
});

describe("brand", () => {
  it.each([
    ["Dell", "Dell"],
    ["DELL", "Dell"],
    ["Dell Inc.", "Dell"],
    ["hewlett-packard", "HP"],
    ["Hewlett Packard Enterprise", "HPE"],
    ["HPE", "HPE"],
  ])("%s → %s", (v, out) => {
    expect(normalizeBrand(v)).toEqual(ok(out));
  });
  it("Framework → kept, fairly sure", () =>
    expect(normalizeBrand("Framework")).toEqual(
      ok("Framework", { cap: 0.8, note: "Not a brand we know; kept as written." }),
    ));
});

describe("type", () => {
  it.each([
    ["Laptop", "Laptop"],
    ["laptop", "Laptop"],
    ["Notebook", "Laptop"],
    ["Desktop PC", "Desktop"],
    ["Rack Server", "Server"],
    ["server", "Server"],
    ["Mini PC", "Mini PC"],
    ["Monitor", "Monitor"],
  ])("%s → %s", (v, out) => {
    expect(normalizeType(v)).toEqual(ok(out));
  });
  it("Kiosk → kept, unsure", () =>
    expect(normalizeType("Kiosk")).toEqual(ok("Kiosk", { cap: 0.6, note: "Not a type we know." })));
});

describe("date", () => {
  const dayFirst = { order: "dmy", why: "default" } as const;

  it.each([
    ["2021-08-19", "2021-08-19"],
    ["25/03/2021", "2021-03-25"],
    ["25-03-2021", "2021-03-25"],
    ["25.03.2021", "2021-03-25"],
  ])("%s → %s, sure", (v, iso) => {
    expect(normalizeDate(v, dayFirst)).toEqual(ok(iso));
  });

  it("12/03/2021, column shows day first", () =>
    expect(normalizeDate("12/03/2021", { order: "dmy", why: "evidence" })).toEqual(
      ok("2021-03-12", { cap: 0.9, note: "Day first, as other dates in this column show." }),
    ));
  it("12/03/2021, nothing settles it", () =>
    expect(normalizeDate("12/03/2021", dayFirst)).toEqual(ok("2021-03-12", { cap: 0.6, note: "Could also be 3 Dec 2021." })));
  it("12/03/2021, column shows month first", () =>
    expect(normalizeDate("12/03/2021", { order: "mdy", why: "evidence" })).toEqual(
      ok("2021-12-03", { cap: 0.9, note: "Month first, as other dates in this column show." }),
    ));
  it("12/03/2021, the user chose month first", () =>
    expect(normalizeDate("12/03/2021", { order: "mdy", why: "user" })).toEqual(
      ok("2021-12-03", { byUser: true, note: "Month first, as you chose." }),
    ));
  it("12/03/2021, the column has both orders", () =>
    expect(normalizeDate("12/03/2021", { order: "dmy", why: "conflict" })).toEqual(
      ok("2021-03-12", { cap: 0.6, note: expect.stringMatching(/both/) }),
    ));
  it("12/12/2021 is the same either way, so sure", () =>
    expect(normalizeDate("12/12/2021", dayFirst)).toEqual(ok("2021-12-12")));

  it.each([
    ["3 Apr 2021", "2021-04-03"],
    ["April 3, 2021", "2021-04-03"],
    ["3 April 2021", "2021-04-03"],
  ])("%s → %s", (v, iso) => {
    expect(normalizeDate(v, dayFirst)).toEqual(ok(iso));
  });

  it("03-Apr-21: 2-digit year", () =>
    expect(normalizeDate("03-Apr-21", dayFirst)).toEqual(ok("2021-04-03", { cap: 0.8, note: "Year 21 read as 2021." })));
  it("25/03/99: 2-digit year in the 1900s", () =>
    expect(normalizeDate("25/03/99", dayFirst)).toEqual(ok("1999-03-25", { cap: 0.8, note: "Year 99 read as 1999." })));
  it("44289: an Excel date number", () =>
    expect(normalizeDate("44289", dayFirst)).toEqual(ok("2021-04-03", { cap: 0.8, note: "An Excel date number." })));
  it("Apr 2021: no day", () => expect(normalizeDate("Apr 2021", dayFirst)).toEqual(failed(/No day/)));
  it("31/02/2021: not a real date", () => expect(normalizeDate("31/02/2021", dayFirst)).toEqual(failed(/Not a real date/)));
  it("1975-01-01: unusual year", () =>
    expect(normalizeDate("1975-01-01", dayFirst)).toEqual(ok("1975-01-01", { cap: 0.6, note: "Unusual year." })));
  it("soon: failed", () => expect(normalizeDate("soon", dayFirst)).toEqual(failed(/Not a date/)));

  describe("dateOrderOf a column", () => {
    it.each([
      [["25/03/2021", "12/03/2021"], { order: "dmy", why: "evidence" }],
      [["03/25/2021", "12/03/2021"], { order: "mdy", why: "evidence" }],
      [["12/03/2021", "2021-01-01"], { order: "dmy", why: "default" }],
      [["25/03/2021", "03/25/2021"], { order: "dmy", why: "conflict" }],
      [[], { order: "dmy", why: "default" }],
    ])("%j → %j", (values, order) => {
      expect(dateOrderOf(values)).toEqual(order);
    });
    it("the user's choice wins", () => {
      expect(dateOrderOf(["25/03/2021"], "mdy")).toEqual({ order: "mdy", why: "user" });
    });
  });

  it.each([
    ["2021-04-03", "3 Apr 2021"],
    ["1999-12-25", "25 Dec 1999"],
  ])("formats %s as %s", (iso, shown) => {
    expect(formatDate(iso)).toBe(shown);
  });
});

describe("serial, model and text", () => {
  it("serial: trimmed, kept as written", () => expect(normalizeSerial("  7HKQ2M3 ")).toEqual(ok("7HKQ2M3")));
  it("serial: Excel's shortened number fails", () =>
    expect(normalizeSerial("1.23457E+11")).toEqual(failed(/Excel shortened/)));
  it("serial: very short is unsure", () =>
    expect(normalizeSerial("123")).toEqual(ok("123", { cap: 0.6, note: "Very short for a serial." })));
  it("model: the brand is removed from the front", () => {
    expect(normalizeModel("Dell Latitude 5420", "Dell")).toEqual(ok("Latitude 5420"));
    expect(normalizeModel("Latitude 5420", "Dell")).toEqual(ok("Latitude 5420"));
    expect(normalizeModel("Dell", "Dell")).toEqual(ok("Dell"));
    expect(normalizeModel("MacBook Pro 14 (2023)")).toEqual(ok("MacBook Pro 14 (2023)"));
  });
  it("text: spaces collapsed", () => expect(normalizeText("  Sarah   Lee ")).toEqual(ok("Sarah Lee")));
});
