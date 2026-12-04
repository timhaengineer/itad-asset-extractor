"use client";

import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { assetNeedsReview } from "@/lib/checks/checks";
import { setSheetIgnored } from "@/lib/choices";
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

// Solid, not see-through, so the row number column can sit over other cells when scrolled.
// A line on its right edge (a shadow, as borders don't stay on sticky cells) keeps it apart from what scrolls under it.
const STICKY = "sticky left-0 z-10 shadow-[inset_-1px_0_0_color-mix(in_srgb,var(--foreground)_12%,transparent)]";
const HEAD_BG = "bg-[color-mix(in_srgb,var(--foreground)_4%,var(--background))]";
const MUTED_BG = "bg-[color-mix(in_srgb,var(--foreground)_3%,var(--background))]";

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
  const toReview = useMemo(() => rows.filter(assetNeedsReview), [rows]);
  const [reviewOnly, setReviewOnly] = useState(false);
  const listed = reviewOnly ? toReview : rows;
  const [page, setPage] = useState(0);
  const pages = Math.max(1, Math.ceil(listed.length / PAGE_SIZE));
  const current = Math.min(page, pages - 1);
  const shown = listed.slice(current * PAGE_SIZE, (current + 1) * PAGE_SIZE);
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
        {toReview.length > 0 && (
          <span className="text-amber-800">
            {" "}
            · <span aria-hidden>⚠</span> {toReview.length} to review
          </span>
        )}
      </p>

      {sheet.copyOf && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3">
          <p>
            <span aria-hidden>⚠️ </span>
            {warnings.find((w) => w.code === "SHEET_COPY")?.message ??
              `"${sheet.name}" looks like a copy of "${sheet.copyOf}".`}
          </p>
          <button
            type="button"
            onClick={() => onChoicesChange(setSheetIgnored(choices, sheet.name, true))}
            className="rounded-lg border border-foreground/25 bg-background px-3 py-1.5 text-sm font-medium hover:bg-foreground/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
          >
            Ignore this sheet
          </button>
        </div>
      )}
      <WarningsList warnings={warnings.filter((w) => w.code !== "SHEET_COPY")} title="Sheet warnings" open />
      <ColumnsPanel columns={sheet.columns} {...choiceProps} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <ColumnBadgeKey />
        <div className="flex flex-wrap items-center gap-4">
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={reviewOnly}
              onChange={(e) => {
                setReviewOnly(e.target.checked);
                setPage(0);
              }}
            />
            Needs review only ({toReview.length})
          </label>
          {unmapped.length > 0 && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={showExtras} onChange={(e) => setShowExtras(e.target.checked)} />
              Show other columns ({unmapped.length})
            </label>
          )}
        </div>
      </div>
      {reviewOnly && toReview.length === 0 && (
        <p className="rounded-lg border border-green-600/40 bg-green-50 px-4 py-3 text-sm">
          <span aria-hidden>✓ </span>Nothing to review in this sheet.
        </p>
      )}
      <WideTable label={sheet.name} roomForTooltip={listed.length < 4}>
        <table className="w-full border-collapse text-sm">
          <caption className="sr-only">Assets in {sheet.name}</caption>
          <thead className={`${HEAD_BG} text-left`}>
            <tr>
              <th scope="col" className={`${STICKY} px-3 py-2 font-medium text-foreground/60 ${HEAD_BG}`}>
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
                className={`border-t border-foreground/10 ${a.isComputer ? "" : `${MUTED_BG} text-foreground/60`}`}
              >
                <td
                  className={`${STICKY} px-3 py-1.5 text-foreground/50 tabular-nums ${a.isComputer ? "bg-background" : MUTED_BG}`}
                >
                  {a.rowRef.row}
                </td>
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
      </WideTable>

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
            {Math.min((current + 1) * PAGE_SIZE, listed.length).toLocaleString()} of {listed.length.toLocaleString()}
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

/**
 * The table's scroll box. When columns are hidden off to the right, it says
 * so, and fades the right edge: on macOS the scrollbar only shows while
 * scrolling, so nothing else would tell the user.
 */
function WideTable({
  label,
  roomForTooltip,
  children,
}: {
  label: string;
  roomForTooltip: boolean;
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [moreRight, setMoreRight] = useState(false);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const update = () => setMoreRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 1);
    update();
    el.addEventListener("scroll", update, { passive: true });
    const resize = new ResizeObserver(update);
    resize.observe(el);
    if (el.firstElementChild) resize.observe(el.firstElementChild);
    return () => {
      el.removeEventListener("scroll", update);
      resize.disconnect();
    };
  }, []);

  return (
    <div className="flex flex-col gap-1">
      <p className={`self-end text-xs text-foreground/60 ${moreRight ? "" : "invisible"}`} aria-hidden={!moreRight}>
        More columns to the right: scroll sideways <span aria-hidden>→</span>
      </p>
      <div className="relative">
        {/* Room under a short table, so a cell's tooltip isn't cut off by the scroll box. */}
        <div
          ref={box}
          data-testid="table-scroll"
          tabIndex={0}
          aria-label={`Assets in ${label}, scrolls sideways`}
          className={`overflow-x-auto rounded-lg border border-foreground/15 focus-visible:outline-2 focus-visible:outline-blue-600 ${roomForTooltip ? "pb-32" : ""}`}
        >
          {children}
        </div>
        {moreRight && (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-y-px right-px w-12 rounded-r-lg bg-gradient-to-l from-foreground/10 to-transparent"
          />
        )}
      </div>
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
