/**
 * The shapes `parseFile` takes and returns (SPEC §1). The UI depends on
 * these and nothing else in `src/lib`.
 */
import { z } from "zod";
import { SkippedRow } from "./detect/types";
import { Asset, Field, Warning } from "./model";
import { ReadError } from "./read/types";

/** What the user fixed in the UI, by sheet name and column letter. Empty on the first run. */
export const UserChoices = z.object({
  sheets: z
    .record(
      z.string(),
      z.object({
        ignore: z.boolean().optional(),
        headerRow: z.number().int().positive().optional(),
        columns: z.record(z.string(), z.union([Field, z.literal("ignore")])).optional(),
        dateOrder: z.record(z.string(), z.enum(["dmy", "mdy"])).optional(),
      }),
    )
    .optional(),
});
export type UserChoices = z.infer<typeof UserChoices>;

/** How one column was mapped. `none`: no field matched, so it is kept in `Asset.extras`. */
export const ColumnMapping = z.object({
  letter: z.string().min(1),
  header: z.string(),
  /** The key of this column's values in `Asset.extras` when it has no field. */
  label: z.string().min(1),
  field: Field.nullable(),
  confidence: z.number().min(0).max(1),
  source: z.enum(["header", "fuzzy", "content", "user", "none"]),
  note: z.string().optional(),
});
export type ColumnMapping = z.infer<typeof ColumnMapping>;

const SheetBase = z.object({ name: z.string(), hidden: z.boolean() });

export const SheetResult = z.discriminatedUnion("status", [
  SheetBase.extend({
    status: z.literal("table"),
    headerRow: z.number().int().positive().nullable(),
    headerConfidence: z.number().min(0).max(1),
    columns: z.array(ColumnMapping),
    skipped: z.array(SkippedRow),
    assetCount: z.number().int().nonnegative(),
    /** Set when most of this sheet's serials are in an earlier sheet. */
    copyOf: z.string().optional(),
  }),
  SheetBase.extend({ status: z.literal("no_table"), message: z.string().min(1) }),
  SheetBase.extend({ status: z.literal("ignored") }),
]);
export type SheetResult = z.infer<typeof SheetResult>;

const Count = z.number().int().nonnegative();

export const Summary = z.object({
  assets: Count,
  computers: Count,
  notComputers: Count,
  /** Assets with a value below the review threshold, or one that couldn't be read. */
  needsReview: Count,
  duplicateSerials: Count,
  skippedRows: Count,
  /** Assets per type; no type counts as "Unknown". */
  byType: z.record(z.string(), Count),
});
export type Summary = z.infer<typeof Summary>;

/**
 * The steps of `parseFile`, in order. Later steps (map, normalize…) are
 * added here as they are built, and the UI lists them while a file is read.
 */
export const ProgressStep = z.enum(["read", "find", "build"]);
export type ProgressStep = z.infer<typeof ProgressStep>;

/**
 * How far `parseFile` has got. `total` is 0 when the step can't be measured
 * (SheetJS reads a file in one call), so the UI shows no percentage for it.
 */
export const Progress = z.object({
  step: ProgressStep,
  done: z.number().int().nonnegative(),
  total: z.number().int().nonnegative(),
});
export type Progress = z.infer<typeof Progress>;

export const ParseResult = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(false), error: ReadError }),
  z.object({
    ok: z.literal(true),
    file: z.object({ name: z.string(), sizeBytes: Count }),
    sheets: z.array(SheetResult),
    assets: z.array(Asset),
    summary: Summary,
    /** File and sheet level. A single asset's warnings are on the asset. */
    warnings: z.array(Warning),
  }),
]);
export type ParseResult = z.infer<typeof ParseResult>;
