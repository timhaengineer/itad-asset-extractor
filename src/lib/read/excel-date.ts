/**
 * Excel stores a date as a number of days (the "serial"). This turns a
 * serial into a calendar date with whole-number maths only, never a JS
 * `Date`, so the result is the same in every timezone.
 */

/** Days from 1970-01-01 to 1899-12-30, the 1900 system's day 0 from 1 March 1900 on. */
const EPOCH_1900 = -25569;
/** Days from 1970-01-01 to 1904-01-01, the 1904 system's day 0. */
const EPOCH_1904 = -24107;
/** 9999-12-31 in the 1900 system: Excel's last date. */
const MAX_SERIAL_1900 = 2958465;
const MAX_SERIAL_1904 = MAX_SERIAL_1900 - 1462;
/**
 * A tiny margin for float error (about 0.1 ms), so a value meant to be
 * midnight but stored a hair below it still lands on the right day.
 */
const EPSILON = 1e-9;

/**
 * The calendar date of an Excel serial, as `yyyy-mm-dd`.
 * Returns null when the serial is not a date: a time of day only (< 1),
 * out of range, or 60 in the 1900 system (Excel's 29 Feb 1900, a day that
 * never existed, kept for Lotus 1-2-3 compatibility).
 */
export function serialToIsoDate(serial: number, date1904: boolean): string | null {
  if (!Number.isFinite(serial)) return null;
  const day = Math.floor(serial + EPSILON);
  if (day < 1) return null;

  let unixDay: number;
  if (date1904) {
    if (day > MAX_SERIAL_1904) return null;
    unixDay = EPOCH_1904 + day;
  } else {
    if (day > MAX_SERIAL_1900) return null;
    if (day === 60) return null;
    // Before the fake leap day, every serial is one day too high.
    unixDay = day < 60 ? EPOCH_1900 + day + 1 : EPOCH_1900 + day;
  }
  return civilFromDays(unixDay);
}

/**
 * Days since 1970-01-01 to `yyyy-mm-dd`, proleptic Gregorian.
 * Howard Hinnant's `civil_from_days`: https://howardhinnant.github.io/date_algorithms.html
 */
function civilFromDays(days: number): string {
  const z = days + 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp < 10 ? mp + 3 : mp - 9;
  const y = yoe + era * 400 + (m <= 2 ? 1 : 0);
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/**
 * True if an Excel number format shows a calendar date. Time-only formats
 * (`h:mm`, `[h]:mm:ss`) are not dates. Quoted text (`"day "0`), escaped
 * characters and `[...]` sections (locale, colour, elapsed time) are ignored.
 */
export function isDateFormat(format: string): boolean {
  const bare = format
    .replace(/"[^"]*"/g, "")
    .replace(/\\./g, "")
    .replace(/\[[^\]]*\]/g, "");
  return /[dy]/i.test(bare);
}
