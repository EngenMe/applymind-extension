import { storage } from "wxt/utils/storage";
import { ApiError } from "../errors";
import type {
    Application,
    CV,
    CVVersion,
    CheckDuplicateResponse,
    CompleteApplicationBody,
    CompleteApplicationResponse,
    CreateApplicationBody,
    CreateApplicationResponse,
    ListCVsResponse,
    MatchResponse,
    UploadCVResponse,
} from "../types";
import { guestSiteId, seedApplications, seedCVs } from "./data";

/**
 * Guest mode: the whole backend, in the browser.
 *
 * The extension is single-user by design — one API key, one database, no
 * accounts. That is fine for its author and unacceptable for anyone else, so
 * an install with no API key configured never talks to the network at all. It
 * runs against this instead, which keeps everything in chrome.storage.local.
 *
 * Every function here mirrors the signature of its counterpart in ../backend.ts
 * and throws the same ApiError codes in the same situations — including the 409s
 * for a duplicate job url and an already-completed application. That is
 * deliberate: the duplicate-recovery and already-complete paths are among the
 * more interesting things this extension does, and a demo that quietly skipped
 * them would be showing off less than the real thing.
 */

interface GuestCoverLetter {
    kind: "text" | "file";
    body_text?: string;
    original_filename?: string;
}

interface GuestData {
    cvs: CV[];
    applications: Application[];
    coverLetters: Record<string, GuestCoverLetter>;
    seededAt: string;
}

const item = storage.defineItem<GuestData | null>("local:guestData", { fallback: null });

function freshData(): GuestData {
    const now = Date.now();
    const cvs = seedCVs(now);
    return {
        cvs,
        applications: seedApplications(cvs, now),
        coverLetters: {},
        seededAt: new Date(now).toISOString(),
    };
}

async function read(): Promise<GuestData> {
    const existing = await item.getValue();
    if (existing) return existing;
    const seeded = freshData();
    await item.setValue(seeded);
    return seeded;
}

const write = (data: GuestData): Promise<void> => item.setValue(data);

/** Wipes the demo back to its starting state. */
export async function resetGuestData(): Promise<void> {
    await item.setValue(freshData());
}

const nowISO = () => new Date().toISOString();

const hostOf = (url: string): string => {
    try {
        return new URL(url).hostname.replace(/^www\./, "");
    } catch {
        return "linkedin.com";
    }
};

const sameCompany = (left: string, right: string): boolean =>
    left.trim().toLowerCase() === right.trim().toLowerCase();

/**
 * The client-side twin of applications.TitlesLikelySame. Kept simple and
 * separate rather than shared: the Go version is the authority, this only has to
 * make the demo behave recognisably.
 */
function titlesLikelySame(left: string, right: string): boolean {
    const tokens = (value: string) =>
        new Set(
            value
                .toLowerCase()
                .split(/[^a-z0-9]+/)
                .filter((token) => token.length > 1),
        );
    const a = tokens(left);
    const b = tokens(right);
    if (a.size === 0 || b.size === 0) return false;

    let shared = 0;
    for (const token of a) if (b.has(token)) shared++;
    if (shared === a.size || shared === b.size) return true;
    return shared / (a.size + b.size - shared) >= 0.6;
}

// ---------------------------------------------------------------------------
// CVs
// ---------------------------------------------------------------------------

export async function listCVs(): Promise<ListCVsResponse> {
    const data = await read();
    return { cvs: data.cvs };
}

