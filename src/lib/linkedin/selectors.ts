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

/** The modal LinkedIn opens for Easy Apply — the form fields live inside it. */
export const APPLY_MODAL_SELECTORS = [
  ".jobs-easy-apply-modal",
  "div[data-test-modal][role='dialog']",
  ".artdeco-modal[role='dialog']",
] as const;

/**
 * A saved-resume card inside the Easy Apply modal. LinkedIn shows resumes as a
 * radio-style card list — one is pre-selected by default — rather than a live
 * file input. Selecting one never produces a File object: LinkedIn holds those
 * bytes server-side, so this is a genuinely different capture path from a real
 * upload.
 */
export const RESUME_CARD_SELECTOR = ".jobs-document-upload-redesign-card__container";
export const RESUME_CARD_SELECTED_CLASS = "jobs-document-upload-redesign-card__container--selected";
export const RESUME_CARD_FILENAME_SELECTOR = ".jobs-document-upload-redesign-card__file-name";

/**
 * The line under the filename, e.g. "58 KB · Last used on 8/3/2026". Matches
 * anything starting with a size, since the exact wrapper class looks
 * build-generated and is not safe to depend on.
 */
export const RESUME_CARD_META_SELECTOR = "p.t-12.t-black--light";

/** A resume card's own download control, exactly as LinkedIn labels it. */
export const RESUME_DOWNLOAD_BUTTON_SELECTOR = "[aria-label^='Download resume']";

/**
 * The button that moves past the resume step — usually "Next", but LinkedIn
 * swaps the label to "Review" on the last step before submitting, and
 * possibly other labels on other steps. LinkedIn never fetches a
 * previously-saved resume's bytes on its own — it already has the file
 * server-side and just references it by id — so a click on any of these is
 * the only reliable moment to trigger a real download of whichever resume
 * is currently selected, ourselves, via RESUME_DOWNLOAD_BUTTON_SELECTOR.
 */
export const ADVANCE_BUTTON_SELECTORS = [
  "[data-easy-apply-next-button]",
  "[data-live-test-easy-apply-next-button]",
  "[data-live-test-easy-apply-review-button]",
  "[aria-label='Continue to next step']",
  "[aria-label='Review your application']",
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
