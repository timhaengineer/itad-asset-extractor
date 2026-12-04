import { z } from "zod";
import { Warning } from "../model";

/**
 * One sheet as text. `rows[r][c]` is the cell at spreadsheet row r+1,
 * column c+1, so row and column numbers match what the user sees in Excel,
 * even when the data doesn't start at A1. Rows are ragged: trailing empty
 * cells and trailing empty rows are left out, so a missing cell means "".
 */
export const Sheet = z.object({
  name: z.string(),
  hidden: z.boolean(),
  rows: z.array(z.array(z.string())),
});
export type Sheet = z.infer<typeof Sheet>;

export const ReadErrorCode = z.enum([
  "EMPTY_FILE",
  "TOO_LARGE",
  "UNSUPPORTED_TYPE",
  "ENCRYPTED",
  "UNREADABLE",
  "NO_DATA",
]);
export type ReadErrorCode = z.infer<typeof ReadErrorCode>;

/** Why a file can't be read, and what the user can do next, in plain words. */
export const ReadError = z.object({
  code: ReadErrorCode,
  message: z.string().min(1),
});
export type ReadError = z.infer<typeof ReadError>;

export const ReadResult = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true), sheets: z.array(Sheet), warnings: z.array(Warning) }),
  z.object({ ok: z.literal(false), error: ReadError }),
]);
export type ReadResult = z.infer<typeof ReadResult>;
