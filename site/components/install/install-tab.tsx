'use client';
import { useEffect, useRef } from 'react';
import { Tab } from '~/components/shell/tab';
import { BrowserIcon } from '~/components/ui/browser-icon';
import { InstallButton } from '~/components/ui/install-button';
import { useVisitor } from '~/lib/browser';
import { TOOLS } from '~/lib/facts';
import { gsap, ScrollTrigger, SplitText } from '~/lib/gsap';
import { motionIsOff, setMotion, useMotionOff } from '~/lib/prefs';
import { LINKS, STORES, type StoreId } from '~/lib/site';
import { TABS } from '~/lib/tabs';
import { Wordmark } from './wordmark';
import './install-tab.css';

/** Every line here is checked against PRIVACY.md, docs/OFFLINE.md and the code (scripts/site/facts.test.ts). If one of those changes, change it here too. */
const FACTS: Array<[string, string]> = [
  [
    'Search and tools need no account.',
    `Answers, shortcuts and all ${TOOLS.length} tools work as soon as pact is installed. Notes, tasks, the timer, styles and everything with other people in it need one. It’s free, and you sign in with GitHub or Google, so there’s no new password.`,
  ],
  [
    'Your notes follow you. The rest stays put.',
    'Notes sync to your account, so they’re on every computer you sign in on. Tasks, timer history and settings stay on the one you made them on.',
  ],
  [
    'It works with the wifi off.',
    'Answers, notes, tasks, the timer, the tools and every style run on your own machine. What you write offline goes up when you’re back.',
  ],
  [
    'No ads. No third-party trackers.',
    'pact counts which features get used, never what you write. It tells you so the first time, and there’s a switch to stop it.',
  ],
  ['Your search engine stays yours.', 'The search box uses whichever one your browser already has. pact never changes it.'],
  [
    'It isn’t a vault.',
    'Community messages are stored on our server so they can reach your friends. They’re private to the group, but not end-to-end encrypted. Keep your secrets elsewhere.',
  ],
  ['Leaving is easy.', 'Export a backup, erase everything, or delete your account from inside pact. Remove the extension and your old new tab is back.'],
];

const PERMISSIONS: Array<[string, string]> = [
  ['Storage', 'to keep your settings.'],
  ['Most visited sites', 'to show them as tiles. The list never leaves your device.'],
  ['Site icons', 'to draw those tiles from the browser’s own cache.'],
  ['Search', 'to hand your search to your default search engine.'],
  ['Alarms and notifications', 'so the timer can finish, and say so, when no pact tab is open.'],
  ['Identity', 'to open the GitHub or Google sign-in window, if you sign in.'],
  ['youtube.com', 'to put the watch-together button and panel on video pages. It reads nothing on any other site.'],
  [
    'A hidden page and scripting',
    'to keep a watch party connected, and for the optional “now playing” on music sites, which is off until you turn it on and asks first.',
  ],
];

const FAQ: Array<[string, string]> = [
  ['Is it free?', 'Yes. There are no paid features and no ads.'],
  [
    'Which browsers does it work in?',
    'Chrome and Edge from version 120, Brave, and Firefox from version 140. Computers only: phone browsers don’t let an extension have the new tab.',
  ],
  ['Do my friends need pact to watch together?', 'Yes. Everyone in a watch party needs pact and an account, because the others have to see who’s in the room.'],
  [
    'Will it slow my browser down?',
    'It’s one page that opens when you open a tab. The animated wallpapers stop whenever that tab is hidden, and there’s a setting that turns animation off altogether.',
  ],
  ['What if I don’t like it?', 'Remove it and your browser’s own new tab comes straight back. Export your notes first if you wrote any.'],
  ['Is there an age limit?', 'Yes, 13 and over.'],
];

