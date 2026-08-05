import { defineBackground } from "wxt/utils/define-background";
import {
  createApplication,
  listCVs,
  matchCV,
  saveCoverLetterFile,
  uploadCV,
} from "../lib/api/backend";
import { isRetryable, serialiseError, type SerialisedError } from "../lib/api/errors";
import { getConfig, isConfigured } from "../lib/config";
import { decodeFile } from "../lib/files";
import type { Message, Reply, SaveResult } from "../lib/messaging";
import { enqueue, clearFailed, flush, summary, type QueueEntry } from "../lib/queue/queue";
import { queueStore } from "../lib/queue/storage";

/**
 * The background worker owns every network call. Two reasons, both load
 * bearing: the API key never enters the LinkedIn page context, and requests
 * made from the extension origin with host permissions are not subject to the
 * page's CORS rules — so the Go API's CORSAllowedOrigins does not need to list
 * linkedin.com for the extension to work.
 */

const RETRY_ALARM = "applymind-retry-queue";

export default defineBackground(() => {
  void chrome.alarms.create(RETRY_ALARM, { periodInMinutes: 1 });
  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === RETRY_ALARM) void drainQueue();
  });

  // Fires in the worker when the browser regains connectivity. The alarm is the
  // backstop for the cases where it does not.
  self.addEventListener("online", () => void drainQueue());

  chrome.runtime.onMessage.addListener((message: Message, _sender, sendResponse) => {
    handle(message)
      .then((data) => sendResponse({ ok: true, data } satisfies Reply<unknown>))
      .catch((error: unknown) =>
        sendResponse({ ok: false, error: serialiseError(error) } satisfies Reply<never>),
      );
    // Keeps the message channel open for the async reply.
    return true;
  });

  void drainQueue();
});

async function handle(message: Message): Promise<unknown> {
  switch (message.type) {
    case "IS_CONFIGURED":
      return { configured: isConfigured(await getConfig()) };
    case "MATCH_CV":
      return matchCV(message.query);
    case "LIST_CVS":
      return listCVs();
    case "UPLOAD_CV":
      return uploadCV(decodeFile(message.file), message.cvId);
    case "SAVE_APPLICATION":
      return save(message);
    case "QUEUE_SUMMARY":
      return summary(queueStore);
    case "RETRY_QUEUE":
      await drainQueue();
      return summary(queueStore);
    case "CLEAR_FAILED":
      await clearFailed(queueStore);
      return summary(queueStore);
  }
}

/**
 * A save the sidebar asked for.
 *
 * Only an unreachable backend goes to the queue — a rejected payload would be
 * rejected identically on every retry, so that comes straight back to the user
 * while the sidebar is still open and the details are still fixable.
 */
async function save(message: Extract<Message, { type: "SAVE_APPLICATION" }>): Promise<SaveResult> {
  try {
    const created = await createApplication(message.application);

    let coverLetterError: SerialisedError | undefined;
    if (message.coverLetterFile) {
      try {
        await saveCoverLetterFile(created.application.id, decodeFile(message.coverLetterFile));
      } catch (error) {
        // The application is saved; only the attachment failed. Reported rather
        // than thrown so the user is not told the whole save came apart.
        coverLetterError = serialiseError(error);
      }
    }
    return { queued: false, created, coverLetterError };
  } catch (error) {
    const serialised = serialiseError(error);
    if (!isRetryable(serialised)) throw serialised;

    await enqueue(queueStore, {
      application: message.application,
      coverLetterFile: message.coverLetterFile,
    });
    return { queued: true };
  }
}

async function sendQueued(entry: QueueEntry): Promise<void> {
  const created = await createApplication(entry.application);
  if (entry.coverLetterFile) {
    await saveCoverLetterFile(created.application.id, decodeFile(entry.coverLetterFile));
  }
}

async function drainQueue(): Promise<void> {
  const config = await getConfig();
  if (!isConfigured(config)) return;
  try {
    await flush(queueStore, async (entry) => {
      try {
        await sendQueued(entry);
      } catch (error) {
        // flush classifies on the serialised shape, so normalise here.
        throw serialiseError(error);
      }
    });
  } catch (error) {
    console.error("applymind: queue flush failed", error);
  }
}
