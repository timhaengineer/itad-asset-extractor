/**
 * Patterns for spec values (sizes, CPUs, screens, dates) shared by column
 * mapping and, later, the normalizers and describe.
 */
import { BRAND_NAMES } from "./brands";

/** A known CPU family (SPEC §6): Intel Core i3–i9 and Ultra, Xeon, Ryzen, Apple M1–M4… */
export const CPU_FAMILY =
  /\b(core\s+ultra|core\s+i[3579]|i[3579](?:-\d{3,5}[a-z]{0,2})?|xeon|celeron|pentium|atom|ryzen|threadripper|epyc|athlon|apple\s+m[1-4]|m[1-4](?:\s+(?:pro|max|ultra))?|snapdragon)\b/i;

/** A size with a unit: `16GB`, `16 gig`, `1.92TB`, `2x 1TB`, `32768 MB`. */
const SIZE = /(?:(\d+)\s*x\s*)?(\d+(?:\.\d+)?)\s*(tib|tb|gib|gb|gigabytes?|gigs?|g|mb)\b/gi;

/** Words that mark a size as a drive. */
export const DRIVE_WORD = /\b(ssd|hdd|nvme|emmc|sas|sata|m\.2|flash|raid)\b/i;

/** An inch marker after a number: `14"`, `14in`, `15.6 inch`, `24-inch`. */
const INCHES = /(\d{1,3}(?:\.\d+)?)\s*(?:"|”|''|-?inch(?:es)?\b|in\b\.?)/i;

const MONTH = "jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec";
const DATE_PATTERNS = [
  /^\d{4}-\d{1,2}-\d{1,2}$/,
  /^\d{1,2}[/.-]\d{1,2}[/.-](\d{2}|\d{4})$/,
  new RegExp(`^\\d{1,2}[\\s-](${MONTH})[a-z]*[\\s,-]+\\d{2,4}$`, "i"),
  new RegExp(`^(${MONTH})[a-z]* \\d{1,2},? \\d{4}$`, "i"),
];

export type Size = { count: number; gb: number; unit: string };

/** Every size in the text, each converted to GB for comparing (RAM-style: 1024 MB per GB). */
export function findSizes(text: string): Size[] {
  return [...text.matchAll(SIZE)].map((m) => {
    const count = m[1] ? Number(m[1]) : 1;
    const n = Number(m[2]);
    const unit = (m[3] ?? "").toLowerCase();
    const gb = unit === "mb" ? n / 1024 : unit === "tb" || unit === "tib" ? n * 1024 : n;
    return { count, gb, unit };
  });
}

export function inches(text: string): number | null {
  const m = INCHES.exec(text);
  return m ? Number(m[1]) : null;
}

export function looksLikeDate(text: string): boolean {
  const t = text.trim();
  return DATE_PATTERNS.some((p) => p.test(t));
}

const BRAND_WORD = new RegExp(`\\b(${BRAND_NAMES.map((b) => b.replace(/ /g, "\\s+")).join("|")})\\b`, "i");

/**
 * How many kinds of spec piece the text has: a size, a CPU, a screen size,
 * a brand. A description like `Dell Lat 5420 i7 16GB` has 3.
 */
export function specPieces(text: string): number {
  return [findSizes(text).length > 0, CPU_FAMILY.test(text), inches(text) !== null, BRAND_WORD.test(text)].filter(
    Boolean,
  ).length;
}
