/**
 * Dates as `yyyy-mm-dd` strings, never a JS `Date` (SPEC §6, assumption 1).
 * The day/month order is worked out per column, from dates that settle it.
 */
import { serialToIsoDate } from "../read/excel-date";
import { isEmptyValue } from "../vocab/text";
import { EMPTY, type Normalized, failed, tidy } from "./result";

/** Which order a column's `12/03/2021`-style dates are in, and why. */
export type DateOrder = { order: "dmy" | "mdy"; why: "default" | "evidence" | "user" | "conflict" };

const NUMERIC = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/;
const ISO = /^(\d{4})-(\d{1,2})-(\d{1,2})$/;
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTH = "(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?";
const DAY_MONTH_YEAR = new RegExp(`^(\\d{1,2})(?:st|nd|rd|th)?[\\s-]+${MONTH}[\\s,-]+(\\d{2}|\\d{4})$`, "i");
const MONTH_DAY_YEAR = new RegExp(`^${MONTH}\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})$`, "i");
const MONTH_YEAR = new RegExp(`^${MONTH}[\\s,-]+(\\d{2}|\\d{4})$`, "i");
const EXCEL_SERIAL = /^\d{5}$/;

/**
 * The order of a column's dates: day first unless its dates show otherwise
 * (SPEC §6). A value like `25/03/2021` shows day first; `03/25/2021` month
 * first. The user's choice wins.
 */
export function dateOrderOf(values: string[], userOrder?: "dmy" | "mdy"): DateOrder {
  if (userOrder) return { order: userOrder, why: "user" };
  let dayFirst = false;
  let monthFirst = false;
  for (const v of values) {
    const m = NUMERIC.exec(v.trim());
    if (!m) continue;
    if (Number(m[1]) > 12) dayFirst = true;
    if (Number(m[2]) > 12) monthFirst = true;
  }
  if (dayFirst && monthFirst) return { order: "dmy", why: "conflict" };
  if (monthFirst) return { order: "mdy", why: "evidence" };
  return { order: "dmy", why: dayFirst ? "evidence" : "default" };
}

type Draft = { iso: string; caps: number[]; notes: string[]; byUser: boolean };

export function normalizeDate(raw: string, order: DateOrder): Normalized<string> {
  const text = tidy(raw);
  if (isEmptyValue(text)) return EMPTY;
  const draft = readDate(text, order);
  if ("reason" in draft) return failed(draft.reason);

  const year = Number(draft.iso.slice(0, 4));
  if (year < 1980 || year > 2099) {
    draft.caps.push(0.6);
    draft.notes.push("Unusual year.");
  }
  const out: { status: "ok"; value: string; cap?: number; note?: string; byUser?: true } = {
    status: "ok",
    value: draft.iso,
  };
  if (draft.caps.length > 0) out.cap = Math.min(...draft.caps);
  if (draft.notes.length > 0) out.note = draft.notes.join(" ");
  if (draft.byUser) out.byUser = true;
  return out;
}

function readDate(text: string, order: DateOrder): Draft | { reason: string } {
  const draft = (y: number, m: number, d: number): Draft | { reason: string } => {
    if (!isRealDate(y, m, d)) return { reason: "Not a real date." };
    return { iso: iso(y, m, d), caps: [], notes: [], byUser: false };
  };

  let m = ISO.exec(text);
  if (m) return draft(Number(m[1]), Number(m[2]), Number(m[3]));

  m = NUMERIC.exec(text);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    const { year, note } = fullYear(m[3] ?? "");
    let day: number;
    let month: number;
    let settled = true;
    if (a > 12) [day, month] = [a, b];
    else if (b > 12) [day, month] = [b, a];
    else if (a === b) [day, month] = [a, b];
    else {
      settled = false;
      [day, month] = order.order === "dmy" ? [a, b] : [b, a];
    }
    const d = draft(year, month, day);
    if ("reason" in d) return d;
    if (note) {
      d.caps.push(0.8);
      d.notes.push(note);
    }
    if (!settled) explainOrder(d, order, year, day, month);
    return d;
  }

  m = DAY_MONTH_YEAR.exec(text);
  if (m) return named(Number(m[1]), m[2] ?? "", m[3] ?? "", draft);
  m = MONTH_DAY_YEAR.exec(text);
  if (m) return named(Number(m[2]), m[1] ?? "", m[3] ?? "", draft);
  if (MONTH_YEAR.test(text)) return { reason: "No day." };

  if (EXCEL_SERIAL.test(text)) {
    const n = Number(text);
    const value = n >= 20000 && n <= 80000 ? serialToIsoDate(n, false) : null;
    if (value) return { iso: value, caps: [0.8], notes: ["An Excel date number."], byUser: false };
  }
  return { reason: "Not a date." };
}

function named(
  day: number,
  monthText: string,
  yearText: string,
  draft: (y: number, m: number, d: number) => Draft | { reason: string },
): Draft | { reason: string } {
  const month = MONTHS.indexOf(monthText.slice(0, 3).toLowerCase()) + 1;
  const { year, note } = fullYear(yearText);
  const d = draft(year, month, day);
  if (!("reason" in d) && note) {
    d.caps.push(0.8);
    d.notes.push(note);
  }
  return d;
}

/** Notes how an unsettled `12/03/2021` was read, and caps it unless the column or the user settled it. */
function explainOrder(d: Draft, order: DateOrder, year: number, day: number, month: number) {
  const which = order.order === "dmy" ? "Day first" : "Month first";
  // The other reading swaps day and month: 12 Mar ↔ 3 Dec.
  const other = `Could also be ${month} ${MONTH_NAMES[day - 1] ?? ""} ${year}.`;
  switch (order.why) {
    case "user":
      d.byUser = true;
      d.notes.push(`${which}, as you chose.`);
      break;
    case "evidence":
      d.caps.push(0.9);
      d.notes.push(`${which}, as other dates in this column show.`);
      break;
    case "conflict":
      d.caps.push(0.6);
      d.notes.push(`This column has dates written both ways; ${which.toLowerCase()} assumed. ${other}`);
      break;
    case "default":
      d.caps.push(0.6);
      d.notes.push(other);
      break;
  }
}

/** Two-digit years: 00–69 are 2000s, 70–99 are 1900s. */
function fullYear(text: string): { year: number; note?: string } {
  const n = Number(text);
  if (text.length === 4) return { year: n };
  const year = n < 70 ? 2000 + n : 1900 + n;
  return { year, note: `Year ${text} read as ${year}.` };
}

function isRealDate(y: number, m: number, d: number): boolean {
  if (m < 1 || m > 12 || d < 1) return false;
  const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1] ?? 0;
  return d <= days;
}

function iso(y: number, m: number, d: number): string {
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** For the table: `2021-04-03` → `3 Apr 2021`, which reads the same to Australian and US users. */
export function formatDate(isoDate: string): string {
  const m = ISO.exec(isoDate);
  if (!m) return isoDate;
  return `${Number(m[3])} ${MONTH_NAMES[Number(m[2]) - 1] ?? ""} ${m[1]}`;
}
