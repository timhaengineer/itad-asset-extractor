import { describe, expect, it } from "vitest";
import { isDateFormat, serialToIsoDate } from "./excel-date";

describe("serialToIsoDate, 1900 date system", () => {
  it.each([
    [1, "1900-01-01"],
    [59, "1900-02-28"],
    // 60 is Excel's fake 29 Feb 1900; see below.
    [61, "1900-03-01"],
    [25569, "1970-01-01"],
    [36526, "2000-01-01"],
    [44197, "2021-01-01"],
    [44289, "2021-04-03"],
    [45351, "2024-02-29"],
    [2958465, "9999-12-31"],
  ])("%d is %s", (serial, iso) => {
    expect(serialToIsoDate(serial, false)).toBe(iso);
  });

  it("drops the time of day, even just before midnight", () => {
    expect(serialToIsoDate(44289.75, false)).toBe("2021-04-03");
    expect(serialToIsoDate(44289 + 86399 / 86400, false)).toBe("2021-04-03");
  });

  it("gives no date for 29 Feb 1900, which never existed", () => {
    expect(serialToIsoDate(60, false)).toBeNull();
  });

  it.each([0, 0.5, -1, 2958466, Number.NaN, Number.POSITIVE_INFINITY])(
    "gives no date for %d (a time of day, or out of range)",
    (serial) => {
      expect(serialToIsoDate(serial, false)).toBeNull();
    },
  );
});

describe("serialToIsoDate, 1904 date system (old Mac Excel)", () => {
  it.each([
    [1, "1904-01-02"],
    [42827, "2021-04-03"],
    [44289 - 1462, "2021-04-03"],
  ])("%d is %s", (serial, iso) => {
    expect(serialToIsoDate(serial, true)).toBe(iso);
  });

  it("has no fake leap day", () => {
    expect(serialToIsoDate(60, true)).toBe("1904-03-01");
  });

  it("gives no date for a time of day", () => {
    expect(serialToIsoDate(0.5, true)).toBeNull();
  });
});

describe("isDateFormat", () => {
  it.each([
    "dd/mm/yyyy",
    "m/d/yyyy",
    "d-mmm-yy",
    "yyyy-mm-dd hh:mm",
    "[$-409]mmmm d, yyyy",
    "dddd, d mmmm yyyy",
  ])("%s is a date", (fmt) => {
    expect(isDateFormat(fmt)).toBe(true);
  });

  it.each(["General", "0", "0.00", "h:mm", "[h]:mm:ss", "mm:ss", '0" GB"', '"day "0', "@"])(
    "%s is not a date",
    (fmt) => {
      expect(isDateFormat(fmt)).toBe(false);
    },
  );
});
