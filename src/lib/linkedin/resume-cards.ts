import { parseApproxFileSize } from "./file-size";
import {
  RESUME_CARD_FILENAME_SELECTOR,
  RESUME_CARD_META_SELECTOR,
  RESUME_CARD_SELECTED_CLASS,
  RESUME_CARD_SELECTOR,
  RESUME_DOWNLOAD_BUTTON_SELECTOR,
  APPLY_MODAL_SELECTORS,
  firstMatch,
} from "./selectors";
import { linkedinRoot } from "./shadow";

/** What can be read off a saved-resume card — never real file bytes. */
export interface ResumeCardInfo {
  filename: string;
  /** LinkedIn's rounded display size in bytes, or null if unparseable. */
  approxSizeBytes: number | null;
}

const text = (element: Element | null): string => (element?.textContent ?? "").trim();

/**
 * Walks up from a resume card to find the nearest enclosing section heading,
 * to tell a "Resume" card apart from a "Cover letter" card — both use the same
 * component. LinkedIn's own section-wrapper class looks build-generated, so
 * this reads the heading text instead of depending on that class name.
 */
function nearestSectionHeading(element: Element): string | null {
  let node: Element | null = element;
  for (let depth = 0; depth < 8 && node; depth += 1) {
    const heading = node.querySelector("h3.t-16.t-bold");
    if (heading) return text(heading).toLowerCase();
    node = node.parentElement;
  }
  return null;
}

export function isResumeSection(element: Element): boolean {
  return nearestSectionHeading(element)?.includes("resume") ?? false;
}

/** Reads the filename and approximate size off one resume card. */
export function readResumeCard(card: Element): ResumeCardInfo | null {
  const filename = text(card.querySelector(RESUME_CARD_FILENAME_SELECTOR));
  if (filename === "") return null;

  const meta = text(card.querySelector(RESUME_CARD_META_SELECTOR));
  return { filename, approxSizeBytes: parseApproxFileSize(meta) };
}

/** The currently `--selected` resume card element within an Easy Apply modal, if any. */
export function selectedResumeCardElement(root: ParentNode = document): Element | null {
  const modal = firstMatch(APPLY_MODAL_SELECTORS, root);
  if (!modal) return null;

  const cards = modal.querySelectorAll(RESUME_CARD_SELECTOR);
  for (const card of Array.from(cards)) {
    if (card.classList.contains(RESUME_CARD_SELECTED_CLASS) && isResumeSection(card)) {
      return card;
    }
  }
  return null;
}

/** The currently `--selected` resume card within an Easy Apply modal, if any. */
export function selectedResumeCard(root: ParentNode = document): ResumeCardInfo | null {
  const card = selectedResumeCardElement(root);
  return card ? readResumeCard(card) : null;
}

/**
 * Clicks the currently selected resume card's own download control, the
 * same trick used when advancing past the resume step: LinkedIn never
 * exposes a saved resume's bytes on its own, so this is the only way to get
 * real bytes for it. Returns whether a card and its download button were
 * both found — the actual bytes arrive later, asynchronously, through the
 * ambry-link click this produces (handled in watchers.ts).
 */
export function downloadSelectedResumeCard(): boolean {
  const card = selectedResumeCardElement(linkedinRoot());
  const downloadButton = card?.querySelector<HTMLElement>(RESUME_DOWNLOAD_BUTTON_SELECTOR);
  downloadButton?.click();
  return Boolean(downloadButton);
}
