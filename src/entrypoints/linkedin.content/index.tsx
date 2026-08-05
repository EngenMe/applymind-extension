import { defineContentScript } from "wxt/utils/define-content-script";
import { createShadowRootUi } from "wxt/utils/content-script-ui/shadow-root";
import { createRoot } from "react-dom/client";
import App from "./App";
import "../../app.css";

/**
 * LinkedIn only for the MVP. The UI mounts inside a shadow root so LinkedIn's
 * stylesheet cannot reach the sidebar and the sidebar's Tailwind cannot leak
 * onto the page.
 */
export default defineContentScript({
  matches: ["https://www.linkedin.com/*"],
  cssInjectionMode: "ui",

  async main(ctx) {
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
        root.render(<App />);

        // LinkedIn's Easy Apply modal implements its own focus trap, which
        // typically listens for focus/keyboard events on `document` and
        // yanks focus back into the modal whenever something outside it
        // gets focused — including our sidebar, since it renders as a
        // separate element on the same page. Stopping these events at the
        // shadow boundary, after our own React tree has already handled
        // them, keeps typing working here without touching the modal at
        // all; it never even sees that these events happened.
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
