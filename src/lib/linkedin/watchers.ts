import { looksLikeCoverLetterField, isAcceptedCoverLetterFile, type FieldContext } from "../coverletter/keywords";
import { readResumeCard, isResumeSection, selectedResumeCard, selectedResumeCardElement, type ResumeCardInfo } from "./resume-cards";
import { isAmbryDownloadLink, parseAmbryFilename } from "./resume-download";
import {
  APPLY_BUTTON_SELECTORS,
  APPLY_MODAL_SELECTORS,
  ADVANCE_BUTTON_SELECTORS,
  RESUME_CARD_SELECTOR,
  RESUME_DOWNLOAD_BUTTON_SELECTOR,
  matchesAny,
} from "./selectors";
import { linkedinRoot, realTarget } from "./shadow";

/**
 * Page listeners. All three attach once at the document, in the capture phase,
 * so they keep working through LinkedIn's client-side navigation and inside the
 * Easy Apply modal without re-binding anything. LinkedIn renders that modal
 * inside an open shadow root, so every lookup here goes through shadow.ts
 * rather than `document` directly — a plain `document.querySelector` or a
 * raw `event.target` both silently miss anything inside it.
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
  /**
   * Fired when LinkedIn's own "Download resume" flow navigates to its
   * signed direct-download URL. Real bytes, unlike onResumeCard — this is
   * how a previously-saved resume gets into the sidebar the same way a
   * fresh upload does.
   */
  onResumeDownloadLink: (url: string, filenameHint: string | null) => void;
  onCoverLetterFile: (file: File, accepted: boolean) => void;
  onCoverLetterText: (value: string) => void;
}

/** Gathers the wording around a field for the cover-letter keyword check. */
export function contextFor(element: HTMLElement): FieldContext {
  // getRootNode() returns the element's own shadow root when it has one, or
  // document otherwise — always the correct tree to search, regardless of
  // whether this field happens to be shadow-encapsulated.
  const root = element.getRootNode() as ParentNode;
  const id = element.getAttribute("id");
  const labelFor = id ? root.querySelector(`label[for="${CSS.escape(id)}"]`) : null;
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
    const target = realTarget(event);
    if (!target) return;

    // LinkedIn's real download URL, briefly attached as an <a> and clicked —
    // even a programmatic .click() still dispatches a genuine, bubbling
    // click event, so this listener sees it just like a real user click.
    if (target instanceof HTMLAnchorElement && isAmbryDownloadLink(target.href)) {
      watchers.onResumeDownloadLink(target.href, parseAmbryFilename(target.href));
      return;
    }

    if (matchesAny(target, APPLY_BUTTON_SELECTORS)) {
      watchers.onApplyClick();
      return;
    }

    // LinkedIn never fetches a previously-saved resume's bytes on its own —
    // it already has the file server-side and references it by id when the
    // application is submitted. Clicking past the resume step — "Next" on
    // most steps, "Review" on the last one before submitting — is the only
    // reliable moment to ask for it ourselves: trigger the currently-selected
    // card's own download control as a side effect, which produces the real
    // ambry link click the branch above is watching for.
    if (matchesAny(target, ADVANCE_BUTTON_SELECTORS)) {
      const card = selectedResumeCardElement(linkedinRoot());
      const downloadButton = card?.querySelector<HTMLElement>(RESUME_DOWNLOAD_BUTTON_SELECTOR);
      downloadButton?.click();
      // Falls through — Next is not otherwise intercepted, so its own
      // navigation proceeds unaffected.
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
    const target = realTarget(event) as HTMLElement | null;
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
  // default without asking the user to touch anything. Watches both the
  // ordinary document (in case the modal is ever rendered there directly)
  // and, once discovered, the shadow root's own subtree — a body-level
  // observer alone never sees mutations that happen inside a separate
  // shadow tree.
  const seenModals = new WeakSet<Element>();
  const observedShadowRoots = new WeakSet<ShadowRoot>();
  const shadowObservers: MutationObserver[] = [];

  const checkForModal = () => {
    const root = linkedinRoot();
    if (root instanceof ShadowRoot && !observedShadowRoots.has(root)) {
      observedShadowRoots.add(root);
      const shadowObserver = new MutationObserver(checkForModal);
      shadowObserver.observe(root, { childList: true, subtree: true });
      shadowObservers.push(shadowObserver);
    }

    for (const selector of APPLY_MODAL_SELECTORS) {
      const modal = root.querySelector(selector);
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
    for (const shadowObserver of shadowObservers) shadowObserver.disconnect();
  };
}
