"use client";

import { useId } from "react";
import type { ColumnMapping } from "@/lib/contract";
import { fieldValue } from "@/lib/format";
import { type Asset, type Field, needsReview } from "@/lib/model";

const SOURCE_WORDS: Record<ColumnMapping["source"], string> = {
  header: "header match",
  fuzzy: "close header match",
  content: "matched by its values",
  user: "set by you",
  none: "not mapped",
};

/**
 * One value in the table (SPEC §12): amber with ⚠ when unsure, grey italic
 * with ⛔ when unreadable. Hover or focus shows where it came from.
 */
export function AssetCell({ asset, field, column }: { asset: Asset; field: Field; column: ColumnMapping | undefined }) {
  const tipId = useId();
  const v = fieldValue(asset, field);
  if (!v) return <td className="px-3 py-1.5" />;

  const warnings = asset.warnings.filter((w) => w.field === field);
  const from =
    v.status === "ok" && v.value.source === "text"
      ? "Read from a description"
      : column
        ? `Column ${column.letter}${column.header ? `, “${column.header}”` : ""}, ${SOURCE_WORDS[column.source]}`
        : "From the row";
  const unsure = v.status === "ok" && needsReview(v.value);
  const look =
    v.status === "unreadable"
      ? "italic text-foreground/55"
      : unsure
        ? "rounded bg-amber-100 px-1 text-amber-950 dark:bg-amber-950/60 dark:text-amber-100"
        : "";

  return (
    <td className="px-3 py-1.5">
      <span className="group relative inline-block max-w-xs">
        <span
          tabIndex={0}
          aria-describedby={tipId}
          className={`block truncate focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600 ${look}`}
        >
          {v.status === "unreadable" && <span aria-hidden>⛔ </span>}
          {unsure && <span aria-hidden>⚠ </span>}
          {v.text}
          {unsure && <span className="sr-only"> (check this)</span>}
          {v.status === "unreadable" && <span className="sr-only"> (couldn&apos;t be read)</span>}
        </span>
        <span
          id={tipId}
          role="tooltip"
          className="invisible absolute top-full left-0 z-20 mt-1 w-72 rounded-md border border-foreground/15 bg-background p-2.5 text-xs whitespace-normal text-foreground shadow-lg group-focus-within:visible group-hover:visible"
        >
          <span className="block">{from}</span>
          {v.status === "unreadable" ? (
            <span className="mt-1 block">Couldn&apos;t be read, so it is kept as written. See the warnings.</span>
          ) : (
            <>
              <span className="mt-1 block">
                Raw: <span className="font-mono">{v.value.raw}</span>
              </span>
              {v.value.note && <span className="mt-1 block">{v.value.note}</span>}
              <span className="mt-1 block text-foreground/70">
                {v.value.source === "user" ? "Set by your choice." : `Confidence ${v.value.confidence.toFixed(2)}`}
                {unsure && ": check this."}
              </span>
            </>
          )}
          {warnings.map((w, i) => (
            <span
              key={i}
              className="mt-1.5 block border-t border-foreground/10 pt-1.5 text-amber-900 dark:text-amber-200"
            >
              <span aria-hidden>⚠ </span>
              {w.message}
            </span>
          ))}
        </span>
      </span>
    </td>
  );
}
