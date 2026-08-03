import { readJobPostingLd } from "./job-posting-ld";
import { COMPANY_SELECTORS, DESCRIPTION_SELECTORS, TITLE_SELECTORS, firstMatch } from "./selectors";

/** What the sidebar pre-fills from the page. */
export interface CapturedJob {
  companyName: string;
  jobTitle: string;
  jobDescription: string;
  jobUrl: string;
  siteName: string;
  capturedAt: string;
}

const text = (element: Element | null): string => (element?.textContent ?? "").replace(/\s+/g, " ").trim();

/**
 * The canonical posting URL.
 *
 * LinkedIn's job list keeps the whole search query in the address bar and swaps
 * the posting via currentJobId, so location.href is usually the wrong thing to
 * save — and the backend enforces unique(site_id, job_url), which would treat
 * two visits to the same job through different searches as different jobs.
 */
export function canonicalJobUrl(href: string = window.location.href): string {
  try {
    const url = new URL(href);
    const fromQuery = url.searchParams.get("currentJobId");
    if (fromQuery) return `https://www.linkedin.com/jobs/view/${fromQuery}/`;
    const fromPath = url.pathname.match(/\/jobs\/view\/(\d+)/);
    if (fromPath?.[1]) return `https://www.linkedin.com/jobs/view/${fromPath[1]}/`;
    url.search = "";
    url.hash = "";
    return url.toString();
  } catch {
    return href;
  }
}

/**
 * Reads the job card. Tries the JSON-LD JobPosting block first, since it
 * doesn't depend on LinkedIn's CSS classnames and so survives markup
 * rewrites that break the hand-picked selectors below; falls back to those
 * selectors field by field for whatever the JSON-LD didn't have. Missing
 * fields come back empty for the user to fill in.
 */
export function captureJob(): CapturedJob {
  const ld = readJobPostingLd();

  return {
    companyName: ld?.companyName ?? text(firstMatch(COMPANY_SELECTORS)),
    jobTitle: ld?.jobTitle ?? text(firstMatch(TITLE_SELECTORS)),
    jobDescription: ld?.jobDescription ?? text(firstMatch(DESCRIPTION_SELECTORS)),
    jobUrl: canonicalJobUrl(),
    siteName: "LinkedIn",
    capturedAt: new Date().toISOString(),
  };
}
