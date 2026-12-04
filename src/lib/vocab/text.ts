/** Small text helpers shared by column mapping and the normalizers. */

/** Lower case, punctuation (except `#`) as spaces, spaces collapsed: `S/N` → `s n`, `RAM (GB)` → `ram gb`. */
export function normalizeName(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}#]+/gu, " ")
    .trim();
}

/** `normalizeName` without spaces: `S/N` → `sn`. */
export function compactName(text: string): string {
  return normalizeName(text).replace(/ /g, "");
}

/** Values that mean "nothing here" (SPEC §6). They count as empty, never as a value. */
const EMPTY = new Set(["", "-", "—", "–", "n/a", "na", "none", "unknown", "tbc", "tba", "?", "nil", "null"]);

export function isEmptyValue(text: string): boolean {
  return EMPTY.has(text.trim().toLowerCase());
}

/**
 * Optimal string alignment distance: insertions, deletions, substitutions
 * and swaps of two neighbouring letters each cost 1 (`modle` → `model` is 1).
 */
export function editDistance(a: string, b: string): number {
  const rows = a.length + 1;
  const cols = b.length + 1;
  const d: number[][] = Array.from({ length: rows }, (_, i) =>
    Array.from({ length: cols }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)),
  );
  const at = (i: number, j: number) => d[i]?.[j] ?? Number.POSITIVE_INFINITY;
  for (let i = 1; i < rows; i++) {
    const row = d[i];
    if (!row) continue;
    for (let j = 1; j < cols; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let best = Math.min(at(i - 1, j) + 1, at(i, j - 1) + 1, at(i - 1, j - 1) + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) best = Math.min(best, at(i - 2, j - 2) + 1);
      row[j] = best;
    }
  }
  return at(a.length, b.length);
}
