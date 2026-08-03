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
        return root;
      },
      onRemove(root) {
        root?.unmount();
      },
    });

    ui.mount();
  },
});