export async function matchCV(query: {
    sha256_hash?: string;
    filename: string;
    file_size_bytes?: number;
}): Promise<MatchResponse> {
    const data = await read();
    const versions = data.cvs.flatMap((cv) => (cv.versions ?? []).map((version) => ({ cv, version })));

    const byHash = query.sha256_hash
        ? versions.find((entry) => entry.version.sha256_hash === query.sha256_hash)
        : undefined;
    if (byHash) {
        return { outcome: "matched", matched_by: "hash", cv: byHash.cv, version: byHash.version };
    }

    const byName = versions.find((entry) => entry.version.original_filename === query.filename);
    if (byName) {
        return {
            outcome: "needs_confirmation",
            matched_by: "filename_and_size",
            cv: byName.cv,
            version: byName.version,
            confirmation: { cv_name: byName.cv.name, last_used_at: byName.version.uploaded_at, last_company: null },
        };
    }

    // A filename that looks like a variant of a known CV ("Backend_CV_v5.pdf")
    // is offered as a new version of that group, which is the case worth
    // demonstrating — it is how a real CV actually evolves.
    const stem = query.filename.replace(/[_-]?v?\d+\.\w+$/i, "").toLowerCase();
    const relative = data.cvs.find((cv) =>
        (cv.versions ?? []).some((version) => version.original_filename.toLowerCase().startsWith(stem)),
    );
    if (stem.length > 3 && relative) {
        return { outcome: "new_version", cv: relative };
    }

    return { outcome: "unknown" };
}

export async function uploadCV(file: File, cvId?: string): Promise<UploadCVResponse> {
    const data = await read();
    const version: CVVersion = {
        id: crypto.randomUUID(),
        cv_id: cvId ?? crypto.randomUUID(),
        sha256_hash: `local${Date.now()}`.padEnd(64, "0"),
        file_size_bytes: file.size,
        original_filename: file.name,
        uploaded_at: nowISO(),
    };

    let cv = cvId ? data.cvs.find((candidate) => candidate.id === cvId) : undefined;
    if (cv) {
        cv.versions = [...(cv.versions ?? []), version];
        cv.updated_at = version.uploaded_at;
    } else {
        cv = {
            id: version.cv_id,
            name: file.name.replace(/\.\w+$/, "").replace(/[_-]+/g, " "),
            tag: null,
            created_at: version.uploaded_at,
            updated_at: version.uploaded_at,
            versions: [version],
        };
        data.cvs = [...data.cvs, cv];
    }

    await write(data);
    return { cv, version, already_existed: false };
}

// ---------------------------------------------------------------------------
// Applications
// ---------------------------------------------------------------------------

export async function checkDuplicate(query: {
    company: string;
    title?: string;
    jobUrl?: string;
}): Promise<CheckDuplicateResponse> {
    const data = await read();
    const matches = data.applications.filter((application) =>
        sameCompany(application.company_name, query.company),
    );
    if (matches.length === 0) return { duplicate: false, matches: [] };

    const title = query.title?.trim() ?? "";
    const likely = title
        ? matches.filter((application) => titlesLikelySame(title, application.job_title))
        : [];
    const site = query.jobUrl ? guestSiteId(hostOf(query.jobUrl)) : null;

    return {
        duplicate: true,
        company_name: query.company.trim(),
        job_title: title,
        matches,
        likely_same_job: likely,
        cross_site: site ? likely.filter((application) => application.site_id !== site) : [],
    };
}

