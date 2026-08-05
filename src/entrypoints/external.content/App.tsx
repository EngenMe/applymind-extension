import { useCallback, useEffect, useRef, useState } from "react";
import Dot from "@/components/Dot";
import { captureExternalJob, mergeCapturedJob } from "@/lib/external/extract";
import { attachFieldWatchers, contextFor } from "@/lib/fields/watchers";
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
import type { TrackingRecord } from "@/lib/tracking/session";

const PANEL_ORIGIN = new URL(chrome.runtime.getURL("/")).origin;

/**
 * The extension on a company's own application site.
 *
 * Almost everything here mirrors the LinkedIn content script, with two
 * differences that come straight out of Flow 2. The dot starts green rather
 * than grey — there is no "start tracking" decision to make, because the user
 * already made it on LinkedIn and this page is a continuation of that
 * application (step 17). And the sidebar's button finishes an application that
 * already exists rather than creating one.
 */
export default function App({ tracking }: { tracking: TrackingRecord }) {
    const [sync, setSync] = useState<QueueSummary>({ state: "synced", pending: 0, failed: 0 });
    const [completed, setCompleted] = useState(false);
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

    /**
     * What the sidebar shows: the job as LinkedIn recorded it, with anything it
     * missed filled in from this page. The application already exists, so this is
     * for the user to recognise rather than to edit.
     */
    const currentJob = useCallback(
        () =>
            mergeCapturedJob(
                { companyName: tracking.company, jobTitle: tracking.jobTitle, jobUrl: tracking.jobUrl },
                captureExternalJob(),
            ),
        [tracking],
    );

    // Never "fresh": on LinkedIn a new apply click starts a new application and
    // clears the panel, but here there is only ever the one application, and
    // clearing would throw away the CV match this page has already produced.
    const openPanel = useCallback(
        () => {
            ensurePanel();
            setPanelOpen(true);
            sendToPanel({
                type: "OPEN",
                job: currentJob(),
                fresh: false,
                mode: "complete",
                applicationId: tracking.applicationId,
            });
        },
        [currentJob, ensurePanel, sendToPanel, tracking.applicationId],
    );

    // Flow 2, step 17: the same "land on the page, see the job" moment Easy
    // Apply gives on LinkedIn. Without this the sidebar only appears once the
    // user notices a CV field or clicks the dot themselves, which on an
    // unfamiliar ATS page is easy to miss entirely.
    useEffect(() => {
        // eslint-disable-next-line no-console
        console.log("applymind: external site mounted, auto-opening panel for", tracking);
        openPanel();
        // Intentionally once per mount: `tracking` is fixed for the lifetime of
        // this component instance — a different tracking record means a fresh
        // page load and a fresh mount — so depending on openPanel's identity here
        // would reopen the panel on every unrelated re-render.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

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
            } else if (message.type === "COMPLETED") {
                // Flow 2, step 39: the dot goes back to grey and the tab is free to go.
                setCompleted(true);
            }
        };

        window.addEventListener("message", onMessage);
        return () => window.removeEventListener("message", onMessage);
    }, []);

    useEffect(() => {
        if (completed) return;

        return attachFieldWatchers({
            onCVFile: (file) => {
                openPanel();
                sendToPanel({ type: "CV_FILE", file });
            },
            onCoverLetterFile: (file, accepted) => {
                openPanel();
                sendToPanel({ type: "COVER_LETTER_FILE", file, accepted });
            },
            onCoverLetterText: (value) => {
                if (value.trim() === "") return;
                const source = document.activeElement;
                const phrase = source instanceof HTMLElement ? matchedPhrase(contextFor(source)) : null;
                sendToPanel({ type: "COVER_LETTER_TEXT", value, capturedFrom: phrase });
            },
        });
    }, [completed, openPanel, sendToPanel]);

    /**
     * The one prompt before the tab is lost.
     *
     * Browsers only allow the generic "Leave site?" dialog here — the wording is
     * the browser's and cannot be replaced, and no request can be made after the
     * user chooses. So this only asks; it never completes the application on the
     * way out. Leaving anyway is not a loss: the application stays In Progress in
     * the dashboard, exactly as it is, and can be finished there.
     */
    useEffect(() => {
        if (completed) return;

        const onBeforeUnload = (event: BeforeUnloadEvent) => {
            event.preventDefault();
            // Legacy browsers require a returnValue to raise the dialog at all.
            event.returnValue = "";
        };

        window.addEventListener("beforeunload", onBeforeUnload);
        return () => window.removeEventListener("beforeunload", onBeforeUnload);
    }, [completed]);

    const stopTracking = useCallback(() => {
        setCompleted(true);
        iframeRef.current?.remove();
        iframeRef.current = null;
        panelReady.current = false;
        setPanelOpen(false);
        void send({ type: "CLEAR_TRACKING", applicationId: tracking.applicationId }).catch(() => {
            // Nothing to do: the record ages out on its own.
        });
    }, [tracking.applicationId]);

    return (
        <Dot
            active={!completed}
            sync={sync.state}
            onToggle={() => openPanel()}
            onOpen={() => openPanel()}
            panelOpen={panelOpen}
            labels={{
                active: `Finishing your ${tracking.company} application. Click to open.`,
                idle: "This application is complete.",
            }}
            actions={
                completed
                    ? []
                    : [
                        { label: "Mark as complete…", onSelect: () => openPanel() },
                        { label: "Stop tracking this page", onSelect: stopTracking },
                    ]
            }
        />
    );
}