# Plan

## 1. The brief, in my words

A user uploads a spreadsheet (.xlsx or .csv) that lists IT assets. The app pulls out each asset's details and shows them in a clean table the user can review. The layout of the file is not known in advance: the header may start on any row, columns may have any name and order, there may be several sheets, and values are typed in many ways. The app will be tested with files I haven't seen.

Fields to extract: asset type, manufacturer, model, serial number, CPU, RAM, storage and screen size. Anything else is a bonus.

Bonus fields I extract when present: asset tag, purchase date, assigned to, location and notes. Any other column is kept as-is in the asset's `extras`, so nothing in the file is lost.

Suggested time is 2–3 hours.

## 2. Open questions and my assumptions

The brief doesn't say these, so I chose:

| # | Question | Assumption |
|---|---|---|
| 1 | Is `03/04/2021` 3 April or 4 March? | Real Excel date cells are exact: read the stored date, not the displayed text. A bare Excel date number (`44289`) in a date column is converted, with a note. Dates typed as text (and all CSV dates) default to day first (Australian client), but files may come from US systems, so the order is checked per column: one date like `25/03` or `03/25` settles it. Dates that can't be settled are flagged, and the user can set the order for the whole column. |
| 2 | How are dates kept and shown? | Purchase dates are calendar dates, not moments: kept as `yyyy-mm-dd` strings, never as a JS `Date`, so they can't shift by a day in another timezone. Shown as `3 Apr 2021`, which reads the same to Australian and US users. |
| 3 | Should RAM and storage values be converted? | RAM yes: the brief asks for "16384 MB" → 16 GB (RAM counts 1024 MB per GB). Storage is shown as written ("1 TB SSD"), split into size, unit and type. A GB number is worked out only to compare, sort and export, using 1000 per TB as drives are sold (GiB/TiB use 1024). The original text is always kept. |
| 4 | One size alone, e.g. "Dell Lat 5420 i7 16GB" | Small sizes (≤ 64 GB) are RAM and large ones (≥ 128 GB) are storage, both at low confidence so the user checks them. Sizes in between are left out, with a note. Servers often have 128 GB or more of RAM, so for a known server (e.g. PowerEdge, ProLiant) a large lone size is also left out, with a note. |
| 5 | Rows that aren't computers (monitors, keyboards) | Keep them, mark them "not a computer", and leave them out of the computer count. Dropping them silently would lose data. |
| 6 | Rows that aren't assets (blank rows, totals, notes) | Skip them, and show which rows were skipped and why. |
| 7 | Several sheets | Read every sheet that has a table. Hidden sheets are read too, but marked as hidden. |
| 8 | A value the app can't read | Keep the raw text and warn. Never drop it or invent a value. |
| 9 | LLM inside the app? | No. Rules only, so results can be explained and repeated, and no data leaves the browser. An LLM fallback goes under "with more time". |
| 10 | A sheet that is a copy of another (the brief's "Sheet1 (2)") | If most serials in a sheet also appear in another sheet, warn "Sheet1 (2) looks like a copy of Sheet1". Repeated assets are kept in the table but counted once in the summary, and the user can ignore the whole sheet. |

## 3. Design

### The one idea: never silently guess

The brief says one idea done thoughtfully beats ten done halfway. My one idea: **when the app isn't sure, it says so.** Every value shows how sure the app is and where it came from, so the user knows what to check.

Each extracted value carries:
- **confidence** (0–1): how sure the app is.
- **source**: where it came from. One of: a column, a piece of a description, inferred from the model name, or set by the user.
- **note** (optional): any assumption made, in plain words.

Confidence numbers are ranked rules of thumb (a dedicated column beats a guess from text), not measured probabilities. Values below 0.7 are highlighted for review, with an icon as well as a colour so colour-blind users see them too. Every other feature serves this idea: the review table, warnings, the fix-mapping screen and the export.

### Pipeline

The whole pipeline lives in `src/lib` as plain TypeScript functions, with no React or browser code. Each step takes data in and returns data out, so it can be tested on its own without opening the app.

```mermaid
flowchart TD
    F[/"Uploaded file (.xlsx / .csv)"/] --> R[read]
    R --> T[find table]
    T --> M[map columns]
    M --> B

    subgraph B [build: one Asset per row]
        direction TB
        C["dedicated columns<br/>(RAM, CPU…)"] --> N1[normalize]
        D[description column] --> DS[describe] --> N2[normalize]
        N1 --> MG["merge<br/>column wins, conflicts warned"]
        N2 --> MG
    end

    B --> CL[classify]
    CL --> K[checks]
    K --> UI[[review table in the UI]]
    UI -. "user fixes mapping,<br/>header row or date order" .-> T
```

| Step | What it does |
|---|---|
| read | File bytes to a grid of text per sheet (SheetJS). Real Excel dates become ISO dates here. |
| find table | Finds the header row by scoring; skips blank, total and note rows, with reasons. |
| map columns | Matches each column to a field: header name, then fuzzy name, then cell content. Each match has a confidence. |
| build | Makes one Asset per row. Dedicated columns go through normalize; description columns go through describe, then normalize. A dedicated column wins; conflicts are warned. |
| classify | Infers brand and type from known product lines (ThinkCentre = Lenovo desktop); spots non-computers. |
| checks | Duplicate serials, missing serials, low-confidence fields, and the summary. |

`normalize` and `describe` are helpers used by `build`, not separate stages:
- **normalize** turns one value into a standard form (`"16384 MB"` → 16 GB). It returns ok, empty or failed.
- **describe** finds the fields inside combined text (`"HP EliteBook 840 G8 / i5 / 16GB / …"`) and passes each piece to normalize, so every rule is written once.

The UI calls one function: `parseFile(file, userChoices)`. When the user fixes something, the pipeline simply runs again with their choices (the dotted arrow).

The contract, every step's rules with examples, the UX and the warning codes are in [SPEC.md](SPEC.md).

### Tech

Next.js (App Router) + React + TypeScript (strict), Tailwind, Zod for the data model, SheetJS for reading files, and Vitest for tests. Files are parsed in the browser, so nothing is uploaded to a server. Files over 10 MB are refused with a clear message.

SheetJS is installed from its own CDN (0.20.x). The npm package (0.18.5) is outdated and has known security issues.

Why Next.js: the brief allows plain React, but Next.js is the team's stack and deploys to Vercel in one step. Since parsing runs in the browser, Next mainly gives routing and build. If files get large or need storing, a server route can take over without changing framework.

### Scope

**In:**
- upload, with clear messages when a file can't be read
- review table coloured by confidence, with the source shown on hover
- warnings and a summary
- simple fix-mapping (a dropdown per column, a choice of header row and date order)
- CSV/JSON export

**Out (with more time):**
- LLM fallback for rows the rules can't read
- reading several tables in one sheet (a second table is detected and warned about, not read)
- headers split over two rows or merged cells (e.g. "Specs" above "RAM | CPU"); today the best single header row is used
- more product lines
- recognise drive sizes as Windows reports them (931 GB = a 1 TB drive)
- use the uploader's locale as a hint for the default date order (a US user's `04/03/2021` is likely 3 April)
- end-to-end browser tests

