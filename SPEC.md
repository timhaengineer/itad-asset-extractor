# Spec

What the app does, step by step: inputs, outputs, rules and examples. [PLAN.md](PLAN.md) has the brief, assumptions, architecture and tasks; this file has the behaviour. Changes made while building, and why, go in [DECISIONS.md](DECISIONS.md).

The example tables are the first test cases: each row becomes a case in the step's `*.test.ts`.

Contents:
1. [Contract](#1-contract)
2. [Confidence](#2-confidence)
3. [Read](#3-read)
4. [Find table](#4-find-table)
5. [Map columns](#5-map-columns)
6. [Normalize](#6-normalize)
7. [Describe](#7-describe)
8. [Build](#8-build)
9. [Classify](#9-classify)
10. [Checks and summary](#10-checks-and-summary)
11. [Export](#11-export)
12. [UI](#12-ui)
13. [Warning codes](#13-warning-codes)

---

## 1. Contract

The app parses files in the browser, so the "API" is one function. Its shapes are Zod schemas in `src/lib`; the types below are inferred from them.

```ts
parseFile(fileName: string, bytes: Uint8Array, choices?: UserChoices,
          onProgress?: (p: Progress) => void): ParseResult

/** How far parseFile has got. total is 0 for a step that can't be measured. */
type Progress = { step: "read" | "find" | "build" /* more as steps are built */; done: number; total: number };

/** What the user fixed in the UI. Empty on the first run. */
type UserChoices = {
  sheets?: Record<string /* sheet name */, {
    ignore?: boolean;                                      // e.g. a copied sheet
    headerRow?: number;                                    // 1-based
    columns?: Record<string /* letter, "C" */, Field | "none" | "ignore">;  // none: keep as extra; ignore: drop
    dateOrder?: Record<string /* letter */, "dmy" | "mdy">;
  }>;
};

type ParseResult =
  | { ok: false; error: ReadError }                       // the whole file can't be read
  | {
      ok: true;
      file: { name: string; sizeBytes: number };
      sheets: SheetResult[];                              // one per sheet, in file order
      assets: Asset[];                                    // all sheets; rowRef says where
      summary: Summary;
      warnings: Warning[];                                // file and sheet level
    };

type SheetResult =
  | { status: "table"; name: string; hidden: boolean;
      headerRow: number | null; headerConfidence: number;
      columns: ColumnMapping[]; skipped: SkippedRow[]; assetCount: number;
      copyOf?: string;                                    // "looks like a copy of Sheet1"
      preview: PreviewRow[] }                             // the first 20 filled rows
  | { status: "no_table"; name: string; hidden: boolean; message: string;
      preview: PreviewRow[] }                             // so the user can pick a header row anyway
  | { status: "ignored"; name: string; hidden: boolean }; // the user chose to ignore it

/** How one column was mapped. The fix-mapping screen is built from this. */
type ColumnMapping = {
  letter: string;
  header: string;
  label: string;                                          // its key in Asset.extras (see below)
  field: Field | null;                                    // null: kept in Asset.extras
  confidence: number;                                     // 0 when source is "none"
  source: "header" | "fuzzy" | "content" | "user" | "none";  // none: no field matched
  note?: string;
  ignored?: boolean;                                      // the user dropped it: not in extras either
  samples: string[];                                      // up to 3 different filled values
};

/** A row near the top of a sheet, to choose the header row from. */
type PreviewRow = { row: number; text: string };          // text: its first 4 filled cells

type Field =
  | "assetTag" | "type" | "brand" | "model" | "serial" | "cpu" | "ramGb" | "storage"
  | "screenInch" | "purchaseDate" | "assignedTo" | "location" | "notes"
  | "description";                                        // combined text, read by describe

type Summary = {
  assets: number;
  computers: number;
  notComputers: number;
  needsReview: number;                                    // assets with a low or unreadable value, or a warning
  duplicateSerials: number;
  skippedRows: number;
  byType: Record<string, number>;                         // a copied sheet is counted once
};
```

| Rule | Why |
|---|---|
| Errors are values; `parseFile` never throws. `ok: false` only when the whole file can't be read. | The UI can't forget a `catch`. One bad sheet doesn't sink the file: it is `no_table`, and the other sheets are still read. |
| Pure: the same input gives the same output. | Fixing the mapping is just calling it again with new `choices`. The UI holds no parsing state. |
| `createParseSession(fileName, bytes)` gives a `parseFile` for one file that keeps what it read and each table it found (per header row). Each run returns exactly what `parseFile` would. | The worker keeps the session, so changing a column's field takes 0.17 s on a 9 MB CSV instead of 1.7 s, and the page only sends the new choices. |
| Plain data only: no `Date`, classes or functions. | It can move to a Web Worker (`postMessage`) without changing, and the JSON export is close to a dump of it. |
| User choices are keyed by sheet name and column letter, not header text. | Headers can be empty or repeated ("Notes" twice); letters are unique and stable. |
| Warnings live at their level: file and sheet in `warnings`, a single asset's in `Asset.warnings`. | Asset warnings show in the table; the rest show in the warnings list. |
| A file that is read but has no table in any sheet is `ok: true`, with every sheet `no_table` and no assets. | The file itself is fine; the UI explains what it looked for (§12). |

A column's **label** is its header; `Column F` when the header is empty; `Notes (G)` when the same header (ignoring case) is already used. Values of columns with no field go into `Asset.extras` under the label, so no column overwrites another.

### Changes to the data model

The model from task 2 needs three changes, made in task 5:

| Change | Why |
|---|---|
| `Extracted` gains `raw: string`, the text the value came from. | "The original text is always kept" (assumption 3), and hover shows it. |
| `Storage` becomes a list of drives: `{ count, size, unit, type? }[]`. | Real rows have several drives: `2x 1TB SSD`, `256GB SSD + 1TB HDD`. |
| `Asset` gains `unreadable: Partial<Record<Field, string>>`: raw text a normalizer couldn't read. | A value that can't be read is kept and shown, never dropped (assumption 8). |

---

## 2. Confidence

Every value gets a confidence from 0 to 1. The numbers are ranked rules of thumb, not measured probabilities. **Below 0.7 the value is flagged for review.**

A value's confidence is **the lowest of the limits on the path that produced it**. So it is easy to explain: hover says which step was least sure, and why.

| Path | Confidence |
|---|---|
| Set by the user | 1.0 |
| A column matched by an exact header name | 0.95 |
| A column matched by a near name (a typo) or a header word | 0.85 |
| A column matched by its contents only | 0.6–0.8, per field (see §5) |
| From a description, with a clear marker: `16GB RAM`, `512GB SSD`, `14in`, a known CPU or brand | 0.8 |
| From a description, by position: a size left over once storage is found, or two bare sizes | 0.7 |
| From a description, a lone bare size placed by rule (≤ 64 GB is RAM, ≥ 128 GB is storage) | 0.6 |
| Text left over in a description, taken as the model | 0.7 if the brand or product line was found, else 0.6 |
| Inferred from a known product line (`ThinkPad` → Lenovo, Laptop) | 0.85 |

Limits that lower it further:

| Limit | At most |
|---|---|
| The header row is unsure (§4) | 0.6 for every column mapping in that sheet |
| Most values in a header-matched column don't look like the field | 0.6 for that column |
| The normalizer made an assumption (each rule says which, in §6) | 0.6–0.9, as the rule says |
| A column and a description disagree (§8) | 0.6 |

---

## 3. Read

`readFile(name, bytes)` turns a file into one text grid per sheet. Done in task 3.

**Accepted:** `.xlsx`, `.xlsm`, `.xls`, `.csv`, up to 10 MB. The content decides how a file is read, not its name: zip or OLE bytes are read as Excel, anything else must look like text and is read as CSV. A mismatch (a CSV named `.xls`) is read anyway, with a `FILE_TYPE_MISMATCH` warning.

### Errors

The read step returns an error code and a message that says what to do next.

| Code | When |
|---|---|
| `EMPTY_FILE` | The file has 0 bytes |
| `TOO_LARGE` | Over 10 MB, refused before reading |
| `UNSUPPORTED_TYPE` | Not .xlsx, .xlsm, .xls or .csv |
| `ENCRYPTED` | A password-protected Excel file |
| `UNREADABLE` | Damaged, or not really a spreadsheet (e.g. a picture renamed .xlsx) |
| `NO_DATA` | Read, but every cell is empty |

A sheet with no table is not a read error: find table reports it, and the other sheets are still read.

### Cell text

| Cell | Text |
|---|---|
| Text | As typed |
| Number, General format | In full: `123456789012`, not `1.23457E+11` |
| Number, any other format | As Excel shows it: `16 GB`, `15.6` |
| Date (a format with `d` or `y`) | `yyyy-mm-dd`, the same in every timezone and in both the 1900 and 1904 date systems |
| Time only (`12:00`) | As shown |
| Excel's fake 29 Feb 1900 | As shown, with `EXCEL_DATE_INVALID` |
| True / false | `TRUE` / `FALSE` |
| Error | As shown: `#N/A` |
| Any CSV value | As typed: no numbers or dates are made here |

CSV text is decoded as UTF-16 (with a byte order mark), else UTF-8, else Windows-1252 with a `CSV_ENCODING_GUESSED` warning. Separators `,` `;` and tab are detected.

Each sheet keeps its name and hidden flag. A CSV is one sheet, named after the file. Row and column numbers match Excel's, even when data doesn't start at A1.

---

## 4. Find table

`findTable(sheet)` finds the header row and the data rows under it. Done in task 4.

### Header row

- A **label** is a short text cell (≤ 60 characters) with a letter, under 30% digits, and no token mixing letters and digits (`16GB`, `i5`, `G8` are values, not names).
- A **header word** is a word common in asset list headers (`serial`, `model`, `ram`, `location`…; the list is in `detect/header-words.ts`).
- A row can be the header if at least 60% of its filled cells are labels and at least one is a header word. Its score is labels + 2 × header words.
- A row directly above another header-like row scores half (a title above the real header).
- The header is the **first** row scoring at least 75% of the best.
- **Header confidence:** 0.9 with 3 or more header words, or half its names being header words; else 0.6 with `HEADER_ROW_UNSURE`.
- **No row qualifies:** if at least two rows look like asset data (contain a token like `16GB` or a serial), every column is matched by content, with `NO_HEADER_ROW` (header confidence 0.4). Otherwise the sheet is `no_table`.
- The user can choose another header row (`choices.sheets[name].headerRow`), even in a sheet where no table was found. It is trusted fully (header confidence 1.0, no `HEADER_ROW_UNSURE`), and the rows under it are read by the rules below, so a header-like row under it still ends the table with `SECOND_TABLE`. A row past the end of the sheet is ignored.

### Rows under the header

| Row | Result |
|---|---|
| Blank | Skipped: `blank` |
| The header again (a report repeating it on each page) | Skipped: `repeated_header` |
| First filled cell is `Total`, `Subtotal`, `Grand total`, `Sum` or `Count`, and at most half the row is filled | Skipped: `total` |
| One filled cell in a table of 3 or more columns, with no digit or starting like a note (`Note:`, `NB`, `*`…) | Skipped: `note` |
| Mostly labels, with at least half the header's header words (and 2 or more) | **A second table**: reading stops, with `SECOND_TABLE` naming the rows not read |
| Anything else | Data |

Non-blank rows above the header are skipped as `above_header`. Every skipped row keeps its text, so the user can see it.

| Example | Header row | Skipped |
|---|---|---|
| `sample_assets_1.xlsx`, Assets | 4 | 1, 2 above header; 20 blank; 21 total |
| `sample_assets_1.xlsx`, Sheet1 (2) | 3 | 1 above header |
| `sample_assets_2.csv` | 1 | none |
| `fixtures/two-tables.xlsx` | 1 | 5 blank; 6 note; `SECOND_TABLE` for rows 7–9 |

---

## 5. Map columns

`mapColumns(table, choices)` gives each column a field, or none. Columns with no field are kept in `Asset.extras` under their header (or `Column F` if the header is empty).

### Step 1: header names

The header is compared in lowercase, with punctuation as spaces and spaces collapsed (`S/N` → `s n`, also tried as `sn`).

| Field | Names |
|---|---|
| `assetTag` | asset tag, asset #, asset no, asset number, asset id, tag, inventory number, it number, barcode |
| `type` | type, device type, asset type, category, class, kind, device, form factor, equipment type |
| `brand` | brand, make, manufacturer, mfr, vendor, oem |
| `model` | model, model name, model number, product, product name |
| `serial` | serial, serial number, serial no, serial #, s/n, sn, service tag |
| `cpu` | cpu, processor, proc, chip |
| `ramGb` | ram, memory, mem, system memory, ram gb |
| `storage` | storage, disk, disks, drive, drives, hdd, ssd, hdd/ssd, hard drive, disk size, capacity |
| `screenInch` | screen, screen size, display, display size, monitor size |
| `purchaseDate` | purchase date, purchased, date purchased, bought, acquired, acquisition date, invoice date |
| `assignedTo` | assigned to, assignee, user, owner, employee, staff, custodian, used by |
| `location` | location, site, office, building, room |
| `notes` | notes, note, comments, comment, remarks |
| `description` | description, item description, item, equipment, details, specs, specification, configuration, config, hardware |

| Match | Source | Confidence |
|---|---|---|
| The whole header is a name in the table | `header` | 0.95 |
| One edit away from a name, two for names over 5 letters (typos, swapped letters): `Seriel Numbr`, `Modle`, `Proccessor`, `Memmory`. Only when the header and the name both have 4+ letters: `ROM` is one letter from `room`. | `fuzzy` | 0.85 |
| The header contains a name as whole words: `Primary user`, `RAM (GB)`, `Purchase date (AU)` | `fuzzy` | 0.85 |
| The header names two or more fields, split by `/`, `,`, `&`, `+`, `\|` or "and": `CPU / RAM / Disk`, `Make/Model`; or is a description name like `Specs` | `header`, as `description` | 0.95 |
| Two fields' names with no separator: `Storage location` | none; left to contents, with a note | 0 |

A unit in the header is passed to the normalizer: `RAM (GB)`, `Disk (TB)`, `Screen (in)`.

### Step 2: contents

Columns still without a field (including every column in a sheet with no header) are matched by contents. Up to 50 filled values are checked (empty ones like `N/A` don't count); at least 2 are needed, and at least 70% must fit. The best share wins; a tie goes to the field higher in this table.

| Field | Values fit when | Confidence |
|---|---|---|
| `assetTag` | Letters then digits (`IT-0001`), most sharing one prefix | 0.7 |
| `cpu` | They name a known CPU family (§6), with no size or screen size | 0.8 |
| `brand` | They are known brands | 0.8 |
| `type` | They are known asset types | 0.8 |
| `ramGb` | One size from 0.5 to 2048 GB, no drive word, no CPU | 0.75 |
| `storage` | Sizes with a drive word, or of 128 GB or more | 0.75 |
| `screenInch` | Sizes in inches from 5 to 100 | 0.75 |
| `description` | Average over 25 characters, with at least 2 spec pieces (§7) | 0.75 |
| `serial` | 5–20 letters and digits, no spaces, mixing both, nearly all different, not starting with a CPU family (`i5-1145G7` is a CPU) | 0.7 |
| `purchaseDate` | Dates | 0.6, as a date column may be any date (warranty, disposal) |

If none fits, the column has no field. If sizes fit both RAM and storage (`256GB`, `384GB`), the match is capped at 0.6: "These sizes could be RAM or storage."

### Step 3: checks and conflicts

- **Contents check a header match.** If fewer than half the values in a header-matched column fit its field, its confidence is at most 0.6, with a note: "Most values in this column don't look like RAM." The check is looser than step 2: a bare number counts as a size (`14` under `Display`, `16` under `RAM`). Only fields with a shape are checked (serial, date, RAM, storage, screen); free text isn't. It needs at least 2 values.
- **Two columns for one field:** the higher confidence wins, then the leftmost. The other gets no field, with a note: "Also looks like a serial number; column D was used."
- **Several `description` columns are fine:** they are joined in order with ` / `.
- **User choices win** (source `user`, confidence 1.0). `"ignore"` drops the column from the asset and from `extras`.

| Example | Mapping |
|---|---|
| `Device Type`, `Make`, `Model Name`, `S/N`, `Processor`, `Memory`, `HDD/SSD`, `Display`, `Assigned To`, `Location` | type, brand, model, serial, cpu, ramGb, storage, screenInch, assignedTo, location; all `header`, 0.95 |
| `Serial`, `Equipment`, `CPU / RAM / Disk`, `Screen` | serial, description, description, screenInch |
| `Asset Tag`, `Item Description`, `Serial No.`, `Cost Centre`, `Purchased`, `Notes` | assetTag, description, serial, (extras), purchaseDate, notes |
| `Seriel Numbr`, `Modle`, `Proccessor` | serial, model, cpu; all `fuzzy`, 0.85 |
| An empty header over `7HKQ2M3`, `PF3XA9B1`, `C02FK8ZTMD6R`… | serial; `content`, 0.7 |

---

## 6. Normalize

A normalizer turns one cell's text into a standard value. It never throws, and returns one of:

```ts
| { status: "ok"; value: T; cap?: number; note?: string }   // cap: the most confidence this value can have
| { status: "empty" }                                        // nothing there: not a warning
| { status: "failed"; reason: string }                       // kept as raw text, with a warning
```

**Empty for every field:** blank, `-`, `—`, `N/A`, `n/a`, `NA`, `none`, `unknown`, `TBC`, `?`.

### RAM → GB (number)

Units: `GB`, `G`, `gig`, `gigs`, `gigabytes`; `MB`; `TB`. MB is divided by 1024 (RAM counts 1024 MB per GB). The result must be from 0.5 to 16384 GB.

| Input | Value | Cap, note |
|---|---|---|
| `16GB`, `16 GB`, `16gb`, `16 gig` | 16 | |
| `16384 MB`, `32768 MB` | 16, 32 | |
| `2x 8GB` | 16 | note "2 × 8 GB" |
| `16GB DDR4 3200` | 16 | |
| `1TB` | 1024 | |
| `16`, in a column headed `RAM (GB)` | 16 | |
| `16`, no unit anywhere | 16 | 0.8, "No unit; GB assumed" |
| `16384`, no unit | 16 | 0.8, "No unit; a number this large is taken as MB" (a multiple of 512, 1024 or more) |
| `lots` | failed | "Not a memory size" |

### Storage → drives

Each drive: count, size, unit (`GB`, `TB`, `GiB`, `TiB`, as written) and type (`SSD`, `HDD`, `NVMe`, `eMMC`, if written). Sizes are kept as written, not converted. Several drives are joined by `+` or `,`.

| Input | Drives | Cap, note |
|---|---|---|
| `512GB SSD`, `512 GB SSD` | 1 × 512 GB SSD | |
| `1 TB HDD` | 1 × 1 TB HDD | |
| `256 GB NVMe`, `1TB M.2 NVMe`, `512GB NVMe SSD` | NVMe | |
| `2x 1TB SSD`, `2 x 960GB SSD` | 2 × 1 TB SSD; 2 × 960 GB SSD | |
| `4 x 1.92TB SSD (RAID 5)` | 4 × 1.92 TB SSD | note "RAID 5" |
| `8x 2.4TB SAS` | 8 × 2.4 TB | note "SAS drives: SSD or HDD not stated" |
| `256GB SSD + 1TB HDD` | 1 × 256 GB SSD, 1 × 1 TB HDD | |
| `1TB`, `256GB` | 1 × 1 TB; 1 × 256 GB | |
| `512`, no unit | 1 × 512 GB | 0.8, "No unit; GB assumed" |
| `SSD` | failed | "No size" |

For sorting, comparing and export, a total in GB is worked out: TB × 1000 (drives are sold that way), GiB × 1.074, TiB × 1100.

### Screen → inches (number)

Markers: `"`, `”`, `''`, `in`, `in.`, `inch`, `inches`, `-inch`. Must be from 5 to 100.

| Input | Value | Cap, note |
|---|---|---|
| `14"`, `14 inch`, `14in`, `24-inch`, `13.5"`, `15.6 inch`, `14.2in` | as written | |
| `14` | 14 | 0.9, "No unit; inches assumed" |
| `35.6 cm` | 14 | 0.8, "Converted from 35.6 cm" |
| `1920x1080` | failed | "A resolution, not a screen size" |
| `140` | failed | "Too large for a screen size" |

### CPU → text

The CPU is tidied, not broken into parts: a known family gets its maker's name, the rest is kept as written. A count becomes `2 × `.

| Input | Value | Cap, note |
|---|---|---|
| `Intel Core i7-1185G7` | Intel Core i7-1185G7 | |
| `i5-1245U`, `i7` | Intel Core i5-1245U; Intel Core i7 | |
| `Core i5 11th gen` | Intel Core i5 11th gen | |
| `Xeon Silver 4314`, `Intel Xeon W-1350` | Intel Xeon Silver 4314; Intel Xeon W-1350 | |
| `2 x Xeon Silver 4210`, `2x Intel Xeon Gold 6230` | 2 × Intel Xeon Silver 4210; 2 × Intel Xeon Gold 6230 | |
| `Apple M2 Pro`, `M1 Max` | Apple M2 Pro; Apple M1 Max | |
| `Ryzen 5 5625U`, `Ryzen 7 PRO 5850U` | AMD Ryzen 5 5625U; AMD Ryzen 7 PRO 5850U | |
| `Snapdragon X Elite` | Qualcomm Snapdragon X Elite | |
| `Quantum 9000` | Quantum 9000 | 0.6, "Not a CPU family we know" |

Known families: Intel Core (i3/i5/i7/i9, Ultra), Xeon, Celeron, Pentium, Atom; AMD Ryzen, Threadripper, EPYC, Athlon; Apple M1–M4 (Pro, Max, Ultra); Qualcomm Snapdragon.

### Brand → text

Known names and their spellings: Dell (`Dell Inc.`, `DELL`, `Dell Technologies`), HP (`Hewlett-Packard`, `HP Inc.`), HPE (`Hewlett Packard Enterprise`), Lenovo, Apple (`Apple Inc`), Microsoft (`Microsoft Corporation`), ASUS, Acer, Intel, Samsung, Toshiba, Dynabook, Fujitsu, Panasonic, Synology, QNAP, Supermicro, Cisco, Logitech, LG, BenQ, MSI, Gigabyte, Huawei, Google.

| Input | Value | Cap, note |
|---|---|---|
| `Dell`, `DELL`, `Dell Inc.` | Dell | |
| `hewlett-packard` | HP | |
| `Hewlett Packard Enterprise`, `HPE` | HPE | |
| `Framework` | Framework | 0.8, "Not a brand we know; kept as written" |

### Type → one of a fixed list

| Type | Counts as a computer | Also written as |
|---|---|---|
| Laptop | yes | notebook, ultrabook, macbook |
| Desktop | yes | desktop pc, pc, tower, sff, small form factor |
| Workstation | yes | |
| Server | yes | rack server, tower server, blade |
| Mini PC | yes | nuc |
| All-in-one | yes | aio, all in one |
| Tablet | yes | 2-in-1, ipad |
| Thin client | yes | |
| NAS | yes | storage server, network storage |
| Monitor | no | display, screen |
| Keyboard | no | |
| Mouse | no | |
| Dock | no | docking station |
| Printer | no | scanner, mfp |
| Phone | no | mobile, iphone, smartphone |
| Network | no | router, switch, firewall, access point |
| Other | no | ups, projector, tv, headset, webcam |

NAS counts as a computer: it has a CPU, memory and data drives, which matter when IT assets are disposed of.

The longest name wins (`Mini PC` before `PC`). Form-factor words that are also model names (`Micro`, `Tiny`) are not type words: `OptiPlex 3080 Micro` keeps them in the model.

Types fall into groups: **portable** (Laptop, Tablet), **desktop** (Desktop, Workstation, Mini PC, All-in-one, Thin client), **server** (Server, NAS), and **not a computer**. Two types in the same group don't conflict (§9).

| Input | Value | Cap, note |
|---|---|---|
| `Laptop`, `laptop`, `Notebook` | Laptop | |
| `Desktop PC` | Desktop | |
| `Rack Server`, `server` | Server | |
| `Kiosk` | Kiosk | 0.6, "Not a type we know"; counted as a computer, with `TYPE_UNKNOWN` |

### Date → `yyyy-mm-dd`

Dates are worked out **per column**, as assumption 1 says:

1. Read every value in the column. A value with a first part over 12 (`25/03/2021`) shows day first; a second part over 12 (`03/25/2021`) shows month first.
2. Only day-first evidence, or none: day first. Only month-first: month first. Both: day first, with `DATE_ORDER_CONFLICT` on the column.
3. The user's `dateOrder` for the column wins.

| Input | Value | Cap, note |
|---|---|---|
| `2021-08-19` | 2021-08-19 | |
| A real Excel date cell (already `yyyy-mm-dd` from read) | as is | |
| `25/03/2021` | 2021-03-25 | |
| `12/03/2021`, column shows day first | 2021-03-12 | 0.9, "Day first, as other dates in this column show" |
| `12/03/2021`, nothing in the column settles it | 2021-03-12 | 0.6, "Could also be 3 Dec 2021" |
| `12/03/2021`, the user chose month first | 2021-12-03 | source `user` |
| `3 Apr 2021`, `April 3, 2021`, `03-Apr-21` | 2021-04-03 | 2-digit years: 0.8, "Year 21 read as 2021" |
| `44289`, in a date column | 2021-04-03 | 0.8, "An Excel date number" |
| `Apr 2021` | failed | "No day" |
| `31/02/2021` | failed | "Not a real date" |

Separators `/`, `-`, `.` are accepted. Two-digit years: 00–69 → 2000s, 70–99 → 1900s. A year before 1980 or after 2099: cap 0.6, "Unusual year".

### Serial, model and text fields

| Field | Rule | Examples |
|---|---|---|
| `serial` | Trimmed, kept as written. Compared in upper case without spaces, `-` or `.`. | `1.23457E+11` → failed, "Excel shortened this number and digits were lost; check the original"; `123` → cap 0.6, "Very short for a serial" |
| `model` | Trimmed. The brand is removed from the front if it is the asset's brand. | `Dell Latitude 5420` with brand Dell → `Latitude 5420` |
| `assetTag`, `assignedTo`, `location`, `notes` | Trimmed, spaces collapsed, kept as written. | |

---

## 7. Describe

`describe(text)` finds fields inside combined text. Every piece it finds goes through the normalizer of its field (§6), so each rule is written once.

### Order

Pieces are found in this order, each removed from the text before the next step:

1. **Storage with a marker:** a size with a drive word (`SSD`, `HDD`, `NVMe`, `eMMC`, `SAS`, `SATA`, `M.2`) or a count (`8x 8TB`, size 100 GB or more).
2. **RAM with a marker:** a size followed by `RAM`, `memory` or `DDR…`.
3. **Screen:** a size with an inch marker, 5 to 100.
4. **CPU:** a known family (§6), with an optional count (`2x Xeon …`).
5. **Bare sizes:** sizes left without a marker:
   - storage already found: a bare size is RAM (0.7);
   - two bare sizes: the smaller is RAM, the larger storage (0.7 each);
   - one bare size alone: ≤ 64 GB is RAM, ≥ 128 GB is storage (0.6); between 64 and 128 GB, or a large size on a known server, it is left out with a note.
6. **Brand:** a known brand.
7. **Type:** a type word (§6), e.g. `laptop`, `monitor`, `NAS`, `server`. `display` and `screen` are not type words here, as descriptions use them for the screen (`14in display`).
8. **Model:** the text left over, without separators and brackets.

Separators: ` / `, `|`, `,`, ` - `, `;` and brackets. Known abbreviations at the front of the model are expanded with a note and a cap of 0.6: `Lat` → Latitude, `Opti` → OptiPlex, `Prec` → Precision (Dell); `EB` → EliteBook, `PB` → ProBook, `ED` → EliteDesk (HP); `TP` → ThinkPad, `TC` → ThinkCentre (Lenovo).

More rules:
- A CPU takes a count and maker before its family (`2x`, `Intel`), a suffix joined on (`i7-1165G7`), then up to two words that are a tier (`Gold`, `Max`) or hold a digit (`5318Y`), stopping at a size (`8 GB`).
- `MacBook`, `iPad` and `iPhone` are model names here, not type words (classify reads them from the model).
- A "known server" (step 5) is text with a `server` or `NAS` type word.
- When the text has nothing but leftover words (no brand, spec or type), they are kept as the model, capped at 0.6: "Only plain text; it may not be a model."
- `describe` returns each value with the piece it came from (`raw`), its cap and note, plus notes on sizes left out.

### Examples

| Input | Found |
|---|---|
| `HP EliteBook 840 G8 / i5 / 16GB / 256GB SSD / 14in` | brand HP, model EliteBook 840 G8, cpu Intel Core i5, RAM 16 GB (0.7), storage 256 GB SSD, screen 14 |
| `Dell Lat 5420 i7 16GB` | brand Dell, model Latitude 5420 (0.6, "Lat" expanded), cpu Intel Core i7, RAM 16 GB (0.6, lone size) |
| `Lenovo ThinkPad X1 Carbon Gen 9, Core i7-1165G7, 16 GB RAM, 1TB SSD, 14 inch` | brand Lenovo, model ThinkPad X1 Carbon Gen 9, cpu Intel Core i7-1165G7, RAM 16 GB, storage 1 TB SSD, screen 14 |
| `Apple MacBook Pro 16in M1 Max 64GB 2TB` | brand Apple, model MacBook Pro, screen 16, cpu Apple M1 Max, RAM 64 GB (0.7), storage 2 TB (0.7) |
| `Dell OptiPlex 3080 Micro i5-10500T 8GB 256GB` | brand Dell, model OptiPlex 3080 Micro, cpu Intel Core i5-10500T, RAM 8 GB (0.7), storage 256 GB (0.7) |
| `Dell P2422H 24in Monitor` | brand Dell, model P2422H, screen 24, type Monitor |
| `Dell PowerEdge R650 (2x Xeon Gold 5318Y, 512GB, 6x 3.84TB SSD)` | brand Dell, model PowerEdge R650, cpu 2 × Intel Xeon Gold 5318Y, storage 6 × 3.84 TB SSD, RAM 512 GB (0.7) |
| `HPE ProLiant DL360 Gen10 Plus - 2 x Xeon Silver 4310 - 128 GB - 2 x 960GB SSD` | brand HPE, model ProLiant DL360 Gen10 Plus, cpu 2 × Intel Xeon Silver 4310, storage 2 × 960 GB SSD, RAM 128 GB (0.7) |
| `ASUS ExpertBook B9 i7-1255U/32GB/1TB 14"` | brand ASUS, model ExpertBook B9, cpu Intel Core i7-1255U, RAM 32 GB (0.7), storage 1 TB (0.7), screen 14 |
| `Synology RS1221+ NAS (Ryzen V1500B, 4GB, 8x 8TB)` | brand Synology, model RS1221+, type NAS, cpu AMD Ryzen V1500B, storage 8 × 8 TB, RAM 4 GB (0.7) |
| `Logitech MX Keys keyboard` | brand Logitech, model MX Keys, type Keyboard |
| `i5-8365U / 8GB / 256GB` | cpu Intel Core i5-8365U, RAM 8 GB (0.7), storage 256 GB (0.7) |

---

## 8. Build

`buildAsset(row, mapping)` makes one `Asset` from one data row.

1. Each mapped column goes through its field's normalizer. Source `column`.
2. Each `description` column goes through describe. Source `text`.
3. **Merge per field:**
   - Only one has a value: it is used.
   - Both, and they agree: the column's value. They agree when numbers are equal, storage totals are equal (a drive type one side leaves out doesn't matter), brands are the same ignoring case, types are in the same group (§6), and a model or CPU contains the other ignoring case and spaces (`Intel Core i5` and `Intel Core i5-1145G7`).
   - Both, and they disagree: the column's value, capped at 0.6, with `VALUE_CONFLICT` on that field: "The RAM column says 16 GB; the description says 8 GB." A value the user set is not checked.
   - A value from a description is never surer than the description column's own match, and notes which column it came from. With two description columns, the first one's value is used.
4. A `failed` value goes into `unreadable` with its raw text, plus `VALUE_UNREADABLE`. A description can still fill the field, capped at 0.6 as nothing confirms it ("The RAM column says "lots", which couldn't be read."); the warning stays.
   A size describe left out (§7 step 5) gets `SIZE_UNCLEAR`, so it is not lost.
   A row with cells past the header's last name, when at most half the rows have them, gets `ROW_LONGER_THAN_HEADER` and every value not set by the user is capped at 0.6. An unquoted comma in a CSV (`15,6` for 15.6) splits a cell and moves the rest of the row right. When most rows have those cells, they are an unnamed column and nothing is flagged.
5. Columns with no field go into `extras`, and so does a description's own text (kept for export and for checking what was read from it). Ignored columns go nowhere.
6. Classify (§9) fills in what is still missing.

A row is kept as an asset even if no field was found: it is never dropped.

---

## 9. Classify

`classify(asset)` uses the model to fill in a missing **brand**, **type** and **product line** (source `inferred`, 0.85). It never replaces a value from a column or a description. If it disagrees with one, the value is capped at 0.6 with `VALUE_CONFLICT`: a different brand, or a type in a different group (§6). A type column saying Desktop for an iMac (All-in-one) is not a conflict: both are in the desktop group. A type column saying Desktop for a Latitude (portable) is.

### Product lines

| Brand | Line → type |
|---|---|
| Dell | Latitude, XPS → Laptop; OptiPlex → Desktop; Precision → Workstation; PowerEdge → Server |
| HP | EliteBook, ProBook, ZBook, Spectre, Envy → Laptop; EliteDesk, ProDesk → Desktop; Z2, Z4, Z6, Z8 → Workstation; EliteOne, ProOne → All-in-one |
| HPE | ProLiant → Server |
| Lenovo | ThinkPad, IdeaPad, Yoga, Legion → Laptop; ThinkCentre → Desktop; ThinkStation → Workstation; ThinkSystem → Server |
| Apple | MacBook → Laptop; iMac → All-in-one; Mac mini → Mini PC; Mac Studio → Desktop; Mac Pro → Workstation; iPad → Tablet |
| Microsoft | Surface Laptop, Surface Book → Laptop; Surface Pro, Surface Go → Tablet; Surface Studio → All-in-one |
| ASUS | ExpertBook, ZenBook, VivoBook, ROG → Laptop; ExpertCenter → Desktop |
| Acer | TravelMate, Swift → Laptop; Veriton → Desktop |
| Intel | NUC → Mini PC |
| Synology | DiskStation, RackStation, `DS…`, `RS…` → NAS |

Lines sold as both laptops and desktops (Dell Inspiron and Vostro, Acer Aspire) give the brand but no type.

A line is found as whole words in the model, longest first (`Mac mini` before `Mac`; `MacBook Pro` is a MacBook, not a Mac Pro). Short codes (`Z2`, `DS…`, `RS…`) count only when the asset's brand is the line's brand, as they could be anything otherwise. An inferred value keeps the model's text as `raw`, with the note "From the product line Latitude." A value the user set is never questioned.

### Computer or not

`isComputer` is false when the type is not a computer type (§6). An asset with no type, or a type not in the list, is counted as a computer, with `TYPE_UNKNOWN` on its type, so the user can check it. In the table its type shows ⚠ none.

| Example | Type | Computer |
|---|---|---|
| Dell, Latitude 5420 | Laptop (inferred) | yes |
| `Dell P2422H 24in Monitor` | Monitor | no |
| `Logitech MX Keys keyboard` | Keyboard | no |
| `Synology RS1221+ NAS` | NAS | yes |
| A row with only a serial | none | yes, with `TYPE_UNKNOWN` |

---

## 10. Checks and summary

Run on all assets of all sheets, after build.

| Check | Rule | Warning |
|---|---|---|
| Copied sheet | A sheet with 3 or more serials, at least 60% of which are in an earlier sheet. Its name alone (`Sheet1 (2)`) is not evidence. | `SHEET_COPY` on the sheet, and `copyOf` set. The UI offers to ignore it. |
| Duplicate serial | The same serial (compared as in §6) on two or more assets, not counting a copied sheet against its source | `DUPLICATE_SERIAL` on each: "This serial is also on Assets, row 7." |
| Missing serial | A computer with no serial (disposal needs one), unless its serial couldn't be read (already warned) | `MISSING_SERIAL` |

In the samples, `Sheet1 (2)` shares no serials with `Assets`, so it is an older list, not a copy: it is read in full and no `SHEET_COPY` is raised.

**Summary** counts assets in sheets that are not ignored. Assets in a copied sheet whose serial is in its source are counted once.

| Field | Counts |
|---|---|
| `assets` | All assets |
| `computers`, `notComputers` | By `isComputer` |
| `needsReview` | Assets with at least one value below 0.7 (not set by the user), anything in `unreadable`, or any warning (such as `TYPE_UNKNOWN` or `DUPLICATE_SERIAL`) |
| `duplicateSerials` | Serials found more than once |
| `skippedRows` | Skipped rows in all sheets |
| `byType` | Assets per type; no type counts as `Unknown` |

---

## 11. Export

Both exports contain the assets shown in the table (ignored sheets left out) and keep what was guessed.

### CSV

UTF-8 with a byte order mark (so Excel shows `é` and `ü` right), CRLF line ends, one row per asset. Named `<file>-assets.csv`.

| Column | Value |
|---|---|
| `sheet`, `row` | Where the asset came from |
| `asset_tag`, `type`, `is_computer`, `brand`, `model`, `product_line`, `serial`, `cpu` | As in the table |
| `ram_gb` | Number |
| `storage` | As shown: `2 × 1 TB SSD + 1 TB HDD` |
| `storage_gb` | Total in GB (§6), for sorting |
| `screen_in` | Number |
| `purchase_date` | `yyyy-mm-dd` |
| `assigned_to`, `location`, `notes` | Text |
| `needs_review` | `yes` / `no` |
| `review_notes` | Each flagged field and why, in column order: its warnings, or else its note. A value that couldn't be read is kept here, with its raw text. Warnings not about one field come last. `serial: This serial is also on Assets, row 7.; ram: A lone size without a marker; taken as RAM.` |
| `extra: <header>` | One per extra column |

A text cell starting with `=`, `+`, `-`, `@`, tab or carriage return gets a leading `'`, so Excel won't run it as a formula. Number cells (`ram_gb`, `storage_gb`, `screen_in`, `row`) are written as numbers, not escaped.

A copied sheet's repeated assets are exported too, as they are shown in the table; the summary counts them once (§10).

### JSON

```ts
{ schemaVersion: 1, file: { name }, summary: Summary, assets: Asset[] }
```

Each value keeps `value`, `confidence`, `source`, `raw` and `note`. Named `<file>-assets.json`. Written compact, not indented: it is for other programs, and indenting makes a large export half as big again.

---

## 12. UI

One page. The brief judges "user experience, especially when things go wrong", and the app will be tested live with unseen files: every state has a screen, and a wrong guess can be fixed on the spot.

### States

| State | What the user sees |
|---|---|
| No file yet | A drop zone and a file picker, plus **Try a sample file** for a quick demo |
| Reading | The file name, each step with ✓ (done), a spinner (now) or ○ (to come), and a bar. A step that can be measured shows "40,000 of 85,000 rows" and a filling bar; opening the file can't be measured (SheetJS reads it in one call), so it shows a moving bar, not a made-up percentage. A **Cancel** button stops at once. The page stays responsive, even for a 10 MB file, as parsing runs in a Web Worker. A file over 10 MB is refused before it is read into memory. |
| File can't be read | What went wrong, what to do next (§3), and a button to try another file |
| Partly read | The results, with a note per sheet that had no table ("*Read me* has no table, skipped"). One bad sheet never blocks the file. |
| No table in any sheet | What the app looked for (a row of column names above a list), each sheet's reason, and a button to try another file |
| The reader itself fails (a bug) | "Something went wrong", with what to try, and a button to try another file. The page never stays stuck on "Reading". |
| Results | A summary on top, then the table, then skipped rows and warnings, which fold away |
| A value the app isn't sure of | Colour plus an icon (for colour-blind users); hover shows the source, raw text and note. A **Needs review only** filter. |
| A wrong guess | Change a column's field, pick another header row, set a column's date order, or ignore a sheet. The results stay on screen, dimmed, with "Updating…" while the file is parsed again. |
| A sheet with no table, or ignored | It still has a tab. A sheet with no table explains why and lets the user pick its header row; an ignored sheet can be included again. |

**Try a sample file** loads `public/demo.xlsx`, made by the fixture script. It is not one of the brief's samples (those are not committed). It shows the main cases: a title block, misspelt headers, a description column, a monitor, a duplicate serial and a total row.

### Layout

```
┌───────────────────────────────────────────────────────────────────────┐
│ ITAD Asset Extractor                           [Upload another file]  │
│ assets_FINAL_v3.xlsx · 3 sheets                [Export CSV] [Export JSON] │
├───────────────────────────────────────────────────────────────────────┤
│  31 assets   27 computers   4 not computers   ⚠ 6 need review          │
│  2 duplicate serials   5 rows skipped     Laptop 14 · Desktop 6 · …    │
├───────────────────────────────────────────────────────────────────────┤
│ [Assets] [Sheet1 (2)] [Old (hidden)]          [ ] Needs review only    │
│ ⚠ "Sheet1 (2)" looks like a copy of "Assets".     [Ignore this sheet]  │
│ ▸ Columns (header row 4 ▾)                                             │
├────┬─────────┬───────┬───────────────┬──────────┬────────┬─────────────┤
│Row │ Type    │ Brand │ Model         │ Serial   │ RAM    │ Storage   … │
│ 5  │ Laptop  │ Dell  │ Latitude 5420 │ 7HKQ2M3  │ 16 GB  │ 512 GB SSD  │
│ 9  │ Desktop │ Dell  │ OptiPlex 7090 │ 9JZL5N2  │ 32 GB  │ 1 TB HDD    │
│ 8  │ Laptop  │ HP    │ EliteBook 840 │5CG1234XYZ│ 8 GB   │ 256 GB      │
├────┴─────────┴───────┴───────────────┴──────────┴────────┴─────────────┤
│ ▸ 4 rows skipped    ▸ 3 warnings                                       │
└───────────────────────────────────────────────────────────────────────┘
```

### The table

- When the table is wider than the screen, a line above it says there are more columns to the right, the right edge fades, and the row number stays in view while scrolling sideways.
- One row per asset, for the selected sheet, 100 rows a page (a 10 MB file can have 80,000 rows). Columns: row, type, brand, model, serial, CPU, RAM, storage, screen; then asset tag, purchase date, assigned to, location and notes if any asset has them; then each description column, as written; other unused columns behind a **Show other columns** toggle.
- Shown as: RAM `16 GB`; storage `2 × 1 TB SSD + 1 TB HDD`; screen `14"`; dates `3 Apr 2021`.
- A value below 0.7, or with a warning on it: amber, with a ⚠ icon. An unreadable value: its raw text in grey italics, with a ⛔ icon. A non-computer row: muted, with a "not a computer" tag.
- Hover (and keyboard focus) on a value shows: where it came from ("Column G, *HDD/SSD*, exact header match"), the raw text, the confidence, and the note. Its warnings (`Warning.field`) show there too, such as a conflict with the description.

### Columns panel (fix mapping)

Folded by default, opened from **Columns**. One line per column:

```
Col  Header        Sample values                  Field              Match
A    Device Type   Laptop · laptop · Notebook     [Type ▾]           ✓ exact name
D    Seriel No     7HKQ2M3 · PF3XA9B1 · …         [Serial ▾]         ✓ near name
K    (no header)   Desk 4 · Desk 9 · Reception    [— not used — ▾]   — not used
E    Purchased     12/03/2021 · 2021-08-19 · …    [Purchase date ▾]  ✓ exact name  Date order: (•) Day first ( ) Month first
```

- The **Match** badge says how the column was matched: `exact name`, `near name`, `by contents`, `set by you`, `not used` or `ignored`. Its colour and icon say how sure: ✓ fine, ⚠ check this, — not used. Hover shows the confidence and any note. (The field is in the dropdown beside it, so the badge doesn't repeat it.)

- The field dropdown lists every field, `Not used: keep as an extra column` and `Ignore: leave it out`. A column the user set has an **Undo** link, back to the app's own match. An ignored column leaves the table.
- **Header row** is a dropdown of the first 20 filled rows, each shown with its first cells, plus "Found by the app: row 4".
- **Ignore this sheet**, and **Undo my changes to this sheet** (shown once there are any).
- Any change calls `parseFile` again with the new choices; the table updates in place.

### Accessibility

Colour is never the only signal (icons and text too); text meets WCAG AA contrast; everything works by keyboard; tooltips also open on focus; the drop zone is a labelled button.

---

## 13. Warning codes

A warning has `code`, `message`, and where it is: `sheet`, `row`, `column`, and `field` for a warning on one value.

| Code | Level | Raised by | When |
|---|---|---|---|
| `FILE_TYPE_MISMATCH` | file | read | The name says Excel and the content is CSV, or the other way |
| `CSV_ENCODING_GUESSED` | file | read | Not UTF-8; read as Windows-1252 |
| `EXCEL_DATE_INVALID` | file (with sheet, row, column) | read | A date-formatted cell holds a number that isn't a real date |
| `HEADER_ROW_UNSURE` | sheet | find table | Few of the header's names are usual column names |
| `NO_HEADER_ROW` | sheet | find table | No header row; columns matched by contents |
| `SECOND_TABLE` | sheet | find table | A second table in the sheet was not read |
| `DATE_ORDER_CONFLICT` | sheet (with column) | normalize | A date column has both day-first and month-first dates |
| `SHEET_COPY` | sheet | checks | Most of a sheet's serials are in an earlier sheet |
| `VALUE_UNREADABLE` | asset (with field) | build | A value couldn't be read; its raw text is kept |
| `VALUE_CONFLICT` | asset (with field) | build, classify | Two sources disagree on a value |
| `SIZE_UNCLEAR` | asset | build | A size in a description could be RAM or storage, so it was left out |
| `ROW_LONGER_THAN_HEADER` | asset | build | The row has cells past the header's names (most rows don't), so its values may be shifted; all capped at 0.6 |
| `TYPE_UNKNOWN` | asset | classify | No known type; counted as a computer |
| `MISSING_SERIAL` | asset | checks | A computer with no serial |
| `DUPLICATE_SERIAL` | asset | checks | The serial is on another asset too |
