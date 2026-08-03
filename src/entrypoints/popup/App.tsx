import { useEffect, useState } from "react";
import { getConfig, setConfig } from "../../lib/config";

/**
 * Where the API key is entered. The key is stored in extension local storage
 * and read only by the background worker.
 */
export default function App() {
  const [apiBaseUrl, setApiBaseUrl] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    void getConfig().then((config) => {
      setApiBaseUrl(config.apiBaseUrl);
      setApiKey(config.apiKey);
    });
  }, []);

  const save = async () => {
    await setConfig({ apiBaseUrl, apiKey });
    setSaved(true);
    window.setTimeout(() => setSaved(false), 2000);
  };

  const field =
    "mt-1 w-full rounded-sm border border-rule bg-paper-raised px-2 py-1.5 font-ledger text-[12px] focus-visible:border-ink focus-visible:outline-none";
  const label = "font-ledger text-[11px] uppercase tracking-[0.14em] text-ink-soft";

  return (
    <div className="w-[320px] bg-paper p-4">
      <p className="font-ledger text-[11px] tracking-[0.18em] text-ink-soft uppercase">ApplyMind</p>
      <h1 className="mt-0.5 mb-3 text-[15px] font-semibold">Connect to your backend</h1>

      <label className={label} htmlFor="am-url">
        API address
      </label>
      <input
        id="am-url"
        value={apiBaseUrl}
        onChange={(event) => setApiBaseUrl(event.target.value)}
        placeholder="https://….execute-api.eu-west-1.amazonaws.com/prod"
        className={field}
      />

      <label className={`${label} mt-3 block`} htmlFor="am-key">
        API key
      </label>
      <input
        id="am-key"
        type="password"
        value={apiKey}
        onChange={(event) => setApiKey(event.target.value)}
        className={field}
      />

      <button
        type="button"
        onClick={() => void save()}
        className="mt-4 w-full cursor-pointer rounded-sm bg-ink px-3 py-2 text-[13px] font-semibold text-paper focus-visible:ring-2 focus-visible:ring-stamp focus-visible:outline-none"
      >
        {saved ? "Saved" : "Save"}
      </button>

      <p className="mt-3 text-[11px] leading-snug text-ink-soft">
        Tracking runs on LinkedIn job pages. Look for the dot in the bottom-right corner.
      </p>
    </div>
  );
}
