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
export default defineContentScript({
    matches: ["<all_urls>"],
    excludeMatches: ["https://www.linkedin.com/*", "https://linkedin.com/*"],
    cssInjectionMode: "ui",
    runAt: "document_idle",

    async main(ctx) {
        // Ad frames and embedded widgets are not where anybody applies for a job.
        if (window.top !== window.self) return;

        let tracking;
        try {
            ({ tracking } = await send({ type: "GET_TRACKING" }));
        } catch {
            // The worker was asleep or the extension is reloading: no tracking to
            // resume, and this page is none of our business.
            return;
        }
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