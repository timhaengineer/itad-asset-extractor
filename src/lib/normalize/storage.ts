import type { Drive, Storage } from "../model";
import { isEmptyValue } from "../vocab/text";
import { EMPTY, type Normalized, failed, ok, tidy } from "./result";
import type { HeaderUnit } from "./unit";

/** One drive in text: an optional count, a size and a unit. */
const SIZE = /(?:(\d+)\s*x\s*)?(\d+(?:\.\d+)?)\s*(tib|tb|t|gib|gb|g|mb)\b/i;
const BARE = /^\d+(?:\.\d+)?$/;

/** Storage as a list of drives, kept as written (SPEC §6). */
export function normalizeStorage(raw: string, headerUnit?: HeaderUnit): Normalized<Storage> {
  const text = tidy(raw);
  if (isEmptyValue(text)) return EMPTY;

  if (BARE.test(text)) {
    const size = Number(text);
    if (!(size > 0)) return failed("Not a drive size.");
    if (headerUnit === "tb") return ok([{ count: 1, size, unit: "TB" }]);
    if (headerUnit === "gb") return ok([{ count: 1, size, unit: "GB" }]);
    return ok([{ count: 1, size, unit: "GB" }], 0.8, "No unit; GB assumed.");
  }

  const notes: string[] = [];
  const raid = /\bRAID\s*\d+\b/i.exec(text);
  if (raid) notes.push(raid[0].toUpperCase().replace(/\s+/, " "));

  const drives: Drive[] = [];
  for (const part of text.split(/\s*(?:\+|,|\band\b)\s*/i)) {
    const m = SIZE.exec(part);
    if (!m) continue;
    const drive: Drive = { count: m[1] ? Number(m[1]) : 1, size: Number(m[2]), unit: unitOf(m[3] ?? "") };
    const type = typeOf(part);
    if (type) drive.type = type;
    else if (/\bSAS\b/i.test(part)) notes.push("SAS drives: SSD or HDD not stated.");
    if (/^mb$/i.test(m[3] ?? "")) {
      drive.size = Math.round((drive.size / 1000) * 1000) / 1000;
      notes.push(`Converted from ${m[2]} MB.`);
    }
    drives.push(drive);
  }
  if (drives.length === 0) return failed("No size.");
  return ok(drives, undefined, notes.length > 0 ? notes.join(" ") : undefined);
}

function unitOf(unit: string): Drive["unit"] {
  const u = unit.toLowerCase();
  if (u === "tib") return "TiB";
  if (u === "gib") return "GiB";
  if (u === "tb" || u === "t") return "TB";
  return "GB";
}

/** NVMe and eMMC first: "512GB NVMe SSD" is NVMe. "M.2" alone says nothing. */
function typeOf(text: string): Drive["type"] {
  if (/\bnvme\b/i.test(text)) return "NVMe";
  if (/\bemmc\b/i.test(text)) return "eMMC";
  if (/\bssd\b/i.test(text)) return "SSD";
  if (/\bhdd\b|hard (?:disk|drive)/i.test(text)) return "HDD";
  return undefined;
}

/** For the table: `2 × 1 TB SSD + 1 TB HDD`. */
export function formatStorage(drives: Storage): string {
  return drives
    .map((d) => `${d.count > 1 ? `${d.count} × ` : ""}${d.size} ${d.unit}${d.type ? ` ${d.type}` : ""}`)
    .join(" + ");
}

/** A total in GB for sorting and export: TB × 1000 (as drives are sold), GiB × 1.074, TiB × 1100. */
export function storageTotalGb(drives: Storage): number {
  const factor = { GB: 1, TB: 1000, GiB: 1.074, TiB: 1100 } as const;
  const total = drives.reduce((sum, d) => sum + d.count * d.size * factor[d.unit], 0);
  return Math.round(total * 10) / 10;
}