## 4. Tasks

Each task follows [WORKFLOW.md](WORKFLOW.md): implement, test, review, then commit.

Tasks are ordered as a **walking skeleton**: after task 5 the app runs end to end (upload to table) with thin logic, and each later task makes one step smarter and shows it in the UI in the same task. So there is always a working app to demo, and the UI, which the brief judges, is never what gets cut.

**Must** tasks make a complete app on their own. **Nice** tasks are done only if time allows; if I fall behind, they are cut first and listed in the README under "with more time". The estimates add up to more than the suggested 2–3 hours: I chose to go deeper on the one idea, and the README states the real time spent (see the time log).

| # | Task | Done when | Priority | Est. | |
|---|---|---|---|---|---|
| 1 | Scaffold: Next.js, strict TS, Vitest, lint, CLAUDE.md | `npm run check` passes; the empty page runs | Must | 20m | [x] |
| 2 | Data model in Zod: Asset, extracted value, warning | Schema tests pass | Must | 20m | [x] |
| 3 | Read .xlsx/.csv into text grids, with clear errors | Both samples read; real Excel date cells come out as exact ISO dates, including files using the 1904 date system, and the same in any timezone (tests run with Sydney and Los Angeles time); bad files give the right error code | Must | 30m | [x] |
| 4 | Find the header row; skip blank, total and note rows | Correct header row on both samples; skipped rows have reasons; a second table in the same sheet stops reading there, with a warning | Must | 40m | [x] |
| 5 | Skeleton: the `parseFile` contract (read + find table only) and the data model changes (SPEC §1); a UI for every state in SPEC §12: drop zone, **Try a sample file** (`public/demo.xlsx`), reading, error, partly read, raw table per sheet, skipped rows and warnings | Contract schema tests pass; both samples and every file in `fixtures/broken/` checked in the browser; a 10 MB file doesn't freeze the page (if it does, parse in a Web Worker) | Must | 60m | [x] |
| 6 | Map columns to fields: name, fuzzy name, content. UI: mapped field per column, confidence colour and icon, source on hover | Both samples map correctly; tests for misspelt and unnamed headers; checked in the browser | Must | 60m | [x] |
| 7 | UI: fix mapping (column dropdowns, header row choice, ignore a sheet) | Changing a column or the header row updates the table | Must | 45m | [x] |
| 8 | Normalizers: RAM, storage, screen, CPU, date, brand, type. UI: clean values, dates shown as `3 Apr 2021`, date order per column | The brief's examples ("16 gig", "16GB", "16384 MB" → 16 GB) pass; changing a column's date order updates the table | Must | 60m | [x] |
| 9 | Parse combined descriptions | The brief's examples ("HP EliteBook 840 G8 / i5 / 16GB / 256GB SSD / 14in", "Dell Lat 5420 i7 16GB") pass | Must | 45m | [x] |
| 10 | Build an Asset per row; warn on column vs description conflicts. UI: value warnings in the cell | Its own tests pass; checked in the browser | Must | 40m | [x] |
| 11 | Classify by product line; spot non-computers. UI: non-computers marked | Its own tests pass | Must | 30m | [x] |
| 12 | Checks: duplicate serials, copied sheets, summary. UI: summary, **Needs review only** filter | End-to-end tests on both samples pass; a copied sheet is warned about and counted once | Must | 45m | [x] |
| 13 | Export CSV/JSON, keeping what was guessed: JSON has confidence, source and note per field; CSV adds `needs_review` and `review_notes` columns | Exported files open, match the table, and guessed values are still marked; cells starting with `= + - @` are escaped so Excel won't run them as formulas | Must | 30m | [x] |
| 14 | UI smoke tests (Playwright): the demo file, a broken file, changing a column, export. Run by `npm run e2e`, not in `npm run check` | `npm run e2e` passes | Nice | 40m | [x] |
| 15 | README, DECISIONS, AI_USAGE; production build | `npm run build` passes; a fresh clone runs by following the README | Must | 35m | [x] |
| 16 | Deploy to Vercel (personal account) | The deployed link works with both samples; the link is in the README | Nice | 15m | [x] |

