import { storage } from "wxt/utils/storage";

/**
 * Extension configuration. The API key lives in extension local storage and is
 * read only by the background worker — the content script never sees it, so a
 * script on the page cannot lift it out of the page context.
 */
export interface ExtensionConfig {
  apiBaseUrl: string;
  apiKey: string;
}

/**
 * The production backend. Defaulted here so a fresh install works without
 * requiring the popup to be opened first — the popup still overrides this
 * for local development (e.g. http://localhost:PORT) or a future domain
 * change, without needing a rebuild.
 */
const DEFAULT_API_BASE_URL = "https://api.applymind.faroukhasnaoui.tech";

const apiBaseUrlItem = storage.defineItem<string>("local:apiBaseUrl", { fallback: DEFAULT_API_BASE_URL });
const apiKeyItem = storage.defineItem<string>("local:apiKey", { fallback: "" });

export async function getConfig(): Promise<ExtensionConfig> {
  const [apiBaseUrl, apiKey] = await Promise.all([apiBaseUrlItem.getValue(), apiKeyItem.getValue()]);
  return { apiBaseUrl: apiBaseUrl.replace(/\/+$/, ""), apiKey };
}

export async function setConfig(config: ExtensionConfig): Promise<void> {
  await Promise.all([
    apiBaseUrlItem.setValue(config.apiBaseUrl.trim().replace(/\/+$/, "")),
    apiKeyItem.setValue(config.apiKey.trim()),
  ]);
}

export function isConfigured(config: ExtensionConfig): boolean {
  return config.apiBaseUrl !== "" && config.apiKey !== "";
}
