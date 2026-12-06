# ITAD Asset Extractor

Upload a messy IT asset spreadsheet (.xlsx, .xls or .csv). The app finds the table, works out what each column holds, reads one asset per row, and shows the result in a table you can review, fix and export as clean CSV or JSON.

Files are read in your browser. Nothing is uploaded to a server.

**Live demo:** https://itad-asset-extractor.vercel.app

If the live link is down, run it locally: `npm ci && npm run dev` (see Quick start).

## The one idea: never silently guess

The brief says one idea done thoughtfully beats ten done halfway. Mine is: **when the app isn't sure, it says so.**

Every value carries a **confidence** (0–1), its **source** (a column, a piece of a description, inferred from the model, or set by you), its **raw** text, and a **note** on any assumption made. Values below 0.7, and values with a warning, are shown in amber with ⚠. Hover or tab to any value to see where it came from and why. Values that can't be read are kept as written, with ⛔, never dropped or made up.

Everything else serves this idea: the summary, the **Needs review only** filter, the screen to fix a wrong guess, and an export that keeps what was guessed.

## Quick start

Needs Node 20.9 or later.

```bash
npm ci
npm run dev        # http://localhost:3000
```

On the first screen, **Try a sample file** loads a demo workbook with a title block, misspelt headers, a description sheet, a monitor, a duplicate serial, a total row and a sheet with no table.

| Command | What it does |
|---|---|
| `npm run check` | Typecheck, lint and 546 unit tests. Passes before every commit. |
| `npm run e2e` | 6 UI smoke tests in Chromium, against a production build. First time: `npx playwright install chromium`. |
| `npm run build` | Production build |
| `npm run fixtures` | Rebuilds the test files in `fixtures/` and `public/demo.xlsx` |

## What it does

| The brief asks | How |
|---|---|
| Any layout | Finds the header row wherever it is (row 4, under a title block), skips blank, total and note rows and says why, stops at a second table, reads every sheet (hidden ones too, marked). |
| Smart column detection | Matches headers by name, by near name (`Seriel No`, `Proccessor`) and, when the header says nothing, by what the column holds. Each match shows how it was made and how sure it is. |
| Fix the mapping | Change any column's field, ignore a column, pick another header row, set a column's day/month date order, or ignore a sheet. The table updates in place. |
| Combined fields | `HP EliteBook 840 G8 / i5 / 16GB / 256GB SSD / 14in` → brand, model, CPU, RAM, storage, screen. When a column and a description disagree, the column wins and both are shown with a warning. |
| Messy values | `16 gig`, `16GB`, `16384 MB` → 16 GB. Storage is kept as drives (`2 × 1 TB SSD + 1 TB HDD`). Dates are read per column, day first unless the column shows otherwise; unclear ones are flagged. |
| Not computers | Monitors, keyboards, docks… are kept but marked, and left out of the computer count. |
| Data quality | Duplicate serials, computers with no serial, copied sheets (counted once), unknown types. |
| Summary | Assets, computers, need review, duplicates, rows skipped, counts per type. |
| Export | CSV (with `needs_review` and `review_notes` columns, formula-like cells escaped) and JSON (every value with its confidence, source, raw text and note). |

When things go wrong, each case has its own screen: a password-protected, empty, damaged, too large or wrong type of file says what happened and what to do next; a file with no table explains what the app looked for and lets you pick a header row; a large file shows each step's progress and can be cancelled.

## How it works

```
file ─▶ read ─▶ find table ─▶ map columns ─▶ build ─▶ classify ─▶ checks ─▶ table / export
                                              │
                          columns ─▶ normalize ┤
                     description ─▶ describe ─▶ normalize ─▶ merge
```

| Step | Folder | Does |
|---|---|---|
| read | `src/lib/read/` | File → text grid per sheet (SheetJS). Real Excel dates read exactly, in any timezone, including 1904 files. |
| find table | `src/lib/detect/` | Header row, table region, skipped rows |
| map columns | `src/lib/detect/` | Column → field, with confidence and source |
| normalize | `src/lib/normalize/` | One value → standard form. Returns `ok`, `empty` or `failed`; never throws. |
| describe | `src/lib/extract/` | Fields found inside combined text |
| build | `src/lib/extract/` | One `Asset` per row; merges columns and descriptions |
| classify | `src/lib/classify/` | Brand and type from the product line (`Latitude` → Dell, Laptop); non-computers |
| checks | `src/lib/checks/` | Copies, duplicates, missing serials, summary |
| export | `src/lib/export/` | CSV and JSON |

