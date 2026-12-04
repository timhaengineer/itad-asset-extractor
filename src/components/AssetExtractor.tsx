"use client";

import { useCallback, useMemo, useReducer, useRef } from "react";
import type { ParseResult, Progress, UserChoices } from "@/lib/contract";
import { MAX_FILE_BYTES, readError } from "@/lib/read/errors";
import type { ReadError } from "@/lib/read/types";
import { ErrorPanel, type ShownError } from "./ErrorPanel";
import type { ParseOutcome } from "./parse-messages";
import { ReadingPanel } from "./ReadingPanel";
import { Results } from "./Results";
import { UploadPanel } from "./UploadPanel";
import { useParser } from "./use-parser";

type ReadOk = Extract<ParseResult, { ok: true }>;

/** The page's states (SPEC §12). */
type State =
  | { kind: "idle" }
  | { kind: "reading"; fileName: string; progress: Progress | null }
  | { kind: "failed"; fileName: string; error: ShownError }
  /** `updating`: the user changed a choice, and the file is being parsed again. */
  | { kind: "done"; result: ReadOk; choices: UserChoices; updating: boolean };

type Action =
  | { type: "start"; fileName: string }
  | { type: "progress"; progress: Progress }
  | { type: "fail"; error: ShownError }
  | { type: "done"; result: ReadOk }
  | { type: "rerun"; choices: UserChoices }
  | { type: "reset" };

function reducer(state: State, action: Action): State {
  switch (action.type) {
    case "start":
      return { kind: "reading", fileName: action.fileName, progress: null };
    case "reset":
      return { kind: "idle" };
  }
  if (state.kind === "done") {
    switch (action.type) {
      case "rerun":
        return { ...state, choices: action.choices, updating: true };
      case "done":
        return state.updating ? { ...state, result: action.result, updating: false } : state;
      case "fail":
        return state.updating ? { kind: "failed", fileName: state.result.file.name, error: action.error } : state;
      default:
        return state;
    }
  }
  // Otherwise progress and outcomes only count while a file is being read.
  if (state.kind !== "reading") return state;
  switch (action.type) {
    case "progress":
      return { ...state, progress: action.progress };
    case "fail":
      return { kind: "failed", fileName: state.fileName, error: action.error };
    case "done":
      return { kind: "done", result: action.result, choices: {}, updating: false };
    case "rerun":
      return state;
  }
}

const UNEXPECTED: ShownError = {
  code: "UNEXPECTED",
  message: "Something went wrong while reading this file. Please try again; if it happens again, try saving the file as .xlsx or .csv first.",
};

export function AssetExtractor() {
  const [state, dispatch] = useReducer(reducer, { kind: "idle" });
  // Bumped on every new file and on cancel, so a file still loading from disk
  // when the user moves on is never parsed.
  const session = useRef(0);

  const parser = useParser(
    useMemo(
      () => ({
        onProgress: (progress: Progress) => dispatch({ type: "progress", progress }),
        onOutcome: (outcome: ParseOutcome) => {
          if (outcome.crashed) dispatch({ type: "fail", error: UNEXPECTED });
          else if (!outcome.result.ok) dispatch({ type: "fail", error: outcome.result.error });
          else dispatch({ type: "done", result: outcome.result });
        },
      }),
      [],
    ),
  );

  /** Reads bytes from `load`, then parses them, unless the user moved on meanwhile. */
  const open = useCallback(
    async (fileName: string, load: () => Promise<ArrayBuffer>) => {
      const mine = ++session.current;
      dispatch({ type: "start", fileName });
      try {
        const bytes = await load();
        if (mine === session.current) parser.open(fileName, bytes);
      } catch {
        if (mine === session.current) dispatch({ type: "fail", error: UNEXPECTED });
      }
    },
    [parser],
  );

  const openFile = useCallback(
    (file: File) => {
      // Refuse a file over the limit before reading it into memory.
      if (file.size > MAX_FILE_BYTES) {
        session.current++;
        dispatch({ type: "start", fileName: file.name });
        const error: ReadError = readError("TOO_LARGE");
        dispatch({ type: "fail", error });
        return;
      }
      void open(file.name, () => file.arrayBuffer());
    },
    [open],
  );

  const openSample = useCallback(() => {
    void open("demo.xlsx", async () => {
      const response = await fetch("/demo.xlsx");
      if (!response.ok) throw new Error(String(response.status));
      return response.arrayBuffer();
    });
  }, [open]);

  const reset = useCallback(() => {
    session.current++;
    dispatch({ type: "reset" });
  }, []);

  /** The user changed a choice: parse again with it, keeping the results on screen meanwhile. */
  const changeChoices = useCallback(
    (choices: UserChoices) => {
      dispatch({ type: "rerun", choices });
      parser.rerun(choices);
    },
    [parser],
  );

  const cancel = useCallback(() => {
    parser.cancel();
    reset();
  }, [parser, reset]);

  switch (state.kind) {
    case "idle":
      return <UploadPanel onFile={openFile} onSample={openSample} />;
    case "reading":
      return <ReadingPanel fileName={state.fileName} progress={state.progress} onCancel={cancel} />;
    case "failed":
      return <ErrorPanel fileName={state.fileName} error={state.error} onRetry={reset} />;
    case "done":
      return (
        <Results
          result={state.result}
          choices={state.choices}
          updating={state.updating}
          onChoicesChange={changeChoices}
          onFile={openFile}
          onReset={reset}
        />
      );
  }
}
