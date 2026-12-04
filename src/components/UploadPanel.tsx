"use client";

import { useId, useRef, useState } from "react";

const ACCEPT = ".xlsx,.xlsm,.xls,.csv";

type Props = {
  onFile: (file: File) => void;
  onSample: () => void;
};

/** The first screen: a drop zone, a file picker and a sample file. */
export function UploadPanel({ onFile, onSample }: Props) {
  const [dragging, setDragging] = useState(false);
  const hintId = useId();

  return (
    <section className="mx-auto flex w-full max-w-2xl flex-col items-center gap-6 py-16">
      <div className="text-center">
        <h1 className="text-3xl font-semibold tracking-tight">IT Asset Extractor</h1>
        <p className="mt-2 text-foreground/70">
          Upload a spreadsheet of IT assets. The app finds each asset&apos;s details, shows how sure it is of each one,
          and lets you fix what it got wrong.
        </p>
      </div>

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          const file = e.dataTransfer.files[0];
          if (file) onFile(file);
        }}
        className={`w-full rounded-xl border-2 border-dashed p-10 text-center transition-colors ${
          dragging ? "border-blue-600 bg-blue-50 dark:bg-blue-950/40" : "border-foreground/25"
        }`}
      >
        <FilePicker onFile={onFile} label="Choose a file" primary describedBy={hintId} />
        <p className="mt-3 text-foreground/70">or drop it here</p>
        <p id={hintId} className="mt-4 text-sm text-foreground/60">
          Excel (.xlsx, .xls) or CSV, up to 10 MB. Your file stays in your browser: nothing is uploaded.
        </p>
      </div>

      <button
        type="button"
        onClick={onSample}
        className="text-sm font-medium text-blue-700 underline underline-offset-4 hover:text-blue-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 dark:text-blue-400"
      >
        No file to hand? Try a sample file
      </button>
    </section>
  );
}

/** A button that opens the file picker. Used here and in the results header. */
export function FilePicker({
  onFile,
  label,
  primary = false,
  describedBy,
}: {
  onFile: (file: File) => void;
  label: string;
  primary?: boolean;
  describedBy?: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <>
      <button
        type="button"
        aria-describedby={describedBy}
        onClick={() => inputRef.current?.click()}
        className={
          primary
            ? "rounded-lg bg-blue-700 px-5 py-2.5 font-medium text-white hover:bg-blue-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
            : "rounded-lg border border-foreground/25 px-3 py-1.5 text-sm font-medium hover:bg-foreground/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
        }
      >
        {label}
      </button>
      <input
        ref={inputRef}
        type="file"
        accept={ACCEPT}
        className="hidden"
        tabIndex={-1}
        onChange={(e) => {
          const file = e.target.files?.[0];
          // Clear it so choosing the same file again still fires a change.
          e.target.value = "";
          if (file) onFile(file);
        }}
      />
    </>
  );
}
