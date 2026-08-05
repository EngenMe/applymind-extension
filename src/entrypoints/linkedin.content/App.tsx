import { useCallback, useEffect, useRef, useState } from "react";
import Dot from "@/components/Dot";
import { captureJob } from "@/lib/linkedin/extract";
import { attachWatchers, contextFor } from "@/lib/linkedin/watchers";
import { matchedPhrase } from "@/lib/coverletter/keywords";
import { send } from "@/lib/messaging";
import {
  panelUrl,
  postToPanel,
  readEnvelope,
  type FromPanelMessage,
  type ToPanelMessage,
} from "@/lib/panel-messaging";
import { summarise, type QueueSummary } from "@/lib/queue/queue";
import { watchQueue } from "@/lib/queue/storage";

/**
 * Tracking is remembered per tab and resets on the next visit, which
 * sessionStorage gives us exactly — it is scoped to the tab and cleared when
 * the tab closes, and it survives LinkedIn's client-side navigation.
 *
 * It does not survive leaving LinkedIn, which is why Flow 2's handoff to the
 * company's own site goes through chrome.storage.local instead — see
 * lib/tracking/session.ts.
 */
const ACTIVE_KEY = "applymind:active";

const readActive = (): boolean => {
  try {
    return window.sessionStorage.getItem(ACTIVE_KEY) === "1";
  } catch {
    return false;
  }
};

const writeActive = (active: boolean): void => {
  try {
    window.sessionStorage.setItem(ACTIVE_KEY, active ? "1" : "0");
  } catch {
    // Private mode with storage blocked: tracking just does not persist.
  }
};

/**
 * The extension's own origin, used to verify messages actually came from
 * our panel iframe and not some other script on the page.
 */
const PANEL_ORIGIN = new URL(chrome.runtime.getURL("/")).origin;

/**
 * This runs on the real LinkedIn page, so it owns everything that needs
 * direct DOM access: capturing the job, watching for a CV file picked on
 * LinkedIn's own field, and reading cover-letter text/files. None of the
 * actual sidebar UI lives here any more — it's all in the panel iframe,
 * specifically so LinkedIn's own page JavaScript (the Easy Apply modal's
 * focus trap) cannot see or interfere with typing in it. This component
 * just relays what it captures into that iframe over postMessage.
 */