- **`src/lib` is pure TypeScript**: no React, no browser APIs. Each step is a function with data in and data out, tested on its own. `parseFile()` in `src/lib/pipeline.ts` is the one function the UI calls.
- **Parsing runs in a Web Worker**, so the page stays responsive. The worker keeps the read file and the tables found, so a change re-runs only what it needs. On a 9 MB CSV (97,000 rows, each with a description): first read 3.9 s, a column change 2.1 s, a header row change 2.8 s (measured in Node).
- **Zod schemas are the source of truth** for every data shape (`src/lib/model.ts`, `src/lib/contract.ts`). Strict TypeScript with `noUncheckedIndexedAccess`; no `any`, no `as` casts, no `!`.
- **No LLM in the app.** Rules can be explained, give the same result every time, and keep data in the browser. See "With more time".
- **UI**: Next.js 16 and React 19, Tailwind. One page; every state in [SPEC.md §12](SPEC.md#12-ui) has a screen.

## Documents

| File | What's in it |
|---|---|
| [PLAN.md](PLAN.md) | The brief in my words, open questions and the assumptions I made, the design, the task list, the test plan |
| [SPEC.md](SPEC.md) | What every step does, with example tables: the contract, confidence, each rule, export, UI, warning codes |
| [DECISIONS.md](DECISIONS.md) | Decisions made while building, task by task, with the reason for each |
| [WORKFLOW.md](WORKFLOW.md) | How each task was done: tests first, check, review, commit |
| [AI_USAGE.md](AI_USAGE.md) | How AI was used, what it got wrong, and how that was caught |

The main assumptions ([PLAN.md §2](PLAN.md#2-open-questions-and-my-assumptions)): dates default to day first (Australian client) but are checked per column; RAM is converted to GB, storage is kept as written; one size alone is RAM up to 64 GB and storage from 128 GB, both flagged; non-computer rows are kept and marked; a sheet that repeats another's serials is a copy.

## Testing

- **546 unit tests** (Vitest), written before the code. Cases come from, in order: the brief's own examples, the example tables in SPEC.md, the two sample files, and generated files standing in for "files you haven't seen" (`fixtures/`: misspelt headers, a header on row 6, real Excel dates, a 1904 file, two tables in a sheet, several sheets with a copy and a hidden one, and broken files).
- **6 UI smoke tests** (Playwright): the demo file, a file that can't be read, changing a column, export, a table wider than the screen, and a phone-sized screen.
- **Manual browser checks** after each task, with the sample files and test files. Several fixes came from these (see DECISIONS.md).
- **Performance**: see the Web Worker note above; export of the same file takes 0.5 s for CSV (22 MB) and 0.5 s for JSON (163 MB).

The brief's sample files are not committed. To run their tests, put them in `../problem/` next to this folder; without them, those 11 tests are skipped (a fresh clone runs 522 and skips 11).

## With more time

- **An LLM fallback** for what the rules can't place: a header no rule matches, or a description in an unusual form. It would suggest, never decide: its answers would come in at low confidence, flagged for review, and only with the user's consent to send data out of the browser.
- **Edit a single value** in the table. Today you fix whole columns, the header row and date order; a one-off wrong cell can only be fixed in the export.
- **Remember choices** per file layout, so the same monthly export needs fixing once.
- **A known server's product line in descriptions**: PLAN §2 says a large lone size on a known server (PowerEdge, ProLiant) is left out. Today describe only knows a server by the word "server" or "NAS" in the text, so `Dell PowerEdge R650 512GB` takes 512 GB as storage, flagged for review.
- More product lines and brands, and a larger set of real-world test files.
- A virtualised table instead of pages of 100 rows, and export in the worker for very large files.
- A dark mode toggle (the styles are there; the app is light only for now).

## Time spent

**About 4 h 55 in total**:

| Work | Time |
|---|---|
| Reading the brief, open questions, first plan | 1 h |
| Plan review, tasks 1–4, and SPEC.md (the full design before more code) | 1 h 30 |
| Tasks 5–14: the app end to end, with tests, browser checks and fixes | 1 h 40 |
| README and AI_USAGE | 15 min |
| After deploy: a fix for rows shifted by an unquoted comma in a CSV, with tests | 30 min |

The suggested time was 2–3 hours. I chose to go deeper on the one idea, planned the whole design before coding (PLAN.md, SPEC.md), and wrote tests first for every step. The time log is in [PLAN.md §6](PLAN.md#6-time-log).
