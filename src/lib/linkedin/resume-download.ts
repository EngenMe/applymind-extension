/**
 * Getting the real bytes of a saved resume without touching disk.
 *
 * Content scripts cannot read a file the browser has already saved to
 * disk — there is no API for that. But LinkedIn's own "Download resume"
 * button works by navigating to a signed, direct-download URL
 * (https://www.linkedin.com/ambry/?x-li-ambry-ep=...&x-ambry-um-filename=...),
 * usually via a briefly-attached <a> element that gets clicked. A real
 * `.click()` call still dispatches a genuine, bubbling click event, so a
 * document-level listener sees it — this reads that href and fetches it
 * directly ourselves, in parallel with whatever native download proceeds.
 */

/** True for the exact family of URLs LinkedIn's resume downloads use. */
export function isAmbryDownloadLink(url: string): boolean {
  try {
    return new URL(url).pathname.includes("/ambry/");
  } catch {
    return false;
  }
}

/**
 * The filename LinkedIn embeds in the URL so the browser's native save
 * dialog shows something sensible. URLSearchParams already URL-decodes it.
 */
export function parseAmbryFilename(url: string): string | null {
  try {
    const value = new URL(url).searchParams.get("x-ambry-um-filename");
    return value && value.trim() !== "" ? value : null;
  } catch {
    return null;
  }
}
