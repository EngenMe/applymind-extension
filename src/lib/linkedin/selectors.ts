/**
 * Every LinkedIn-specific selector lives here.
 *
 * This is the most fragile file in the extension: LinkedIn rewrites its markup
 * without notice, and when tracking silently stops working it will almost
 * always be one of these strings. Each field is a list tried in order, so a
 * rename usually means adding one entry rather than restructuring anything.
 */

export const APPLY_BUTTON_SELECTORS = [
  ".jobs-apply-button",
  "button[data-live-test-job-apply-button]",
  // LinkedIn's newer "SDUI" apply flow (URLs carrying ?openSDUIApplyFlow=true
  // or, on the button's own href, isSdui=true) renders Easy Apply as an <a>,
  // not a <button>, so these are not tag-restricted.
  "[aria-label='Easy Apply to this job']",
  "[aria-label*='Easy Apply' i]",
  "[aria-label*='Apply to' i]",
  // The SDUI flow's external-only variant carries no "Easy Apply" wording at
  // all — its aria-label is "Apply on company website" (LinkedIn wraps the
  // href in its own /safety/go/ external-link redirector, so href-based
  // matching below cannot see the real destination). "Apply on" is broad on
  // purpose: classifyApply() decides Easy vs external afterwards from the
  // same wording, so a false positive here just gets classified "easy" and
  // costs nothing — the risk that matters is missing the click entirely, not
  // over-matching it.
  "[aria-label*='Apply on' i]",
  "a[href*='/jobs/view/'][href*='/apply']",
  ".jobs-s-apply button",
] as const;

export const COMPANY_SELECTORS = [
  ".job-details-jobs-unified-top-card__company-name a",
  ".job-details-jobs-unified-top-card__company-name",
  ".jobs-unified-top-card__company-name",
  "a[data-test-app-aware-link][href*='/company/']",
] as const;

export const TITLE_SELECTORS = [
  ".job-details-jobs-unified-top-card__job-title h1",
  ".job-details-jobs-unified-top-card__job-title",
  ".jobs-unified-top-card__job-title",
  "h1.t-24",
] as const;

export const DESCRIPTION_SELECTORS = [
  ".jobs-description__content",
  "#job-details",
  ".jobs-box__html-content",
  "article.jobs-description__container",
] as const;

export function firstMatch(selectors: readonly string[], root: ParentNode = document): Element | null {
  for (const selector of selectors) {
    const found = root.querySelector(selector);
    if (found) return found;
  }
  return null;
}

export function matchesAny(element: Element, selectors: readonly string[]): boolean {
  return selectors.some((selector) => element.closest(selector) !== null);
}

/**
 * Which apply button was pressed.
 *
 * The two behave nothing alike: Easy Apply opens a modal on the same page and
 * everything stays capturable (Flow 1), while the other one hands the user to
 * the company's own site and the tab may be gone a moment later (Flow 2). The
 * second needs the application saved *before* the navigation, so the two have to
 * be told apart at the moment of the click.
 */
export type ApplyKind = "easy" | "external";

/** Wording LinkedIn puts on the button that leaves the site. */
const EXTERNAL_APPLY_PHRASES = [
  "apply on company",
  "apply on the company",
  "company website",
  "company site",
  "apply externally",
  "apply on employer",
] as const;

/** Everything readable on or around the button, lowercased. */
function applyWording(element: Element): string {
  const button = APPLY_BUTTON_SELECTORS.map((selector) => element.closest(selector)).find(Boolean) ?? element;
  return [
    button.getAttribute("aria-label"),
    button.getAttribute("title"),
    button.textContent,
  ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase()
      .replace(/\s+/g, " ")
      .trim();
}

/**
 * Classifies an apply click. Easy Apply is the default answer, deliberately: it
 * is by far the more common button, and mistaking it for an external apply would
 * write a partial In Progress application for an application that never leaves
 * the page. The reverse mistake costs nothing — Flow 1's own safety net still
 * catches the apply.
 */
export function classifyApply(element: Element): ApplyKind {
  const wording = applyWording(element);
  if (wording.includes("easy apply")) return "easy";
  if (EXTERNAL_APPLY_PHRASES.some((phrase) => wording.includes(phrase))) return "external";

  // No wording to go on: an anchor pointing off LinkedIn, or a button that opens
  // a new tab, is the external apply. LinkedIn's own Easy Apply never does
  // either.
  const anchor = element.closest("a");
  if (anchor instanceof HTMLAnchorElement) {
    if (anchor.target === "_blank") return "external";
    try {
      const host = new URL(anchor.href, window.location.href).hostname;
      if (host !== "" && !host.endsWith("linkedin.com")) return "external";
    } catch {
      // An unparseable href tells us nothing either way.
    }
  }
  return "easy";
}