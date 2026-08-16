import { defineBackground } from "wxt/utils/define-background";
import {
  checkDuplicate,
  completeApplication,
  createApplication,
  findApplicationByJobURL,
  isGuest,
  listCVs,
  matchCV,
  saveCoverLetterFile,
  saveCoverLetterText,
  updateApplication,
  uploadCV,
} from "@/lib/api/client";
import { verifyAndConnect } from "@/lib/api/connect";
import { isRetryable, serialiseError, type SerialisedError } from "@/lib/api/errors";
import { getConfig, isConfigured } from "@/lib/config";
import { decodeFile } from "@/lib/files";
import type {
  CompleteResult,
  Message,
  Reply,
  SaveResult,
  TrackingStartResult,
  UpdateResult,
} from "@/lib/messaging";
import { enqueue, enqueueComplete, clearFailed, flush, summary, type QueueEntry } from "@/lib/queue/queue";
import { queueStore } from "@/lib/queue/storage";
import { addTracking, pruneTracking, removeTracking } from "@/lib/tracking/session";
import { claimTrackingForTab, trackingStore } from "@/lib/tracking/storage";

/**
 * The background worker owns every network call. Two reasons, both load
 * bearing: the API key never enters the LinkedIn page context, and requests
 * made from the extension origin with host permissions are not subject to the
 * page's CORS rules — so the Go API's CORSAllowedOrigins does not need to list
 * LinkedIn.com for the extension to work.
 *
 * It owns the cross-domain tracking record for a different reason: it is the
 * only side that knows which tab a message came from, and it outlives the
 * navigation that takes the content script away.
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

  chrome.runtime.onMessage.addListener((message: Message, sender, sendResponse) => {
    // dashboard-bridge.content's connect message, intercepted before the
    // typed dispatch below — it isn't part of the Message union in
    // lib/messaging.ts, deliberately, so this one connect-specific shape
    // never has to be threaded through every module that imports that type.
    // Only a content script this extension itself injected can send this;
    // Chrome's internal messaging has no path for an arbitrary web page to
    // reach this listener at all, unlike the external channel this replaced.
    const raw = message as unknown as { __applymindConnect?: boolean; token?: string; apiBaseUrl?: string };
    if (raw?.__applymindConnect) {
      if (!raw.token || !raw.apiBaseUrl) {
        void chrome.storage.local.set({
          connectDebug: { at: new Date().toISOString(), stage: "rejected", reason: "missing token or apiBaseUrl" },
        });
        sendResponse({ ok: false, error: "missing token or apiBaseUrl" });
        return true;
      }

      // Written to storage rather than only logged: a console in a window
      // that closes itself in a second is not something anyone can read in
      // time. This survives the window closing and can be inspected calmly
      // afterwards with chrome.storage.local.get(console.log).
      void chrome.storage.local.set({
        connectDebug: { at: new Date().toISOString(), stage: "received", apiBaseUrl: raw.apiBaseUrl },
      });

      verifyAndConnect(raw.apiBaseUrl, raw.token)
          .then((result) => {
            void chrome.storage.local.set({
              connectDebug: { at: new Date().toISOString(), stage: "connected", email: result.email },
            });
            sendResponse({ ok: true, email: result.email });
          })
          .catch((error: unknown) => {
            const reason = error instanceof Error ? error.message : "connect failed";
            void chrome.storage.local.set({
              connectDebug: { at: new Date().toISOString(), stage: "failed", reason },
            });
            sendResponse({ ok: false, error: reason });
          });
      return true;
    }

    handle(message, sender)
        .then((data) => sendResponse({ ok: true, data } satisfies Reply<unknown>))
        .catch((error: unknown) =>
            sendResponse({ ok: false, error: serialiseError(error) } satisfies Reply<never>),
        );
    // Keeps the message channel open for the async reply.
    return true;
  });

  void drainQueue();
});

async function handle(message: Message, sender: chrome.runtime.MessageSender): Promise<unknown> {
  const tabId = sender.tab?.id ?? null;

  switch (message.type) {
    case "IS_CONFIGURED": {
      const guest = await isGuest();
      return { configured: !guest, guest };
    }
    case "MATCH_CV":
      return matchCV(message.query);
    case "LIST_CVS":
      return listCVs();
    case "UPLOAD_CV":
      return uploadCV(decodeFile(message.file), message.cvId);
    case "SAVE_APPLICATION":
      return save(message);
    case "CHECK_DUPLICATE":
      return checkDuplicate(message.query);
    case "UPDATE_APPLICATION":
      return update(message);
    case "START_EXTERNAL_TRACKING":
      return startExternalTracking(message, tabId);
    case "GET_TRACKING":
      return { tracking: await claimTrackingForTab(tabId) };
    case "CLEAR_TRACKING":
      await forgetTracking(message.applicationId);
      return { cleared: true };
    case "COMPLETE_APPLICATION":
      return complete(message);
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

/**
 * Flow 2, steps 5–11. The user has clicked "Apply on company site" and the
 * browser is about to leave: save what LinkedIn showed us as an In Progress
 * application, then write the handoff record the external site will read.
 *
 * Offline, this is one of the few places the queue cannot fully rescue. The
 * partial save is queued like any other, but without an application id there is
 * nothing for the company's site to attach a CV to, so tracking does not carry
 * over and the user finishes the application unwatched. The record is still
 * created when the queue drains — as an In Progress row in the dashboard, which
 * is exactly what happened.
 */
