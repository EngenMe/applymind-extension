import { describe, expect, it } from "vitest";
import { enqueue, enqueueComplete, flush, summarise, type QueueEntry, type QueueStore } from "./queue";
import type { CreateApplicationBody } from "../api/types";

const application: CreateApplicationBody = {
    company_name: "Acme",
    job_title: "Backend Engineer",
    job_description: "Go, Postgres, AWS.",
    job_url: "https://www.linkedin.com/jobs/view/123/",
    status: "In Progress",
};

const memoryStore = (): QueueStore & { entries: QueueEntry[] } => {
    const store = {
        entries: [] as QueueEntry[],
        read: async () => store.entries,
        write: async (entries: QueueEntry[]) => {
            store.entries = entries;
        },
    };
    return store;
};

describe("queued completions", () => {
    it("keeps a completion when the backend is unreachable", async () => {
        const store = memoryStore();
        await enqueueComplete(store, {
            applicationId: "app-1",
            completion: { cv_version_id: "version-1", completed_at: "2026-08-05T09:00:00.000Z" },
        });

        expect(summarise(store.entries)).toEqual({ state: "pending", pending: 1, failed: 0 });
        const [entry] = store.entries;
        // @ts-ignore
        expect(entry.kind).toBe("complete");
        // Stamped when the user pressed the button, not when the queue drains, so
        // the follow-up is scheduled from when the application was really sent.
        // @ts-ignore
        if (entry.kind === "complete") {
            // @ts-ignore
            expect(entry.completion.completed_at).toBe("2026-08-05T09:00:00.000Z");
        }
    });

    it("replays the create before the completion that depends on it", async () => {
        const store = memoryStore();
        await enqueue(store, { application, now: 1_000 });
        await enqueueComplete(store, { applicationId: "app-1", completion: {}, now: 2_000 });

        const order: string[] = [];
        const result = await flush(store, async (entry) => {
            order.push(entry.kind);
        });

        expect(order).toEqual(["create", "complete"]);
        expect(result.sent).toBe(2);
        expect(store.entries).toHaveLength(0);
    });

    it("marks a rejected completion failed and carries on with the rest", async () => {
        const store = memoryStore();
        await enqueueComplete(store, { applicationId: "gone", completion: {}, now: 1_000 });
        await enqueue(store, { application, now: 2_000 });

        // 409 from an application already Applied: retrying cannot change it.
        const result = await flush(store, async (entry) => {
            if (entry.kind === "complete") {
                throw { kind: "api", status: 409, code: "status_unchanged", message: "already applied" };
            }
        });

        expect(result.sent).toBe(1);
        expect(result.failed).toBe(1);
        expect(store.entries).toHaveLength(1);
        // @ts-ignore
        expect(store.entries[0].state).toBe("failed");
    });
});