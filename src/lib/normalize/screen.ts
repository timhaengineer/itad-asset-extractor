import { isEmptyValue } from "../vocab/text";
import { inches } from "../vocab/specs";
import { EMPTY, type Normalized, failed, ok, tidy } from "./result";
import type { HeaderUnit } from "./unit";

const MIN = 5;
const MAX = 100;
const BARE = /^\d+(?:\.\d+)?$/;
const CM = /^(\d+(?:\.\d+)?)\s*cm\b/i;
const RESOLUTION = /\b\d{3,4}\s*[x×]\s*\d{3,4}\b/i;

/** Screen size in inches (SPEC §6). */
export function normalizeScreen(raw: string, headerUnit?: HeaderUnit): Normalized<number> {
  const text = tidy(raw);
  if (isEmptyValue(text)) return EMPTY;

  const marked = inches(text);
  if (marked !== null) return inRange(marked);

  const cm = CM.exec(text) ?? (headerUnit === "cm" && BARE.test(text) ? [text, text] : null);
  if (cm) return inRange(Math.round((Number(cm[1]) / 2.54) * 10) / 10, 0.8, `Converted from ${cm[1]} cm.`);

  if (BARE.test(text)) {
    return headerUnit === "in" ? inRange(Number(text)) : inRange(Number(text), 0.9, "No unit; inches assumed.");
  }
  if (RESOLUTION.test(text)) return failed("A resolution, not a screen size.");
  return failed("Not a screen size.");
}

function inRange(n: number, cap?: number, note?: string): Normalized<number> {
  if (n < MIN) return failed("Too small for a screen size.");
  if (n > MAX) return failed("Too large for a screen size.");
  return ok(n, cap, note);
}
