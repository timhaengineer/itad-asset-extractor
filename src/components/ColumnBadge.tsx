import { useId } from "react";
import type { ColumnMapping } from "@/lib/contract";
import type { Field } from "@/lib/model";

/** Below this, a value or mapping is flagged for review (SPEC §2). */
const REVIEW = 0.7;

export const FIELD_NAMES: Record<Field, string> = {
  assetTag: "Asset tag",
  type: "Type",
  brand: "Brand",
  model: "Model",
  serial: "Serial",
  cpu: "CPU",
  ramGb: "RAM",
  storage: "Storage",
  screenInch: "Screen",
  purchaseDate: "Purchase date",
  assignedTo: "Assigned to",
  location: "Location",
  notes: "Notes",
  description: "Description",
};

const SOURCES: Record<ColumnMapping["source"], string> = {
  header: "Matched by its header name.",
  fuzzy: "Matched by a header name that is close to a known one.",
  content: "Matched by what is in the column (no header name matched).",
  user: "Set by you.",
  none: "No field matched, so the column is kept as it is.",
};

/** How sure, in words: the numbers are rules of thumb, not probabilities. */
function sureness(confidence: number): string {
  if (confidence >= 0.9) return "sure";
  if (confidence >= REVIEW) return "fairly sure";
  return "not sure: check this";
}

/**
 * Under a column's header: the field it was mapped to, with an icon as well
 * as a colour (✓ fine, ⚠ check this, — not used), and a tooltip saying why.
 * The tooltip opens on hover and on keyboard focus.
 */
export function ColumnBadge({ mapping, label }: { mapping: ColumnMapping; label?: string }) {
  const tipId = useId();
  const { field, confidence, source, note } = mapping;
  const unsure = field !== null && confidence < REVIEW;

  const ignored = mapping.ignored === true;
  const look =
    field === null
      ? "border-foreground/15 text-foreground/55"
      : unsure
        ? "border-amber-400 bg-amber-50 text-amber-950 dark:bg-amber-950/50 dark:text-amber-100"
        : "border-green-600/40 bg-green-50 text-green-900 dark:bg-green-950/40 dark:text-green-100";
  const icon = field === null ? "—" : unsure ? "⚠" : "✓";
  const text = label ?? (ignored ? "ignored" : field === null ? "not used" : FIELD_NAMES[field]);

  return (
    <span className="group relative inline-block">
      <span
        tabIndex={0}
        aria-describedby={tipId}
        className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-xs font-medium focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600 ${look}`}
      >
        <span aria-hidden>{icon}</span>
        {text}
        {unsure && <span className="sr-only"> (check this)</span>}
      </span>
      <span
        id={tipId}
        role="tooltip"
        className="invisible absolute top-full left-0 z-20 mt-1 w-64 rounded-md border border-foreground/15 bg-background p-2.5 text-xs font-normal whitespace-normal text-foreground shadow-lg group-focus-within:visible group-hover:visible"
      >
        <span className="block">
          {ignored ? "You chose to leave this column out." : source === "user" && field === null ? "You chose to keep this column as an extra, unmapped." : SOURCES[source]}
        </span>
        {note && <span className="mt-1 block">{note}</span>}
        {field !== null && (
          <span className="mt-1 block text-foreground/70">
            Confidence {confidence.toFixed(2)}: {sureness(confidence)}.
          </span>
        )}
      </span>
    </span>
  );
}

/** A one-line key to the badges, shown above the table. */
export function ColumnBadgeKey() {
  return (
    <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-foreground/60">
      <span>
        <span aria-hidden>✓ </span>matched
      </span>
      <span>
        <span aria-hidden>⚠ </span>matched, but check it
      </span>
      <span>
        <span aria-hidden>— </span>not used (kept as an extra column)
      </span>
      <span>Hover or tab to a badge to see why.</span>
    </p>
  );
}
