import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Guest mode must not touch the network. Ever.
 *
 * This is the property that quietly breaks: nothing about a guest install looks
 * wrong when it starts making requests, because the requests fail somewhere
 * else — a 401 in a log, an empty list. The assertion is therefore made twice
 * over, on the module boundary and on fetch itself, because a future backend.ts
 * that reaches for fetch some other way would slip past either one alone.
 */

const mocks = vi.hoisted(() => ({
  config: { apiBaseUrl: "https://api.example.com", apiKey: "" },
}));

vi.mock("../config", () => ({
  getConfig: async () => mocks.config,
  setConfig: vi.fn(),
}));

/** Every real call spied on. If guest mode is working, none of them run. */
const backend = vi.hoisted(() => ({
  matchCV: vi.fn(),
  listCVs: vi.fn(),
  uploadCV: vi.fn(),
  createApplication: vi.fn(),
  checkDuplicate: vi.fn(),
  completeApplication: vi.fn(),
  updateApplication: vi.fn(),
  findApplicationByJobURL: vi.fn(),
  saveCoverLetterText: vi.fn(),
  saveCoverLetterFile: vi.fn(),
}));

vi.mock("./backend", () => backend);

const guest = vi.hoisted(() => ({
  matchCV: vi.fn(async () => ({})),
  listCVs: vi.fn(async () => ({ cvs: [] })),
  uploadCV: vi.fn(async () => ({})),
  createApplication: vi.fn(async () => ({})),
  checkDuplicate: vi.fn(async () => ({})),
  completeApplication: vi.fn(async () => ({})),
  updateApplication: vi.fn(async () => ({})),
  findApplicationByJobURL: vi.fn(async () => null),
  saveCoverLetterText: vi.fn(async () => ({})),
  saveCoverLetterFile: vi.fn(async () => ({})),
  resetGuestData: vi.fn(),
}));

vi.mock("./guest", () => guest);

import * as client from "./client";

const fetchSpy = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  mocks.config.apiKey = "";
  vi.stubGlobal("fetch", fetchSpy);
});

/** One call into each thing the extension can do. */
async function exerciseEverything() {
  await client.matchCV({ filename: "cv.pdf" });
  await client.listCVs();
  await client.uploadCV(new File(["x"], "cv.pdf"));
  await client.createApplication({} as never);
  await client.checkDuplicate({ company: "Acme" });
  await client.completeApplication("app-1", {} as never);
  await client.updateApplication("app-1", {
    company_name: "Acme",
    job_title: "Engineer",
    job_description: "",
    job_url: "https://example.com/job",
  });
  await client.findApplicationByJobURL({ jobUrl: "https://example.com/job", company: "Acme" });
  await client.saveCoverLetterText("app-1", "Dear Acme");
  await client.saveCoverLetterFile("app-1", new File(["x"], "letter.pdf"));
}

describe("guest mode", () => {
  it("is the default when no token is configured", async () => {
    expect(await client.isGuest()).toBe(true);
  });

  it("stays guest when the token is only whitespace", async () => {
    mocks.config.apiKey = "   ";
    expect(await client.isGuest()).toBe(true);
  });

  it("makes no network request of any kind", async () => {
    await exerciseEverything();

    expect(fetchSpy).not.toHaveBeenCalled();
    for (const [name, spy] of Object.entries(backend)) {
      expect(spy, `backend.${name} was called in guest mode`).not.toHaveBeenCalled();
    }
  });

  it("answers from the local store instead", async () => {
    await exerciseEverything();

    expect(guest.listCVs).toHaveBeenCalled();
    expect(guest.createApplication).toHaveBeenCalled();
  });
});

describe("connected mode", () => {
  it("switches over as soon as a token is present, without a reload", async () => {
    expect(await client.isGuest()).toBe(true);

    mocks.config.apiKey = "amt_live_2f8c1d";

    expect(await client.isGuest()).toBe(false);
    await client.listCVs();
    expect(backend.listCVs).toHaveBeenCalled();
    expect(guest.listCVs).not.toHaveBeenCalled();
  });
});
