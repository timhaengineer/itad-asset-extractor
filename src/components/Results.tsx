"use client";

import { useState } from "react";
import type { ParseResult, SheetResult, UserChoices } from "@/lib/contract";
import { exportName, toCsv, toJson } from "@/lib/export/export";
import { IgnoredSheet, NoTableSheet, SheetActions } from "./FixMapping";
import { SheetView } from "./SheetView";
import { WarningsList, formatBytes, plural } from "./ui";
import { FilePicker } from "./UploadPanel";

type ReadOk = Extract<ParseResult, { ok: true }>;

type Props = {
  result: ReadOk;
  choices: UserChoices;
  /** The file is being parsed again after a change of choices. */
  updating: boolean;
  onChoicesChange: (choices: UserChoices) => void;
  onFile: (file: File) => void;
  onReset: () => void;
};

/** Everything the file gave, sheet by sheet, and the controls to fix it (SPEC §12). */
export function Results({ result, choices, updating, onChoicesChange, onFile, onReset }: Props) {
  const [selected, setSelected] = useState(
    () => result.sheets.find((s) => s.status === "table")?.name ?? result.sheets[0]?.name ?? "",
  );
  const current = result.sheets.find((s) => s.name === selected) ?? result.sheets[0];
  const hasTable = result.sheets.some((s) => s.status === "table");
  const noTables = result.sheets.filter((s) => s.status === "no_table");
  const choiceProps = { choices, onChange: onChoicesChange };

  return (
    <section className="flex flex-col gap-6 py-8" aria-busy={updating}>
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{result.file.name}</h1>
          <p className="text-sm text-foreground/60">
            {plural(result.sheets.length, "sheet")} · {formatBytes(result.file.sizeBytes)}
          </p>
        </div>
        <div className="flex items-center gap-3">
          {updating && (
            <span role="status" className="flex items-center gap-2 text-sm text-foreground/70">
              <span
                aria-hidden
                className="inline-block size-4 animate-spin rounded-full border-2 border-foreground/15 border-t-blue-600 motion-reduce:animate-none"
              />
              Updating…
            </span>
          )}
          <FilePicker onFile={onFile} label="Upload another file" />
          {hasTable && <ExportButtons result={result} disabled={updating} />}
        </div>
      </header>

      {hasTable ? (
        <div className="flex flex-col gap-2">
          <SummaryBar summary={result.summary} />
          <TypeCounts byType={result.summary.byType} />
        </div>
      ) : (
        <NoTableAnywhere onReset={onReset} />
      )}

      {hasTable && noTables.length > 0 && (
        <ul className="flex flex-col gap-1 rounded-lg border border-foreground/15 bg-foreground/[0.03] px-4 py-3 text-sm">
          {noTables.map((s) => (
            <li key={s.name}>
              <span aria-hidden>ℹ️ </span>&ldquo;{s.name}&rdquo; has no table, so it was skipped. Open its tab to pick a
              header row yourself.
            </li>
          ))}
        </ul>
      )}

      <div className={`flex flex-col gap-4 transition-opacity ${updating ? "opacity-60" : ""}`}>
        <SheetTabs sheets={result.sheets} selected={current?.name ?? ""} onSelect={setSelected} />
        {current?.status === "table" && (
          <SheetView
            key={current.name}
            sheet={current}
            assets={result.assets}
            warnings={result.warnings.filter((w) => w.sheet === current.name)}
            choices={choices}
            onChoicesChange={onChoicesChange}
          />
        )}
        {current?.status === "no_table" && (
          <div role="tabpanel" aria-label={current.name} className="flex flex-col gap-3">
            <NoTableSheet message={current.message} preview={current.preview} sheet={current.name} {...choiceProps} />
            <SheetActions sheet={current.name} {...choiceProps} />
          </div>
        )}
        {current?.status === "ignored" && (
          <div role="tabpanel" aria-label={current.name}>
            <IgnoredSheet sheet={current.name} {...choiceProps} />
          </div>
        )}
      </div>

      <WarningsList warnings={result.warnings.filter((w) => !w.sheet)} title="File warnings" />
    </section>
  );
}

function NoTableAnywhere({ onReset }: { onReset: () => void }) {
  return (
    <div
      role="alert"
      className="rounded-xl border border-amber-300 bg-amber-50 p-6 dark:border-amber-800 dark:bg-amber-950/40"
    >
      <h2 className="flex items-center gap-2 text-lg font-semibold">
        <span aria-hidden>⚠️</span>No table found
      </h2>
      <p className="mt-2">
        The file was read, but no sheet has rows that look like a list of assets: a row of column names (like Serial,
        Model, RAM) with rows of values under it. If a sheet below does hold a list, pick its header row. Otherwise,
        check this is the right file.
      </p>
      <button
        type="button"
        onClick={onReset}
        className="mt-4 rounded-lg bg-blue-700 px-5 py-2.5 font-medium text-white hover:bg-blue-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
      >
        Try another file
      </button>
    </div>
  );
}

