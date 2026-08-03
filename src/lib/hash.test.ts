import { describe, expect, it } from "vitest";
import { readAndHash, sha256Hex, toHex } from "./hash";

const encode = (text: string) => new TextEncoder().encode(text).buffer as ArrayBuffer;

describe("toHex", () => {
  it("pads single-digit bytes", () => {
    expect(toHex(new Uint8Array([0, 15, 16, 255]).buffer)).toBe("000f10ff");
  });
});

describe("sha256Hex", () => {
  it("matches the known digest of the empty input", async () => {
    await expect(sha256Hex(new ArrayBuffer(0))).resolves.toBe(
      "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    );
  });

  it("matches the known digest of 'abc'", async () => {
    await expect(sha256Hex(encode("abc"))).resolves.toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });

  it("is stable across calls and sensitive to a one-byte change", async () => {
    const [first, second, other] = await Promise.all([
      sha256Hex(encode("cv contents")),
      sha256Hex(encode("cv contents")),
      sha256Hex(encode("cv content")),
    ]);
    expect(first).toBe(second);
    expect(first).not.toBe(other);
  });
});

describe("readAndHash", () => {
  it("returns the hash and the bytes for a readable file", async () => {
    const result = await readAndHash(new Blob(["abc"]));
    expect(result.sha256).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    expect(result.bytes?.byteLength).toBe(3);
  });

  it("reports an unreadable file as Decision 1 = NO rather than throwing", async () => {
    const unreadable = {
      arrayBuffer: () => Promise.reject(new Error("blocked by the upload widget")),
    } as unknown as Blob;
    await expect(readAndHash(unreadable)).resolves.toEqual({ sha256: null, bytes: null });
  });

  it("treats an empty file as unreadable — there is nothing to identify", async () => {
    await expect(readAndHash(new Blob([]))).resolves.toEqual({ sha256: null, bytes: null });
  });
});
