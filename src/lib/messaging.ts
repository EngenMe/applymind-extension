import type { EncodedFile } from "./files";
import type { SerialisedError } from "./api/errors";
import type {
  CreateApplicationBody,
  CreateApplicationResponse,
  ListCVsResponse,
  MatchResponse,
  UploadCVResponse,
} from "./api/types";
import type { QueueSummary } from "./queue/queue";

/**
 * The content script ↔ background protocol. Every network call lives on the
 * background side, so the page never holds the API key and requests are not
 * made from LinkedIn's origin.
 */

export type Message =
  | { type: "MATCH_CV"; query: { sha256_hash?: string; filename: string; file_size_bytes?: number } }
  | { type: "LIST_CVS" }
  | { type: "UPLOAD_CV"; file: EncodedFile; cvId?: string }
  | { type: "SAVE_APPLICATION"; application: CreateApplicationBody; coverLetterFile?: EncodedFile }
  | { type: "QUEUE_SUMMARY" }
  | { type: "RETRY_QUEUE" }
  | { type: "CLEAR_FAILED" }
  | { type: "IS_CONFIGURED" };

/** What a save actually did — it may have gone to the queue instead. */
export interface SaveResult {
  queued: boolean;
  created?: CreateApplicationResponse;
  /** Set when the cover letter file failed after the application itself saved. */
  coverLetterError?: SerialisedError;
}

export interface ResponseMap {
  MATCH_CV: MatchResponse;
  LIST_CVS: ListCVsResponse;
  UPLOAD_CV: UploadCVResponse;
  SAVE_APPLICATION: SaveResult;
  QUEUE_SUMMARY: QueueSummary;
  RETRY_QUEUE: QueueSummary;
  CLEAR_FAILED: QueueSummary;
  IS_CONFIGURED: { configured: boolean };
}

/** Background replies are always wrapped, so a rejection survives the boundary. */
export type Reply<T> = { ok: true; data: T } | { ok: false; error: SerialisedError };

export async function send<T extends Message["type"]>(
  message: Extract<Message, { type: T }>,
): Promise<ResponseMap[T]> {
  const reply = (await chrome.runtime.sendMessage(message)) as Reply<ResponseMap[T]> | undefined;
  if (!reply) {
    throw { kind: "unknown", message: "The ApplyMind background worker did not respond." } satisfies SerialisedError;
  }
  if (!reply.ok) {
    throw reply.error;
  }
  return reply.data;
}
