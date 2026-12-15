import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemberAvatar, MemberStack } from './PartyAvatar';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const UID = '8c2f7b8e-1d2a-4c3b-9a41-5d6e7f8091a2';
const PATH = `${UID}/ab12cd34ef56ab12.webp`;
const SRC = `https://abc.supabase.co/storage/v1/object/public/avatars/${PATH}`;

/** A stand-in for the browser's image loader that the test decides the outcome of. */
const loads: Array<{ src: string; policy: string; ok: () => void; fail: () => void }> = [];
class FakeImage {
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  referrerPolicy = '';
  set src(value: string) {
    loads.push({ src: value, policy: this.referrerPolicy, ok: () => this.onload?.(), fail: () => this.onerror?.() });
  }
}

let host: HTMLDivElement;
let root: Root;
const render = (node: ReturnType<typeof createElement>) => act(async () => root.render(node));
const imgs = () => [...host.querySelectorAll('img')].map((i) => i.getAttribute('src'));

beforeEach(() => {
  vi.stubGlobal('Image', FakeImage);
  vi.stubEnv('WXT_SUPABASE_URL', 'https://abc.supabase.co');
  loads.length = 0;
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('a member’s picture', () => {
  it('shows their coloured initials first, and the picture only once it has really loaded', async () => {
    await render(createElement(MemberAvatar, { who: { name: 'Alex Rivera', username: 'alex', avatar: PATH } }));
    expect(host.textContent).toBe('AR');
    expect(imgs()).toEqual([]);
    expect(loads.map((l) => l.src)).toEqual([SRC]); // the address was built here, from our project and a validated path
    expect(loads[0]?.policy).toBe('no-referrer');

    await act(async () => loads[0]?.ok());
    expect(imgs()).toEqual([SRC]);
  });

  it('keeps the initials — never a broken-image icon — when the picture can’t be loaded', async () => {
    await render(createElement(MemberAvatar, { who: { name: 'Alex Rivera', avatar: PATH } }));
    await act(async () => loads[0]?.fail());
    expect(imgs()).toEqual([]);
    expect(host.textContent).toBe('AR');
  });

  it('never even tries an address that was not built from a valid path', async () => {
    await render(createElement(MemberAvatar, { who: { name: 'Eve', avatar: 'https://evil.example/track.gif' } }));
    await render(createElement(MemberAvatar, { who: { name: 'Eve' } }));
    expect(loads).toEqual([]);
    expect(host.textContent).toBe('E');
  });

  it('follows a changed picture: the old one goes while the new one loads', async () => {
    const other = `${UID}/0123456789abcdef.webp`;
    await render(createElement(MemberAvatar, { who: { name: 'Alex', avatar: PATH } }));
    await act(async () => loads[0]?.ok());
    expect(imgs()).toEqual([SRC]);
    await render(createElement(MemberAvatar, { who: { name: 'Alex', avatar: other } }));
    expect(imgs()).toEqual([]);
    await act(async () => loads[1]?.ok());
    expect(imgs()).toEqual([SRC.replace('ab12cd34ef56ab12', '0123456789abcdef')]);
  });

  it('a late answer for a picture that has since changed is ignored', async () => {
    await render(createElement(MemberAvatar, { who: { name: 'Alex', avatar: PATH } }));
    const first = loads[0];
    await render(createElement(MemberAvatar, { who: { name: 'Alex' } }));
    await act(async () => first?.ok());
    expect(imgs()).toEqual([]);
  });
});

describe('a few members as a stack', () => {
  const people = Array.from({ length: 6 }, (_, i) => ({ id: `p${i}`, name: `Person ${i}` }));

  it('shows the first few and counts the rest', async () => {
    await render(createElement(MemberStack, { members: people, max: 3 }));
    expect(host.textContent).toBe('P0P1P2+3');
  });

  it('is just the people when there are few', async () => {
    await render(createElement(MemberStack, { members: people.slice(0, 2), max: 4 }));
    expect(host.textContent).toBe('P0P1');
  });
});
