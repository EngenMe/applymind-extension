/**
 * LinkedIn renders the Easy Apply modal inside an open shadow root, not
 * directly in `document`. A document-level event listener has a problem
 * with this: per the DOM spec, its `event.target` is retargeted to the
 * shadow *host* for anything that happened inside the shadow tree, not the
 * actual element the user interacted with — so `target.closest(...)`
 * against that host finds nothing, even for something as ordinary as a file
 * input inside the modal. This works around it.
 */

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
