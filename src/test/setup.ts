import { beforeEach } from 'vitest';

// Closed shadow roots (the YouTube panel and button use them so page scripts can't reach in) hide `el.shadowRoot` from tests as well:
// remember every root as it is attached and read it back with `shadowOf(el)`.
const roots = new WeakMap<Element, ShadowRoot>();
if (typeof Element !== 'undefined') {
  const attach = Element.prototype.attachShadow;
  Element.prototype.attachShadow = function (this: Element, init: ShadowRootInit) {
    const root = attach.call(this, init);
    roots.set(this, root);
    return root;
  };
}
export const shadowOf = (el: Element | null | undefined): ShadowRoot | null => (el ? (roots.get(el) ?? null) : null);

// Every test starts with an empty localStorage (happy-dom provides a real one).
// A few suites opt into the plain Node environment (`// @vitest-environment node`, e.g. the Edge Function and PDF-worker
// tests), where there is no window — so only clear when there is one.
beforeEach(() => {
  if (typeof window !== 'undefined') window.localStorage?.clear();
});
