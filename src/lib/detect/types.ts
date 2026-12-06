import { z } from "zod";
import { Warning } from "../model";

/** One column of a table. `header` is "" when the column has no name. */
export const Column = z.object({
  /** 0-based index into each row's cells. */
  index: z.number().int().nonnegative(),
  /** The column letter the user sees in Excel: A, B, … AA. */
  letter: z.string().min(1),
  header: z.string(),
});
export type Column = z.infer<typeof Column>;

/** A row the table kept: `row` is the 1-based spreadsheet row number. */
export const DataRow = z.object({
  row: z.number().int().positive(),
  /** One string per column, so `cells[i]` belongs to `columns[i]`. */
  cells: z.array(z.string()),
  /**
   * The row has cells past the header's last name, and most rows don't: an
   * unquoted comma has likely split a cell and moved its values right.
   */
  longerThanHeader: z.boolean().optional(),
});
export type DataRow = z.infer<typeof DataRow>;

export const SkipReason = z.enum([
  /** A title or note above the header row. */
  "above_header",
  "blank",
  /** "Total", "Subtotal", "Grand total" and similar. */
  "total",
  /** A single cell of text in a wide table: a section label or comment. */
  "note",
  /** The header again, as when a report repeats it on every page. */
  "repeated_header",
]);
export type SkipReason = z.infer<typeof SkipReason>;

export const SkippedRow = z.object({
  row: z.number().int().positive(),
  reason: SkipReason,
  /** The row's text, joined, so the user can see what was skipped. */
  text: z.string(),
});
export type SkippedRow = z.infer<typeof SkippedRow>;

export const Table = z.object({
  sheet: z.string(),
  /** 1-based row of the header, or null if no header row was found. */
  headerRow: z.number().int().positive().nullable(),
  /** How sure we are that `headerRow` is right. A rule of thumb, 0–1. */
  headerConfidence: z.number().min(0).max(1),
  columns: z.array(Column),
  rows: z.array(DataRow),
  skipped: z.array(SkippedRow),
  warnings: z.array(Warning),
});
export type Table = z.infer<typeof Table>;

export const FindTableResult = z.discriminatedUnion("found", [
  z.object({ found: z.literal(true), table: Table }),
  z.object({ found: z.literal(false), sheet: z.string(), message: z.string().min(1) }),
]);
export type FindTableResult = z.infer<typeof FindTableResult>;
