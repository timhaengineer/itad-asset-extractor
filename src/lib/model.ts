import { z } from "zod";

/** Where a value came from. `user` means the user set it in the UI. */
export const Source = z.enum(["column", "text", "inferred", "user"]);
export type Source = z.infer<typeof Source>;

/**
 * A value plus how sure we are of it, and the text it came from.
 * Confidence is a ranked rule of thumb (0–1), not a measured probability.
 */
export const Extracted = <T extends z.ZodType>(value: T) =>
  z.object({
    value,
    confidence: z.number().min(0).max(1),
    source: Source,
    /** The original text, always kept: a cell, or the piece of a description. */
    raw: z.string(),
    note: z.string().optional(),
  });
export type Extracted<T> = {
  value: T;
  confidence: number;
  source: Source;
  raw: string;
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

/** One kind of drive, as written: size and unit are kept, not converted. `2x 1TB SSD` is count 2. */
export const Drive = z.object({
  count: z.number().int().positive(),
  size: z.number().positive(),
  unit: z.enum(["GB", "TB", "GiB", "TiB"]),
  type: z.enum(["SSD", "HDD", "NVMe", "eMMC"]).optional(),
});
export type Drive = z.infer<typeof Drive>;

/** All the drives in an asset: `256GB SSD + 1TB HDD` is two. */
export const Storage = z.array(Drive).min(1);
export type Storage = z.infer<typeof Storage>;

/** The fields a column can be mapped to. `description` is combined text, read by describe. */
export const Field = z.enum([
  "assetTag",
  "type",
  "brand",
  "model",
  "serial",
  "cpu",
  "ramGb",
  "storage",
  "screenInch",
  "purchaseDate",
  "assignedTo",
  "location",
  "notes",
  "description",
]);
export type Field = z.infer<typeof Field>;

/** Something the user should know about a file, sheet, row or cell. */
export const Warning = z.object({
  code: z.string().min(1),
  message: z.string().min(1),
  sheet: z.string().optional(),
  row: z.number().int().positive().optional(),
  column: z.string().optional(),
  /** For a warning on one value: which field. */
  field: Field.optional(),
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

  /** Raw text a normalizer couldn't read, by field. Kept and shown, never dropped. */
  unreadable: z.partialRecord(Field, z.string()).default({}),
  /** Columns we didn't map, kept as raw text by header. */
  extras: z.record(z.string(), z.string()).default({}),
  warnings: z.array(Warning).default([]),
});
export type Asset = z.infer<typeof Asset>;
