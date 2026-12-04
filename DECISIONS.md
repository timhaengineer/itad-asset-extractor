# Decisions

Decisions made while building. Decisions made up front are in [PLAN.md](PLAN.md).

## Task 3: reading files

| Decision | Why |
|---|---|
| The file's content decides how it is read, not its name. A CSV named `.xls` is read as CSV, and an Excel file named `.csv` is read as Excel, each with a `FILE_TYPE_MISMATCH` warning. Other extensions are refused before reading. | Some systems save CSV with an `.xls` name. SheetJS will read almost any bytes as one-cell text (a PDF came out as a "sheet"), so content is checked first: zip or OLE means Excel, otherwise it must look like text. |
| Number cells: a cell in the General format is written out in full (`123456789012`); a cell with any other format is kept as Excel shows it (`16 GB`, `15.6`). | General shows long numbers as `1.23457E+11`, which loses digits of a serial. A chosen format is what the user sees and means. |
| Real date cells become `yyyy-mm-dd` using whole-number maths, never a JS `Date`. A time-only cell (`12:00`) stays as shown. Excel's fake 29 Feb 1900 is kept as shown, with a warning. | The result is the same in every timezone. Tests run in Sydney, Los Angeles and UTC time to prove it. |
| A format counts as a date if it has a `d` or `y` outside quotes and `[...]`. | SheetJS's `is_date` also says yes to time-only formats such as `[h]:mm`, which would turn 30 hours into 1 Jan 1900. |
| CSV text is read as UTF-16 (if it has a byte order mark), then UTF-8, then Windows-1252 with a warning. | Excel on Windows still saves plain "CSV" as Windows-1252, and "Unicode Text" as UTF-16. |
| The grid is built from the cells that exist, not the sheet's stated range. Rows are ragged: a missing cell means `""`. | A stray formatted cell can make the range claim a million rows by 16,000 columns. |
| ENCRYPTED is reported only for OLE files whose read fails with "password" or "encrypt". | A damaged zip also makes SheetJS say "Unsupported ZIP encryption", which would mislead the user. |
| The "too large" case is tested with bytes made in memory, not a file in `fixtures/broken/`. | No need to commit a 10 MB file. |
| `fixtures/excel-dates.xlsx` added to the fixture list. | Neither sample file has a real date cell, so the 1900 date system needs a file of its own, to compare with `mac-1904.xlsx`. |
| The brief's sample files are read from `../problem/`, outside the repo. Their tests are skipped if the folder isn't there. | The brief isn't committed. |

## Dependencies

| Package | Why |
|---|---|
| `xlsx` 0.20.3, from the SheetJS CDN | Reads .xlsx, .xls and CSV. The npm release (0.18.5) is outdated and has known security issues. |
| `tsx` (dev) | Runs `scripts/make-fixtures.ts` on Node 20, which can't run TypeScript on its own. |
