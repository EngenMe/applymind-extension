/**
 * A fallback capture source that doesn't depend on LinkedIn's CSS classnames
 * at all: job pages embed a schema.org JobPosting block in a
 * `<script type="application/ld+json">` tag for search-engine indexing. It
 * survives markup rewrites that break the hand-picked selectors in
 * selectors.ts, so it is tried first and the selectors are the fallback for
 * whatever it doesn't cover.
 */

export interface JobPostingLd {
    jobTitle?: string;
    companyName?: string;
    jobDescription?: string;
}

/** Strips HTML tags and decodes the handful of entities LinkedIn's JSON-LD uses. */
function stripHtml(html: string): string {
    const withoutTags = html.replace(/<[^>]*>/g, " ");
    const decoded = withoutTags
        .replace(/&nbsp;/g, " ")
        .replace(/&amp;/g, "&")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&#39;/g, "'")
        .replace(/&quot;/g, '"');
    return decoded.replace(/\s+/g, " ").trim();
}

function fromJobPostingObject(candidate: unknown): JobPostingLd | null {
    if (typeof candidate !== "object" || candidate === null) return null;
    const obj = candidate as Record<string, unknown>;
    if (obj["@type"] !== "JobPosting") return null;

    const org = obj.hiringOrganization as Record<string, unknown> | undefined;
    const result: JobPostingLd = {};

    if (typeof obj.title === "string" && obj.title.trim() !== "") {
        result.jobTitle = obj.title.trim();
    }
    if (typeof org?.name === "string" && org.name.trim() !== "") {
        result.companyName = org.name.trim();
    }
    if (typeof obj.description === "string" && obj.description.trim() !== "") {
        result.jobDescription = stripHtml(obj.description);
    }
    return Object.keys(result).length > 0 ? result : null;
}

/**
 * Scans every JSON-LD block on the page for a JobPosting entry, including the
 * `@graph` wrapper some pages use. Returns the first one found — a job page
 * should only ever have one — or null if none parses.
 */
export function readJobPostingLd(root: ParentNode = document): JobPostingLd | null {
    const scripts = root.querySelectorAll('script[type="application/ld+json"]');

    for (const script of Array.from(scripts)) {
        let parsed: unknown;
        try {
            parsed = JSON.parse(script.textContent ?? "");
        } catch {
            continue;
        }

        const direct = fromJobPostingObject(parsed);
        if (direct) return direct;

        const graph = (parsed as Record<string, unknown> | null)?.["@graph"];
        if (Array.isArray(graph)) {
            for (const entry of graph) {
                const fromGraph = fromJobPostingObject(entry);
                if (fromGraph) return fromGraph;
            }
        }
    }

    return null;
}