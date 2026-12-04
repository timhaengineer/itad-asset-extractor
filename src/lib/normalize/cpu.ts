import { CPU_FAMILY } from "../vocab/specs";
import { isEmptyValue } from "../vocab/text";
import { EMPTY, type Normalized, ok, tidy } from "./result";

const VENDORS: [RegExp, string][] = [
  [/^(?:core\b|i[3579]\b|xeon|celeron|pentium|atom)/i, "Intel"],
  [/^(?:ryzen|threadripper|epyc|athlon)/i, "AMD"],
  [/^m[1-4]\b/i, "Apple"],
  [/^snapdragon/i, "Qualcomm"],
];

/**
 * The CPU tidied, not split up (SPEC §6): a known family gets its maker's
 * name (`i5-1245U` → `Intel Core i5-1245U`); a count becomes `2 × `.
 */
export function normalizeCpu(raw: string): Normalized<string> {
  const text = tidy(raw);
  if (isEmptyValue(text)) return EMPTY;
  if (!CPU_FAMILY.test(text)) return ok(text, 0.6, "Not a CPU family we know.");

  const count = /^(\d+)\s*x\s*/i.exec(text);
  let rest = text.slice(count?.[0].length ?? 0).replace(/^(?:intel|amd|apple|qualcomm)\s+/i, "");
  if (/^i[3579]\b/i.test(rest)) rest = `Core ${rest}`;
  rest = rest.replace(/^core\b/i, "Core").replace(/^(i[3579])/i, (m) => m.toLowerCase());
  rest = rest.replace(/^(m[1-4])\b/i, (m) => m.toUpperCase());
  const vendor = VENDORS.find(([pattern]) => pattern.test(rest))?.[1];
  const name = vendor ? `${vendor} ${capitalizeFamily(rest)}` : text;
  return ok(count ? `${count[1]} × ${name}` : name);
}

/** "xeon silver" → "Xeon silver": only the family word is capitalised; the rest is kept as written. */
function capitalizeFamily(text: string): string {
  return text.replace(/^(core|xeon|celeron|pentium|atom|ryzen|threadripper|epyc|athlon|snapdragon)\b/i, (w) =>
    w === "epyc" || w === "EPYC" ? "EPYC" : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase(),
  );
}
