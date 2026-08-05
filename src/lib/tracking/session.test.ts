import { describe, expect, it } from "vitest";
import {
    HANDOFF_WINDOW_MS,
    TRACKING_MAX_AGE_MS,
    addTracking,
    claimTracking,
    pruneTracking,
    removeTracking,
    resolveTracking,
    type TrackingRecord,
} from "./session";

const NOW = 1_770_000_000_000;

const record = (overrides: Partial<TrackingRecord> = {}): TrackingRecord => ({
    applicationId: "app-1",
    tabId: 7,
    company: "Acme",
    jobTitle: "Backend Engineer",
    jobUrl: "https://www.linkedin.com/jobs/view/123/",
    createdAt: NOW,
    ...overrides,
});

describe("resolveTracking", () => {
    it("carries tracking over when the external site opens in the same tab", () => {
        const found = resolveTracking([record({ tabId: 7 })], 7, NOW + 2_000);
        expect(found?.applicationId).toBe("app-1");
    });

    it("carries tracking over when LinkedIn opens the company site in a new tab", () => {
        // The record still points at the LinkedIn tab it was written from.
        const found = resolveTracking([record({ tabId: 7 })], 12, NOW + 3_000);
        expect(found?.applicationId).toBe("app-1");
    });

    it("prefers this tab's own record over a newer one from another tab", () => {
        const mine = record({ applicationId: "mine", tabId: 12, createdAt: NOW });
        const newer = record({ applicationId: "someone-elses", tabId: 7, createdAt: NOW + 1_000 });
        const found = resolveTracking([mine, newer], 12, NOW + 2_000);
        expect(found?.applicationId).toBe("mine");
    });

    it("does not attach an old record to an unrelated page", () => {
        const stale = record({ tabId: 7, createdAt: NOW - HANDOFF_WINDOW_MS - 1 });
        expect(resolveTracking([stale], 99, NOW)).toBeNull();
    });

    it("still resolves an old record inside its own tab", () => {
        // The user filled in a long Workday form: the handoff window has passed,
        // but this tab is unambiguously the one mid-application.
        const slow = record({ tabId: 7, createdAt: NOW - HANDOFF_WINDOW_MS - 60_000 });
        expect(resolveTracking([slow], 7, NOW)?.applicationId).toBe("app-1");
    });

    it("forgets a record past the maximum age even in its own tab", () => {
        const ancient = record({ tabId: 7, createdAt: NOW - TRACKING_MAX_AGE_MS - 1 });
        expect(resolveTracking([ancient], 7, NOW)).toBeNull();
    });

    it("takes the newest handoff when two applications overlap", () => {
        const first = record({ applicationId: "first", tabId: 1, createdAt: NOW - 60_000 });
        const second = record({ applicationId: "second", tabId: 2, createdAt: NOW - 1_000 });
        expect(resolveTracking([first, second], 40, NOW)?.applicationId).toBe("second");
    });

    it("says nothing on a page with no tracking at all", () => {
        expect(resolveTracking([], 7, NOW)).toBeNull();
    });
});

describe("record housekeeping", () => {
    it("rebinds a claimed record to the tab that picked it up", () => {
        const claimed = claimTracking([record({ tabId: 7 })], "app-1", 12);
        // @ts-ignore
        expect(claimed[0].tabId).toBe(12);
    });

    it("replaces an earlier record for the same application", () => {
        const records = addTracking([record({ jobTitle: "Old" })], record({ jobTitle: "New" }));
        expect(records).toHaveLength(1);
        // @ts-ignore
        expect(records[0].jobTitle).toBe("New");
    });

    it("drops a completed application's record", () => {
        expect(removeTracking([record()], "app-1")).toEqual([]);
    });

    it("prunes only what is past the maximum age", () => {
        const live = record({ applicationId: "live", createdAt: NOW - 1_000 });
        const expired = record({ applicationId: "expired", createdAt: NOW - TRACKING_MAX_AGE_MS - 1 });
        expect(pruneTracking([live, expired], NOW).map((r) => r.applicationId)).toEqual(["live"]);
    });
});