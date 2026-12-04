import { z } from "zod";

/** Where a value came from. `user` means the user set it in the UI. */
export const Source = z.enum(["column", "text", "inferred", "user"]);
export type Source = z.infer<typeof Source>;

/**
 * A value plus how sure we are of it.
 * Confidence is a ranked rule of thumb (0–1), not a measured probability.
 */
export const Extracted = <T extends z.ZodType>(value: T) =>
  z.object({
    value,
    confidence: z.number().min(0).max(1),
    source: Source,
    note: z.string().optional(),
  });
export type Extracted<T> = {
  value: T;
  confidence: number;
  source: Source;
  note?: string;
};

/** Values below this confidence are shown for review. */
export const REVIEW_THRESHOLD = 0.7;

export function needsReview(v: Extracted<unknown>): boolean {
  return v.source !== "user" && v.confidence < REVIEW_THRESHOLD;
}

/** A calendar date as `yyyy-mm-dd`. Must be a real date. Never a JS `Date`. */
export const IsoDate = z.iso.date();
export type IsoDate = z.infer<typeof IsoDate>;

/** Storage as written: size and unit are kept, not converted. */
export const Storage = z.object({
  size: z.number().positive(),
  unit: z.enum(["GB", "TB", "GiB", "TiB"]),
  type: z.enum(["SSD", "HDD", "NVMe", "eMMC"]).optional(),
});
export type Storage = z.infer<typeof Storage>;

/** Something the user should know about a file, sheet, row or cell. */
export const Warning = z.object({
  code: z.string().min(1),
  message: z.string().min(1),
  sheet: z.string().optional(),
  row: z.number().int().positive().optional(),
  column: z.string().optional(),
});
export type Warning = z.infer<typeof Warning>;

/** Where a row was found. `row` is the 1-based spreadsheet row number. */
export const RowRef = z.object({
  sheet: z.string(),
  row: z.number().int().positive(),
});
export type RowRef = z.infer<typeof RowRef>;

const Text = z.string().min(1);

/** One asset, from one row. Every field may be missing. */
export const Asset = z.object({
  rowRef: RowRef,
  /** False for monitors, docks, phones, etc. They are kept but not counted as computers. */
  isComputer: z.boolean().default(true),

  brand: Extracted(Text).optional(),
  model: Extracted(Text).optional(),
  type: Extracted(Text).optional(),
  productLine: Extracted(Text).optional(),
  cpu: Extracted(Text).optional(),
  ramGb: Extracted(z.number().positive()).optional(),
  storage: Extracted(Storage).optional(),
  screenInch: Extracted(z.number().positive()).optional(),
  serial: Extracted(Text).optional(),

  // Bonus fields
  assetTag: Extracted(Text).optional(),
  purchaseDate: Extracted(IsoDate).optional(),
  assignedTo: Extracted(Text).optional(),
  location: Extracted(Text).optional(),
  notes: Extracted(Text).optional(),

  /** Columns we didn't map, kept as raw text by header. */
  extras: z.record(z.string(), z.string()).default({}),
  warnings: z.array(Warning).default([]),
});
export type Asset = z.infer<typeof Asset>;
