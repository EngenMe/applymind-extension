/**
 * A second fallback layer, below job-posting-ld.ts: DOM heuristics that key off
 * accessibility attributes (aria-label, data-testid) rather than LinkedIn's
 * hashed, build-generated CSS classnames (e.g. "a79e215d _30773ee1"), which
 * are near-guaranteed to change on the next release. These attributes are not
 * guaranteed stable either, but they carry semantic intent, which classnames
 * like that do not, so they are a materially safer bet.
 */

/**
 * LinkedIn marks the company block with `aria-label="Company, {name}."`
 * (seen on both the wrapping container and the logo's alt text). Reading the
 * label's text is more durable than matching the link's own classnames.
 */
export function readCompanyNameFromAria(root: ParentNode = document): string | null {
  const nodes = root.querySelectorAll("[aria-label]");
  for (const el of Array.from(nodes)) {
    const label = el.getAttribute("aria-label") ?? "";
    const match = label.match(/^Company,\s*(.+?)\.?\s*$/i);
    if (match?.[1]) return match[1].trim();
  }
  return null;
}

/** Labels that are the title link's near-neighbours, not the title itself. */
const NON_TITLE_LINK_TEXT = /^(easy apply|apply|save|save the job)$/i;

/**
 * The title is the text of the `<a>` whose href points at the current job's
 * `/jobs/view/{id}` page — a URL convention, not a classname, so it survives
 * markup rewrites. Scoped to the current job's id specifically, so it can't
 * pick up a title from an unrelated "people also viewed" card elsewhere on
 * the page. Excludes the Apply/Easy Apply link, which points at the same job
 * id (often with an `/apply` suffix) but isn't the title.
 */
export function readTitleFromJobLink(jobId: string | null, root: ParentNode = document): string | null {
  if (!jobId) return null;

  const links = root.querySelectorAll(`a[href*="/jobs/view/${jobId}"]`);
  for (const link of Array.from(links)) {
    const href = link.getAttribute("href") ?? "";
    if (href.includes("/apply")) continue;

    const value = (link.textContent ?? "").replace(/\s+/g, " ").trim();
    if (value === "" || NON_TITLE_LINK_TEXT.test(value)) continue;
    return value;
  }
  return null;
}

/** The "About the job" rich-text body, tagged with a stable-looking test id. */
export function readDescriptionFromTestId(root: ParentNode = document): string | null {
  const el = root.querySelector('[data-testid="expandable-text-box"]');
  if (!el) return null;
  const value = (el.textContent ?? "").replace(/\s+/g, " ").trim();
  return value === "" ? null : value;
}
