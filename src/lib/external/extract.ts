import type { CapturedJob } from "../linkedin/extract";
import { readJobPostingLd } from "../linkedin/job-posting-ld";

/**
 * Reading the job off a company's own application page.
 *
 * There are no selectors to hand-pick here: the whole point of Flow 2 is that
 * the destination could be Greenhouse, Lever, Workday or a careers page someone
 * built themselves, and their markup has nothing in common. What they do share
 * is metadata — most ATS pages publish a JSON-LD JobPosting block, and nearly
 * all of them set Open Graph tags — so this reads the standards and stops.
 *
 * It is also only a fallback. The application was already saved from LinkedIn,
 * where the DOM is reliable and the description is complete; this exists to fill
 * gaps, not to replace what LinkedIn gave us.
 */

const text = (value: string | null | undefined): string => (value ?? "").replace(/\s+/g, " ").trim();

const meta = (selector: string): string =>
    text(document.querySelector<HTMLMetaElement>(selector)?.content);

/** The page URL without the tracking parameters an ATS link usually carries. */
export function externalPageUrl(href: string = window.location.href): string {
    try {
        const url = new URL(href);
        url.search = "";
        url.hash = "";
        return url.toString();
    } catch {
        return href;
    }
}

/** "boards.greenhouse.io" → "Greenhouse" is not worth guessing; the host is honest. */
export function externalSiteName(hostname: string = window.location.hostname): string {
    return hostname.replace(/^www\./, "");
}

export function captureExternalJob(): CapturedJob {
    const ld = readJobPostingLd();

    return {
        companyName: ld?.companyName ?? meta('meta[property="og:site_name"]'),
        jobTitle:
            ld?.jobTitle ??
            meta('meta[property="og:title"]') ??
            text(document.querySelector("h1")?.textContent) ??
            text(document.title),
        jobDescription: ld?.jobDescription ?? meta('meta[name="description"]'),
        jobUrl: externalPageUrl(),
        siteName: externalSiteName(),
        capturedAt: new Date().toISOString(),
    };
}

/**
 * What the sidebar shows on the external site: everything LinkedIn captured,
 * with anything it missed filled in from this page.
 *
 * LinkedIn wins on purpose. The application row already carries its company,
 * title and URL, and the external page's own title ("Application — Acme
 * Careers") would be a worse record of the job than the posting the user
 * actually read.
 */
export function mergeCapturedJob(fromLinkedIn: Partial<CapturedJob>, fromPage: CapturedJob): CapturedJob {
    const prefer = (left: string | undefined, right: string): string =>
        left && left.trim() !== "" ? left : right;

    return {
        companyName: prefer(fromLinkedIn.companyName, fromPage.companyName),
        jobTitle: prefer(fromLinkedIn.jobTitle, fromPage.jobTitle),
        jobDescription: prefer(fromLinkedIn.jobDescription, fromPage.jobDescription),
        jobUrl: prefer(fromLinkedIn.jobUrl, fromPage.jobUrl),
        siteName: fromPage.siteName,
        capturedAt: fromPage.capturedAt,
    };
}