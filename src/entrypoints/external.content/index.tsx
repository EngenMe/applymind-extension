import { defineContentScript } from "wxt/utils/define-content-script";
import { createShadowRootUi } from "wxt/utils/content-script-ui/shadow-root";
import { createRoot } from "react-dom/client";
import App from "./App";
import { send } from "@/lib/messaging";
import "../../app.css";

/**
 * The company's own application site — Flow 2, step 14.
 *
 * This matches every URL, because the destination of "Apply on company site" is
 * whatever ATS that company happens to use and no list of those stays accurate.
 * What keeps that from being intrusive is the first thing it does: ask the
 * background worker whether this tab has an application in progress. On every
 * ordinary page the answer is no, and this script returns before rendering
 * anything, touching the DOM, or attaching a single listener.
 *
 * LinkedIn is excluded so this and the LinkedIn script never both mount.
 */

/**
 * Polls the background worker for a handoff record rather than checking once.
 *
 * The click that gets here is a plain `<a target="_blank">`, so the browser
 * opens this tab the instant it's clicked — entirely outside our JavaScript.
 * The LinkedIn tab's partial save is a network round trip (POST /applications)
 * that has not necessarily finished by the time this page has loaded, especially
 * on a fast static ATS page. A single GET_TRACKING call right away would very
 * often run before chrome.storage.local has anything in it. Polling for a few
 * seconds gives that save time to land.
 */
async function waitForTracking(attempts = 20, delayMs = 300) {
    for (let attempt = 0; attempt < attempts; attempt++) {
        try {
            const { tracking } = await send({ type: "GET_TRACKING" });
            if (tracking) return tracking;
        } catch {
            // The worker was asleep or the extension is reloading — try again
            // rather than giving up on the first hiccup.
        }
        await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
    return null;
}

/**
 * Hosts that are never a job application, however the tab was opened.
 *
 * ApplyMind's own pages are here because the demo banner links to the login
 * page in a new tab — which, without this, looks exactly like the redirect to a
 * company's site and gets claimed by the waiting handoff record. The dot then
 * follows the user onto their own dashboard, which is both wrong and slightly
 * absurd.
 */
const NEVER_TRACKED = [
    "applymind.faroukhasnaoui.tech",
    "api.applymind.faroukhasnaoui.tech",
    "localhost",
] as const;

const isNeverTracked = (hostname: string): boolean => {
    const host = hostname.replace(/^www\./, "").toLowerCase();
    return NEVER_TRACKED.some((blocked) => host === blocked || host.endsWith(`.${blocked}`));
};

export default defineContentScript({
    matches: ["<all_urls>"],
    excludeMatches: ["https://www.linkedin.com/*", "https://linkedin.com/*"],
    cssInjectionMode: "ui",
    runAt: "document_idle",

    async main(ctx) {
        // Ad frames and embedded widgets are not where anybody applies for a job.
        if (window.top !== window.self) return;

        // Checked before the tracking lookup, so our own pages never even claim the
        // handoff record — claiming it would rebind it to this tab and strand the
        // application the user is actually in the middle of.
        if (isNeverTracked(window.location.hostname)) return;

        const tracking = await waitForTracking();
        if (!tracking) return;

        const ui = await createShadowRootUi(ctx, {
            name: "applymind-ui",
            position: "overlay",
            anchor: "body",
            append: "last",
            onMount(container) {
                const host = document.createElement("div");
                host.className = "am-root";
                container.append(host);
                const root = createRoot(host);
                root.render(<App tracking={tracking} />);

                // ATS forms run their own keyboard and focus handling, and some of them
                // trap focus inside a step of the form exactly the way LinkedIn's Easy
                // Apply modal does. Stopping these events at the shadow boundary, after
                // our own React tree has handled them, keeps typing working in the
                // sidebar without the page ever seeing that it happened.
                const isolate = (event: Event) => event.stopPropagation();
                const isolatedEvents = ["keydown", "keyup", "keypress", "input", "focusin", "focusout"];
                for (const type of isolatedEvents) {
                    container.addEventListener(type, isolate);
                }

                return { root, container, isolate, isolatedEvents };
            },
            onRemove(mounted) {
                mounted?.root.unmount();
                for (const type of mounted?.isolatedEvents ?? []) {
                    mounted?.container.removeEventListener(type, mounted.isolate);
                }
            },
        });

        ui.mount();
    },
});