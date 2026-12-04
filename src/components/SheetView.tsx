"use client";

import { useMemo, useState } from "react";
import type { SheetResult, UserChoices } from "@/lib/contract";
import type { SkippedRow } from "@/lib/detect/types";
import { fieldValue } from "@/lib/format";
import type { Asset, Field, Warning } from "@/lib/model";
import { AssetCell } from "./AssetCell";
import { ColumnBadge, ColumnBadgeKey, FIELD_NAMES } from "./ColumnBadge";
import { ColumnsPanel, HeaderRowPicker, SheetActions } from "./FixMapping";
import { WarningsList, plural } from "./ui";

type TableSheet = Extract<SheetResult, { status: "table" }>;

const PAGE_SIZE = 100;

/** Always shown, in this order (SPEC §12). */
const MAIN: Field[] = ["type", "brand", "model", "serial", "cpu", "ramGb", "storage", "screenInch"];
/** Shown when any row in the sheet has them. */
const BONUS: Field[] = ["assetTag", "purchaseDate", "assignedTo", "location", "notes"];

type Props = {
  sheet: TableSheet;
  assets: Asset[];
  warnings: Warning[];
  choices: UserChoices;
  onChoicesChange: (choices: UserChoices) => void;
};

/** One sheet's table, with the controls to fix how it was read (SPEC §12). */
export function SheetView({ sheet, assets, warnings, choices, onChoicesChange }: Props) {
  const rows = useMemo(() => assets.filter((a) => a.rowRef.sheet === sheet.name), [assets, sheet.name]);
  const [page, setPage] = useState(0);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const current = Math.min(page, pages - 1);
  const shown = rows.slice(current * PAGE_SIZE, (current + 1) * PAGE_SIZE);
  const used = sheet.columns.filter((c) => !c.ignored);
  const fields = [...MAIN, ...BONUS.filter((f) => rows.some((a) => fieldValue(a, f) !== undefined))];
  // Description columns are always shown, so what was read from them can be checked; other unused columns on request.
  const descriptions = used.filter((c) => c.field === "description");
  const unmapped = used.filter((c) => c.field === null);
  const [showExtras, setShowExtras] = useState(false);
  const extras = [...descriptions, ...(showExtras ? unmapped : [])];
  const choiceProps = { sheet: sheet.name, choices, onChange: onChoicesChange };

  return (
    <div role="tabpanel" aria-label={sheet.name} className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <HeaderRowPicker preview={sheet.preview} foundRow={sheet.headerRow} {...choiceProps} />
        <SheetActions {...choiceProps} />
      </div>
      <p className="text-sm text-foreground/70">
        {sheet.headerRow === null ? "No header row found" : `Header on row ${sheet.headerRow}`} ·{" "}
        {plural(rows.length, "asset")}
      </p>

      <WarningsList warnings={warnings} title="Sheet warnings" open />
      <ColumnsPanel columns={sheet.columns} {...choiceProps} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <ColumnBadgeKey />
        {unmapped.length > 0 && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={showExtras} onChange={(e) => setShowExtras(e.target.checked)} />
            Show other columns ({unmapped.length})
          </label>
        )}
      </div>
      {/* Room under a short table, so a badge's tooltip isn't cut off by the scroll box. */}
      <div className={`overflow-x-auto rounded-lg border border-foreground/15 ${rows.length < 4 ? "pb-32" : ""}`}>
        <table className="w-full border-collapse text-sm">
          <caption className="sr-only">Assets in {sheet.name}</caption>
          <thead className="bg-foreground/[0.04] text-left">
            <tr>
              <th scope="col" className="px-3 py-2 font-medium text-foreground/60">
                Row
              </th>
              {fields.map((f) => {
                const c = used.find((u) => u.field === f);
                return (
                  <th key={f} scope="col" className="px-3 py-2 align-top font-medium whitespace-nowrap">
                    <span className="block">{FIELD_NAMES[f]}</span>
                    <span className="mt-1 block">
                      {c ? (
                        <ColumnBadge mapping={c} label={`${c.letter} · ${c.header || "no header"}`} />
                      ) : (
                        <span className="text-xs font-normal text-foreground/50">no column</span>
                      )}
                    </span>
                  </th>
                );
              })}
              {extras.map((c) => (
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
              <tr
                key={a.rowRef.row}
                className={`border-t border-foreground/10 ${a.isComputer ? "" : "bg-foreground/[0.03] text-foreground/60"}`}
              >
                <td className="px-3 py-1.5 text-foreground/50 tabular-nums">{a.rowRef.row}</td>
                {fields.map((f) => (
                  <AssetCell
                    key={f}
                    asset={a}
                    field={f}
                    column={used.find((u) => u.field === f)}
                    tag={f === "type" && !a.isComputer ? "not a computer" : undefined}
                  />
                ))}
                {extras.map((c) => (
                  <td
                    key={c.letter}
                    className="max-w-xs truncate px-3 py-1.5 text-foreground/80"
                    title={a.extras[c.label]}
                  >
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
            disabled={current === 0}
            onClick={() => setPage(current - 1)}
            className="rounded border border-foreground/25 px-3 py-1 disabled:opacity-40"
          >
            Previous
          </button>
          <span className="tabular-nums">
            Rows {(current * PAGE_SIZE + 1).toLocaleString()}–
            {Math.min((current + 1) * PAGE_SIZE, rows.length).toLocaleString()} of {rows.length.toLocaleString()}
          </span>
          <button
            type="button"
            disabled={current >= pages - 1}
            onClick={() => setPage(current + 1)}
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
