import { defineConfig } from "wxt";
import tailwindcss from "@tailwindcss/vite";

// Firefox and Chrome from one codebase. Everything that touches the network
// runs in the background worker, so the API key never enters the LinkedIn page
// context, and requests are not subject to the page's origin for CORS.
export default defineConfig({
  modules: ["@wxt-dev/module-react"],
  srcDir: "src",
  // Without this, `wxt dev` launches a fresh, throwaway browser profile every
  // run — chrome.storage.local (where the popup saves the API key) lives
  // inside that profile, so a new one each time means re-entering the key
  // every session. Pointing at a fixed directory and keeping changes makes
  // dev mode behave like a real installed extension: configure once, it
  // persists. `.wxt/` is already git-ignored, so this directory never gets
  // committed.
  webExt: {
    chromiumProfile: "./.wxt/chrome-profile",
    keepProfileChanges: true,
  },
  manifest: {
    name: "ApplyMind",
    description: "Tracks which CV and cover letter you sent to every job.",
    permissions: ["storage", "alarms"],
    // The backend host. api.applymind.faroukhasnaoui.tech is the production
    // domain; the execute-api wildcard and localhost stay for local/staging
    // testing against a raw API Gateway URL without needing to edit this list.
    host_permissions: [
      "https://api.applymind.faroukhasnaoui.tech/*",
      "https://*.execute-api.*.amazonaws.com/*",
      "http://localhost/*",
    ],
    // The panel page is loaded into an <iframe> by the content script — a
    // web page cannot load an extension page inside a frame unless it is
    // explicitly listed here. chunks/* and assets/* cover the panel's JS
    // and CSS bundles, whose filenames are content-hashed and change on
    // every build.
    //
    // <all_urls> rather than just LinkedIn since Phase 13: an application
    // begun on LinkedIn finishes on whichever site the company happens to
    // use — Greenhouse, Lever, Workday, an in-house careers page — and there
    // is no list of those that would not go stale. The external content
    // script that loads this frame exits immediately unless a handoff record
    // is waiting for the tab, so on every other page nothing is injected and
    // this entry is never reached.
    web_accessible_resources: [
      {
        resources: ["panel.html", "oauth-callback.html", "chunks/*", "assets/*"],
        matches: ["<all_urls>"],
      },
    ],
    action: { default_title: "ApplyMind" },
    browser_specific_settings: {
      gecko: { id: "applymind@example.com", strict_min_version: "115.0" },
    },
  },
  vite: () => ({ plugins: [tailwindcss()] }),
});