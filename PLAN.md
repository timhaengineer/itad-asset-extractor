# Plan

## 1. The brief, in my words

A user uploads a spreadsheet (.xlsx or .csv) that lists IT assets. The app pulls out each asset's details and shows them in a clean table the user can review. The layout of the file is not known in advance: the header may start on any row, columns may have any name and order, there may be several sheets, and values are typed in many ways. The app will be tested with files I haven't seen.

Fields to extract: asset type, manufacturer, model, serial number, CPU, RAM, storage and screen size. Anything else is a bonus.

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

## 3. Design

### The one idea: never silently guess

The brief says one idea done thoughtfully beats ten done halfway. My one idea: **when the app isn't sure, it says so.** Every value shows how sure the app is and where it came from, so the user knows what to check.

Each extracted value carries:
- **confidence** (0–1): how sure the app is.
- **source**: where it came from. One of: a column, a piece of a description, inferred from the model name, or set by the user.
- **note** (optional): any assumption made, in plain words.

Values below 0.7 confidence are highlighted for review. Every other feature serves this idea: the review table, warnings, the fix-mapping screen and the export.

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

### Tech

Next.js (App Router) + React + TypeScript (strict), Tailwind, Zod for the data model, SheetJS for reading files, and Vitest for tests. Files are parsed in the browser, so nothing is uploaded to a server.

Why Next.js: the brief allows plain React, but Next.js is the team's stack and deploys to Vercel in one step. Since parsing runs in the browser, Next mainly gives routing and build. If files get large or need storing, a server route can take over without changing framework.

### Scope

**In:**
- upload
- review table coloured by confidence, with the source shown on hover
- warnings and a summary
- simple fix-mapping (a dropdown per column, a choice of header row)
- CSV/JSON export

**Out (with more time):**
- LLM fallback for rows the rules can't read
- reading several tables in one sheet (a second table is detected and warned about, not read)
- more product lines
- recognise drive sizes as Windows reports them (931 GB = a 1 TB drive)
- use the uploader's locale as a hint for the default date order (a US user's `04/03/2021` is likely 3 April)
- end-to-end browser tests

## 4. Tasks

Each task follows [WORKFLOW.md](WORKFLOW.md): implement, test, review, then commit.

| # | Task | Done when | |
|---|---|---|---|
| 1 | Scaffold: Next.js, strict TS, Vitest, lint, CLAUDE.md | `npm run check` passes; the empty page runs | [ ] |
| 2 | Data model in Zod: Asset, extracted value, warning | Schema tests pass | [ ] |
| 3 | Read .xlsx/.csv into text grids, with clear errors | Both samples read; real Excel date cells come out as exact ISO dates, including files using the 1904 date system, and the same in any timezone (tests run with Sydney and Los Angeles time); bad files give the right error code | [ ] |
| 4 | Find the header row; skip blank, total and note rows | Correct header row on both samples; skipped rows have reasons; a second table in the same sheet stops reading there, with a warning | [ ] |
| 5 | Map columns to fields: name, fuzzy name, content | Both samples map correctly; tests for misspelt and unnamed headers | [ ] |
| 6 | Normalizers: RAM, storage, screen, CPU, date, brand, type | The brief's examples ("16 gig", "16GB", "16384 MB" → 16 GB) pass | [ ] |
| 7 | Parse combined descriptions | The brief's examples ("HP EliteBook 840 G8 / i5 / 16GB / 256GB SSD / 14in", "Dell Lat 5420 i7 16GB") pass | [ ] |
| 8 | Build an Asset per row; warn on column vs description conflicts | Its own tests pass | [ ] |
| 9 | Classify by product line; spot non-computers | Its own tests pass | [ ] |
| 10 | Pipeline: duplicate serials, warnings, summary | End-to-end tests on both samples pass | [ ] |
| 11 | UI: upload and results table | A sample uploads in the browser and the table shows | [ ] |
| 12 | UI: confidence colours, source on hover, warnings list, summary; dates shown as `3 Apr 2021` | Checked in the browser with both samples | [ ] |
| 13 | UI: fix mapping (column dropdowns, header row choice, date order per column) | Changing a column or date order updates the table | [ ] |
| 14 | Export CSV/JSON, keeping what was guessed: JSON has confidence, source and note per field; CSV adds `needs_review` and `review_notes` columns | Exported files open, match the table, and guessed values are still marked | [ ] |
| 15 | README, DECISIONS, AI_USAGE; build and deploy to Vercel | The deployed link works with both samples | [ ] |

## 5. Test plan

### Levels

| Level | What | Tool | When |
|---|---|---|---|
| Unit | Each function in `src/lib`: normalizers, describe, column mapping, header detection… | Vitest | Tasks 2–9, tests written first |
| Pipeline | `parseFile` on whole files, checked against expected results | Vitest | Task 10 |
| UI | Upload, colours, hover, fix mapping, export | Manual checklist in the browser | Tasks 11–14 |
| Deploy | The Vercel build works with every test file | Manual | Task 15 |

### Where test cases come from, in order

1. **The brief's own examples**: "16 gig", "16384 MB", "Dell Lat 5420 i7 16GB", "HP EliteBook 840 G8 / i5 / 16GB / 256GB SSD / 14in". These pass first.
2. **Every assumption in section 2** has at least one test (e.g. ambiguous dates, 1904 files, timezones).
3. **The two sample files.**
4. **Files I make to stand in for "files you haven't seen"**, kept in `fixtures/`:

| File | Mimics |
|---|---|
| `messy-headers.xlsx` | Header on row 6, misspelt headers, an empty header |
| `description-only.csv` | Only one combined description column |
| `us-dates.csv` | US-style dates |
| `mac-1904.xlsx` | An Excel file using the 1904 date system |
| `multi-sheet.xlsx` | Several sheets, including a hidden one and a junk one |
| `two-tables.xlsx` | Two tables in one sheet (checks the warning) |
| `broken/` | Empty file, wrong file type, too large, no table at all |

Detailed test cases are not listed here. They live in the `*.test.ts` files, written at the start of each task, so the list can't drift from the code.

### Rules

- Never change an expected value just to make a test pass. If a rule changes on purpose, write down why in `DECISIONS.md`.
- Tests run in Sydney and Los Angeles time.
- `npm run check` passes before every commit.

## 6. Time log

| Date | Work | Time |
|---|---|---|
| 2026-12-04 | Brief, workflow, plan | |
