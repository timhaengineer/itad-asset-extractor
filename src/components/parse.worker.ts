/**
 * Runs the parser off the main thread, so the page stays responsive while a
 * large file is read (a 10 MB CSV takes over a second). It keeps the open
 * file's session, so a change of mapping doesn't read the file again.
 */
import type { Progress } from "@/lib/contract";
import { createParseSession } from "@/lib/pipeline";
import type { ParseOutcome, ParseRequest, ParseResponse } from "./parse-messages";

/** Progress is sent at most this often, and always when a step starts or ends. */
const PROGRESS_EVERY_MS = 100;

let session: ReturnType<typeof createParseSession> | null = null;

function send(message: ParseResponse) {
  postMessage(message);
}

addEventListener("message", (event: MessageEvent<ParseRequest>) => {
  const request = event.data;
  const { id } = request;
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
    if (request.kind === "open") session = createParseSession(request.fileName, new Uint8Array(request.bytes));
    if (!session) throw new Error("No file is open.");
    outcome = { crashed: false, result: session(request.choices, onProgress) };
  } catch (e) {
    outcome = { crashed: true, message: e instanceof Error ? e.message : String(e) };
  }
  send({ id, kind: "done", outcome });
});
