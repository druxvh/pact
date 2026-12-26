/** The real VibeParty panel (the one pact puts on YouTube), with four made-up people in the room. `window.__party` says things in it. */
import * as mod from '@/features/party/vibeparty/overlay';

const Overlay = Object.values(mod).find((v) => typeof v === 'function' && 'prototype' in v && 'pushChat' in v.prototype) as new (
  cb: Record<string, () => unknown>,
) => {
  mount(): void;
  setIdentity(i: { name: string; username: string }): void;
  setSelf(id: string): void;
  setRoom(room: string): void;
  setLink(l: { mode: string }): void;
  setPresence(p: Array<{ id: string; name: string; username: string }>): void;
  pushChat(m: { id: string; peerId: string; name: string; username: string; text: string; at: number }): void;
  spawnReaction(r: { id: string; peerId: string; name: string; emoji: string; messageId: null; at: number }): void;
};
const people = [
  { id: 'kit', name: 'Kit', username: 'kit' },
  { id: 'noor', name: 'Noor', username: 'noor' },
  { id: 'theo', name: 'Theo', username: 'theo' },
  { id: 'juno', name: 'Juno', username: 'juno' },
];
const o = new Overlay(new Proxy({}, { get: () => async () => null }) as Record<string, () => unknown>);
o.mount();
o.setIdentity({ name: 'Kit', username: 'kit' });
o.setSelf('kit');
o.setRoom('amber-roof-k7q2x9dm');
o.setLink({ mode: 'live' });
o.setPresence(people);
let n = 0;
const say = (who: string, text: string) => {
  const p = people.find((x) => x.id === who) as (typeof people)[number];
  o.pushChat({ id: `m${n++}`, peerId: p.id, name: p.name, username: p.username, text, at: Date.now() });
};
say('juno', 'everyone ready? no snacks after minute five');
say('theo', 'I have been ready since Tuesday');
Object.assign(window, {
  __ready: true,
  __party: {
    say,
    react: (who: string, emoji: string) => {
      const p = people.find((x) => x.id === who) as (typeof people)[number];
      o.spawnReaction({ id: `r${n++}`, peerId: p.id, name: p.name, emoji, messageId: null, at: Date.now() });
    },
  },
});
