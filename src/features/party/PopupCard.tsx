import { Check, Copy, Disc3, Film, LogIn, LogOut, PanelRightOpen, Play } from 'lucide-react';
import { type FormEvent, type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { type Browser, browser } from 'wxt/browser';
import { Button, Input } from '@/components/ui';
import { repairIdentity } from '@/features/party/identityStore';
import { MemberStack, PictureAvatar } from '@/features/party/PartyAvatar';
import { describeMembers, watching } from '@/features/party/people';
import { cleanTabTitle, parseActiveTab, withTimeout } from '@/features/party/popupModel';
import { generateRoomCode } from '@/features/party/roomCode';
import type { StoredIdentity } from '@/features/party/vibeparty/identity';
import { avatarSrc } from '@/features/party/vibeparty/identity';
import { inviteText, lenientRoomCode } from '@/features/party/vibeparty/invite';
import { type JoinIntent, type OpenResult, type TabParty, type TabStatus, thumbnailUrlFor } from '@/features/party/vibeparty/protocol';
import { cn } from '@/lib/cn';
import { isExtension, openUrl, pactUrl, sendToBackground } from '@/lib/ext';
import { FLAG_INFO, useFlag } from '@/lib/flags';

/**
 * VibeParty in the toolbar popup. Open it over a YouTube video and the first thing in it is "Watch together": one press and the
 * panel opens on that page with a fresh room (invite copied); or paste a friend's code to join theirs. Already in a party on that tab,
 * it shows who is watching, with "Open panel" and "Leave". Signed out, it offers sign-in. Anywhere else it is a single quiet line —
 * Quick capture stays what the popup is for.
 *
 * Everything is decided from the tab's address (readable through the existing youtube.com permission) and from the extension's own
 * pages and storage; the popup never starts a Supabase session — the party host (which holds the session) is what joins you.
 */

export type VideoInfo = { tabId: number; videoId: string; title: string };

export type PopupInit =
  /** No extension runtime (a plain web page in development) or the tab can't be read: show nothing at all. */
  | { kind: 'none' }
  /** Not on a YouTube video: a one-line hint. */
  | { kind: 'hint' }
  | {
      kind: 'video';
      video: VideoInfo;
      /** `null` = signed out. */
      identity: StoredIdentity | null;
      party: TabParty | null;
      /** Does the tab have VibeParty's content script? (A tab opened before pact was installed doesn't: starting reloads it once.) */
      scripted: boolean;
    };

const tabsApi = () => (isExtension ? browser.tabs : undefined);

async function askTabParty(tabId: number): Promise<TabParty | null> {
  return (await sendToBackground<TabStatus>({ type: 'vibeparty:tab-status', tabId }))?.party ?? null;
}

async function isScripted(tabId: number): Promise<boolean> {
  try {
    await tabsApi()?.sendMessage(tabId, { type: 'vibeparty:probe' });
    return true;
  } catch {
    return false;
  }
}

/**
 * Everything the card needs, gathered before the popup's first paint (so it never opens one size and grows): the active tab, who is
 * signed in, whether that tab is in a party. Quick, and bounded — a slow answer means "no party", not a late layout jump.
 */
export async function loadPopupInit(): Promise<PopupInit> {
  const tabs = tabsApi();
  if (!tabs?.query) return { kind: 'none' };
  let tab: Browser.tabs.Tab | undefined;
  try {
    [tab] = await tabs.query({ active: true, currentWindow: true });
  } catch {
    return { kind: 'none' };
  }
  const where = parseActiveTab(tab?.url);
  if (where.kind !== 'watch' || tab?.id === undefined) return { kind: 'hint' };
  const tabId = tab.id;
  const identity = await repairIdentity(); // from what is on this device already — never waits on a write
  const video: VideoInfo = { tabId, videoId: where.videoId, title: cleanTabTitle(tab.title) };
  if (!identity) return { kind: 'video', video, identity: null, party: null, scripted: true };
  const [party, scripted] = await Promise.all([withTimeout(askTabParty(tabId), 400, null), withTimeout(isScripted(tabId), 400, true)]);
  return { kind: 'video', video, identity, party, scripted };
}

// ── the card ─────────────────────────────────────────────────────────────────

function Thumb({ videoId }: { videoId: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <span className="relative grid h-[54px] w-24 shrink-0 place-items-center overflow-hidden rounded-md border bg-muted text-muted-foreground">
      <Film className="size-5" aria-hidden="true" />
      {!failed && (
        <img
          src={thumbnailUrlFor(videoId)}
          alt=""
          referrerPolicy="no-referrer"
          draggable={false}
          onError={() => setFailed(true)}
          className="absolute inset-0 size-full object-cover"
        />
      )}
    </span>
  );
}

function VideoRow({ video }: { video: VideoInfo }) {
  return (
    <div className="flex items-center gap-3">
      <Thumb videoId={video.videoId} />
      <div className="min-w-0">
        <p className="line-clamp-2 text-[13px] font-medium leading-snug" title={video.title || undefined}>
          {video.title || 'This YouTube video'}
        </p>
        <p className="text-xs text-muted-foreground">youtube.com</p>
      </div>
    </div>
  );
}

function Heading({ children }: { children?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <h2 className="flex items-center gap-1.5 text-sm font-semibold tracking-tight">
        <Disc3 className="size-4 text-brand" aria-hidden="true" /> VibeParty
      </h2>
      {children}
    </div>
  );
}

/** "[avatar] Alex" — who the party will show you as. */
function YouChip({ identity }: { identity: StoredIdentity }) {
  return (
    <span
      className="inline-flex min-w-0 max-w-[10.5rem] items-center gap-1.5 text-xs text-muted-foreground"
      title={`You’ll appear as ${identity.name}${identity.username ? ` (@${identity.username})` : ''}`}
    >
      <PictureAvatar name={identity.name} src={avatarSrc(identity.avatar)} size="xs" />
      <span className="truncate">{identity.name}</span>
    </span>
  );
}

const LINK: Record<string, string> = { live: 'Live', connecting: 'Connecting…', reconnecting: 'Reconnecting…', error: 'Offline', local: 'This browser' };

export type CardProps = {
  init: Extract<PopupInit, { kind: 'video' | 'hint' }>;
  /** The party this tab is in right now (kept fresh by the container); `null` = none. */
  party: TabParty | null;
  /** A start / join in flight, and the last problem. */
  busy: 'start' | 'join' | 'leave' | null;
  problem: { text: string; signIn: boolean } | null;
  copied: boolean;
  onStart(): void;
  onJoin(code: string): void;
  onOpenPanel(): void;
  onLeave(): void;
  onCopyInvite(): void;
  onSignIn(): void;
};

/** Presentational — every state of the popup's VibeParty section, driven by props. */
export function PartyPopupCardView({ init, party, busy, problem, copied, onStart, onJoin, onOpenPanel, onLeave, onCopyInvite, onSignIn }: CardProps) {
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState<string | null>(null);

  if (init.kind === 'hint') {
    return (
      <p className="flex items-center gap-2 border-b px-4 py-2 text-xs text-muted-foreground">
        <Disc3 className="size-3.5 shrink-0 text-brand" aria-hidden="true" />
        <span className="truncate">Open a YouTube video to watch it together with friends.</span>
      </p>
    );
  }

  const { video, identity } = init;

  if (!identity) {
    return (
      <section aria-label="VibeParty" className="space-y-3 border-b bg-brand-soft/40 px-4 py-3">
        <Heading />
        <p className="text-[13px] leading-snug text-muted-foreground">
          <span className="font-medium text-foreground">Sign in to use VibeParty.</span> Watch this video in sync with friends, with chat and a shared queue —
          it uses your pact account, so they see your name and picture.
        </p>
        <Button variant="primary" size="lg" className="w-full" onClick={onSignIn}>
          <LogIn /> Sign in
        </Button>
      </section>
    );
  }

  if (party) {
    return (
      <section aria-label="VibeParty" className="space-y-3 border-b bg-brand-soft/40 px-4 py-3">
        <Heading>
          <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground" title={party.message}>
            <span
              className={cn(
                'size-1.5 rounded-full',
                party.mode === 'live' ? 'bg-success' : party.mode === 'error' ? 'bg-destructive' : 'bg-muted-foreground/60',
              )}
            />
            {LINK[party.mode] ?? party.mode}
          </span>
        </Heading>
        <VideoRow video={video} />
        <div className="space-y-1.5 rounded-lg border bg-background/60 px-3 py-2">
          <p className="flex min-w-0 items-baseline gap-1.5 text-[13px] font-medium">
            <span className="shrink-0">In party</span>
            <span aria-hidden="true" className="text-muted-foreground">
              ·
            </span>
            <span className="min-w-0 truncate font-mono text-xs" title={party.room}>
              {party.room}
            </span>
            <span aria-hidden="true" className="text-muted-foreground">
              ·
            </span>
            <span className="shrink-0 tabular">{watching(party.peers.length)}</span>
          </p>
          <div className="flex items-center justify-between gap-2">
            <p className="min-w-0 truncate text-xs text-muted-foreground">{describeMembers(party.peers)}</p>
            <div className="flex shrink-0 items-center gap-2">
              <MemberStack members={party.peers} size="xs" max={4} />
              <Button
                variant="outline"
                size="icon-sm"
                onClick={onCopyInvite}
                aria-label={copied ? 'Invite copied' : 'Copy invite'}
                title={copied ? 'Copied' : 'Copy invite'}
              >
                {copied ? <Check className="text-success-text" /> : <Copy />}
              </Button>
            </div>
          </div>
        </div>
        <div className="flex gap-2">
          <Button variant="primary" size="lg" className="flex-1" onClick={onOpenPanel} disabled={busy === 'leave'}>
            <PanelRightOpen /> Open panel
          </Button>
          <Button variant="outline" size="lg" onClick={onLeave} loading={busy === 'leave'}>
            <LogOut /> Leave
          </Button>
        </div>
        {problem && <Problem problem={problem} onSignIn={onSignIn} />}
      </section>
    );
  }

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const room = lenientRoomCode(code);
    if (!room) {
      setCodeError('Room codes are 4–32 letters, numbers and dashes — a pasted invite link works too.');
      return;
    }
    setCodeError(null);
    onJoin(room);
  };

  return (
    <section aria-label="VibeParty" className="space-y-3 border-b bg-brand-soft/40 px-4 py-3">
      <Heading>
        <YouChip identity={identity} />
      </Heading>
      <VideoRow video={video} />
      <Button variant="primary" size="lg" className="w-full" onClick={onStart} loading={busy === 'start'} disabled={busy === 'join'}>
        <Play /> Watch together
      </Button>
      {!init.scripted && (
        <p className="text-xs leading-snug text-muted-foreground">This tab was open before pact was added, so it reloads once as the party starts.</p>
      )}
      <form onSubmit={submit} className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <Input
            aria-label="A friend’s room code or invite link"
            placeholder="Have a friend’s code? Paste it here"
            value={code}
            maxLength={256}
            autoComplete="off"
            spellCheck={false}
            aria-invalid={codeError ? true : undefined}
            onChange={(e) => {
              setCode(e.target.value);
              if (codeError) setCodeError(null);
            }}
            className="h-9 font-mono text-xs"
          />
        </div>
        <Button type="submit" variant="outline" size="lg" className="h-9" loading={busy === 'join'} disabled={busy === 'start' || code.trim() === ''}>
          Join
        </Button>
      </form>
      {codeError && (
        <p role="alert" className="text-xs text-destructive-text">
          {codeError}
        </p>
      )}
      {problem && <Problem problem={problem} onSignIn={onSignIn} />}
    </section>
  );
}

