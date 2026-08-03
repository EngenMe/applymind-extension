/**
 * File bytes have to cross two boundaries that only carry structured-clone-safe
 * data reliably across browsers: content script → background message passing,
 * and chrome.storage.local for the offline queue. Base64 is the cheapest thing
 * that survives both.
 */

export interface EncodedFile {
  filename: string;
  contentType: string;
  base64: string;
}

export function bytesToBase64(bytes: ArrayBuffer): string {
  const view = new Uint8Array(bytes);
  let binary = "";
  // Chunked: String.fromCharCode(...view) blows the argument limit on a CV-sized array.
  const chunk = 0x8000;
  for (let index = 0; index < view.length; index += chunk) {
    binary += String.fromCharCode(...view.subarray(index, index + chunk));
  }
  return btoa(binary);
}

// Typed arrays are generic over their backing buffer as of TS 5.7's lib.dom;
// an unparameterised `Uint8Array` return type widens to `Uint8Array<ArrayBufferLike>`,
// which `new File([...])` (typed as BlobPart) then rejects. Pinning the
// parameter keeps the actual ArrayBuffer-backed value visible to callers.
export function base64ToBytes(base64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

export async function encodeFile(file: File, bytes?: ArrayBuffer): Promise<EncodedFile> {
  const buffer = bytes ?? (await file.arrayBuffer());
  return {
    filename: file.name,
    contentType: file.type || "application/octet-stream",
    base64: bytesToBase64(buffer),
  };
}

export function decodeFile(encoded: EncodedFile): File {
  return new File([base64ToBytes(encoded.base64)], encoded.filename, { type: encoded.contentType });
}
