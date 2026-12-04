/**
 * What a normalizer returns (SPEC §6). It never throws.
 * - `ok`: the value, with `cap` (the most confidence it can have) and a
 *   `note` when an assumption was made. `byUser`: settled by the user's choice.
 * - `empty`: nothing there (`N/A`, `-`): not a warning.
 * - `failed`: the text can't be read; it is kept as raw text, with a warning.
 */
export type Normalized<T> =
  | { status: "ok"; value: T; cap?: number; note?: string; byUser?: true }
  | { status: "empty" }
  | { status: "failed"; reason: string };

export const EMPTY = { status: "empty" } as const;

export function ok<T>(value: T, cap?: number, note?: string): Normalized<T> {
  const out: { status: "ok"; value: T; cap?: number; note?: string } = { status: "ok", value };
  if (cap !== undefined) out.cap = cap;
  if (note !== undefined) out.note = note;
  return out;
}

export function failed(reason: string): Normalized<never> {
  return { status: "failed", reason };
}

/** Trims and collapses spaces. */
export function tidy(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}
