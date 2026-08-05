import type { CapturedJob } from "./linkedin/extract";

/**
 * The content script and the sidebar panel are two entirely separate
 * documents now — the panel runs inside an <iframe>, in its own genuine
 * browsing context, specifically so LinkedIn's page-level JavaScript
 * (keyboard shortcut handling, the Easy Apply modal's focus trap) cannot
 * see or intercept anything happening inside it. The two sides can only
 * talk via postMessage.
 */

/** Sent from the content script into the panel iframe. */
export type ToPanelMessage =
  | { type: "OPEN"; job: CapturedJob; fresh: boolean }
  | { type: "CV_FILE"; file: File }
  | { type: "COVER_LETTER_FILE"; file: File; accepted: boolean }
  | { type: "COVER_LETTER_TEXT"; value: string; capturedFrom: string | null };

/** Sent from the panel iframe back to the content script. */
export type FromPanelMessage = { type: "READY" } | { type: "CLOSE" };

const CHANNEL = "applymind-panel";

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
