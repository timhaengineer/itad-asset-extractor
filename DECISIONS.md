# Decisions

Decisions made while building. Decisions made up front are in [PLAN.md](PLAN.md) and [SPEC.md](SPEC.md).

## After task 4: a full spec before more code

| Decision | Why |
|---|---|
| I stopped coding after task 4 and wrote [SPEC.md](SPEC.md) end to end: the contract, each step's rules with examples, confidence, export, UX and warning codes. Its sections on read and find table (§3–4) were written from the code of tasks 3–4 and checked against it; §5 onward were designed before any of that code. | The plan described the pipeline but not each step's rules or the screens. The brief judges "user experience, especially when things go wrong", and the rest of the work depends on those rules. |
| Tasks were reordered as a walking skeleton: an end-to-end app (upload to table) comes next, and each later task makes one step smarter and shows it in the UI. Fixing the mapping became a Must. | So there is always a working app to demo, and the UI is never what gets cut. A live test with unseen files will hit a wrong guess, and the user must be able to fix it. |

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

## Task 4: finding the table

| Decision | Why |
|---|---|
| The header row is the row that looks most like column names: short text cells ("labels"), counting extra for words common in asset lists (`serial`, `model`, `ram`…). If two rows score about the same, the first wins. | A list of known words makes this explainable. A misspelt header ("Seriel Numbr") is still found from the names it gets right. |
| A cell with a token mixing letters and digits (`16GB`, `i5`, `G8`, `5CG1234XYZ`) is not a label. | A description like `HP EliteBook 840 G8 / … / 256GB SSD` contains "SSD" and would otherwise look like a header. |
| A row with a header word, directly above another header-like row, scores half. | Stops a title such as "IT asset list" beating the real header "Description" in a one-column file. |
| Skipped rows, each listed with its reason: non-blank rows above the header, blank rows, totals (`Total`, `Subtotal`, `Grand total`, `Sum`, `Count` in the first filled cell of a mostly empty row), a repeated header, and notes. | Never drop a row silently. |
| A note is one filled cell in a table of 3 or more columns, with no digit or starting like a note (`Note:`, `NB`, `*`…). A lone cell with a digit is kept. | A lone `Dell Lat 5420 i7 16GB` is an asset; a lone `Sydney office` is a section label. |
| A row with mostly label cells and at least half the header's known words (and 2 or more) ends the table, with a `SECOND_TABLE` warning naming the rows not read. The same header repeated is skipped, not treated as a second table. | Reports repeat the header on each page; a second table has a different one. A data row with a couple of header words ("Storage room", "RAM upgrade") is not a header, as most of its cells are values. |
| With no header row, rows that contain a token like `16GB` or a serial are read as data (at least two needed), with a `NO_HEADER_ROW` warning. Otherwise the sheet has no table. | A sheet of sentences ("Please do not edit") is not a table. |
| Header confidence is 0.9 with 3+ known words (or half the names known), else 0.6 with a `HEADER_ROW_UNSURE` warning; 0.4 with no header. | Ranked rules of thumb, as in PLAN. |

## Task 5: skeleton

