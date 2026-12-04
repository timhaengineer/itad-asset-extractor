import type { ReadErrorCode } from "@/lib/read/types";

/** A read error, or `UNEXPECTED` when the reader itself failed (a bug). */
export type ShownError = { code: ReadErrorCode | "UNEXPECTED"; message: string };

const TITLES: Record<ShownError["code"], string> = {
  EMPTY_FILE: "This file is empty",
  TOO_LARGE: "This file is too large",
  UNSUPPORTED_TYPE: "This type of file can't be read",
  ENCRYPTED: "This file is password-protected",
  UNREADABLE: "This file can't be read",
  NO_DATA: "This file has no data",
  UNEXPECTED: "Something went wrong",
};

type Props = { fileName: string; error: ShownError; onRetry: () => void };

/** The whole file can't be read: say what went wrong and what to do next. */
export function ErrorPanel({ fileName, error, onRetry }: Props) {
  return (
    <section className="mx-auto max-w-xl py-16" role="alert">
      <div className="rounded-xl border border-red-300 bg-red-50 p-6 dark:border-red-900 dark:bg-red-950/40">
        <h2 className="flex items-center gap-2 text-lg font-semibold text-red-900 dark:text-red-200">
          <span aria-hidden>⛔</span>
          {TITLES[error.code]}
        </h2>
        {fileName && <p className="mt-1 text-sm text-red-900/80 dark:text-red-200/80">{fileName}</p>}
        <p className="mt-3 text-red-950 dark:text-red-100">{error.message}</p>
      </div>
      <button
        type="button"
        onClick={onRetry}
        autoFocus
        className="mt-6 rounded-lg bg-blue-700 px-5 py-2.5 font-medium text-white hover:bg-blue-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
      >
        Try another file
      </button>
    </section>
  );
}
