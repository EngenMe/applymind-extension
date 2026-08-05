import type { CapturedJob } from "./linkedin/extract";

/**
 * The content script and the sidebar panel are two entirely separate
 * documents now — the panel runs inside an <iframe>, in its own genuine
 * browsing context, specifically so LinkedIn's page-level JavaScript
 * (keyboard shortcut handling, the Easy Apply modal's focus trap) cannot
 * see or intercept anything happening inside it. The two sides can only
 * talk via postMessage.
 *
 * Since Phase 13 the parent may be LinkedIn or a company's own application
 * site, so neither side can hard-code the other's origin: the content script
 * puts its origin in the panel's URL, and the panel checks every message
 * against it.
 */

/**
 * What the panel is for on this page. `create` is Flow 1 — nothing is saved
 * yet, the Save button creates the application. `complete` is Flow 2 on the
 * external site — the application already exists as In Progress, and the button
 * finishes it.
 */
export type PanelMode = "create" | "complete";

/** Sent from the content script into the panel iframe. */
export type ToPanelMessage =
    | { type: "OPEN"; job: CapturedJob; fresh: boolean; mode: PanelMode; applicationId?: string }
    | { type: "CV_FILE"; file: File }
    | { type: "COVER_LETTER_FILE"; file: File; accepted: boolean }
    | { type: "COVER_LETTER_TEXT"; value: string; capturedFrom: string | null };

/** Sent from the panel iframe back to the content script. */
export type FromPanelMessage =
    | { type: "READY" }
    | { type: "CLOSE" }
    /** The application is finished: the dot can go back to grey and stop guarding the tab. */
    | { type: "COMPLETED"; applicationId: string; queued: boolean };

const CHANNEL = "applymind-panel";

/** The query parameter carrying the host page's origin into the panel document. */
export const PARENT_ORIGIN_PARAM = "parent";

/** The panel URL for a given page. Only our own content script builds this. */
export function panelUrl(parentOrigin: string): string {
  const url = new URL(chrome.runtime.getURL("/panel.html"));
  url.searchParams.set(PARENT_ORIGIN_PARAM, parentOrigin);
  return url.toString();
}

/** The origin the panel will accept messages from, read from its own URL. */
export function parentOriginFromLocation(search: string = window.location.search): string | null {
  const value = new URLSearchParams(search).get(PARENT_ORIGIN_PARAM);
  if (!value) return null;
  try {
    // Normalising through URL keeps a malformed value from ever matching an
    // event origin, rather than being compared as a raw string.
    return new URL(value).origin;
  } catch {
    return null;
  }
}

interface Envelope<T> {
  channel: typeof CHANNEL;
  payload: T;
}

export function postToPanel(target: Window, message: ToPanelMessage, targetOrigin: string): void {
  target.postMessage({ channel: CHANNEL, payload: message } satisfies Envelope<ToPanelMessage>, targetOrigin);
}

export function postToContentScript(message: FromPanelMessage, targetOrigin: string): void {
  window.parent.postMessage({ channel: CHANNEL, payload: message } satisfies Envelope<FromPanelMessage>, targetOrigin);
}

/** Unwraps a MessageEvent, returning null for anything not from us. */
export function readEnvelope<T>(event: MessageEvent): T | null {
  const data = event.data as Envelope<T> | undefined;
  if (!data || data.channel !== CHANNEL) return null;
  return data.payload;
}