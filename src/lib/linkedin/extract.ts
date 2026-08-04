import { readJobPostingLd } from "./job-posting-ld";
import { COMPANY_SELECTORS, DESCRIPTION_SELECTORS, TITLE_SELECTORS, firstMatch } from "./selectors";
import { readCompanyNameFromAria, readDescriptionFromTestId, readTitleFromJobLink } from "./top-card";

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
 * The numeric job id LinkedIn embeds either as a `currentJobId` query param
 * (job list view) or in the `/jobs/view/{id}` path (standalone job page).
 * Shared by canonicalJobUrl and the title-link heuristic below, so both agree
 * on which job is actually being looked at.
 */
export function currentJobId(href: string = window.location.href): string | null {
  try {
    const url = new URL(href);
    const fromQuery = url.searchParams.get("currentJobId");
    if (fromQuery) return fromQuery;
    const fromPath = url.pathname.match(/\/jobs\/view\/(\d+)/);
    return fromPath?.[1] ?? null;
  } catch {
    return null;
  }
}

/**
 * The canonical posting URL.
 *
 * LinkedIn's job list keeps the whole search query in the address bar and swaps
 * the posting via currentJobId, so location.href is usually the wrong thing to
 * save — and the backend enforces unique(site_id, job_url), which would treat
 * two visits to the same job through different searches as different jobs.
 */
export function canonicalJobUrl(href: string = window.location.href): string {
  const id = currentJobId(href);
  if (id) return `https://www.linkedin.com/jobs/view/${id}/`;
  try {
    const url = new URL(href);
    url.search = "";
    url.hash = "";
    return url.toString();
  } catch {
    return href;
  }
}

/**
 * Reads the job card. Three layers, most durable first:
 *  1. The JSON-LD JobPosting block, when present — no classname dependency at all.
 *  2. DOM heuristics keyed to aria-label / data-testid attributes and the
 *     `/jobs/view/{id}` URL convention in the title link — all more durable
 *     than build-hashed classnames.
 *  3. The hand-picked CSS selectors in selectors.ts — the first thing to break
 *     on a LinkedIn redesign, kept as a last resort.
 * Missing fields come back empty for the user to fill in.
 */
export function captureJob(): CapturedJob {
  const ld = readJobPostingLd();
  const jobId = currentJobId();

  return {
    companyName: ld?.companyName ?? readCompanyNameFromAria() ?? text(firstMatch(COMPANY_SELECTORS)),
    jobTitle: ld?.jobTitle ?? readTitleFromJobLink(jobId) ?? text(firstMatch(TITLE_SELECTORS)),
    jobDescription: ld?.jobDescription ?? readDescriptionFromTestId() ?? text(firstMatch(DESCRIPTION_SELECTORS)),
    jobUrl: canonicalJobUrl(),
    siteName: "LinkedIn",
    capturedAt: new Date().toISOString(),
  };
}
