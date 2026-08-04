import { defineConfig } from "wxt";
import tailwindcss from "@tailwindcss/vite";

// Firefox and Chrome from one codebase. Everything that touches the network
// runs in the background worker, so the API key never enters the LinkedIn page
// context and requests are not subject to the page's origin for CORS.
export default defineConfig({
  modules: ["@wxt-dev/module-react"],
  srcDir: "src",
  manifest: {
    name: "ApplyMind",
    description: "Tracks which CV and cover letter you sent to every job.",
    permissions: ["storage", "alarms", "declarativeNetRequestWithHostAccess"],
    // The backend host. api.applymind.faroukhasnaoui.tech is the production
    // domain; the execute-api wildcard and localhost stay for local/staging
    // testing against a raw API Gateway URL without needing to edit this list.
    // linkedin.com is here specifically for declarativeNetRequestWithHostAccess
    // (stripping the resume download's forced-save response header) — the
    // content script itself only needs the `matches` entry in the content
    // script config, not a host permission, to be injected.
    host_permissions: [
      "https://api.applymind.faroukhasnaoui.tech/*",
      "https://*.execute-api.*.amazonaws.com/*",
      "http://localhost/*",
      "https://www.linkedin.com/*",
    ],
    action: { default_title: "ApplyMind" },
    browser_specific_settings: {
      gecko: { id: "applymind@example.com", strict_min_version: "115.0" },
    },
  },
  vite: () => ({ plugins: [tailwindcss()] }),
});
