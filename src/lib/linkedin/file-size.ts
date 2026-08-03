/**
 * Parses the size LinkedIn prints next to a saved resume, e.g.
 * "58 KB · Last used on 8/3/2026". This is a *display* value, rounded by
 * LinkedIn — never the exact byte count ApplyMind stored when the file was
 * first uploaded. It is only ever used as an approximate size for Flow 3's
 * Decision 4 (which will usually miss on a rounded value and correctly fall
 * through to the Decision 5 confirmation prompt) — never as a value trusted
 * to be exact.
 */

const UNIT_MULTIPLIERS: Record<string, number> = {
  b: 1,
  kb: 1024,
  mb: 1024 * 1024,
  gb: 1024 * 1024 * 1024,
};

/**
 * Reads the leading "<number> <unit>" from a string like "58 KB · Last used…"
 * and returns an approximate byte count, or null if nothing recognisable is
 * at the start.
 */
export function parseApproxFileSize(text: string): number | null {
  const match = text.trim().match(/^([\d.,]+)\s*(b|kb|mb|gb)\b/i);
  if (!match) return null;

  const amount = Number.parseFloat(match[1]!.replace(/,/g, ""));
  const unit = match[2]!.toLowerCase();
  if (!Number.isFinite(amount) || amount < 0) return null;

  return Math.round(amount * UNIT_MULTIPLIERS[unit]!);
}
