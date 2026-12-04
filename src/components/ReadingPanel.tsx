import type { Progress, ProgressStep } from "@/lib/contract";

/**
 * Each step's label, in the order `parseFile` runs them. A `Record`, so a
 * step added to the parser fails the type check until it is named here.
 */
const STEP_LABELS: Record<ProgressStep, string> = {
  read: "Opening the file",
  find: "Finding tables",
  build: "Reading assets",
};
const STEPS = Object.keys(STEP_LABELS).filter((k): k is ProgressStep => k in STEP_LABELS);

type Props = { fileName: string; progress: Progress | null; onCancel: () => void };

/**
 * Shown while the file is parsed in the worker: which step it is on, and a
 * bar. A step that can't be measured (opening the file) shows a moving bar
 * instead of a made-up percentage.
 */
export function ReadingPanel({ fileName, progress, onCancel }: Props) {
  const current = progress ? STEPS.indexOf(progress.step) : 0;
  const measured = progress !== null && progress.total > 0;
  const percent = measured ? Math.round((progress.done / progress.total) * 100) : 0;

  return (
    <section className="mx-auto flex w-full max-w-md flex-col gap-5 py-20">
      <h2 className="text-lg">
        Reading <span className="font-medium break-all">{fileName}</span>…
      </h2>

      <ol className="flex flex-col gap-2" aria-label="Steps">
        {STEPS.map((step, i) => {
          const state = i < current ? "done" : i === current ? "active" : "todo";
          return (
            <li key={step} className={`flex items-center gap-3 ${state === "todo" ? "text-foreground/50" : ""}`}>
              <StepIcon state={state} />
              <span>
                {STEP_LABELS[step]}
                {state === "active" && measured && (
                  <span className="ml-2 text-sm text-foreground/60 tabular-nums">
                    {progress.done.toLocaleString()} of {progress.total.toLocaleString()}
                    {step === "find" ? " sheets" : " rows"}
                  </span>
                )}
              </span>
              <span className="sr-only">{state === "done" ? "(done)" : state === "active" ? "(in progress)" : ""}</span>
            </li>
          );
        })}
      </ol>

      <div
        role="progressbar"
        aria-label={progress ? STEP_LABELS[progress.step] : STEP_LABELS.read}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={measured ? percent : undefined}
        className="relative h-2 overflow-hidden rounded-full bg-foreground/10"
      >
        {measured ? (
          <div className="h-full rounded-full bg-blue-600 transition-[width] duration-150" style={{ width: `${percent}%` }} />
        ) : (
          <div className="absolute inset-y-0 w-1/3 animate-[slide_1.2s_ease-in-out_infinite] rounded-full bg-blue-600 motion-reduce:w-full motion-reduce:animate-none motion-reduce:opacity-40" />
        )}
      </div>

      <div className="flex items-center justify-between">
        <p className="text-sm text-foreground/60">Large files can take a few seconds.</p>
        <button
          type="button"
          onClick={onCancel}
          className="rounded-lg border border-foreground/25 px-3 py-1.5 text-sm font-medium hover:bg-foreground/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
        >
          Cancel
        </button>
      </div>

      {/* Announced to screen readers only when the step changes, not on every percent. */}
      <p className="sr-only" role="status" aria-live="polite">
        {progress ? STEP_LABELS[progress.step] : STEP_LABELS.read}
      </p>
    </section>
  );
}

function StepIcon({ state }: { state: "done" | "active" | "todo" }) {
  if (state === "done") return <span aria-hidden className="w-5 text-center text-green-700 dark:text-green-400">✓</span>;
  if (state === "active")
    return (
      <span
        aria-hidden
        className="inline-block size-4 animate-spin rounded-full border-2 border-foreground/15 border-t-blue-600 motion-reduce:animate-none"
      />
    );
  return <span aria-hidden className="w-5 text-center">○</span>;
}
