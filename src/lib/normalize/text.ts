import { isEmptyValue } from "../vocab/text";
import { EMPTY, type Normalized, failed, ok, tidy } from "./result";

/** Excel shows a long number in General format as `1.23457E+11`, losing digits. */
const SHORTENED = /^\d(?:\.\d+)?e\+\d+$/i;

/** A serial, kept as written (SPEC §6). Compared elsewhere in upper case without spaces, `-` or `.`. */
export function normalizeSerial(raw: string): Normalized<string> {
  const text = tidy(raw);
  if (isEmptyValue(text)) return EMPTY;
  if (SHORTENED.test(text)) return failed("Excel shortened this number and digits were lost; check the original.");
  if (text.replace(/[\s.-]/g, "").length < 4) return ok(text, 0.6, "Very short for a serial.");
  return ok(text);
}

/** A model, without the asset's brand at the front (`Dell Latitude 5420` → `Latitude 5420`). */
export function normalizeModel(raw: string, brand?: string): Normalized<string> {
  const text = tidy(raw);
  if (isEmptyValue(text)) return EMPTY;
  if (brand) {
    const rest = text.replace(new RegExp(`^${escape(brand)}\\b[\\s,-]*`, "i"), "");
    if (rest) return ok(rest);
  }
  return ok(text);
}

/** Asset tag, assigned to, location, notes: tidied, kept as written. */
export function normalizeText(raw: string): Normalized<string> {
  const text = tidy(raw);
  return isEmptyValue(text) ? EMPTY : ok(text);
}

function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