function SummaryBar({ summary }: { summary: ReadOk["summary"] }) {
  const items: [string, number, boolean?][] = [
    ["Assets", summary.assets],
    ["Computers", summary.computers],
    ["Not computers", summary.notComputers],
    ["Need review", summary.needsReview, summary.needsReview > 0],
    ["Duplicate serials", summary.duplicateSerials, summary.duplicateSerials > 0],
    ["Rows skipped", summary.skippedRows],
  ];
  return (
    <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
      {items.map(([label, value, alert]) => (
        <div
          key={label}
          className={`rounded-lg border px-4 py-3 ${
            alert ? "border-amber-400 bg-amber-50 dark:bg-amber-950/40" : "border-foreground/15"
          }`}
        >
          <dt className="text-xs uppercase tracking-wide text-foreground/60">
            {alert && <span aria-hidden>⚠️ </span>}
            {label}
          </dt>
          <dd className="text-2xl font-semibold tabular-nums">{value.toLocaleString()}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Assets per type, most first; Unknown last. */
function TypeCounts({ byType }: { byType: Record<string, number> }) {
  const entries = Object.entries(byType).sort(
    ([a, x], [b, y]) => Number(a === "Unknown") - Number(b === "Unknown") || y - x || a.localeCompare(b),
  );
  if (entries.length === 0) return null;
  return (
    <p className="text-sm text-foreground/70">
      {entries.map(([type, n], i) => (
        <span key={type}>
          {i > 0 && " · "}
          {type === "Unknown" ? (
            <span className="text-amber-800">
              <span aria-hidden>⚠ </span>No type {n}
            </span>
          ) : (
            <>
              {type} <span className="font-medium text-foreground tabular-nums">{n}</span>
            </>
          )}
        </span>
      ))}
    </p>
  );
}

/** One tab per sheet. A sheet with no table, or ignored, still gets a tab, so it can be fixed or brought back. */
function SheetTabs({
  sheets,
  selected,
  onSelect,
}: {
  sheets: SheetResult[];
  selected: string;
  onSelect: (name: string) => void;
}) {
  if (sheets.length < 2) return null;
  return (
    <div role="tablist" aria-label="Sheets" className="flex flex-wrap gap-1 border-b border-foreground/15">
      {sheets.map((s) => {
        const active = s.name === selected;
        return (
          <button
            key={s.name}
            role="tab"
            type="button"
            aria-selected={active}
            onClick={() => onSelect(s.name)}
            className={`-mb-px rounded-t-md border px-4 py-2 text-sm focus-visible:outline-2 focus-visible:outline-blue-600 ${
              active
                ? "border-foreground/15 border-b-background bg-background font-medium"
                : "border-transparent text-foreground/70 hover:text-foreground"
            } ${s.status === "ignored" ? "line-through decoration-foreground/40" : ""}`}
          >
            {s.status === "no_table" && <span aria-hidden>⚠ </span>}
            {s.name}
            {s.status === "table" && <span className="ml-2 text-foreground/50 tabular-nums">{s.assetCount}</span>}
            {s.status === "no_table" && <span className="sr-only"> (no table)</span>}
            {s.status === "ignored" && <span className="ml-2 text-xs no-underline">ignored</span>}
            {s.hidden && <span className="ml-2 rounded bg-foreground/10 px-1.5 text-xs">hidden</span>}
          </button>
        );
      })}
    </div>
  );
}

/** Downloads the assets shown, as CSV or JSON (SPEC §11). Made in the browser: nothing is uploaded. */
function ExportButtons({ result, disabled }: { result: ReadOk; disabled: boolean }) {
  const download = (ext: "csv" | "json") => {
    const body = ext === "csv" ? toCsv(result.assets) : toJson(result.file.name, result.summary, result.assets);
    const type = ext === "csv" ? "text/csv;charset=utf-8" : "application/json";
    const url = URL.createObjectURL(new Blob([body], { type }));
    const link = document.createElement("a");
    link.href = url;
    link.download = exportName(result.file.name, ext);
    link.click();
    // Revoked a little later: some browsers start the download after `click()` returns.
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const look =
    "rounded-lg border border-foreground/25 px-4 py-2 text-sm font-medium hover:bg-foreground/5 disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600";
  return (
    <div className="flex gap-2">
      <button type="button" className={look} disabled={disabled} onClick={() => download("csv")}>
        Export CSV
      </button>
      <button type="button" className={look} disabled={disabled} onClick={() => download("json")}>
        Export JSON
      </button>
    </div>
  );
}
