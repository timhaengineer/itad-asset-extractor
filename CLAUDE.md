@AGENTS.md

# Project rules

## What this app does
Upload a messy IT asset spreadsheet (.xlsx/.csv), extract one structured `Asset` per row, let the user review and fix the result, and export clean CSV/JSON. See `PLAN.md` for the brief, assumptions, architecture and tasks, and `SPEC.md` for what each step does, with examples.

## How we work
Follow `WORKFLOW.md`: one task from `PLAN.md` at a time. Write the tests first, implement, run `npm run check`, then review the diff before committing. Don't start work for a later task.

## Core principle
Never silently guess. Every extracted value carries `confidence`, `source` and an optional `note`. If the app isn't sure, it says so. Rows and values it can't read are kept and flagged, never dropped or made up.

## Architecture
- `src/lib/` is pure TypeScript: no React, no browser APIs, no network. All parsing logic lives here and is unit-tested.
  - `read/`       file → text grid per sheet (SheetJS)
  - `detect/`     header row, table region, column → field mapping
  - `normalize/`  one value → standard form (RAM, storage, screen, CPU, date, brand, type)
  - `extract/`    combined descriptions, and one Asset per row
  - `classify/`   product lines, non-computers
  - `vocab/`      shared word lists and patterns: brands, types, CPU families, sizes
  - `pipeline.ts` `parseFile()`, which joins the steps
- `src/components/` and `src/app/` are UI only.
- Imports go one way: `app` → `components` → `lib`. `lib` never imports from the UI.
- Files are parsed in the browser. No data is sent to a server.

## Conventions
- TypeScript strict with `noUncheckedIndexedAccess`. No `any`, no `as` casts or `!` to silence errors, no `@ts-ignore`.
- Zod schemas are the source of truth for data shapes; types are inferred from them.
- Normalizers return `ok | empty | failed`. They don't throw on bad input.
- Never hard-code anything to the sample files. Logic must work for layouts we haven't seen.
- Dates are calendar dates: keep them as `yyyy-mm-dd` strings, never as a JS `Date`. Do any date maths in UTC.
- Tests live next to the code as `*.test.ts`. Start with the brief's own examples, then the sample files, then edge cases.
- Test fixtures are made by `scripts/make-fixtures.ts`, not by hand.

## Commands
- `npm run dev`: run the app
- `npm run check`: typecheck, lint and tests (must pass before every commit)
- `npm test`: tests only
- `npm run e2e`: UI smoke tests in a real browser (Playwright, against a production build). Not part of `check`. First time: `npx playwright install chromium`.

## Never
- Never add a dependency without saying why. SheetJS comes from its CDN (0.20.x), not npm.
- Never change a test's expected value just to make it pass. If a rule changes on purpose, record why in `DECISIONS.md`.
- Never commit `.env` files, secrets or the original brief.
