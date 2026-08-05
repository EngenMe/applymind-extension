import { looksLikeCoverLetterField, isAcceptedCoverLetterFile, type FieldContext } from "../coverletter/keywords";
import { APPLY_BUTTON_SELECTORS, matchesAny } from "./selectors";
import { realTarget } from "./shadow";

/**
 * Page listeners. Attach once at the document, in the capture phase, so
 * they keep working through LinkedIn's client-side navigation and inside
 * the Easy Apply modal without re-binding anything. LinkedIn renders that
 * modal inside an open shadow root, so every click/change target here goes
 * through realTarget() rather than a raw `event.target` — the file input
 * and cover-letter fields live inside it, and a plain `event.target` would
 * see a retargeted shadow host instead of them.
 */

export interface Watchers {
  onApplyClick: () => void;
  onCVFile: (file: File) => void;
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

    if (matchesAny(target, APPLY_BUTTON_SELECTORS)) {
      watchers.onApplyClick();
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

  return () => {
    document.removeEventListener("click", onClick, true);
    document.removeEventListener("change", onChange, true);
  };
}
