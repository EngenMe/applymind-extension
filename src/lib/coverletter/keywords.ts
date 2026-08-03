/**
 * Deciding whether a free-text field on a job form is the cover letter.
 *
 * The signal is the wording around the field — its label, placeholder, name and
 * aria-label — not the field itself. Kept as pure string matching so it can be
 * unit tested without a page: the DOM side only has to gather the strings.
 */

/** Phrases that mean "this is where the cover letter goes". */
export const COVER_LETTER_PHRASES = [
  "cover letter",
  "covering letter",
  "motivation",
  "why do you want",
  "why are you interested",
  "message to hiring manager",
  "message to the hiring manager",
  "additional information",
] as const;

/**
 * Phrases that look like a match but are not. "Additional information" is broad
 * enough that it collides with file-upload and consent fields, so those are
 * excluded explicitly rather than by dropping the phrase.
 */
const EXCLUSIONS = [
  "additional information about your file",
  "additional information documents",
  "salary",
  "notice period",
  "referral",
] as const;

// Field `name` attributes use hyphens or underscores where labels use spaces
// ("covering-letter-body"), so those are folded to spaces before matching.
const normalise = (value: string): string =>
  value
    .toLowerCase()
    .replace(/[-_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** The strings worth inspecting around one field, in no particular order. */
export interface FieldContext {
  label?: string | null;
  placeholder?: string | null;
  name?: string | null;
  ariaLabel?: string | null;
  headingAbove?: string | null;
}

/**
 * True when the surrounding wording marks this field as a cover letter. An
 * exclusion anywhere in the context wins over a match, because a false positive
 * silently files the wrong text as what was sent to the employer.
 */
export function looksLikeCoverLetterField(context: FieldContext): boolean {
  const haystack = normalise(
    [context.label, context.placeholder, context.name, context.ariaLabel, context.headingAbove]
      .filter(Boolean)
      .join(" | "),
  );
  if (haystack === "") return false;
  if (EXCLUSIONS.some((phrase) => haystack.includes(phrase))) return false;
  return COVER_LETTER_PHRASES.some((phrase) => haystack.includes(phrase));
}

/** The phrase that matched, for the sidebar's "captured from: …" line. */
export function matchedPhrase(context: FieldContext): string | null {
  if (!looksLikeCoverLetterField(context)) return null;
  const haystack = normalise(
    [context.label, context.placeholder, context.name, context.ariaLabel, context.headingAbove]
      .filter(Boolean)
      .join(" | "),
  );
  return COVER_LETTER_PHRASES.find((phrase) => haystack.includes(phrase)) ?? null;
}

/** Cover letter uploads the backend accepts — checked before we send anything. */
const ACCEPTED_EXTENSIONS = [".pdf", ".docx", ".doc"] as const;

/**
 * Client-side mirror of coverletters.ErrUnsupportedFileType. The service trusts
 * the extension over the browser's claimed MIME type, so this checks the same
 * thing it does: the filename.
 */
export function isAcceptedCoverLetterFile(filename: string): boolean {
  const lower = filename.toLowerCase().trim();
  return ACCEPTED_EXTENSIONS.some((extension) => lower.endsWith(extension));
}