Estimates cover the whole loop for a task: tests, code, checks, my review of the diff, and the commit. Time spent planning and learning is logged separately.

## 5. Test plan

### Levels

| Level | What | Tool | When |
|---|---|---|---|
| Unit | Each function in `src/lib`: normalizers, describe, column mapping, header detection… | Vitest | Tasks 2–12, tests written first |
| Pipeline | `parseFile` on whole files, checked against expected results | Vitest | From task 5; full checks in task 12 |
| UI | Every state in the UX table, colours, hover, fix mapping, export | Manual checklist in the browser | Every task from 5 on |
| UI smoke | The main paths in a real browser: demo file, broken file, change a column, export | Playwright (`npm run e2e`) | Task 14 (Nice) |
| Deploy | The Vercel build works with every test file | Manual | Task 16 |

### Where test cases come from, in order

1. **The brief's own examples**: "16 gig", "16384 MB", "Dell Lat 5420 i7 16GB", "HP EliteBook 840 G8 / i5 / 16GB / 256GB SSD / 14in". These pass first.
2. **The example tables in [SPEC.md](SPEC.md)**: each row is a test case.
3. **Every assumption in section 2** has at least one test (e.g. ambiguous dates, 1904 files, timezones).
4. **The two sample files.**
5. **Files I make to stand in for "files you haven't seen"**, kept in `fixtures/`. They are generated by a script (`scripts/make-fixtures.ts`), and both the script and the files are committed, so they can be rebuilt and reviewed. Each file is made in the task that first needs it.

| File | Mimics |
|---|---|
| `messy-headers.xlsx` | Header on row 6, misspelt headers, an empty header |
| `description-only.csv` | Only one combined description column |
| `us-dates.csv` | US-style dates |
| `excel-dates.xlsx` | Real Excel date cells (1900 system), hidden sheets, data not starting at A1 |
| `mac-1904.xlsx` | An Excel file using the 1904 date system |
| `multi-sheet.xlsx` | Several sheets, including a hidden one, a junk one and a copy ("Sheet1 (2)") |
| `two-tables.xlsx` | Two tables in one sheet (checks the warning) |
| `broken/` | Empty file, empty workbook, picture renamed .xlsx, damaged file, password-protected file, no table at all. Too large is made in memory by the test, so no 10 MB file is committed. |
| `formula-cells.csv` | Cells like `=HYPERLINK(...)`, to check the export escapes them |
| `public/demo.xlsx` | The **Try a sample file** demo (SPEC §12); made by the same script |

Detailed test cases are not listed here. They live in the `*.test.ts` files, written at the start of each task, so the list can't drift from the code.

### Rules

- Never change an expected value just to make a test pass. If a rule changes on purpose, write down why in `DECISIONS.md`.
- Tests run in Sydney and Los Angeles time.
- `npm run check` passes before every commit.

## 6. Time log

| Date | Work | Time |
|---|---|---|
| 2026-12-03 | Reading the brief and the samples, open questions, first plan | 1 h |
| 2026-12-04 | Workflow and plan review; tasks 1–4 (scaffold, data model, reading files, finding the table); SPEC.md, the full design before more code | 1 h 30 |
| 2026-12-04 | Tasks 5–14: the app end to end, each step with its tests and UI, fixes from browser testing, export, UI smoke tests | 1 h 40 |
| 2026-12-04 | Task 15: README, AI_USAGE, checking a fresh clone | 15 min |
| 2026-12-06 | After deploy: rows shifted by an unquoted comma in a CSV, with tests | 30 min |
| | **Total** | **about 4 h 55** |

Taken from the commit times and the AI session's timestamps; the first day's hour is my own estimate. Review and browser testing are included, as they were done task by task.
