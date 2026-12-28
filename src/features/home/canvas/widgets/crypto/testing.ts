/** For the tests of these widgets: draws one in a box of the custom Home, with a pretend network. */
import { type ComponentType, createElement, useState } from 'react';
import { vi } from 'vitest';
import { mount } from '@/test/render';
import { WidgetFrame } from '../../frame';
import { resetRemote } from '../../remote';

// biome-ignore lint/suspicious/noExplicitAny: any widget, any settings
type AnyWidget = ComponentType<any>;
export async function show(Widget: AnyWidget, config: object = {}, { preview = false, w = 324, h = 300 } = {}) {
  const Host = () => {
    const [c, set] = useState(config);
    return createElement(
      WidgetFrame.Provider,
      { value: { canvas: true, frame: 'card', title: true, preview, w, h } },
      createElement(Widget, { id: 't1', config: c, setConfig: (p: object) => set((old) => ({ ...old, ...p })) }),
    );
  };
  return mount(createElement(Host));
}
/** Answers by address; a number is a status. */
export function network(answer: (url: string) => unknown) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const a = answer(url);
    if (a instanceof Error) return Promise.reject(a);
    if (a instanceof Promise) return a;
    return Promise.resolve(typeof a === 'number' ? new Response('{}', { status: a }) : new Response(JSON.stringify(a), { status: 200 }));
  });
  return calls;
}
export function reset() {
  localStorage.clear();
  resetRemote();
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
}
