import { describe, expect, it } from "vitest";
import { parseApproxFileSize } from "./file-size";

describe("parseApproxFileSize", () => {
  it("parses the exact shape LinkedIn renders", () => {
    expect(parseApproxFileSize("58 KB · Last used on 8/3/2026")).toBe(59392);
  });

  it("parses bytes, megabytes and gigabytes", () => {
    expect(parseApproxFileSize("512 B")).toBe(512);
    expect(parseApproxFileSize("1.5 MB")).toBe(1_572_864);
    expect(parseApproxFileSize("2 GB")).toBe(2_147_483_648);
  });

  it("is case-insensitive on the unit", () => {
    expect(parseApproxFileSize("58 kb")).toBe(59392);
  });

  it("handles no space between number and unit", () => {
    expect(parseApproxFileSize("58KB")).toBe(59392);
  });

  it("handles a thousands separator", () => {
    expect(parseApproxFileSize("1,024 KB")).toBe(1_048_576);
  });

  it("returns null for text with no leading size", () => {
    expect(parseApproxFileSize("Last used on 8/3/2026")).toBeNull();
    expect(parseApproxFileSize("")).toBeNull();
    expect(parseApproxFileSize("resume.pdf")).toBeNull();
  });
});
