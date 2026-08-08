import type { EncodedFile } from "./files";
import type { SerialisedError } from "./api/errors";
import type {
  Application,
  CheckDuplicateResponse,
  CompleteApplicationBody,
  CompleteApplicationResponse,
  CreateApplicationBody,
  CreateApplicationResponse,
  ListCVsResponse,
  MatchResponse,
  UploadCVResponse,
} from "./api/types";
import type { QueueSummary } from "./queue/queue";
import type { TrackingRecord } from "./tracking/session";

/**
 * The content script ↔ background protocol. Every network call lives on the
 * background side, so the page never holds the API key and requests are not
 * made from LinkedIn's origin.
 *
 * The tracking messages are here for a second reason: only the background
 * worker knows which tab a message came from, and the handoff record has to be
 * keyed by tab or two applications open at once would overwrite each other.
 */

export type Message =
    | { type: "MATCH_CV"; query: { sha256_hash?: string; filename: string; file_size_bytes?: number } }
    | { type: "LIST_CVS" }
    | { type: "UPLOAD_CV"; file: EncodedFile; cvId?: string }
    | { type: "SAVE_APPLICATION"; application: CreateApplicationBody; coverLetterFile?: EncodedFile }
    | { type: "CHECK_DUPLICATE"; query: { company: string; title?: string; jobUrl?: string } }
    /**
     * The "save it anyway" path. The backend forbids two rows for one job url, so
     * applying again to a posting already on record updates that record with what
     * was just captured rather than creating a second one.
     */
    | {
  type: "UPDATE_APPLICATION";
  applicationId: string;
  application: {
    company_name: string;
    job_title: string;
    job_description: string;
    job_url: string;
    cv_version_id?: string | null;
  };
  coverLetterText?: string | null;
  coverLetterFile?: EncodedFile;
}
    /** Flow 2, steps 5–11: partial save, then remember it for the external site. */
    | { type: "START_EXTERNAL_TRACKING"; application: CreateApplicationBody }
    /** Flow 2, step 15: does this tab have an application to carry on with? */
    | { type: "GET_TRACKING" }
    | { type: "CLEAR_TRACKING"; applicationId: string }
    /** Flow 2, step 29. */
    | {
  type: "COMPLETE_APPLICATION";
  applicationId: string;
  completion: CompleteApplicationBody;
  coverLetterFile?: EncodedFile;
}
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

/**
 * What starting an external apply did.
 *
 * `tracked: false` means the partial save never reached the backend, so there is
 * no application id to attach anything to. The save itself is not lost — it is
 * queued like any other — but the dot cannot follow the user to the company's
 * site, because there is nothing there to complete yet.
 */
export interface TrackingStartResult {
  tracked: boolean;
  applicationId?: string;
  queued: boolean;
  /**
   * True when this job was already on record and tracking resumed the existing
   * application rather than creating one. The sidebar says so up front, at the
   * moment of the apply click, rather than letting the user find out later.
   */
  alreadyExisted?: boolean;
}

/** What updating an already-saved application produced. */
export interface UpdateResult {
  application: Application;
  coverLetterError?: SerialisedError;
}

/** What "Mark as Complete" did. Mirrors SaveResult. */
export interface CompleteResult {
  queued: boolean;
  completed?: CompleteApplicationResponse;
  coverLetterError?: SerialisedError;
}

export interface ResponseMap {
  MATCH_CV: MatchResponse;
  LIST_CVS: ListCVsResponse;
  UPLOAD_CV: UploadCVResponse;
  SAVE_APPLICATION: SaveResult;
  CHECK_DUPLICATE: CheckDuplicateResponse;
  UPDATE_APPLICATION: UpdateResult;
  START_EXTERNAL_TRACKING: TrackingStartResult;
  GET_TRACKING: { tracking: TrackingRecord | null };
  CLEAR_TRACKING: { cleared: boolean };
  COMPLETE_APPLICATION: CompleteResult;
  QUEUE_SUMMARY: QueueSummary;
  RETRY_QUEUE: QueueSummary;
  CLEAR_FAILED: QueueSummary;
  IS_CONFIGURED: { configured: boolean; guest: boolean };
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