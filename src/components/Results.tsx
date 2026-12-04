"use client";

import { useMemo, useState } from "react";
import type { ParseResult, SheetResult } from "@/lib/contract";
import type { SkippedRow } from "@/lib/detect/types";
import type { Asset, Warning } from "@/lib/model";
import { ColumnBadge, ColumnBadgeKey } from "./ColumnBadge";
import { FilePicker } from "./UploadPanel";

type ReadOk = Extract<ParseResult, { ok: true }>;
type TableSheet = Extract<SheetResult, { status: "table" }>;

type Props = { result: ReadOk; onFile: (file: File) => void; onReset: () => void };

/** Everything the file gave, sheet by sheet (SPEC §12). */
export function Results({ result, onFile, onReset }: Props) {
  const tables = result.sheets.filter((s): s is TableSheet => s.status === "table");
  const noTables = result.sheets.filter((s) => s.status === "no_table");
  const [selected, setSelected] = useState(tables[0]?.name ?? "");
  const current = tables.find((s) => s.name === selected) ?? tables[0];

  return (
    <section className="flex flex-col gap-6 py-8">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{result.file.name}</h1>
          <p className="text-sm text-foreground/60">
            {plural(result.sheets.length, "sheet")} · {formatBytes(result.file.sizeBytes)}
          </p>
        </div>
        <FilePicker onFile={onFile} label="Upload another file" />
      </header>

      {tables.length === 0 ? (
        <NoTableAnywhere sheets={noTables} onReset={onReset} />
      ) : (
        <>
          <SummaryBar summary={result.summary} />

          {noTables.length > 0 && (
            <ul className="flex flex-col gap-1 rounded-lg border border-foreground/15 bg-foreground/[0.03] px-4 py-3 text-sm">
              {noTables.map((s) => (
                <li key={s.name}>
                  <span aria-hidden>ℹ️ </span>&ldquo;{s.name}&rdquo; has no table, so it was skipped.
                </li>
              ))}
            </ul>
          )}

          <SheetTabs sheets={tables} selected={current?.name ?? ""} onSelect={setSelected} />
          {current && (
            <SheetView
              key={current.name}
              sheet={current}
              assets={result.assets}
              warnings={result.warnings.filter((w) => w.sheet === current.name)}
            />
          )}

          <WarningsList warnings={result.warnings.filter((w) => !w.sheet)} title="File warnings" />
        </>
      )}
    </section>
  );
}

