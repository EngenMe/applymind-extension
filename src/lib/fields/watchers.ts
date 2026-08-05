import { looksLikeCoverLetterField, isAcceptedCoverLetterFile, type FieldContext } from "../coverletter/keywords";
// realTarget lives under lib/linkedin only because that is where shadow DOM
// first bit us; nothing in it is LinkedIn-specific, and Greenhouse and Workday
// both render parts of their forms inside shadow roots too.
import { realTarget } from "../linkedin/shadow";

/**
 * Watching for the two things worth capturing on any application form: the CV
 * file that was attached, and the cover letter — typed or uploaded.
 *
 * None of this knows which site it is running on. LinkedIn adds its own
 * apply-button click handling on top (lib/linkedin/watchers.ts); the external
 * site needs only what is here, because by the time the user reaches it the
 * application already exists and the apply click has happened.
 *
 * Listeners attach once at the document in the capture phase, so they keep
 * working through client-side navigation and inside modals without re-binding.
 */

export interface FieldWatchers {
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
 * LinkedIn labels its CV field "Resume"/"CV" and so do most ATS forms; anything
 * whose wording says cover letter is treated as one, and everything else is
 * assumed to be the CV, which is the far more common field.
 */
function isCoverLetterInput(input: HTMLInputElement): boolean {
    return looksLikeCoverLetterField(contextFor(input));
}

/** Handles one change event. Exported for the LinkedIn watcher to reuse. */
export function handleFieldChange(event: Event, watchers: FieldWatchers): void {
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
}

/** Attaches the change listener. Returns the detach function. */
export function attachFieldWatchers(watchers: FieldWatchers): () => void {
    const onChange = (event: Event) => handleFieldChange(event, watchers);
    document.addEventListener("change", onChange, true);
    return () => document.removeEventListener("change", onChange, true);
}