import { knownBrand } from "../vocab/brands";
import { isEmptyValue } from "../vocab/text";
import { EMPTY, type Normalized, ok, tidy } from "./result";

/** A known brand under its usual name (`Dell Inc.` → `Dell`); any other kept as written (SPEC §6). */
export function normalizeBrand(raw: string): Normalized<string> {
  const text = tidy(raw);
  if (isEmptyValue(text)) return EMPTY;
  const brand = knownBrand(text);
  return brand ? ok(brand) : ok(text, 0.8, "Not a brand we know; kept as written.");
}
