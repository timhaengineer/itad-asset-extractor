import { isEmptyValue } from "../vocab/text";
import { knownType } from "../vocab/types";
import { EMPTY, type Normalized, ok, tidy } from "./result";

/** One of the fixed types (`Notebook` → `Laptop`); any other kept as written, unsure (SPEC §6). */
export function normalizeType(raw: string): Normalized<string> {
  const text = tidy(raw);
  if (isEmptyValue(text)) return EMPTY;
  const type = knownType(text);
  return type ? ok(type) : ok(text, 0.6, "Not a type we know.");
}
