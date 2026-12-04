/**
 * Runs `parseFile` off the main thread, so the page stays responsive while a
 * large file is read (a 10 MB CSV takes over a second).
 */
import type { Progress } from "@/lib/contract";
import { parseFile } from "@/lib/pipeline";
import type { ParseOutcome, ParseRequest, ParseResponse } from "./parse-messages";

/** Progress is sent at most this often, and always when a step starts or ends. */
const PROGRESS_EVERY_MS = 100;

function send(message: ParseResponse) {
  postMessage(message);
}

addEventListener("message", (event: MessageEvent<ParseRequest>) => {
  const { id, fileName, bytes, choices } = event.data;
  let lastSent = 0;
  let lastStep = "";
  const onProgress = (progress: Progress) => {
    const now = performance.now();
    const edge = progress.step !== lastStep || progress.done === 0 || progress.done === progress.total;
    if (!edge && now - lastSent < PROGRESS_EVERY_MS) return;
    lastSent = now;
    lastStep = progress.step;
    send({ id, kind: "progress", progress });
  };

  let outcome: ParseOutcome;
  try {
    outcome = { crashed: false, result: parseFile(fileName, bytes, choices, onProgress) };
  } catch (e) {
    outcome = { crashed: true, message: e instanceof Error ? e.message : String(e) };
  }
  send({ id, kind: "done", outcome });
});
