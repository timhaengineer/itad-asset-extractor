"use client";

import { useCallback, useEffect, useMemo, useRef } from "react";
import type { Progress, UserChoices } from "@/lib/contract";
import type { ParseOutcome, ParseRequest, ParseResponse } from "./parse-messages";

type Handlers = {
  onOutcome: (outcome: ParseOutcome) => void;
  onProgress: (progress: Progress) => void;
};

/**
 * Parses files in a Web Worker, reporting progress. If the browser can't
 * start the worker, it falls back to the main thread (no progress, and the
 * page may pause, but it still works). Only the latest request is answered;
 * `cancel` stops the worker at once and starts a fresh one.
 */
export function useParser(handlers: Handlers) {
  const workerRef = useRef<Worker | null>(null);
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

  const parse = useCallback((fileName: string, bytes: Uint8Array, choices: UserChoices = {}) => {
    const id = ++latestId.current;
    const worker = workerRef.current;
    if (worker) {
      const request: ParseRequest = { id, fileName, bytes, choices };
      worker.postMessage(request);
      return;
    }
    // No worker: parse on the main thread, after the loading state has painted.
    // The parser is loaded only now, so it stays out of the page's own bundle.
    setTimeout(async () => {
      let outcome: ParseOutcome;
      try {
        const { parseFile } = await import("@/lib/pipeline");
        outcome = { crashed: false, result: parseFile(fileName, bytes, choices) };
      } catch (e) {
        outcome = { crashed: true, message: e instanceof Error ? e.message : String(e) };
      }
      if (id === latestId.current) handlersRef.current.onOutcome(outcome);
    }, 50);
  }, []);

  /** Stops the current parse; its answer, if any, is dropped. */
  const cancel = useCallback(() => {
    latestId.current++;
    if (workerRef.current) startWorker();
  }, [startWorker]);

  return useMemo(() => ({ parse, cancel }), [parse, cancel]);
}
