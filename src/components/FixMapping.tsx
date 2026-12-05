"use client";

import { useId } from "react";
import {
  hasSheetChoices,
  resetSheet,
  setColumnChoice,
  setDateOrder,
  setHeaderRow,
  setSheetIgnored,
  sheetChoices,
} from "@/lib/choices";
import type { ColumnChoice, ColumnMapping, PreviewRow, UserChoices } from "@/lib/contract";
import { howMatched } from "@/lib/format";
import type { Field } from "@/lib/model";
import { ColumnBadge, FIELD_NAMES } from "./ColumnBadge";

type ChoiceProps = { sheet: string; choices: UserChoices; onChange: (choices: UserChoices) => void };

type DateOrderChoice = "dmy" | "mdy";

const FIELDS = Object.keys(FIELD_NAMES).filter((k): k is Field => k in FIELD_NAMES);

const button =
  "rounded-lg border border-foreground/25 px-3 py-1.5 text-sm font-medium hover:bg-foreground/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600";
const select =
  "rounded-md border border-foreground/25 bg-background px-2 py-1 text-sm focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600";

/** Pick the header row from the first rows of the sheet, or let the app find it. */
export function HeaderRowPicker({
  preview,
  foundRow,
  sheet,
  choices,
  onChange,
}: ChoiceProps & { preview: PreviewRow[]; foundRow: number | null }) {
  const id = useId();
  const chosen = sheetChoices(choices, sheet).headerRow;
  return (
    <label htmlFor={id} className="flex max-w-full min-w-0 flex-wrap items-center gap-2 text-sm">
      <span className="font-medium">Header row</span>
      <select
        id={id}
        // The options are long row previews: without a cap the select is as wide as the longest.
        className={`${select} w-full max-w-md min-w-0 sm:w-auto`}
        value={chosen ?? ""}
        onChange={(e) => onChange(setHeaderRow(choices, sheet, e.target.value ? Number(e.target.value) : undefined))}
      >
        <option value="">{foundRow ? `Found by the app: row ${foundRow}` : "Let the app find it"}</option>
        {preview.map((p) => (
          <option key={p.row} value={p.row}>
            Row {p.row}: {p.text}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Ignore the sheet, and undo all of this sheet's choices. */
export function SheetActions({ sheet, choices, onChange }: ChoiceProps) {
  return (
    <div className="flex flex-wrap gap-2">
      <button type="button" className={button} onClick={() => onChange(setSheetIgnored(choices, sheet, true))}>
        Ignore this sheet
      </button>
      {hasSheetChoices(choices, sheet) && (
        <button type="button" className={button} onClick={() => onChange(resetSheet(choices, sheet))}>
          Undo my changes to this sheet
        </button>
      )}
    </div>
  );
}

/**
 * One line per column: its header, a few of its values, and a dropdown to
 * set its field (SPEC §12). Changing one parses the file again.
 */
export function ColumnsPanel({ columns, sheet, choices, onChange }: ChoiceProps & { columns: ColumnMapping[] }) {
  const set = sheetChoices(choices, sheet).columns ?? {};
  const dateOrders = sheetChoices(choices, sheet).dateOrder ?? {};
  const toCheck = columns.filter((c) => c.field !== null && c.confidence < 0.7).length;
  const unused = columns.filter((c) => c.field === null).length;

  return (
    <details className="rounded-lg border border-foreground/15 px-4 py-3">
      <summary className="cursor-pointer font-medium">
        Columns: {columns.length - unused} used{unused > 0 && `, ${unused} not used`}
        {toCheck > 0 && (
          <span className="text-amber-800 dark:text-amber-300">
            {" "}
            · <span aria-hidden>⚠</span> {toCheck} to check
          </span>
        )}
        <span className="ml-2 text-sm font-normal text-foreground/60">Change a column&apos;s field here</span>
      </summary>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-left text-foreground/60">
            <tr>
              <th scope="col" className="py-1 pr-3 font-medium">
                Column
              </th>
              <th scope="col" className="py-1 pr-3 font-medium">
                Sample values
              </th>
              <th scope="col" className="py-1 pr-3 font-medium">
                Field
              </th>
              <th scope="col" className="py-1 font-medium">
                How it was matched
              </th>
            </tr>
          </thead>
          <tbody>
            {columns.map((c) => (
              <ColumnRow
                key={c.letter}
                column={c}
                choice={set[c.letter]}
                onChoose={(choice) => onChange(setColumnChoice(choices, sheet, c.letter, choice))}
                dateOrder={dateOrders[c.letter]}
                onDateOrder={(order) => onChange(setDateOrder(choices, sheet, c.letter, order))}
              />
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

function ColumnRow({
  column,
  choice,
  onChoose,
  dateOrder,
  onDateOrder,
}: {
  column: ColumnMapping;
  choice: ColumnChoice | undefined;
  onChoose: (choice: ColumnChoice | undefined) => void;
  dateOrder: DateOrderChoice | undefined;
  onDateOrder: (order: DateOrderChoice | undefined) => void;
}) {
  const id = useId();
  const dateId = useId();
  const value: ColumnChoice = column.ignored ? "ignore" : (column.field ?? "none");
  return (
    <tr className="border-t border-foreground/10 align-top">
      <td className="py-1.5 pr-3 whitespace-nowrap">
        <span className="mr-1.5 text-xs text-foreground/50">{column.letter}</span>
        <label htmlFor={id}>{column.header || <span className="italic text-foreground/50">no header</span>}</label>
      </td>
      <td className="max-w-xs truncate py-1.5 pr-3 text-foreground/70" title={column.samples.join(" · ")}>
        {column.samples.join(" · ") || <span className="italic">empty</span>}
      </td>
      <td className="py-1.5 pr-3 whitespace-nowrap">
        <select
          id={id}
          className={select}
          value={value}
          onChange={(e) => {
            const next = e.target.value;
            if (next === "none" || next === "ignore") onChoose(next);
            else {
              const field = FIELDS.find((f) => f === next);
              if (field) onChoose(field);
            }
          }}
        >
          {FIELDS.map((f) => (
            <option key={f} value={f}>
              {FIELD_NAMES[f]}
            </option>
          ))}
          <option value="none">Not used: keep as an extra column</option>
          <option value="ignore">Ignore: leave it out</option>
        </select>
        {choice !== undefined && (
          <button
            type="button"
            onClick={() => onChoose(undefined)}
            className="ml-2 text-xs text-blue-700 underline underline-offset-2 dark:text-blue-400"
          >
            Undo
          </button>
        )}
      </td>
      <td className="py-1.5">
        <ColumnBadge mapping={column} label={howMatched(column)} />
        {column.field === "purchaseDate" && !column.ignored && (
          <span className="mt-1.5 flex items-center gap-2 whitespace-nowrap">
            <label htmlFor={dateId} className="text-xs text-foreground/70">
              Date order
            </label>
            <select
              id={dateId}
              className={select}
              value={dateOrder ?? ""}
              onChange={(e) => {
                const next = e.target.value;
                onDateOrder(next === "dmy" || next === "mdy" ? next : undefined);
              }}
            >
              <option value="">Auto (from the dates)</option>
              <option value="dmy">Day first: 12/03 is 12 Mar</option>
              <option value="mdy">Month first: 12/03 is 3 Dec</option>
            </select>
          </span>
        )}
      </td>
    </tr>
  );
}

/** A sheet with no table: why, and a way to pick its header row anyway. */
export function NoTableSheet({
  message,
  preview,
  sheet,
  choices,
  onChange,
}: ChoiceProps & { message: string; preview: PreviewRow[] }) {
  return (
    <div className="flex flex-col gap-4 rounded-lg border border-amber-300 bg-amber-50/60 p-4 dark:border-amber-800 dark:bg-amber-950/30">
      <p>
        <span aria-hidden>⚠️ </span>
        {message}
      </p>
      <p className="text-sm text-foreground/70">If this sheet does hold a list, pick the row with its column names:</p>
      <HeaderRowPicker preview={preview} foundRow={null} sheet={sheet} choices={choices} onChange={onChange} />
    </div>
  );
}

/** A sheet the user ignored, with a way back. */
export function IgnoredSheet({ sheet, choices, onChange }: ChoiceProps) {
  return (
    <div className="flex items-center justify-between gap-4 rounded-lg border border-foreground/15 p-4">
      <p>You chose to ignore this sheet. Its rows are left out of the results and the export.</p>
      <button type="button" className={button} onClick={() => onChange(setSheetIgnored(choices, sheet, false))}>
        Include it again
      </button>
    </div>
  );
}
