/**
 * LinkedIn renders at least part of its newer UI (including the Easy Apply
 * modal) inside an open shadow root, not directly in `document`. Plain
 * `document.querySelector` calls silently return null for anything inside
 * it — not because a selector is wrong, but because a shadow boundary stops
 * the query. A document-level event listener has the same problem from a
 * different angle: per the DOM spec, its `event.target` is retargeted to
 * the shadow *host* for anything that happened inside the shadow tree, not
 * the actual element the user interacted with, so `target.closest(...)`
 * against that host finds nothing either. This file works around both.
 */

/** Every open shadow root on the page, excluding our own UI's. */
function shadowRoots(): ShadowRoot[] {
  const roots: ShadowRoot[] = [];
  const walk = (root: ParentNode) => {
    for (const el of Array.from(root.querySelectorAll("*"))) {
      if (el.shadowRoot && el.tagName.toLowerCase() !== "applymind-ui") {
        roots.push(el.shadowRoot);
        walk(el.shadowRoot);
      }
    }
  };
  walk(document);
  return roots;
}

/**
 * A search root that reaches into LinkedIn's shadow DOM when present, so a
 * query against it finds elements a plain `document.querySelector` cannot.
 * Falls back to `document` when nothing is shadow-encapsulated, so this is
 * always safe to use in place of `document` for LinkedIn-specific lookups.
 */
export function linkedinRoot(): ParentNode {
  for (const root of shadowRoots()) {
    if (root.querySelector(".jobs-easy-apply-modal, [role='dialog']")) {
      return root;
    }
  }
  return document;
}

/**
 * The element the user actually interacted with, even when a document-level
 * listener would otherwise see a retargeted shadow host instead of it. Use
 * this rather than `event.target` for any click/change handling that needs
 * to work both inside and outside a shadow tree.
 */
export function realTarget(event: Event): Element | null {
  const [first] = event.composedPath();
  return (first as Element | undefined) ?? (event.target as Element | null);
}
