// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { linkedinRoot, realTarget } from "./shadow";

afterEach(() => {
  document.body.innerHTML = "";
});

describe("linkedinRoot", () => {
  it("reaches into an open shadow root containing the apply modal", () => {
    const host = document.createElement("div");
    document.body.append(host);
    const shadow = host.attachShadow({ mode: "open" });
    shadow.innerHTML = `<div class="jobs-easy-apply-modal">hi</div>`;

    const root = linkedinRoot();
    expect(root).toBe(shadow);
    expect((root as ShadowRoot).querySelector(".jobs-easy-apply-modal")).not.toBeNull();
  });

  it("falls back to document when nothing is shadow-encapsulated", () => {
    expect(linkedinRoot()).toBe(document);
  });

  it("ignores our own applymind-ui shadow root", () => {
    const ours = document.createElement("applymind-ui");
    document.body.append(ours);
    ours.attachShadow({ mode: "open" }).innerHTML = `<div class="jobs-easy-apply-modal"></div>`;

    // Our own UI is excluded even though it happens to contain matching markup.
    expect(linkedinRoot()).toBe(document);
  });
});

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
