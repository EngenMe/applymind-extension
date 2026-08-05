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
  // LinkedIn's newer "SDUI" apply flow (URLs carrying ?openSDUIApplyFlow=true)
  // renders Easy Apply as an <a>, not a <button>, so these are not
  // tag-restricted.
  "[aria-label='Easy Apply to this job']",
  "[aria-label*='Easy Apply' i]",
  "[aria-label*='Apply to' i]",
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
