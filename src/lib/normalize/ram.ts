import { findSizes } from "../vocab/specs";
import { isEmptyValue } from "../vocab/text";
import { EMPTY, type Normalized, failed, ok, tidy } from "./result";
import type { HeaderUnit } from "./unit";

const MIN_GB = 0.5;
const MAX_GB = 16384;
const BARE = /^\d+(?:\.\d+)?$/;

/** RAM in GB (SPEC §6). MB is divided by 1024, as memory counts 1024 MB per GB. */
export function normalizeRam(raw: string, headerUnit?: HeaderUnit): Normalized<number> {
  const text = tidy(raw);
  if (isEmptyValue(text)) return EMPTY;

  if (BARE.test(text)) {
    const n = Number(text);
    if (headerUnit === "mb") return inRange(n / 1024);
    if (headerUnit === "tb") return inRange(n * 1024);
    if (headerUnit === "gb") return inRange(n);
    if (n >= 1024 && n % 512 === 0) {
      return inRange(n / 1024, 0.8, `No unit; a number this large is taken as MB (${n} MB).`);
    }
    return inRange(n, 0.8, "No unit; GB assumed.");
  }

  // "8GB + 8GB" adds up; "2x 8GB" counts. Only sizes before any speed (DDR4 3200) count.
  const sizes = findSizes(text);
  const first = sizes[0];
  if (!first) return failed("Not a memory size.");
  const parts = /\+/.test(text) ? sizes : [first];
  const gb = parts.reduce((sum, s) => sum + s.gb * s.count, 0);
  const note =
    first.count > 1
      ? `${first.count} × ${trimNumber(first.gb)} GB`
      : parts.length > 1
        ? `${parts.map((s) => `${trimNumber(s.gb)} GB`).join(" + ")} added up`
        : undefined;
  return inRange(gb, undefined, note);
}

function inRange(gb: number, cap?: number, note?: string): Normalized<number> {
  if (!(gb >= MIN_GB)) return failed("Too small for a memory size.");
  if (gb > MAX_GB) return failed("Too large for a memory size.");
  return ok(trimNumber(gb), cap, note);
}

/** Up to 2 decimals, without float noise: 0.5, 15.6, 16. */
function trimNumber(n: number): number {
  return Math.round(n * 100) / 100;
}
