/**
 * The handoff between LinkedIn and the company's own site.
 *
 * sessionStorage cannot carry this: it is scoped to one origin, so it is gone
 * the moment the browser navigates to greenhouse.io. chrome.storage.local is
 * extension-scoped and survives navigation, which is what Flow 2 step 11 writes
 * to and step 15 reads back.
 *
 * The resolution rules below are plain functions over an array so they can be
 * tested without a browser; everything that touches storage is at the bottom.
 */

export interface TrackingRecord {
    /** The application saved on LinkedIn before the redirect, status In Progress. */
    applicationId: string;
    /**
     * The tab the record belongs to. It starts as the LinkedIn tab and is
     * rebound to whichever tab actually opens the external site, because
     * LinkedIn's "Apply on company site" often opens a new one.
     */
    tabId: number | null;
    company: string;
    jobTitle: string;
    /** The LinkedIn posting URL, not the external one — that is what was saved. */
    jobUrl: string;
    createdAt: number;
}

/**
 * How long after leaving LinkedIn a record will attach itself to a tab it was
 * not created in. Long enough for a slow Workday page to load, short enough
 * that tomorrow's unrelated Greenhouse visit does not inherit it.
 */
export const HANDOFF_WINDOW_MS = 5 * 60_000;

/**
 * How long an unfinished record is kept at all. An application left In Progress
 * stays that way in the dashboard — this only stops the extension offering to
 * complete it days later on an unrelated page.
 */
export const TRACKING_MAX_AGE_MS = 24 * 60 * 60_000;

const newestFirst = (a: TrackingRecord, b: TrackingRecord): number => b.createdAt - a.createdAt;

/** Drops records too old to act on. Called on every read, so nothing accumulates. */
export function pruneTracking(records: TrackingRecord[], now: number): TrackingRecord[] {
    return records.filter((record) => now - record.createdAt <= TRACKING_MAX_AGE_MS);
}

/**
 * Which record, if any, this tab should carry on tracking.
 *
 * A record already bound to this tab wins outright: the user stayed in the same
 * tab, and this is unambiguous. Otherwise the newest record from the last few
 * minutes claims the tab, which is the new-tab case — LinkedIn opened the
 * company site in a fresh tab, so the record's tabId still points at the tab
 * left behind on the job posting.
 *
 * Returns null when nothing matches, which is the answer on every ordinary page
 * the user visits.
 */
export function resolveTracking(
    records: TrackingRecord[],
    tabId: number | null,
    now: number,
): TrackingRecord | null {
    const live = pruneTracking(records, now).sort(newestFirst);

    if (tabId !== null) {
        const own = live.find((record) => record.tabId === tabId);
        if (own) return own;
    }

    return live.find((record) => now - record.createdAt <= HANDOFF_WINDOW_MS) ?? null;
}

/** Rebinds a record to the tab that just claimed it, so later reads are exact. */
export function claimTracking(
    records: TrackingRecord[],
    applicationId: string,
    tabId: number | null,
): TrackingRecord[] {
    return records.map((record) =>
        record.applicationId === applicationId ? { ...record, tabId } : record,
    );
}

/** Adds a record, replacing any earlier one for the same application. */
export function addTracking(records: TrackingRecord[], record: TrackingRecord): TrackingRecord[] {
    return [...records.filter((existing) => existing.applicationId !== record.applicationId), record];
}

export function removeTracking(records: TrackingRecord[], applicationId: string): TrackingRecord[] {
    return records.filter((record) => record.applicationId !== applicationId);
}