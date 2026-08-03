import { looksLikeCoverLetterField, isAcceptedCoverLetterFile, type FieldContext } from "../coverletter/keywords";
import { readResumeCard, isResumeSection, selectedResumeCard, type ResumeCardInfo } from "./resume-cards";
import { APPLY_BUTTON_SELECTORS, APPLY_MODAL_SELECTORS, RESUME_CARD_SELECTOR, matchesAny } from "./selectors";

/**
 * Page listeners. All three attach once at the document, in the capture phase,
 * so they keep working through LinkedIn's client-side navigation and inside the
 * Easy Apply modal without re-binding anything.
 */

export interface Watchers {
  onApplyClick: () => void;
  onCVFile: (file: File) => void;
  /**
   * Fired when the user picks a saved resume card in the Easy Apply modal —
   * including LinkedIn's own default pre-selected card, which fires no click
   * or change event at all. There is never a File for this: LinkedIn holds
   * those bytes server-side.
   */
  onResumeCard: (info: ResumeCardInfo) => void;
  onCoverLetterFile: (file: File, accepted: boolean) => void;
  onCoverLetterText: (value: string) => void;
}

/** Gathers the wording around a field for the cover-letter keyword check. */
export function contextFor(element: HTMLElement): FieldContext {
  const id = element.getAttribute("id");
  const labelFor = id ? document.querySelector(`label[for="${CSS.escape(id)}"]`) : null;
  const wrappingLabel = element.closest("label");
  const group = element.closest("[data-test-form-element], .fb-dash-form-element, fieldset, div");

  return {
    label: (labelFor ?? wrappingLabel)?.textContent ?? null,
    placeholder: element.getAttribute("placeholder"),
    name: element.getAttribute("name"),
    ariaLabel: element.getAttribute("aria-label") ?? element.getAttribute("aria-labelledby"),
    headingAbove: group?.querySelector("label, legend, h2, h3, h4")?.textContent ?? null,
  };
}

/**
 * Whether a file input is asking for the cover letter rather than the CV.
 * LinkedIn labels its CV field "Resume"/"CV"; anything whose wording says cover
 * letter is treated as one, and everything else is assumed to be the CV, which
 * is the far more common field.
 */
function isCoverLetterInput(input: HTMLInputElement): boolean {
  return looksLikeCoverLetterField(contextFor(input));
}

export function attachWatchers(watchers: Watchers): () => void {
  const onClick = (event: Event) => {
    const target = event.target as Element | null;
    if (!target) return;

    if (matchesAny(target, APPLY_BUTTON_SELECTORS)) {
      watchers.onApplyClick();
      return;
    }

    // Switching between saved resume cards is a click, not a form `change` —
    // the card is a styled div, not a native control.
    const card = target.closest(RESUME_CARD_SELECTOR);
    if (card && isResumeSection(card)) {
      const info = readResumeCard(card);
      if (info) watchers.onResumeCard(info);
    }
  };

  const onChange = (event: Event) => {
    const target = event.target as HTMLElement | null;
    if (!target) return;

    if (target instanceof HTMLInputElement && target.type === "file") {
      const file = target.files?.[0];
      if (!file) return;
      if (isCoverLetterInput(target)) {
        watchers.onCoverLetterFile(file, isAcceptedCoverLetterFile(file.name));
      } else {
        watchers.onCVFile(file);
      }
      return;
    }

    if (target instanceof HTMLTextAreaElement && looksLikeCoverLetterField(contextFor(target))) {
      // Captured at change rather than on every keystroke: this is what the user
      // settled on, which is what was actually sent.
      watchers.onCoverLetterText(target.value);
    }
  };

  document.addEventListener("click", onClick, true);
  document.addEventListener("change", onChange, true);

  // LinkedIn pre-selects a resume card the instant the modal opens, with no
  // click and no event of any kind — this is the only way to catch that
  // default without asking the user to touch anything.
  const seenModals = new WeakSet<Element>();
  const checkForModal = () => {
    for (const selector of APPLY_MODAL_SELECTORS) {
      const modal = document.querySelector(selector);
      if (modal && !seenModals.has(modal)) {
        seenModals.add(modal);
        const info = selectedResumeCard(modal);
        if (info) watchers.onResumeCard(info);
      }
    }
  };
  const observer = new MutationObserver(checkForModal);
  observer.observe(document.body, { childList: true, subtree: true });
  checkForModal();

  return () => {
    document.removeEventListener("click", onClick, true);
    document.removeEventListener("change", onChange, true);
    observer.disconnect();
  };
}