| Decision | Why |
|---|---|
| Parsing runs in a Web Worker from the start, with the main thread as a fallback if the worker can't start. | A 10 MB CSV took 1.3 s to read and find its table in Node (0.5 s read, 0.8 s find), before any mapping. On the main thread the page would freeze. |
| SheetJS loads only in the worker. The size limit and error messages moved to `read/errors.ts`, which doesn't import SheetJS, so the page can refuse a large file before reading it. | Keeps about 475 KB out of the page's own bundle. |
| `ColumnMapping` gained `label` (the column's key in `extras`) and source `none` (no field matched, confidence 0). Added to SPEC §1. | SPEC had no source for an unmapped column, and the UI would have had to repeat the rule for empty and repeated headers. |
| A file with no table in any sheet is `ok: true` with every sheet `no_table`; the UI shows a "No table found" screen. A crash in the reader shows "Something went wrong". Both added to SPEC §12. | Neither state was in SPEC. The file itself was read fine, and a bug must never leave the page stuck on "Reading". |
| Reading shows each step and a bar; `parseFile` takes an optional `onProgress`, called about 100 times a step at most, and the worker sends at most one update per 100 ms. Cancel stops the worker and starts a new one. Added to SPEC §1 and §12. | A 10 MB file takes seconds, and more as steps are added. Saying which step is running beats a bare spinner. Opening the file has no measurable progress, so it gets a moving bar rather than a fake percentage. |
| The table shows 100 rows a page. Added to SPEC §12. | Rendering 80,000 rows at once freezes the browser. |
| The data model changes in SPEC §1 changed expected values in `model.test.ts` (`raw` on every value; storage as a list of drives). | Planned in SPEC §1, not to make a test pass. |

## Task 6: mapping columns

| Decision | Why |
|---|---|
| Brands, types, CPU families and size patterns live in `src/lib/vocab/`, shared by column mapping now and by the normalizers and describe later. | Content matching needs them before the normalizers exist (task 8). One list, so the two can't disagree. |
| Until build (task 10), every column's raw text stays in `extras`, mapped or not. The table shows each column's mapping in its header. | A mapped value needs its normalizer to become a typed field (RAM as a number). The pipeline test's expected mappings changed from `none` to the real ones on purpose. |
| A near-name match needs 4+ letters in both the header and the name. Added to SPEC §5. | A test found `ROM` matching `room` (one letter apart). |
| A header naming two fields counts as a description only with a separator (`CPU / RAM / Disk`, `Make/Model`). Without one (`Storage location`) it gets no header match. Added to SPEC §5. | `Make/Model` holds `Dell Latitude 5420`, which describe can split; `Storage location` is a location, not storage, and guessing either would be silent. |
| Content matching gained an asset-tag rule (letters then digits, mostly one shared prefix) and needs 2+ values; sizes fitting both RAM and storage are capped at 0.6. The header check is looser than content matching (bare numbers count) and only covers fields with a shape. Added to SPEC §5. | `IT-0001` also looks like a serial; serials don't share a prefix. A lone value proves nothing. `256GB` could be either. Bare `14` under `Display` is fine, but alone in an unnamed column it could be anything. |
| The mapping badge shows confidence in words ("sure", "fairly sure", "not sure: check this") next to the number. | The numbers are rules of thumb; words say what to do without suggesting false precision. |

## Task 7: fixing the mapping

| Decision | Why |
|---|---|
| The contract gained: column choice `none` (keep as an extra); `ColumnMapping.ignored` and `samples`; `preview` rows on table and no-table sheets. Added to SPEC §1. | SPEC's `Field \| "ignore"` couldn't say "not used", the columns panel needs sample values even for a dropped column, and the header-row dropdown needs to show rows. |
| `createParseSession` keeps the read file and each table found (per header row); the worker holds one session per open file, and the file's bytes are moved to the worker, not copied. | Measured on a 9 MB CSV: first run 1.7 s; changing a column's field 0.17 s; changing the header row 0.6 s (finds the table again, doesn't read the file). |
| A header row the user picks is trusted (confidence 1.0) but the rows under it are read by the usual rules, so a header-like row still ends the table with `SECOND_TABLE`. | If the user picks the title by mistake, the warning shows why the table is empty, instead of silently reading the real header as an asset. |
| Every sheet has a tab, including sheets with no table (to pick a header row) and ignored sheets (to bring them back). | Ignoring a sheet must be undoable, and a sheet the app couldn't read can still be rescued by the user. |
| While a change is parsed, the results stay on screen, dimmed, with "Updating…", instead of the reading screen. | A change takes a fraction of a second; swapping the whole screen would flash and lose the user's place. |
| Changes to the choices live in `src/lib/choices.ts`, as functions that return new choices and drop empty entries. | Easy to test, and "no choices" is always `{}`. |

## Task 8: normalizers

| Decision | Why |
|---|---|
| Mapped columns now go through their normalizer into typed fields; unmapped columns stay in `extras`. Description columns also stay in `extras` until describe and merge (tasks 9–10). | Build (SPEC §8) needs describe to fill fields from a description; until then its text is still shown, not lost. The pipeline test's expected fields changed on purpose. |
| The table's extra columns are shown by default, with a **Show other columns** toggle (SPEC §12 hid them). | Until describe is built, a description column only appears there. |
| A date read in the order the user chose has source `user`, so it isn't flagged. | The user settled it; flagging it again would ask the same question twice. |
| Table formatting lives in `src/lib/format.ts` (`fieldValue`). | Pure and testable; export (task 13) can use it too. |

## Task 9: combined descriptions

| Decision | Why |
|---|---|
| `describe` returns values with their piece, cap and note; it is not yet wired into the table. Merging with column values (and `VALUE_CONFLICT`) is task 10. | One task, one step: describe can be tested alone on the brief's examples. |
| SPEC §7 gained: more short forms, the CPU word rule, `MacBook`/`iPad`/`iPhone` not as type words, what a "known server" is, and a 0.6 cap on a model that is only leftover text. | Found while writing tests: `MacBook Pro` would have been typed Laptop and lost from the model; `i3-10105 8 GB` took the `8` into the CPU. |

## Task 10: build and merge

| Decision | Why |
|---|---|
| A model or CPU agrees with the description when one contains the other; types agree within a group; storage agrees on its total. Added to SPEC §8. | `i5` in a CPU column and `i5-1145G7` in the description say the same thing more or less precisely; strict equality would flag nearly every row. |
| `Warning` gained `field`, so a value's warnings show in its cell's tooltip. | "Value warnings in the cell" needs to know which value a warning is about; a column letter isn't enough when the value came from a description. |
| New warning `SIZE_UNCLEAR` for a size describe left out. | Leaving it out avoids a guess, but the user should still see it. |
| A description's text stays in `extras` and its column is always shown in the table; other unused columns are hidden behind **Show other columns**, as SPEC §12 first said. This replaces the task 8 decision to show all extras. | The user checks what was read against the text it came from. |
| A description's value for a field whose column couldn't be read is capped at 0.6. Added to SPEC §8. | Found in the browser: `lots` in the RAM column and `16GB 512GB` in the description gave RAM 16 GB at 0.7, unflagged, and `lots` was no longer shown in the cell. The column says something; nothing confirms the description. |
| The demo's "old list" sheet gained a RAM column that disagrees with one description. | So **Try a sample file** shows a `VALUE_CONFLICT`. |

## Task 11: classify

| Decision | Why |
|---|---|
| Short product codes (`Z2`, `DS920+`, `RS1221+`) count only with their brand. Added to SPEC §9. | `Z2` or `RS…` alone could be any model; a wrong inferred type is worse than none. |
| A type not in the list (kept as written) also gets `TYPE_UNKNOWN`. Added to SPEC §9. | It is counted as a computer without the app knowing; the user should check it, as with no type. |
| Classify runs in the pipeline after `buildAsset`, not inside it. | Build's tests stay about columns and descriptions; classify is tested on its own. |
| Product lines live in `src/lib/classify/product-lines.ts`, not `vocab/`. | Only classify uses them. |
| The "not a computer" tag sits next to the type, not the row number. | Found in the browser: next to row numbers of different widths, the tags didn't line up. It is about the type anyway. |
| The app is light only, whatever the system setting. The `dark:` styles are kept, but apply only under a `.dark` class, which is never set. | Found in the browser: the dark theme was too dark to read comfortably. Keeping the styles leaves a dark mode toggle easy to add later. |

## Task 12: checks and summary

| Decision | Why |
|---|---|
| An asset needs review if it has any warning, as well as a low or unreadable value. A value with a warning is shown amber with ⚠, like a low one. Added to SPEC §10 and §12. | Found while testing task 11: rows with no type showed ⚠ but weren't counted. A duplicate serial is sure as text but still needs checking. |
| `MISSING_SERIAL` is not raised when the serial couldn't be read. | That row already has `VALUE_UNREADABLE` on its serial; two warnings for one problem is noise. |
| The copied-sheet warning shows as a banner with **Ignore this sheet**, not in the sheet's warnings list. | SPEC §12's layout puts it above the table with the button; one place, not two. |
| New fixture `multi-sheet.xlsx`, as PLAN §5 planned: a list, its copy with one new row, a junk sheet and a hidden sheet. | The samples have no copied sheet (their `Sheet1 (2)` shares no serials), so "counted once" needed a file to test it. |

## Task 13: export

| Decision | Why |
|---|---|
| `review_notes` gives a field's warnings if it has any, else its note, in column order. A value that couldn't be read appears there with its raw text (its cell is empty). Added to SPEC §11. | A conflict has both a note and a warning saying the same thing; one is enough. The raw text must survive export, but in its column it would look like a real value. |
| Export runs in the browser (a Blob download); nothing is sent anywhere. | Same rule as parsing: no data leaves the browser. |
| JSON is written compact, not indented. Added to SPEC §11. | Measured on the 9 MB test file (97,000 rows): indented 254 MB, compact 163 MB, in 0.5 s. The size is the per-value confidence, source, raw text and note, which the brief's "keep what was guessed" needs. CSV is 22 MB in 0.5 s. |
| describe and classify make their word patterns once, not on every row. | Found while timing export: parsing the 9 MB file had grown from 1.7 s (task 7) to 10.4 s, nearly all in building ~100 patterns per row. Now 3.6 s: read 0.65 s, find 0.86 s, build 1.75 s (describe 1.3 s, as every row has a description), classify and checks 0.3 s. |

## Task 14: UI smoke tests

| Decision | Why |
|---|---|
| Four Playwright tests in `e2e/`: the demo file, a file that can't be read, changing a column, export. Run by `npm run e2e`, not part of `npm run check`. | They cover the paths a reviewer will try first, in a real browser with the Web Worker. They need a build and a browser, so `check` stays fast. |
| They run against a production build (`next build`, `next start` on port 3100), not the dev server. | It is what gets deployed, and Next.js allows one dev server per folder, so they can run while `npm run dev` is open. |
| Selectors are what a user sees: roles, labels and text, not CSS classes. | A restyle doesn't break them, and they check the page is usable by screen readers too. |

## After task 15: UI fixes from a browser review

| Decision | Why |
|---|---|
| The results page uses up to 1600 px, not 1150. When columns are still hidden to the right, a line above the table says so and the right edge fades; the row number stays in view when scrolling sideways. | Measured in the browser: on the demo file the table was 1,800 px wide in a 1,100 px box, so asset tag, purchase date, assigned to and location (and a description column on "Old list") were hidden. On macOS the scrollbar only shows while scrolling, so nothing told the user. |
| The header-row dropdown is no wider than the screen. | On a 390 px phone screen it was 435 px wide (its options are long row previews), so the whole page scrolled sideways. |
| Two UI smoke tests added for these. | So they can't come back unnoticed. |

## After task 16: rows shifted by a comma

| Decision | Why |
|---|---|
| A row with cells past the header's last name gets `ROW_LONGER_THAN_HEADER`, and its values are capped at 0.6, when at most half the rows are like that. Added to SPEC §8 and §13. | Found while checking separators: in a comma CSV, an unquoted `15,6` (a European 15.6) read as screen 15 at 0.9 and notes "6", with no warning. Every later value had moved one column right. When most rows have the extra cells, they are an unnamed column, not a shift. |

## Dependencies

| Package | Why |
|---|---|
| `xlsx` 0.20.3, from the SheetJS CDN | Reads .xlsx, .xls and CSV. The npm release (0.18.5) is outdated and has known security issues. |
| `tsx` (dev) | Runs `scripts/make-fixtures.ts` on Node 20, which can't run TypeScript on its own. |
| `@playwright/test` (dev) | The UI smoke tests (task 14). Only Chromium is installed (about 100 MB, outside the project). |
