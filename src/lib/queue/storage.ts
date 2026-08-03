import { storage } from "wxt/utils/storage";
import type { QueueEntry, QueueStore } from "./queue";

const item = storage.defineItem<QueueEntry[]>("local:offlineQueue", { fallback: [] });

/** The real queue store, backed by chrome.storage.local. */
export const queueStore: QueueStore = {
  read: () => item.getValue(),
  write: (entries) => item.setValue(entries),
};

export function watchQueue(callback: (entries: QueueEntry[]) => void): () => void {
  return item.watch((entries) => callback(entries ?? []));
}
