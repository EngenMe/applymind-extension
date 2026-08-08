import { getConfig } from "../config";
import * as real from "./backend";
import * as guest from "./guest";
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
} from "./types";

/**
 * Which backend a call goes to.
 *
 * An install with an API key configured is the real thing, talking to the API.
 * An install without one is a guest: everything runs locally against seeded
 * demo data in chrome.storage.local and no request is ever made.
 *
 * Guest is the default on purpose. This extension authenticates with a single
 * shared key against a single-user database, so anyone who installed it and
 * somehow reached the real backend would be reading and writing someone else's
 * job applications. Defaulting to a local sandbox makes that impossible rather
 * than merely unlikely, and lets the extension be handed to someone as a
 * working demonstration with nothing to configure and nothing to leak.
 *
 * Every other module imports from here rather than from ./backend, so the
 * decision lives in exactly one place.
 */
/**
 * Guest unless there is an API key to authenticate with.
 *
 * Checked here on the key alone rather than through isConfigured(), which also
 * considers the base URL — and the base URL ships with a default, so an install
 * that has never been configured still has one. Keying the decision on the
 * thing that actually authenticates means a blank key is a guest, which is what
 * every fresh install is.
 */
export async function isGuest(): Promise<boolean> {
    const config = await getConfig();
    return (config?.apiKey ?? "").trim() === "";
}

/** Picks the implementation for this call. Re-checked each time, so entering a key switches over immediately. */
async function api(): Promise<typeof real | typeof guest> {
    return (await isGuest()) ? guest : real;
}

export const matchCV = async (query: {
    sha256_hash?: string;
    filename: string;
    file_size_bytes?: number;
}): Promise<MatchResponse> => (await api()).matchCV(query);

export const listCVs = async (): Promise<ListCVsResponse> => (await api()).listCVs();

export const uploadCV = async (file: File, cvId?: string): Promise<UploadCVResponse> =>
    (await api()).uploadCV(file, cvId);

export const createApplication = async (
    body: CreateApplicationBody,
): Promise<CreateApplicationResponse> => (await api()).createApplication(body);

export const checkDuplicate = async (query: {
    company: string;
    title?: string;
    jobUrl?: string;
}): Promise<CheckDuplicateResponse> => (await api()).checkDuplicate(query);

export const completeApplication = async (
    applicationId: string,
    body: CompleteApplicationBody,
): Promise<CompleteApplicationResponse> => (await api()).completeApplication(applicationId, body);

export const updateApplication = async (
    applicationId: string,
    body: {
        company_name: string;
        job_title: string;
        job_description: string;
        job_url: string;
        cv_version_id?: string | null;
    },
): Promise<Application> => (await api()).updateApplication(applicationId, body);

export const findApplicationByJobURL = async (query: {
    jobUrl: string;
    company: string;
}): Promise<Application | null> => (await api()).findApplicationByJobURL(query);

export const saveCoverLetterText = async (applicationId: string, bodyText: string): Promise<unknown> =>
    (await api()).saveCoverLetterText(applicationId, bodyText);

export const saveCoverLetterFile = async (applicationId: string, file: File): Promise<unknown> =>
    (await api()).saveCoverLetterFile(applicationId, file);

export { resetGuestData } from "./guest";