/**
 * Flow 3, Decision 1 and Process A. Some upload widgets and drag-and-drop
 * libraries hand over a File whose bytes cannot be read; that is a normal
 * branch of the tree, not an error, so this reports it rather than throwing.
 */

export interface ReadFileResult {
  /** Lowercase hex SHA-256 of the file content, or null when unreadable. */
  sha256: string | null;
  /** The bytes, kept so an upload can follow without asking the user again. */
  bytes: ArrayBuffer | null;
}

/** Hex-encodes a digest. Separate from readFile so it is testable on its own. */
export function toHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

/** SHA-256 of an already-read buffer. */
export async function sha256Hex(bytes: ArrayBuffer): Promise<string> {
  return toHex(await crypto.subtle.digest("SHA-256", bytes));
}

/**
 * Reads a File and hashes it. Decision 1 = NO comes back as
 * `{ sha256: null, bytes: null }`, which sends the caller down the
 * filename/size fallback path.
 */
export async function readAndHash(file: Blob): Promise<ReadFileResult> {
  try {
    const bytes = await file.arrayBuffer();
    if (bytes.byteLength === 0) {
      return { sha256: null, bytes: null };
    }
    return { sha256: await sha256Hex(bytes), bytes };
  } catch {
    return { sha256: null, bytes: null };
  }
}