function Stores() {
  const v = useVisitor();
  const order = (Object.keys(STORES) as StoreId[]).sort((a, b) => Number(b === v.store) - Number(a === v.store));
  return (
    <ul className="stores">
      {order.map((id) => {
        const s = STORES[id];
        const body = (
          <>
            <BrowserIcon id={id} />
            <span>
              <b>{s.name}</b>
              <small>{s.url ? s.note : 'Listing opens soon'}</small>
            </span>
          </>
        );
        return (
          <li key={id}>
            {s.url ? (
              <a href={s.url} target="_blank" rel="noopener">
                {body}
              </a>
            ) : (
              <span className="store-soon">{body}</span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function InstallTab() {
  const root = useRef<HTMLDivElement>(null);
  const still = useMotionOff();

  // biome-ignore lint/correctness/useExhaustiveDependencies: switching motion off or on sets the page up again
  useEffect(() => {
    if (motionIsOff()) return;
    const ctx = gsap.context(() => {
      gsap.utils.toArray<HTMLElement>('.fact').forEach((f) => {
        gsap.fromTo(f.querySelector('.fact-line'), { scaleX: 0 }, { scaleX: 1, duration: 1.1, ease: 'pact', scrollTrigger: { trigger: f, start: 'top 88%' } });
        gsap.fromTo(
          f.querySelectorAll('h3, p'),
          { y: 34, autoAlpha: 0 },
          { y: 0, autoAlpha: 1, duration: 0.8, stagger: 0.07, ease: 'pact', scrollTrigger: { trigger: f, start: 'top 86%' } },
        );
      });
      const splits = gsap.utils
        .toArray<HTMLElement>('.last h2 span')
        .map((line) => SplitText.create(line, { type: 'chars,words', mask: 'words', wordsClass: 'sw' }));
      gsap.fromTo(
        splits.flatMap((s) => s.chars),
        { yPercent: 115 },
        { yPercent: 0, stagger: 0.018, duration: 0.85, ease: 'pact', scrollTrigger: { trigger: '.last', start: 'top 52%' } },
      );
      gsap.fromTo(
        '.last-go > *',
        { y: 40, autoAlpha: 0 },
        { y: 0, autoAlpha: 1, stagger: 0.08, duration: 0.8, ease: 'pact', scrollTrigger: { trigger: '.last', start: 'top 34%' } },
      );
    }, root);
    ScrollTrigger.refresh();
    return () => ctx.revert();
  }, [still]);

  return (
    <Tab id="install" length={0} labelledBy="install-title" last>
      <div ref={root}>
        <div className="fine">
          <h2 id="install-title">The fine print, at a normal size.</h2>
          <div className="fine-body">
            <ul>
              {FACTS.map(([title, text]) => (
                <li key={title} className="fact">
                  <span className="fact-line" aria-hidden="true" />
                  <h3>{title}</h3>
                  <p>{text}</p>
                </li>
              ))}
            </ul>
            <details className="ask-for">
              <summary>Everything it asks your browser for, and why</summary>
              <dl>
                {PERMISSIONS.map(([what, why]) => (
                  <div key={what}>
                    <dt>{what}</dt>
                    <dd>{why}</dd>
                  </div>
                ))}
              </dl>
            </details>
            {FAQ.map(([q, a]) => (
              <details key={q}>
                <summary>{q}</summary>
                <p>{a}</p>
              </details>
            ))}
          </div>
        </div>

        <div className="last" id="get">
          <h2 aria-label={`You just opened ${TABS.length} tabs. Not one was empty.`}>
            <span className="last-a" aria-hidden="true">
              You just opened {TABS.length} tabs.
            </span>
            <span className="last-b" aria-hidden="true">
              Not one was <i>empty.</i>
            </span>
          </h2>
          <div className="last-go">
            <InstallButton back="See you in a tab" />
            <Stores />
          </div>
          <Wordmark watch=".last .install" />
          <footer>
            <nav aria-label="Legal and source">
              <a href={LINKS.privacy}>Privacy</a>
              <a href={LINKS.terms}>Terms</a>
              <a href={LINKS.guidelines}>Community guidelines</a>
              <a href={LINKS.source}>Source on GitHub</a>
              <a href={LINKS.notices}>Third-party notices</a>
              <button type="button" onClick={() => setMotion(still)} aria-pressed={!still}>
                Motion: {still ? 'off' : 'on'}
              </button>
            </nav>
            <p>
              The people and messages in the pictures are made up; the screens are real. The rooftop cat is our own. The engraved emperor is from a
              public-domain photo of a bust in The Metropolitan Museum of Art. YouTube, Chrome, Edge and Firefox belong to their owners, who didn’t make or
              endorse pact.
            </p>
          </footer>
        </div>
      </div>
    </Tab>
  );
}
