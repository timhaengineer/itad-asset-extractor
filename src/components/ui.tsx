import type { Warning } from "@/lib/model";

/** A folding list of warnings; nothing when there are none. */
export function WarningsList({ warnings, title, open = false }: { warnings: Warning[]; title: string; open?: boolean }) {
  if (warnings.length === 0) return null;
  return (
    <details
      open={open}
      className="rounded-lg border border-amber-300 bg-amber-50/60 px-4 py-3 dark:border-amber-800 dark:bg-amber-950/30"
    >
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

export function plural(n: number, word: string): string {
  return `${n.toLocaleString()} ${word}${n === 1 ? "" : "s"}`;
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