function NoTableAnywhere({ sheets, onReset }: { sheets: { name: string; message?: string }[]; onReset: () => void }) {
  return (
    <div role="alert" className="max-w-xl">
      <div className="rounded-xl border border-amber-300 bg-amber-50 p-6 dark:border-amber-800 dark:bg-amber-950/40">
        <h2 className="flex items-center gap-2 text-lg font-semibold">
          <span aria-hidden>⚠️</span>No table found
        </h2>
        <p className="mt-2">
          The file was read, but no sheet has rows that look like a list of assets. Check that this is the right
          file, and that the list has a row of column names (like Serial, Model, RAM) above it.
        </p>
        <ul className="mt-3 list-disc pl-5 text-sm text-foreground/80">
          {sheets.map((s) => (
            <li key={s.name}>{s.message}</li>
          ))}
        </ul>
      </div>
      <button
        type="button"
        onClick={onReset}
        className="mt-6 rounded-lg bg-blue-700 px-5 py-2.5 font-medium text-white hover:bg-blue-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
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

function SheetTabs({
  sheets,
  selected,
  onSelect,
}: {
  sheets: TableSheet[];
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
            }`}
          >
            {s.name}
            <span className="ml-2 text-foreground/50 tabular-nums">{s.assetCount}</span>
            {s.hidden && <span className="ml-2 rounded bg-foreground/10 px-1.5 text-xs">hidden</span>}
          </button>
        );
      })}
    </div>
  );
}

const PAGE_SIZE = 100;

function SheetView({ sheet, assets, warnings }: { sheet: TableSheet; assets: Asset[]; warnings: Warning[] }) {
  const rows = useMemo(() => assets.filter((a) => a.rowRef.sheet === sheet.name), [assets, sheet.name]);
  const [page, setPage] = useState(0);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const shown = rows.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);

  return (
    <div role="tabpanel" aria-label={sheet.name} className="flex flex-col gap-4">
      <p className="text-sm text-foreground/70">
        {sheet.headerRow === null ? "No header row found" : `Header on row ${sheet.headerRow}`} ·{" "}
        {plural(rows.length, "asset")}
      </p>

      <WarningsList warnings={warnings} title="Sheet warnings" open />

      <ColumnBadgeKey />
      {/* Room under a short table, so a badge's tooltip isn't cut off by the scroll box. */}
      <div className={`overflow-x-auto rounded-lg border border-foreground/15 ${rows.length < 4 ? "pb-32" : ""}`}>
        <table className="w-full border-collapse text-sm">
          <caption className="sr-only">Assets in {sheet.name}</caption>
          <thead className="bg-foreground/[0.04] text-left">
            <tr>
              <th scope="col" className="px-3 py-2 font-medium text-foreground/60">
                Row
              </th>
              {sheet.columns.map((c) => (
                <th key={c.letter} scope="col" className="px-3 py-2 align-top font-medium whitespace-nowrap">
                  <span className="block">
                    <span className="mr-1.5 text-xs text-foreground/50">{c.letter}</span>
                    {c.header || <span className="italic text-foreground/50">no header</span>}
                  </span>
                  <span className="mt-1 block">
                    <ColumnBadge mapping={c} />
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((a) => (
              <tr key={a.rowRef.row} className="border-t border-foreground/10">
                <td className="px-3 py-1.5 text-foreground/50 tabular-nums">{a.rowRef.row}</td>
                {sheet.columns.map((c) => (
                  <td key={c.letter} className="max-w-xs truncate px-3 py-1.5" title={a.extras[c.label]}>
                    {a.extras[c.label] ?? ""}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {pages > 1 && (
        <nav aria-label="Pages" className="flex items-center gap-3 text-sm">
          <button
            type="button"
            disabled={page === 0}
            onClick={() => setPage(page - 1)}
            className="rounded border border-foreground/25 px-3 py-1 disabled:opacity-40"
          >
            Previous
          </button>
          <span className="tabular-nums">
            Rows {(page * PAGE_SIZE + 1).toLocaleString()}–{Math.min((page + 1) * PAGE_SIZE, rows.length).toLocaleString()}{" "}
            of {rows.length.toLocaleString()}
          </span>
          <button
            type="button"
            disabled={page >= pages - 1}
            onClick={() => setPage(page + 1)}
            className="rounded border border-foreground/25 px-3 py-1 disabled:opacity-40"
          >
            Next
          </button>
        </nav>
      )}

      <SkippedRows skipped={sheet.skipped} />
    </div>
  );
}

const REASONS: Record<SkippedRow["reason"], string> = {
  above_header: "Above the header",
  blank: "Blank",
  total: "A total",
  note: "A note or section label",
  repeated_header: "The header, repeated",
};

function SkippedRows({ skipped }: { skipped: SkippedRow[] }) {
  if (skipped.length === 0) return null;
  return (
    <details className="rounded-lg border border-foreground/15 px-4 py-3">
      <summary className="cursor-pointer font-medium">{plural(skipped.length, "row")} skipped</summary>
      <table className="mt-3 w-full text-sm">
        <thead className="text-left text-foreground/60">
          <tr>
            <th scope="col" className="py-1 pr-4 font-medium">
              Row
            </th>
            <th scope="col" className="py-1 pr-4 font-medium">
              Why
            </th>
            <th scope="col" className="py-1 font-medium">
              Text
            </th>
          </tr>
        </thead>
        <tbody>
          {skipped.map((s) => (
            <tr key={s.row} className="border-t border-foreground/10">
              <td className="py-1 pr-4 tabular-nums">{s.row}</td>
              <td className="py-1 pr-4 whitespace-nowrap">{REASONS[s.reason]}</td>
              <td className="py-1 text-foreground/70">{s.text}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}

function WarningsList({ warnings, title, open = false }: { warnings: Warning[]; title: string; open?: boolean }) {
  if (warnings.length === 0) return null;
  return (
    <details open={open} className="rounded-lg border border-amber-300 bg-amber-50/60 px-4 py-3 dark:border-amber-800 dark:bg-amber-950/30">
      <summary className="cursor-pointer font-medium">
        <span aria-hidden>⚠️ </span>
        {title} ({warnings.length})
      </summary>
      <ul className="mt-2 flex flex-col gap-1.5 text-sm">
        {warnings.map((w, i) => (
          <li key={`${w.code}-${i}`}>
            {w.row !== undefined && <span className="font-medium">Row {w.row}: </span>}
            {w.message}
          </li>
        ))}
      </ul>
    </details>
  );
}

function plural(n: number, word: string): string {
  return `${n.toLocaleString()} ${word}${n === 1 ? "" : "s"}`;
}

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
