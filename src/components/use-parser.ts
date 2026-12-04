"use client";

import { useCallback, useEffect, useMemo, useRef } from "react";
import type { ParseResult, Progress, UserChoices } from "@/lib/contract";
import type { ParseOutcome, ParseRequest, ParseResponse } from "./parse-messages";

type Handlers = {
  onOutcome: (outcome: ParseOutcome) => void;
  onProgress: (progress: Progress) => void;
};

type Session = (choices: UserChoices) => ParseResult;

/**
 * Parses files in a Web Worker, reporting progress. `open` starts a new
 * file; `rerun` parses it again with new choices, and is quick because the
 * worker keeps what it read. If the browser can't start the worker, the
 * parser runs on the main thread instead (no progress, and the page may
 * pause, but it still works). Only the latest request is answered; `cancel`
 * stops the worker at once and starts a fresh one.
 */
export function useParser(handlers: Handlers) {
  const workerRef = useRef<Worker | null>(null);
  const fallback = useRef<Session | null>(null);
  const latestId = useRef(0);
  const handlersRef = useRef(handlers);

  useEffect(() => {
    handlersRef.current = handlers;
  }, [handlers]);

  const startWorker = useCallback(() => {
    workerRef.current?.terminate();
    let worker: Worker | null = null;
    try {
      worker = new Worker(new URL("./parse.worker.ts", import.meta.url), { type: "module" });
      worker.addEventListener("message", (event: MessageEvent<ParseResponse>) => {
        const message = event.data;
        if (message.id !== latestId.current) return;
        if (message.kind === "progress") handlersRef.current.onProgress(message.progress);
        else handlersRef.current.onOutcome(message.outcome);
      });
      worker.addEventListener("error", () => {
        handlersRef.current.onOutcome({ crashed: true, message: "The file reader stopped unexpectedly." });
      });
    } catch {
      worker = null;
    }
    workerRef.current = worker;
  }, []);

  useEffect(() => {
    startWorker();
    return () => workerRef.current?.terminate();
  }, [startWorker]);

  /** No worker: run on the main thread, after the current state has painted. */
  const runHere = useCallback((id: number, run: () => Promise<ParseResult>) => {
    setTimeout(async () => {
      let outcome: ParseOutcome;
      try {
        outcome = { crashed: false, result: await run() };
      } catch (e) {
        outcome = { crashed: true, message: e instanceof Error ? e.message : String(e) };
      }
      if (id === latestId.current) handlersRef.current.onOutcome(outcome);
    }, 50);
  }, []);

  const open = useCallback(
    (fileName: string, bytes: ArrayBuffer, choices: UserChoices = {}) => {
      const id = ++latestId.current;
      const worker = workerRef.current;
      if (worker) {
        const request: ParseRequest = { id, kind: "open", fileName, bytes, choices };
        worker.postMessage(request, [bytes]);
        return;
      }
      runHere(id, async () => {
        // Loaded only now, so the parser stays out of the page's own bundle.
        const { createParseSession } = await import("@/lib/pipeline");
        const session = createParseSession(fileName, new Uint8Array(bytes));
        fallback.current = (c) => session(c);
        return session(choices);
      });
    },
    [runHere],
  );

  const rerun = useCallback(
    (choices: UserChoices) => {
      const id = ++latestId.current;
      const worker = workerRef.current;
      if (worker) {
        const request: ParseRequest = { id, kind: "rerun", choices };
        worker.postMessage(request);
        return;
      }
      runHere(id, async () => {
        if (!fallback.current) throw new Error("No file is open.");
        return fallback.current(choices);
      });
    },
    [runHere],
  );

  /** Stops the current parse; its answer, if any, is dropped. */
  const cancel = useCallback(() => {
    latestId.current++;
    if (workerRef.current) startWorker();
  }, [startWorker]);

  return useMemo(() => ({ open, rerun, cancel }), [open, rerun, cancel]);
}
