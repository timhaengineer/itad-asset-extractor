/**
 * Checks across all assets of all sheets, after build and classify (SPEC §10):
 * copied sheets, duplicate serials, missing serials, and the summary.
 */
import type { Summary } from "../contract";
import { type Asset, type Extracted, type Warning, needsReview } from "../model";

const COPY_MIN_SERIALS = 3;
const COPY_SHARE = 0.6;

/** Serials are compared in upper case without spaces, `-` or `.` (SPEC §6). */
export function serialKey(serial: string): string {
  return serial.toUpperCase().replace(/[\s.-]/g, "");
}

const VALUE_FIELDS = [
  "brand",
  "model",
  "type",
  "productLine",
  "cpu",
  "ramGb",
  "storage",
  "screenInch",
  "serial",
  "assetTag",
  "purchaseDate",
  "assignedTo",
  "location",
  "notes",
] as const satisfies readonly (keyof Asset)[];

/** A value below 0.7, a value it couldn't read, or anything it warned about. */
export function assetNeedsReview(asset: Asset): boolean {
  if (asset.warnings.length > 0) return true;
  if (Object.keys(asset.unreadable).length > 0) return true;
  return VALUE_FIELDS.some((f) => {
    const v: Extracted<unknown> | undefined = asset[f];
    return v !== undefined && needsReview(v);
  });
}

export type CheckResult = {
  /** Copied sheet → the earlier sheet it copies. */
  copies: Record<string, string>;
  /** Sheet-level warnings (`SHEET_COPY`). Asset warnings are added to the assets. */
  warnings: Warning[];
  summary: Omit<Summary, "skippedRows">;
};

/**
 * Runs the checks. `sheetOrder` is the workbook's sheet order, so a copy is
 * always the later sheet. Adds warnings to the assets it is given.
 */
export function runChecks(assets: Asset[], sheetOrder: string[]): CheckResult {
  const bySheet = new Map<string, Asset[]>(sheetOrder.map((s) => [s, []]));
  for (const a of assets) bySheet.get(a.rowRef.sheet)?.push(a);

  const keysOf = (sheet: string) =>
    new Set((bySheet.get(sheet) ?? []).flatMap((a) => (a.serial ? [serialKey(a.serial.value)] : [])));

  // Copied sheets: most of a sheet's serials are in one earlier sheet.
  const copies: Record<string, string> = {};
  const warnings: Warning[] = [];
  sheetOrder.forEach((sheet, i) => {
    const keys = keysOf(sheet);
    if (keys.size < COPY_MIN_SERIALS) return;
    let best: { sheet: string; shared: number } | null = null;
    for (const earlier of sheetOrder.slice(0, i)) {
      const theirs = keysOf(earlier);
      const shared = [...keys].filter((k) => theirs.has(k)).length;
      if (!best || shared > best.shared) best = { sheet: earlier, shared };
    }
    if (!best || best.shared / keys.size < COPY_SHARE) return;
    copies[sheet] = best.sheet;
    warnings.push({
      code: "SHEET_COPY",
      message: `"${sheet}" looks like a copy of "${best.sheet}": ${best.shared} of its ${keys.size} serials are there too. Its repeated assets are counted once; you can ignore this sheet.`,
      sheet,
    });
  });

  // A copy's asset whose serial is in its source is the same asset again.
  const sourceKeys = new Map(Object.entries(copies).map(([copy, source]) => [copy, keysOf(source)]));
  const isRepeat = (a: Asset) =>
    a.serial !== undefined && (sourceKeys.get(a.rowRef.sheet)?.has(serialKey(a.serial.value)) ?? false);
  const counted = assets.filter((a) => !isRepeat(a));

  // Duplicate serials, among the assets counted.
  const byKey = new Map<string, Asset[]>();
  for (const a of counted) {
    if (!a.serial) continue;
    const key = serialKey(a.serial.value);
    byKey.set(key, [...(byKey.get(key) ?? []), a]);
  }
  let duplicateSerials = 0;
  for (const same of byKey.values()) {
    if (same.length < 2) continue;
    duplicateSerials++;
    for (const a of same) {
      const others = same.filter((o) => o !== a).map((o) => `${o.rowRef.sheet}, row ${o.rowRef.row}`);
      const shown = others.length > 3 ? `${others.slice(0, 3).join("; ")} and ${others.length - 3} more` : others.join("; ");
      a.warnings.push(warning(a, "DUPLICATE_SERIAL", `This serial is also on ${shown}.`));
    }
  }

  // Missing serials: a computer needs one for disposal.
  for (const a of assets) {
    if (a.isComputer && !a.serial && a.unreadable.serial === undefined) {
      a.warnings.push(warning(a, "MISSING_SERIAL", "A computer with no serial number: disposal needs one."));
    }
  }

  const byType: Record<string, number> = {};
  for (const a of counted) {
    const type = a.type?.value ?? "Unknown";
    byType[type] = (byType[type] ?? 0) + 1;
  }
  const computers = counted.filter((a) => a.isComputer).length;
  return {
    copies,
    warnings,
    summary: {
      assets: counted.length,
      computers,
      notComputers: counted.length - computers,
      needsReview: counted.filter(assetNeedsReview).length,
      duplicateSerials,
      byType,
    },
  };
}

function warning(asset: Asset, code: string, message: string): Warning {
  return { code, message, sheet: asset.rowRef.sheet, row: asset.rowRef.row, field: "serial" };
}