async function startExternalTracking(
    message: Extract<Message, { type: "START_EXTERNAL_TRACKING" }>,
    tabId: number | null,
): Promise<TrackingStartResult> {
  try {
    const created = await createApplication(message.application);
    const now = Date.now();
    const records = pruneTracking(await trackingStore.read(), now);

    await trackingStore.write(
        addTracking(records, {
          applicationId: created.application.id,
          tabId,
          company: created.application.company_name,
          jobTitle: created.application.job_title,
          jobUrl: created.application.job_url,
          createdAt: now,
        }),
    );

    return { tracked: true, applicationId: created.application.id, queued: false };
  } catch (error) {
    const serialised = serialiseError(error);

    // The posting is already on record: unique(site_id, job_url) rejected the
    // insert. That is the backend working as designed — this is the second time
    // the user has opened this job — but it is not a reason to stop tracking.
    // The application they want to finish already exists, so find it and carry
    // on with it, which is exactly what the user means by clicking apply again.
    //
    // Matched on both the error code and the bare status: this module has never
    // needed to branch on a specific rejection before, so rather than depend on
    // one field of SerialisedError being populated, either signal is enough.
    const rejection = serialised as { code?: string; status?: number };
    if (rejection.code === "job_url_already_saved" || rejection.status === 409) {
      try {
        const existing = await findApplicationByJobURL({
          jobUrl: message.application.job_url,
          company: message.application.company_name,
        });
        if (existing) {
          const now = Date.now();
          const records = pruneTracking(await trackingStore.read(), now);
          await trackingStore.write(
              addTracking(records, {
                applicationId: existing.id,
                tabId,
                company: existing.company_name,
                jobTitle: existing.job_title,
                jobUrl: existing.job_url,
                createdAt: now,
              }),
          );
          return { tracked: true, applicationId: existing.id, queued: false, alreadyExisted: true };
        }
      } catch {
        // The lookup is a recovery path, not a guarantee. Falling through
        // reports the original rejection rather than inventing a new one.
      }
    }

    if (!isRetryable(serialised)) throw serialised;

    await enqueue(queueStore, { application: message.application });
    return { tracked: false, queued: true };
  }
}

/**
 * "Save it anyway" on a job already on record.
 *
 * unique(site_id, job_url) means there can only ever be one row for a posting,
 * which is the constraint that makes this product work — so applying again
 * updates that row with whatever was just captured instead of creating a
 * second. The cover letter replaces the previous one (cover_letters is unique
 * per application), so this is genuinely destructive of the old attachment;
 * everything else is an ordinary edit.
 */
async function update(message: Extract<Message, { type: "UPDATE_APPLICATION" }>): Promise<UpdateResult> {
  const application = await updateApplication(message.applicationId, message.application);

  let coverLetterError: SerialisedError | undefined;
  try {
    if (message.coverLetterFile) {
      await saveCoverLetterFile(message.applicationId, decodeFile(message.coverLetterFile));
    } else if (message.coverLetterText && message.coverLetterText.trim() !== "") {
      await saveCoverLetterText(message.applicationId, message.coverLetterText);
    }
  } catch (error) {
    // The application update already landed; only the attachment failed.
    coverLetterError = serialiseError(error);
  }

  return { application, coverLetterError };
}

/** Flow 2, steps 29–38: finish the application, then forget the handoff. */
async function complete(message: Extract<Message, { type: "COMPLETE_APPLICATION" }>): Promise<CompleteResult> {
  try {
    const completed = await completeApplication(message.applicationId, message.completion);

    let coverLetterError: SerialisedError | undefined;
    if (message.coverLetterFile) {
      try {
        await saveCoverLetterFile(message.applicationId, decodeFile(message.coverLetterFile));
      } catch (error) {
        coverLetterError = serialiseError(error);
      }
    }

    await forgetTracking(message.applicationId);
    return { queued: false, completed, coverLetterError };
  } catch (error) {
    const serialised = serialiseError(error);
    if (!isRetryable(serialised)) throw serialised;

    await enqueueComplete(queueStore, {
      applicationId: message.applicationId,
      completion: message.completion,
      coverLetterFile: message.coverLetterFile,
    });
    // The handoff has done its job either way: the user pressed the button, and
    // the completion is now the queue's problem rather than the tab's. Leaving
    // the record would have the dot offer to complete an application that is
    // already on its way.
    await forgetTracking(message.applicationId);
    return { queued: true };
  }
}

async function forgetTracking(applicationId: string): Promise<void> {
  await trackingStore.write(removeTracking(await trackingStore.read(), applicationId));
}

async function sendQueued(entry: QueueEntry): Promise<void> {
  if (entry.kind === "complete") {
    await completeApplication(entry.applicationId, entry.completion);
    if (entry.coverLetterFile) {
      await saveCoverLetterFile(entry.applicationId, decodeFile(entry.coverLetterFile));
    }
    return;
  }

  const created = await createApplication(entry.application);
  if (entry.coverLetterFile) {
    await saveCoverLetterFile(created.application.id, decodeFile(entry.coverLetterFile));
  }
}

async function drainQueue(): Promise<void> {
  // Guest mode never queues: its calls are local and cannot fail from being
  // offline. Draining would also mean replaying saves against a backend that
  // is not there.
  if (await isGuest()) return;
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