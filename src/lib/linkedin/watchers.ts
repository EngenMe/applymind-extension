import { attachFieldWatchers, contextFor, type FieldWatchers } from "../fields/watchers";
import { APPLY_BUTTON_SELECTORS, classifyApply, matchesAny } from "./selectors";
import { realTarget } from "./shadow";

/**
 * Page listeners. Attach once at the document, in the capture phase, so
 * they keep working through LinkedIn's client-side navigation and inside
 * the Easy Apply modal without re-binding anything. LinkedIn renders that
 * modal inside an open shadow root, so every click target here goes through
 * realTarget() rather than a raw `event.target` — a plain `event.target`
 * would see a retargeted shadow host instead of the button.
 *
 * The field half of this (CV file, cover letter file, cover letter text) moved
 * to lib/fields/watchers.ts in Phase 13, because the external company site
 * needs exactly the same detection and none of the LinkedIn-specific parts.
 */

// contextFor is re-exported so callers that read a field's wording — App.tsx,
// for the "captured from:" line — do not have to know it moved.
export { contextFor };

export interface Watchers extends FieldWatchers {
  /** Easy Apply: the modal opens, the page stays, Flow 1 continues. */
  onApplyClick: () => void;
  /**
   * "Apply on company site": the browser is about to leave for an external
   * domain. Flow 2 saves a partial application here, before the navigation,
   * because after it this content script no longer exists.
   */
  onExternalApplyClick: () => void;
}

export function attachWatchers(watchers: Watchers): () => void {
  const onClick = (event: Event) => {
    const target = realTarget(event);
    if (!target) return;
    if (!matchesAny(target, APPLY_BUTTON_SELECTORS)) return;

    if (classifyApply(target) === "external") {
      watchers.onExternalApplyClick();
    } else {
      watchers.onApplyClick();
    }
  };

  document.addEventListener("click", onClick, true);
  const detachFields = attachFieldWatchers(watchers);

  return () => {
    document.removeEventListener("click", onClick, true);
    detachFields();
  };
}