export default function App() {
  const [active, setActive] = useState(readActive);
  const [sync, setSync] = useState<QueueSummary>({ state: "synced", pending: 0, failed: 0 });
  const [panelOpen, setPanelOpen] = useState(false);

  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const panelReady = useRef(false);
  const pendingMessages = useRef<ToPanelMessage[]>([]);

  useEffect(() => {
    void (async () => {
      try {
        setSync(await send({ type: "QUEUE_SUMMARY" }));
      } catch {
        // A summary is a nicety; never worth interrupting the page for it.
      }
    })();
    return watchQueue((entries) => setSync(summarise(entries)));
  }, []);

  const ensurePanel = useCallback((): HTMLIFrameElement => {
    if (iframeRef.current) return iframeRef.current;
    const iframe = document.createElement("iframe");
    iframe.src = panelUrl(window.location.origin);
    iframe.setAttribute("aria-label", "ApplyMind");
    iframe.style.cssText =
        "all: initial; position: fixed; top: 0; right: 0; z-index: 2147483001; width: 380px; height: 100vh; border: 0; background: transparent;";
    document.body.append(iframe);
    iframeRef.current = iframe;
    return iframe;
  }, []);

  const sendToPanel = useCallback(
      (message: ToPanelMessage) => {
        const iframe = ensurePanel();
        if (!panelReady.current || !iframe.contentWindow) {
          pendingMessages.current.push(message);
          return;
        }
        postToPanel(iframe.contentWindow, message, PANEL_ORIGIN);
      },
      [ensurePanel],
  );

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== PANEL_ORIGIN) return;
      const message = readEnvelope<FromPanelMessage>(event);
      if (!message) return;

      if (message.type === "READY") {
        panelReady.current = true;
        const iframe = iframeRef.current;
        const queued = pendingMessages.current;
        pendingMessages.current = [];
        if (iframe?.contentWindow) {
          for (const queuedMessage of queued) postToPanel(iframe.contentWindow, queuedMessage, PANEL_ORIGIN);
        }
      } else if (message.type === "CLOSE") {
        iframeRef.current?.remove();
        iframeRef.current = null;
        panelReady.current = false;
        setPanelOpen(false);
      }
    };

    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  const openPanel = useCallback(
      (freshJob = false) => {
        ensurePanel();
        setPanelOpen(true);
        sendToPanel({ type: "OPEN", job: captureJob(), fresh: freshJob, mode: "create" });
      },
      [ensurePanel, sendToPanel],
  );

  useEffect(() => {
    return attachWatchers({
      onApplyClick: () => {
        if (!active) {
          // The safety net: tracking was off, but an application is happening
          // now, so turn it on rather than miss it.
          setActive(true);
          writeActive(true);
        }
        openPanel(true);
      },
      onExternalApplyClick: () => {
        // Flow 2, steps 2–11. "Apply on company website" opens the company's
        // site in a new tab, so — unlike a same-tab navigation — this LinkedIn
        // page stays exactly where it is. That means the sidebar can open here
        // and now, synchronously, the same way Easy Apply does.
        //
        // This deliberately does not wait for the partial save. The save is a
        // network round trip, and hanging the sidebar off its result made
        // opening the panel depend on the backend being reachable and fast —
        // the user clicked apply, so the sidebar should appear, full stop.
        setActive(true);
        writeActive(true);

        const job = captureJob();
        openPanel(true);

        // The save still happens; when it comes back with an application id,
        // the panel is switched into complete mode against it, so the button
        // finishes that application rather than creating a second one. Until
        // then the panel is already up and showing the job.
        void send({
          type: "START_EXTERNAL_TRACKING",
          application: {
            company_name: job.companyName,
            job_title: job.jobTitle,
            job_description: job.jobDescription,
            job_url: job.jobUrl,
            status: "In Progress",
            applied_at: null,
          },
        })
            .then((result) => {
              if (result.tracked && result.applicationId) {
                sendToPanel({
                  type: "OPEN",
                  job,
                  fresh: false,
                  mode: "complete",
                  applicationId: result.applicationId,
                });
              }
              // Not tracked means the save was queued offline: there is no id to
              // complete against, so the panel stays in create mode and the
              // Save button behaves as it always has.
            })
            .catch(() => {
              // The panel is open regardless; a failed save surfaces through the
              // sync indicator and the dashboard rather than closing it.
            });
      },
      onCVFile: (file) => {
        if (!active) return;
        openPanel();
        sendToPanel({ type: "CV_FILE", file });
      },
      onCoverLetterFile: (file, accepted) => {
        if (!active) return;
        openPanel();
        sendToPanel({ type: "COVER_LETTER_FILE", file, accepted });
      },
      onCoverLetterText: (value) => {
        if (!active || value.trim() === "") return;
        const source = document.activeElement;
        const phrase = source instanceof HTMLElement ? matchedPhrase(contextFor(source)) : null;
        sendToPanel({ type: "COVER_LETTER_TEXT", value, capturedFrom: phrase });
      },
    });
  }, [active, openPanel, sendToPanel]);

  const toggleActive = useCallback(() => {
    setActive((current) => {
      const next = !current;
      writeActive(next);
      if (next) openPanel(false);
      return next;
    });
  }, [openPanel]);

  return (
      <Dot
          active={active}
          sync={sync.state}
          onToggle={toggleActive}
          onOpen={() => openPanel(false)}
          panelOpen={panelOpen}
      />
  );
}