import { describe, expect, it } from "vitest";
import {
  hasSheetChoices,
  resetSheet,
  setColumnChoice,
  setHeaderRow,
  setDateOrder,
  setSheetIgnored,
} from "./choices";
import { UserChoices } from "./contract";

describe("choices", () => {
  it("sets and clears a column's choice, leaving {} when nothing is left", () => {
    const a = setColumnChoice({}, "S", "C", "serial");
    expect(a).toEqual({ sheets: { S: { columns: { C: "serial" } } } });
    expect(UserChoices.parse(a)).toEqual(a);
    expect(setColumnChoice(a, "S", "C", undefined)).toEqual({});
  });

  it("never changes the choices it was given", () => {
    const a = setColumnChoice({}, "S", "C", "serial");
    const before = JSON.stringify(a);
    setColumnChoice(a, "S", "D", "ignore");
    setHeaderRow(a, "S", 4);
    expect(JSON.stringify(a)).toBe(before);
  });

  it("keeps other sheets and choices", () => {
    let c = setHeaderRow({}, "A", 4);
    c = setColumnChoice(c, "A", "B", "none");
    c = setSheetIgnored(c, "B", true);
    expect(c).toEqual({ sheets: { A: { headerRow: 4, columns: { B: "none" } }, B: { ignore: true } } });
    expect(setSheetIgnored(c, "B", false)).toEqual({ sheets: { A: { headerRow: 4, columns: { B: "none" } } } });
  });

  it("sets and clears a date column's order", () => {
    const c = setDateOrder({}, "S", "E", "mdy");
    expect(c).toEqual({ sheets: { S: { dateOrder: { E: "mdy" } } } });
    expect(setDateOrder(c, "S", "E", undefined)).toEqual({});
  });

  it("resets one sheet", () => {
    const c = setSheetIgnored(setHeaderRow({}, "A", 4), "B", true);
    expect(hasSheetChoices(c, "A")).toBe(true);
    const r = resetSheet(c, "A");
    expect(hasSheetChoices(r, "A")).toBe(false);
    expect(r).toEqual({ sheets: { B: { ignore: true } } });
  });
});
