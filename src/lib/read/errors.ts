/**
 * Read errors and the size limit, kept apart from the reader so the UI can
 * use them without loading SheetJS.
 */
import type { ReadError, ReadErrorCode } from "./types";

export const MAX_FILE_BYTES = 10 * 1024 * 1024;

const MESSAGES: Record<ReadErrorCode, string> = {
  EMPTY_FILE: "This file is empty. Check that you picked the right file, or export it again.",
  TOO_LARGE: `This file is over ${MAX_FILE_BYTES / 1024 / 1024} MB. Remove sheets or rows you don't need, or split it into smaller files, then try again.`,
  UNSUPPORTED_TYPE:
    "Only Excel (.xlsx, .xls) and CSV files can be read. In Excel or Google Sheets, use Save As or Download to get one of these.",
  ENCRYPTED:
    "This file is password-protected. Open it in Excel, remove the password (File › Info › Protect Workbook), save it, and upload it again.",
  UNREADABLE:
    "This file can't be read as a spreadsheet. It may be damaged, or not really a spreadsheet. Open it in Excel, save it again as .xlsx or .csv, and upload that.",
  NO_DATA: "This file has no data in it. Check that you picked the right file.",
};

/**
 * The error for a code, with its message. The UI also uses it to refuse a
 * file over the size limit before reading it into memory.
 */
export function readError(code: ReadErrorCode): ReadError {
  return { code, message: MESSAGES[code] };
}