export async function createApplication(body: CreateApplicationBody): Promise<CreateApplicationResponse> {
    const data = await read();
    const site = guestSiteId(hostOf(body.job_url));

    // The same unique(site_id, job_url) constraint the real database enforces.
    const clash = data.applications.find(
        (application) => application.job_url === body.job_url && application.site_id === site,
    );
    if (clash) {
        throw new ApiError(409, "job_url_already_saved", "this job url has already been saved for this site");
    }

    const created: Application = {
        id: crypto.randomUUID(),
        company_name: body.company_name.trim(),
        job_title: body.job_title.trim(),
        job_description: body.job_description,
        job_url: body.job_url,
        site_id: site,
        cv_version_id: body.cv_version_id ?? null,
        status: body.status,
        // Scored the way the demo data is, so the feature is visible without
        // pretending a model ran.
        ai_score: body.status === "Saved" || body.status === "In Progress" ? null : 7.5,
        ai_score_explanation:
            body.status === "Saved" || body.status === "In Progress"
                ? null
                : "Demo score — no model is called in guest mode.",
        applied_at: body.applied_at ?? null,
        created_at: nowISO(),
        updated_at: nowISO(),
    };

    data.applications = [created, ...data.applications];
    if (body.cover_letter_text?.trim()) {
        data.coverLetters[created.id] = { kind: "text", body_text: body.cover_letter_text };
    }
    await write(data);

    const duplicate = await checkDuplicate({
        company: created.company_name,
        title: created.job_title,
        jobUrl: created.job_url,
    });

    if (!duplicate.duplicate) {
        return { application: created };
    }

    // Everything except the row just written — an application is not a duplicate
    // of itself.
    const others = <T extends { id: string }>(list: T[] | undefined): T[] =>
        (list ?? []).filter((match) => match.id !== created.id);

    const matches = others(duplicate.matches);
    if (matches.length === 0) {
        return { application: created };
    }

    return {
        application: created,
        duplicate_warning: {
            company_name: duplicate.company_name ?? created.company_name,
            job_title: duplicate.job_title ?? created.job_title,
            matches,
            likely_same_job: others(duplicate.likely_same_job),
            cross_site: others(duplicate.cross_site),
        },
    };
}

export async function findApplicationByJobURL(query: {
    jobUrl: string;
    company: string;
}): Promise<Application | null> {
    const data = await read();
    return data.applications.find((application) => application.job_url === query.jobUrl) ?? null;
}

export async function updateApplication(
    applicationId: string,
    body: {
        company_name: string;
        job_title: string;
        job_description: string;
        job_url: string;
        cv_version_id?: string | null;
    },
): Promise<Application> {
    const data = await read();
    const application = data.applications.find((candidate) => candidate.id === applicationId);
    if (!application) {
        throw new ApiError(404, "application_not_found", "no application with that id");
    }

    application.company_name = body.company_name;
    application.job_title = body.job_title;
    application.job_description = body.job_description;
    application.job_url = body.job_url;
    application.cv_version_id = body.cv_version_id ?? application.cv_version_id;
    application.updated_at = nowISO();

    await write(data);
    return application;
}

export async function completeApplication(
    applicationId: string,
    body: CompleteApplicationBody,
): Promise<CompleteApplicationResponse> {
    const data = await read();
    const application = data.applications.find((candidate) => candidate.id === applicationId);
    if (!application) {
        throw new ApiError(404, "application_not_found", "no application with that id");
    }
    if (application.status === "Applied") {
        throw new ApiError(409, "already_completed", "this application has already been marked complete");
    }

    application.status = "Applied";
    application.applied_at = application.applied_at ?? body.completed_at ?? nowISO();
    application.cv_version_id = body.cv_version_id ?? application.cv_version_id;
    application.updated_at = nowISO();
    if (body.cover_letter_text?.trim()) {
        data.coverLetters[applicationId] = { kind: "text", body_text: body.cover_letter_text };
    }

    await write(data);
    return {
        application,
        follow_up_due_at: new Date(Date.parse(application.applied_at) + 7 * 24 * 60 * 60 * 1000).toISOString(),
    };
}

// ---------------------------------------------------------------------------
// Cover letters
// ---------------------------------------------------------------------------

export async function saveCoverLetterText(applicationId: string, bodyText: string): Promise<unknown> {
    const data = await read();
    data.coverLetters[applicationId] = { kind: "text", body_text: bodyText };
    await write(data);
    return {};
}

export async function saveCoverLetterFile(applicationId: string, file: File): Promise<unknown> {
    const data = await read();
    // The bytes are deliberately not kept: guest mode is a demonstration, not a
    // document store, and stashing someone's real CV in extension storage to
    // prove a point would be the wrong trade.
    data.coverLetters[applicationId] = { kind: "file", original_filename: file.name };
    await write(data);
    return {};
}