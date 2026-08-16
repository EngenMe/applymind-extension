import { setConfig } from "../config";

/**
 * Confirms a token actually works, then stores it — the same check the popup
 * has always done before saving a pasted one, pulled out so the automatic
 * connect flow (background.ts's onMessageExternal listener) can share it
 * rather than duplicate a second copy that could quietly drift from the first.
 *
 * Storing only happens after the check succeeds, on purpose: a bad token
 * (revoked before this message arrived, wrong API host, whatever) should never
 * overwrite a previously-working connection.
 */
export async function verifyAndConnect(
    apiBaseUrl: string,
    token: string,
): Promise<{ email: string }> {
    const trimmedBase = apiBaseUrl.replace(/\/$/, "");

    let response: Response;
    try {
        response = await fetch(`${trimmedBase}/auth/me`, {
            headers: { Authorization: `Bearer ${token}` },
        });
    } catch {
        throw new Error("Could not reach the API. Check the address and your connection.");
    }

    if (response.status === 401) {
        throw new Error("This token was already revoked or never worked.");
    }
    if (!response.ok) {
        throw new Error(`The API answered ${response.status}. Check the address is the right stage.`);
    }

    const data = (await response.json()) as { user?: { email?: string } };
    await setConfig({ apiBaseUrl: trimmedBase, apiKey: token });
    return { email: data.user?.email ?? "your account" };
}