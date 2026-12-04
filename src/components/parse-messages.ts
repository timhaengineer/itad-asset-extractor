import type { ParseResult, Progress, UserChoices } from "@/lib/contract";

/**
 * Sent to the parse worker. `open` hands over a new file (its bytes are
 * moved, not copied); `rerun` parses the open file again with new choices,
 * reusing what the worker already read. `id` lets the page drop answers to
 * older requests.
 */
export type ParseRequest =
  | { id: number; kind: "open"; fileName: string; bytes: ArrayBuffer; choices: UserChoices }
  | { id: number; kind: "rerun"; choices: UserChoices };

/**
 * What came of a parse. `parseFile` returns errors as values, so `crashed`
 * only happens on a bug; the page then shows a generic error.
 */
export type ParseOutcome =
  | { crashed: false; result: ParseResult }
  | { crashed: true; message: string };

/** The worker's messages for the request with the same `id`: progress, then one outcome. */
export type ParseResponse =
  | { id: number; kind: "progress"; progress: Progress }
  | { id: number; kind: "done"; outcome: ParseOutcome };
