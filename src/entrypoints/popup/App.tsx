import { useEffect, useState } from "react";
import { getConfig, setConfig } from "@/lib/config";

/**
 * Where the extension is connected to an account.
 *
 * Sign in opens the dashboard's connect page with this extension's own
 * callback address attached as ?redirect_uri= — chrome.runtime.getURL() is
 * always available to any extension page, no discovery step needed, unlike
 * the dashboard needing to somehow learn the extension's id the other way
 * around. The dashboard signs in, mints a token, and does one ordinary
 * redirect back to that address with the token in the query string. See
 * entrypoints/oauth-callback/App.tsx for what happens once it lands there.
 */

const CONNECT_PAGE_URL = "https://applymind.dev/connect-extension";

function openConnectWindow() {
    const redirectUri = chrome.runtime.getURL("oauth-callback.html");
    const url = `${CONNECT_PAGE_URL}?redirect_uri=${encodeURIComponent(redirectUri)}`;

    const width = 420;
    const height = 480;
    const left = window.screenX + (window.outerWidth - width) / 2;
    const top = window.screenY + (window.outerHeight - height) / 2;
    window.open(url, "applymind-connect", `width=${width},height=${height},left=${left},top=${top},noopener`);
}

export default function App() {
    const [apiBaseUrl, setApiBaseUrl] = useState("");
    const [token, setToken] = useState("");

    useEffect(() => {
        void getConfig().then((config) => {
            setApiBaseUrl(config.apiBaseUrl);
            setToken(config.apiKey);
        });
    }, []);

    const connected = token.trim() !== "";

    const disconnect = async () => {
        await setConfig({ apiBaseUrl, apiKey: "" });
        setToken("");
    };

    return (
        <div className="w-[320px] bg-paper p-4">
            <p className="font-ledger text-[11px] tracking-[0.18em] text-ink-soft uppercase">ApplyMind</p>
            <h1 className="mt-0.5 mb-3 text-[15px] font-semibold">
                {connected ? "Connected" : "Connect your account"}
            </h1>

            {connected ? (
                <>
                    <p className="text-[12px] leading-relaxed text-ink">
                        Applications you save go to your account. Tracking runs on
                        LinkedIn job pages — look for the dot in the bottom-right corner.
                    </p>
                    <button
                        type="button"
                        onClick={() => void disconnect()}
                        className="mt-4 w-full cursor-pointer rounded-sm border border-rule bg-paper-raised px-3 py-2 text-[13px] hover:border-ink focus-visible:ring-2 focus-visible:ring-stamp focus-visible:outline-none"
                    >
                        Disconnect
                    </button>
                    <p className="mt-2 text-[11px] leading-snug text-ink-soft">
                        Disconnecting goes back to demo mode — nothing leaves this
                        browser until you sign in again.
                    </p>
                </>
            ) : (
                <>
                    <button
                        type="button"
                        onClick={openConnectWindow}
                        className="block w-full cursor-pointer rounded-sm bg-ink px-3 py-2 text-center text-[13px] font-semibold text-paper hover:opacity-90 focus-visible:ring-2 focus-visible:ring-stamp focus-visible:outline-none"
                    >
                        Sign in
                    </button>
                    <p className="mt-2 text-[11px] leading-snug text-ink-soft">
                        Opens a small window. Sign in there and this extension
                        connects automatically.
                    </p>
                </>
            )}
        </div>
    );
}