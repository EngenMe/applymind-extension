import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SerialisedError } from "../api/errors";
import type { CreateApplicationBody } from "../api/types";
import { clearFailed, enqueue, flush, remove, summarise, summary, type QueueEntry, type QueueStore } from "./queue";

function memoryStore(initial: QueueEntry[] = []): QueueStore & { entries: QueueEntry[] } {
  let entries = [...initial];
  return {
    get entries() {
      return entries;
    },
    read: async () => [...entries],
    write: async (next) => {
      entries = [...next];
    },
  };
}

const application = (company: string): CreateApplicationBody => ({
  company_name: company,
  job_title: "Backend Engineer",
  job_description: "…",
  job_url: `https://www.linkedin.com/jobs/view/${company}/`,
  status: "Applied",
});

const networkError: SerialisedError = { kind: "network", message: "offline" };
const rejectedError: SerialisedError = {
  kind: "api",
  status: 409,
  code: "job_url_already_saved",
  message: "already saved",
};

let store: ReturnType<typeof memoryStore>;

beforeEach(() => {
  store = memoryStore();
});

describe("enqueue", () => {
  it("appends a pending entry", async () => {
    const entry = await enqueue(store, { application: application("Acme"), id: "a", now: 1 });
    expect(entry).toMatchObject({ id: "a", state: "pending", attempts: 0 });
    expect(store.entries).toHaveLength(1);
  });

  it("keeps earlier entries", async () => {
    await enqueue(store, { application: application("Acme"), id: "a", now: 1 });
    await enqueue(store, { application: application("Globex"), id: "b", now: 2 });
    expect(store.entries.map((entry) => entry.id)).toEqual(["a", "b"]);
  });
});

describe("summarise", () => {
  it("reports synced on an empty queue", () => {
    expect(summarise([])).toEqual({ state: "synced", pending: 0, failed: 0 });
  });

  it("lets failed outrank pending", async () => {
    await enqueue(store, { application: application("Acme"), id: "a", now: 1 });
    await enqueue(store, { application: application("Globex"), id: "b", now: 2 });
    await store.write(store.entries.map((entry, index) => (index === 0 ? { ...entry, state: "failed" as const } : entry)));
    await expect(summary(store)).resolves.toEqual({ state: "failed", pending: 1, failed: 1 });
  });
});

describe("flush", () => {
  it("empties the queue when everything sends", async () => {
    await enqueue(store, { application: application("Acme"), id: "a", now: 1 });
    await enqueue(store, { application: application("Globex"), id: "b", now: 2 });

    const result = await flush(store, async () => {});

    expect(result).toEqual({ sent: 2, stillPending: 0, failed: 0 });
    expect(store.entries).toHaveLength(0);
  });

  it("sends oldest first", async () => {
    await enqueue(store, { application: application("Newer"), id: "b", now: 200 });
    await enqueue(store, { application: application("Older"), id: "a", now: 100 });

    const seen: string[] = [];
    await flush(store, async (entry) => {
      if ("application" in entry) {
        seen.push(entry.application.company_name);
      }
    });

    expect(seen).toEqual(["Older", "Newer"]);
  });

  it("keeps an entry pending and stops the run on a network failure", async () => {
    await enqueue(store, { application: application("Acme"), id: "a", now: 1 });
    await enqueue(store, { application: application("Globex"), id: "b", now: 2 });

    const send = vi.fn(async () => {
      throw networkError;
    });
    const result = await flush(store, send);

    expect(send).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ sent: 0, stillPending: 2, failed: 0 });
    expect(store.entries[0]).toMatchObject({ id: "a", attempts: 1, state: "pending", lastError: networkError });
    expect(store.entries[1]).toMatchObject({ id: "b", attempts: 0 });
  });

  it("marks a rejected entry failed and carries on with the rest", async () => {
    await enqueue(store, { application: application("Acme"), id: "a", now: 1 });
    await enqueue(store, { application: application("Globex"), id: "b", now: 2 });

    const result = await flush(store, async (entry) => {
      if (entry.id === "a") throw rejectedError;
    });

    expect(result).toEqual({ sent: 1, stillPending: 0, failed: 1 });
    expect(store.entries).toHaveLength(1);
    expect(store.entries[0]).toMatchObject({ id: "a", state: "failed", attempts: 1 });
  });

  it("does not retry an entry already marked failed", async () => {
    await enqueue(store, { application: application("Acme"), id: "a", now: 1 });
    await store.write(store.entries.map((entry) => ({ ...entry, state: "failed" as const })));

    const send = vi.fn(async () => {});
    await flush(store, send);

    expect(send).not.toHaveBeenCalled();
    expect(store.entries).toHaveLength(1);
  });

  it("counts attempts across runs", async () => {
    await enqueue(store, { application: application("Acme"), id: "a", now: 1 });
    const send = async () => {
      throw networkError;
    };
    await flush(store, send);
    await flush(store, send);
    expect(store.entries[0]?.attempts).toBe(2);
  });
});

describe("remove and clearFailed", () => {
  it("removes one entry by id", async () => {
    await enqueue(store, { application: application("Acme"), id: "a", now: 1 });
    await enqueue(store, { application: application("Globex"), id: "b", now: 2 });
    await remove(store, "a");
    expect(store.entries.map((entry) => entry.id)).toEqual(["b"]);
  });

  it("clears failed entries and keeps pending ones", async () => {
    await enqueue(store, { application: application("Acme"), id: "a", now: 1 });
    await enqueue(store, { application: application("Globex"), id: "b", now: 2 });
    await store.write(store.entries.map((entry, index) => (index === 0 ? { ...entry, state: "failed" as const } : entry)));
    await clearFailed(store);
    expect(store.entries.map((entry) => entry.id)).toEqual(["b"]);
  });
});
