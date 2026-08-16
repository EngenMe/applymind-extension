import { useEffect, useState } from "react";

/**
 * Where the dashboard sends the browser back to, once it has minted a token.
 *
 * This is a real extension page — chrome-extension://{id}/oauth-callback.html
 * — not a script injected into someone else's origin. That's the whole point
 * of this design: reading window.location.search here is reading this page's
 * own URL, and chrome.runtime.sendMessage here is this extension's own page
 * talking to its own background worker, the same internal channel every
 * other feature (saving an application, listing CVs) already uses without
 * incident. Nothing about getting the token from the dashboard to here
 * depends on any cross-context browser mechanism at all — it's an ordinary
 * top-level navigation with a query string, which has no equivalent to
 * "silently fails with no error" the way the content-script approach did.
 */

type Stage = { state: "connecting" } | { state: "done"; email: string } | { state: "error"; message: string };

interface ConnectResponse {
    ok: boolean;
    email?: string;
    error?: string;
}

export default function App() {
    const [stage, setStage] = useState<Stage>({ state: "connecting" });

    useEffect(() => {
        const params = new URLSearchParams(window.location.search);
        const token = params.get("token");
        const apiBaseUrl = params.get("apiBaseUrl");

        console.log("[applymind] oauth-callback loaded", { url: window.location.href, token: Boolean(token), apiBaseUrl });

        if (!token || !apiBaseUrl) {
            setStage({ state: "error", message: "No token was included in the redirect." });
            return;
        }

        chrome.runtime.sendMessage(
            { __applymindConnect: true, token, apiBaseUrl },
            (response: ConnectResponse | undefined) => {
                console.log("[applymind] oauth-callback got response", response, chrome.runtime.lastError);
                if (chrome.runtime.lastError || !response) {
                    setStage({
                        state: "error",
                        message: chrome.runtime.lastError?.message ?? "The extension did not respond.",
                    });
                    return;
                }
                if (!response.ok) {
                    setStage({ state: "error", message: response.error ?? "The extension refused the token." });
                    return;
                }
                setStage({ state: "done", email: response.email ?? "your account" });
                window.setTimeout(() => window.close(), 1000);
            },
        );
    }, []);

    return (
        <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-paper p-6 text-center">
            <p className="font-ledger text-[11px] tracking-[0.18em] text-ink-soft uppercase">ApplyMind</p>

            {stage.state === "connecting" && <p className="text-[13px] text-ink-soft">Connecting…</p>}
            {stage.state === "done" && (
                <p className="text-[13px] text-ink">
                    Connected as <strong>{stage.email}</strong>. This window will close itself.
                </p>
            )}
            {stage.state === "error" && (
                <p className="text-[13px] text-fault" role="alert">
                    {stage.message}
                </p>
            )}
        </div>
    );
}