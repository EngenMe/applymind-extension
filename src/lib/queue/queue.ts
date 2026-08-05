import { isRetryable, type SerialisedError } from "../api/errors";
import type { CompleteApplicationBody, CreateApplicationBody } from "../api/types";

/**
 * The offline queue. A save that cannot reach the backend is kept here rather
 * than lost, and retried when the browser comes back online.
 *
 * All of this is pure logic over a storage interface so it can be tested
 * without a browser; the chrome.storage.local binding is in ./storage.ts.
 */

/** A cover letter file carried alongside a queued save, base64 for storage. */
export interface QueuedFile {
  filename: string;
  contentType: string;
  base64: string;
}

interface BaseEntry {
  id: string;
  createdAt: number;
  attempts: number;
  /** failed = the backend rejected it and retrying will not change that. */
  state: "pending" | "failed";
  lastError?: SerialisedError;
  coverLetterFile?: QueuedFile;
}

/** A new application the sidebar could not send. */
export interface CreateEntry extends BaseEntry {
  kind: "create";
  application: CreateApplicationBody;
}

/**
 * A "Mark as Complete" that could not be sent — Phase 13.
 *
 * This is the one the queue exists for most: the external site is precisely
 * where the user finishes an application and closes the tab immediately, so a
 * completion lost to a dropped connection would leave the application stuck at
 * In Progress with no obvious way back. completion.completed_at is stamped when
 * the user pressed the button, not when the queue drains, so the follow-up is
 * scheduled from the moment it was actually sent.
 */
export interface CompleteEntry extends BaseEntry {
  kind: "complete";
  applicationId: string;
  completion: CompleteApplicationBody;
}

export type QueueEntry = CreateEntry | CompleteEntry;

export interface QueueStore {
  read(): Promise<QueueEntry[]>;
  write(entries: QueueEntry[]): Promise<void>;
}

export type SyncState = "synced" | "pending" | "failed";

export interface QueueSummary {
  state: SyncState;
  pending: number;
  failed: number;
}

/**
 * What the sidebar's indicator shows. Failed outranks pending: something needing
 * a decision matters more than something still in flight.
 */
export function summarise(entries: QueueEntry[]): QueueSummary {
  const pending = entries.filter((entry) => entry.state === "pending").length;
  const failed = entries.filter((entry) => entry.state === "failed").length;
  if (failed > 0) return { state: "failed", pending, failed };
  if (pending > 0) return { state: "pending", pending, failed };
  return { state: "synced", pending: 0, failed: 0 };
}

export async function enqueue(
    store: QueueStore,
    input: { application: CreateApplicationBody; coverLetterFile?: QueuedFile; id?: string; now?: number },
): Promise<QueueEntry> {
  return append(store, {
    kind: "create",
    id: input.id ?? crypto.randomUUID(),
    createdAt: input.now ?? Date.now(),
    application: input.application,
    coverLetterFile: input.coverLetterFile,
    attempts: 0,
    state: "pending",
  });
}

export async function enqueueComplete(
    store: QueueStore,
    input: {
      applicationId: string;
      completion: CompleteApplicationBody;
      coverLetterFile?: QueuedFile;
      id?: string;
      now?: number;
    },
): Promise<QueueEntry> {
  return append(store, {
    kind: "complete",
    id: input.id ?? crypto.randomUUID(),
    createdAt: input.now ?? Date.now(),
    applicationId: input.applicationId,
    completion: input.completion,
    coverLetterFile: input.coverLetterFile,
    attempts: 0,
    state: "pending",
  });
}

async function append(store: QueueStore, entry: QueueEntry): Promise<QueueEntry> {
  const entries = await store.read();
  await store.write([...entries, entry]);
  return entry;
}

export async function remove(store: QueueStore, id: string): Promise<void> {
  const entries = await store.read();
  await store.write(entries.filter((entry) => entry.id !== id));
}

/** Drops the failed entries the user has acknowledged. Pending ones stay. */
export async function clearFailed(store: QueueStore): Promise<void> {
  const entries = await store.read();
  await store.write(entries.filter((entry) => entry.state !== "failed"));
}

export async function summary(store: QueueStore): Promise<QueueSummary> {
  return summarise(await store.read());
}

/** Sends one queued save. Resolves on success, rejects with the failure. */
export type QueueSender = (entry: QueueEntry) => Promise<void>;

export interface FlushResult {
  sent: number;
  stillPending: number;
  failed: number;
}

/**
 * Attempts every pending entry, oldest first, so applications land in the order
 * they were made — and so a completion never overtakes the create it depends on.
 *
 * A retryable failure (offline again, 5xx) leaves the entry pending and stops
 * the run — if one request could not reach the backend the next will not
 * either, and hammering it wastes a wake-up. A non-retryable failure (a 4xx:
 * bad payload, duplicate job url) marks the entry failed, and the run
 * continues, because that verdict is specific to that one application.
 */
export async function flush(store: QueueStore, send: QueueSender): Promise<FlushResult> {
  const entries = await store.read();
  const ordered = [...entries].sort((a, b) => a.createdAt - b.createdAt);
  const survivors: QueueEntry[] = [];
  let sent = 0;
  let halted = false;

  for (const entry of ordered) {
    if (halted || entry.state === "failed") {
      survivors.push(entry);
      continue;
    }
    try {
      await send(entry);
      sent += 1;
    } catch (error) {
      const serialised = error as SerialisedError;
      const attempted: QueueEntry = { ...entry, attempts: entry.attempts + 1, lastError: serialised };
      if (isRetryable(serialised)) {
        survivors.push(attempted);
        halted = true;
      } else {
        survivors.push({ ...attempted, state: "failed" });
      }
    }
  }

  await store.write(survivors);
  const summaryAfter = summarise(survivors);
  return { sent, stillPending: summaryAfter.pending, failed: summaryAfter.failed };
}