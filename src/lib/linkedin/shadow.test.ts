// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { realTarget } from "./shadow";

describe("realTarget", () => {
  it("returns the deepest element from the composed path, not a retargeted host", () => {
    const inner = document.createElement("button");
    const event = { composedPath: () => [inner, document.body, document] } as unknown as Event;
    expect(realTarget(event)).toBe(inner);
  });

  it("falls back to event.target when composedPath is empty", () => {
    const target = document.createElement("button");
    const event = { composedPath: () => [], target } as unknown as Event;
    expect(realTarget(event)).toBe(target);
  });
});