function Problem({ problem, onSignIn }: { problem: { text: string; signIn: boolean }; onSignIn(): void }) {
  return (
    <div role="alert" className="flex items-center justify-between gap-2 rounded-md bg-destructive-soft px-2.5 py-1.5 text-xs text-destructive-text">
      <span>{problem.text}</span>
      {problem.signIn && (
        <Button size="xs" variant="outline" onClick={onSignIn}>
          Sign in
        </Button>
      )}
    </div>
  );
}

// ── the live card ────────────────────────────────────────────────────────────

const REFRESH_MS = 3_000;
const closePopup = () => window.close();

/**
 * The popup's VibeParty section. Switched off by the owner (lib/flags — the popup reads the answer the new tab last stored; it never asks the server):
 * one quiet line says so, and none of the card's timers or buttons exist.
 */
export function PartyPopupCard({ init }: { init: PopupInit }) {
  const on = useFlag('party');
  if (init.kind === 'none') return null;
  if (!on)
    return (
      <p role="status" className="flex items-center gap-2 border-b px-4 py-2 text-xs text-muted-foreground">
        <Disc3 className="size-3.5 shrink-0 text-brand" aria-hidden="true" />
        <span>{FLAG_INFO.party.off}</span>
      </p>
    );
  return <LivePartyPopupCard init={init} />;
}

