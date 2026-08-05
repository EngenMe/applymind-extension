import { storage } from "wxt/utils/storage";
import type { CreateApplicationBody } from "../api/types";
import type { QueueEntry, QueueStore } from "./queue";

/** An entry written before Phase 13, when a create was the only thing queueable. */
type LegacyEntry = Omit<QueueEntry, "kind"> & { kind?: QueueEntry["kind"]; application?: CreateApplicationBody };

const item = storage.defineItem<LegacyEntry[]>("local:offlineQueue", { fallback: [] });

/**
 * An entry with no `kind` predates completions, so it can only be a create.
 * Done on read rather than as a migration step because the queue is usually
 * empty and a stranded save is the one thing this store must never drop.
 */
const normalise = (entries: LegacyEntry[]): QueueEntry[] =>
    entries.map((entry) => (entry.kind ? (entry as QueueEntry) : ({ ...entry, kind: "create" } as QueueEntry)));

/** The real queue store, backed by chrome.storage.local. */
export const queueStore: QueueStore = {
  read: async () => normalise(await item.getValue()),
  write: (entries) => item.setValue(entries),
};

export function watchQueue(callback: (entries: QueueEntry[]) => void): () => void {
  return item.watch((entries) => callback(normalise(entries ?? [])));
}