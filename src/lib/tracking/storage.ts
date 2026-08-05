import { storage } from "wxt/utils/storage";
import { claimTracking, pruneTracking, resolveTracking, type TrackingRecord } from "./session";

/**
 * The chrome.storage.local binding for tracking records.
 *
 * Kept apart from session.ts on purpose, the same way lib/queue/queue.ts and
 * lib/queue/storage.ts are split: session.ts is pure logic that a unit test can
 * import with nothing more than plain arrays and timestamps, while
 * storage.defineItem() below requires chrome.runtime, which does not exist
 * under Vitest. Importing this file at all — even for a type — pulls that
 * requirement in, so session.test.ts imports only from session.ts.
 */

const item = storage.defineItem<TrackingRecord[]>("local:activeTracking", { fallback: [] });

export const trackingStore = {
    read: (): Promise<TrackingRecord[]> => item.getValue(),
    write: (records: TrackingRecord[]): Promise<void> => item.setValue(records),
};

/** Reads, resolves and rebinds in one step — what the background worker calls. */
export async function claimTrackingForTab(tabId: number | null): Promise<TrackingRecord | null> {
    const now = Date.now();
    const records = pruneTracking(await trackingStore.read(), now);
    const match = resolveTracking(records, tabId, now);

    if (!match) {
        await trackingStore.write(records);
        return null;
    }

    const claimed = { ...match, tabId };
    await trackingStore.write(claimTracking(records, match.applicationId, tabId));
    return claimed;
}