/** `init` says what the popup is open over; this keeps it live and does what the buttons say. */
function LivePartyPopupCard({ init }: { init: PopupInit }) {
  const [party, setParty] = useState<TabParty | null>(init.kind === 'video' ? init.party : null);
  const [busy, setBusy] = useState<CardProps['busy']>(null);
  const [problem, setProblem] = useState<CardProps['problem']>(null);
  const [copied, setCopied] = useState(false);
  const working = useRef(false);
  const tabId = init.kind === 'video' ? init.video.tabId : null;
  const signedIn = init.kind === 'video' && init.identity !== null;

  // Who is in the party changes while the popup is open: keep "N watching" true.
  useEffect(() => {
    if (tabId === null || !signedIn) return;
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible' && !working.current) void askTabParty(tabId).then((p) => !working.current && setParty(p));
    }, REFRESH_MS);
    return () => window.clearInterval(id);
  }, [tabId, signedIn]);

  const signIn = useCallback(() => {
    openUrl(pactUrl('#/party'), { newTab: true });
    closePopup();
  }, []);

  const open = useCallback(
    async (room: string, intent: JoinIntent) => {
      if (init.kind !== 'video' || working.current) return;
      working.current = true;
      setProblem(null);
      setBusy(intent === 'start' ? 'start' : 'join');
      try {
        const res = await sendToBackground<OpenResult>({ type: 'vibeparty:open', room, tabId: init.video.tabId, intent });
        if (res?.ok) {
          closePopup(); // the panel is open on the page now
          return;
        }
        setProblem({
          text: res ? res.error : 'Couldn’t reach pact’s background service. Try again in a moment.',
          signIn: res?.ok === false && res.reason === 'signed-out',
        });
      } finally {
        working.current = false;
        setBusy(null);
      }
    },
    [init],
  );

  const start = useCallback(() => {
    if (init.kind !== 'video') return;
    const room = generateRoomCode();
    // The press is what lets us write to the clipboard — do it first, then hand over. (If it fails the panel shows a copy button too.)
    void navigator.clipboard?.writeText(inviteText(room, init.video.videoId)).catch(() => {});
    void open(room, 'start');
  }, [init, open]);

  const leave = useCallback(async () => {
    if (tabId === null || working.current) return;
    working.current = true;
    setBusy('leave');
    await sendToBackground({ type: 'vibeparty:tab-leave', tabId });
    setParty(null);
    working.current = false;
    setBusy(null);
  }, [tabId]);

  if (init.kind === 'none') return null;

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Esc closes the popup, which has no dialog chrome of its own
    <div onKeyDown={(e) => e.key === 'Escape' && closePopup()}>
      <PartyPopupCardView
        init={init}
        party={party}
        busy={busy}
        problem={problem}
        copied={copied}
        onStart={start}
        onJoin={(room) => void open(room, 'join')}
        onOpenPanel={() => {
          if (tabId === null) return;
          void sendToBackground({ type: 'vibeparty:tab-reveal', tabId }).then(closePopup);
        }}
        onLeave={() => void leave()}
        onCopyInvite={() => {
          if (!party || init.kind !== 'video') return;
          void navigator.clipboard
            ?.writeText(inviteText(party.room, init.video.videoId))
            .then(() => {
              setCopied(true);
              window.setTimeout(() => setCopied(false), 1600);
            })
            .catch(() => setProblem({ text: `Couldn’t copy — the room code is ${party.room}`, signIn: false }));
        }}
        onSignIn={signIn}
      />
    </div>
  );
}
