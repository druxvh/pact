/**
 * The clips.   bun scripts/capture/films.ts <name|all> [dark|light]      (needs the harness server, see README.md)
 * Every frame is photographed from the real app and the lot is turned into public/clips/<name>-<theme>.mp4 plus a poster.
 */
import { copyFileSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { Browser, type Rect } from './cdp';
import { Film, HARNESS } from './film';

const HERE = import.meta.dirname;
const OUT = path.join(HERE, '../../public/clips');
const FRAMES = path.join(HERE, '.frames');
const ENCODER = path.join(FRAMES, 'encode');
type Theme = 'dark' | 'light';
type Reel = {
  width: number;
  height: number;
  scale: number;
  mbps: number;
  /** A lighter copy for phones. */
  small?: { width: number; mbps: number };
  url: (t: Theme) => string;
  at?: [number, number];
  settle?: number;
  ready?: string;
  clip?: Rect;
  cursor?: boolean;
  themes?: Theme[];
  play: (f: Film) => Promise<void>;
};

const clear = async (f: Film, n: number) => {
  // select all and delete, as one keystroke
  await f.p.eval(`(() => { const i = document.activeElement; if (i && i.select) i.select(); })()`);
  await f.key('Backspace', 'Backspace', 8);
  await f.wait(n);
};

export const REELS: Record<string, Reel> = {
  /** Home: a sum gets its answer, then typing the name of a style changes the whole tab, three times, back to where it began (so the loop has no seam). */
  home: {
    width: 1440,
    height: 848,
    scale: 1.25,
    mbps: 2.5,
    small: { width: 960, mbps: 1 },
    url: (t) => `${HARNESS}?style=dusk&theme=${t}#/`,
    at: [900, 640],
    play: async (f) => {
      const pick = async (word: string) => {
        await f.type(word, 72);
        await f.wait(160);
        await f.key('ArrowDown', 'ArrowDown', 40);
        await f.wait(260);
        await f.key('Enter', 'Enter', 13);
      };
      await f.wait(500);
      await f.move([600, 387], 650);
      await f.click();
      await f.type('15% of 240', 66);
      await f.wait(950);
      await clear(f, 120);
      await pick('ultra');
      await f.wait(1250);
      await pick('grind');
      await f.wait(1250);
      await pick('petal');
      await f.wait(1150);
      await pick('dusk');
      await f.move([900, 640], 700);
      await f.wait(500);
    },
  },
  /** People: a message lands, gets a heart, and an answer is typed. */
  people: {
    width: 1120,
    height: 720,
    scale: 1.5,
    mbps: 2,
    url: (t) => `${HARNESS}?style=petal&theme=${t}#/chat`,
    at: [820, 560],
    ready: 'window.__ready',
    play: async (f) => {
      const say = (who: string, body: string) =>
        f.p.eval(
          `window.__api(window.__people.${who}).sendMessage({ communityId: window.__club, channelId: window.__channels.general, body: ${JSON.stringify(body)}, attachments: [], replyTo: null }).then(() => undefined)`,
        );
      await f.wait(700);
      await say('noor', 'golden hour in 20. roof. now.');
      await f.wait(900);
      await f.p
        .eval(
          `(async () => { const m = window.__server.messages.at(-1); await window.__api(window.__people.theo).toggleReaction?.(m.communityId, m.id, '💛'); })()`,
        )
        .catch(() => {});
      await say('wes', 'bringing the crisps 👑');
      await f.wait(700);
      await f.move('main textarea', 650);
      await f.click();
      await f.type('on my way, save me a chair', 58);
      await f.wait(350);
      await f.key('Enter', 'Enter', 13);
      await f.wait(700);
      await say('juno', 'chair saved. it wobbles.');
      await f.wait(1700);
    },
  },
  /** VibeParty: the panel on its own, chatting along. */
  party: {
    // (the panel narrows itself in a narrow window, so give it a wide one and photograph only the panel)
    width: 600,
    height: 700,
    scale: 2,
    mbps: 1.1,
    clip: { x: 260, y: 0, width: 340, height: 515 },
    cursor: false,
    themes: ['dark'],
    url: () => HARNESS.replace('harness.html', 'party.html'),
    ready: 'window.__ready',
    settle: 900,
    play: async (f) => {
      const say = (who: string, text: string) => f.p.eval(`window.__party.say('${who}', ${JSON.stringify(text)})`);
      const react = (who: string, emoji: string) => f.p.eval(`window.__party.react('${who}', '${emoji}')`);
      await f.wait(700);
      await say('noor', 'oh I love this bit');
      await f.wait(900);
      await react('theo', '😂');
      await f.wait(250);
      await react('juno', '🔥');
      await f.wait(700);
      await say('kit', 'WAIT pause, tea');
      await f.wait(1100);
      await say('juno', 'paused for everyone. go.');
      await f.wait(1000);
      await react('noor', '❤️');
      await f.wait(300);
      await say('kit', 'back');
      await f.wait(700);
      await react('theo', '🎉');
      await f.wait(1300);
    },
  },
  /** Focus: a card goes to Done, then the timer starts on the next one. */
  focus: {
    width: 1120,
    height: 720,
    scale: 1.5,
    mbps: 2,
    url: (t) => `${HARNESS}?style=grind&theme=${t}#/kanban`,
    at: [760, 620],
    play: async (f) => {
      await f.wait(350);
      const card = await f.at('text=Pick the cover yellow');
      await f.move(card, 600);
      await f.press();
      const done = await f.at('text=Choose a theme: rooftops');
      await f.move([card[0] + 40, card[1] - 26], 180);
      await f.move([done[0] + 6, done[1] - 6], 850);
      await f.wait(160);
      await f.release();
      await f.wait(700);
      await f.move('a[href="#/timer"], [aria-label="Focus"]', 700);
      await f.click();
      await f.wait(350);
      await f.p.eval('document.activeElement?.blur()');
      await f.move([470, 640], 550);
      // pact's own shortcut: Space starts and stops the timer
      await f.key(' ', 'Space', 32);
      await f.wait(3400);
    },
  },
};

async function record(b: Browser, name: string, theme: Theme) {
  const reel = REELS[name];
  if (!reel) throw new Error(`no reel called ${name}: ${Object.keys(REELS).join(', ')}`);
  const dir = path.join(FRAMES, `${name}-${theme}`);
  const f = await Film.open(b, dir, {
    url: reel.url(theme),
    width: reel.width,
    height: reel.height,
    scale: reel.scale,
    at: reel.at,
    settle: reel.settle,
    ready: reel.ready,
    cursor: reel.cursor,
  });
  f.clip = reel.clip;
  try {
    await reel.play(f);
  } finally {
    if (f.p.logs.length) console.log(name, theme, [...new Set(f.p.logs)].slice(0, 2).join(' | ').slice(0, 240));
    await f.p.close();
  }
  await sharp(path.join(dir, '00001.jpg'))
    .resize(reel.clip?.width ?? reel.width)
    .jpeg({ quality: 68, mozjpeg: true })
    .toFile(path.join(OUT, `${name}-${theme}.jpg`));
  // (the encoder keeps a file of its own next to its output while it works, so it works in the frames folder)
  const encode = (file: string, mbps: number, width?: number) => {
    const mp4 = path.join(FRAMES, file);
    const p = Bun.spawnSync([ENCODER, dir, mp4, String(f.fps), String(mbps), ...(width ? [String(width)] : [])]);
    console.log(p.stdout.toString().trim() || p.stderr.toString());
    copyFileSync(mp4, path.join(OUT, file));
  };
  encode(`${name}-${theme}.mp4`, reel.mbps);
  if (reel.small) encode(`${name}-${theme}-small.mp4`, reel.small.mbps, reel.small.width);
  if (!process.env.KEEP) rmSync(dir, { recursive: true, force: true });
}

if (import.meta.main) {
  mkdirSync(OUT, { recursive: true });
  mkdirSync(FRAMES, { recursive: true });
  if (!existsSync(ENCODER)) Bun.spawnSync(['swiftc', '-O', path.join(HERE, 'encode.swift'), '-o', ENCODER]);
  const [which = 'all', only] = process.argv.slice(2);
  const names = which === 'all' ? Object.keys(REELS) : [which];
  const themes: Theme[] = only ? [only as Theme] : ['dark', 'light'];
  const b = await Browser.launch();
  // both themes of a reel side by side; reels one after the other (a laptop has only so many cores)
  for (const n of names) await Promise.all((only ? themes : (REELS[n]?.themes ?? themes)).map((t) => record(b, n, t)));
  await b.close();
}
