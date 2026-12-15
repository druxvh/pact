import { Check, Clock, Copy, Disc3, ExternalLink, Info, LogIn, MessageCircle, RefreshCw, ShieldCheck, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useMemo, useState } from 'react';
import {
  Badge,
  Button,
  buttonClass,
  Card,
  DropdownContent,
  DropdownItem,
  DropdownLabel,
  DropdownMenu,
  DropdownTrigger,
  IconButton,
  Input,
  Label,
  PageHeader,
  Skeleton,
} from '@/components/ui';
import { useChatStore } from '@/features/chat/store';
import { type ConnectionSummary, summarise } from '@/features/party/connection';
import { clearHandoff, peekHandoff } from '@/features/party/handoff';
import { MemberAvatar, MemberStack, PictureAvatar } from '@/features/party/PartyAvatar';
import { describeMembers } from '@/features/party/people';
import { generateRoomCode, isValidRoomCode, normalizeRoomCode } from '@/features/party/roomCode';
import { usePartyStore } from '@/features/party/store';
import { identityFromProfile } from '@/features/party/vibeparty/identity';
import { extractRoomCode, inviteText } from '@/features/party/vibeparty/invite';
import type { AppRoomStatus, AppStatus, ConnectionMode, OpenResult } from '@/features/party/vibeparty/protocol';
import { copyText } from '@/lib/clipboard';
import { cn } from '@/lib/cn';
import { sendToBackground } from '@/lib/ext';
import { FeatureOff, useFlag } from '@/lib/flags';
import { relativeTime } from '@/lib/format';
import { fadeUp, spring, stagger } from '@/lib/motion';
import { isBackendConfigured } from '@/lib/supabase/client';
import { notify } from '@/lib/toast';
import { sendMessage } from '@/store/demoServer';
import { selectSignedIn, useAuthStore } from '@/store/useAuthStore';
import { useNavStore } from '@/store/useNavStore';
import { useUiStore } from '@/store/useUiStore';
import { findPerson, useUserStore } from '@/store/useUserStore';

const STEPS = [
  [
    'Start in one click',
    'On a YouTube video, click the pact button in your browser’s toolbar and press “Watch together” — or use the button under the video. pact makes a room and copies an invite for you to send. (You can also pick a room code here and press Open YouTube & join.)',
  ],
  [
    'Friends join with the link or the code',
    'Opening the link on YouTube offers “Join party”; or paste the code (or the whole invite) into the Room code box. Everyone needs pact and to be signed in.',
  ],
  ['Watch, chat, queue', 'Play, pause and seek stay in sync. Add videos to the shared queue — the most upvoted plays next.'],
] as const;

const GOOD_TO_KNOW = [
  'Everyone appears as their pact account — display name, @username and profile picture. Change yours in Settings → Profile.',
  'The room code is the room’s password: anyone who has it can join, so share it only with people you want there.',
  'Nothing is stored: chat, the queue and who’s here exist only while someone is in the party. When the last person leaves, the room is gone.',
  'A party keeps running if you close pact’s tab — it ends when you leave it or close the YouTube tab.',
  'Ads: when an ad plays on your side your player sits it out, then catches up. It never drags anyone else into your ad.',
  'Playback speed is held at 1× during a party so everyone stays together; tiny drift is corrected by gently nudging speed.',
  'The panel isn’t visible in fullscreen (the browser only draws the video). Theater mode keeps it on screen.',
  'Press Escape in the panel’s chat box to hand the keyboard back to YouTube.',
] as const;

// ── connection status ────────────────────────────────────────────────────────

/** `undefined` = still asking · `null` = no extension runtime (running as a plain web page). */
function useStatus(): AppStatus | null | undefined {
  const [status, setStatus] = useState<AppStatus | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    const load = async () => {
      const s = await sendToBackground<AppStatus>({ type: 'vibeparty:app-status' });
      if (alive) setStatus(s);
    };
    const refresh = () => {
      if (document.visibilityState === 'visible') void load();
    };
    void load();
    const id = window.setInterval(refresh, 4000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      alive = false;
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);
  return status;
}

function ModeBadge({ status }: { status: AppStatus | null | undefined }) {
  if (status === undefined) return <Skeleton className="h-6 w-28 rounded-sm" />;
  if (status === null) {
    return (
      <Badge
        tone="outline"
        className="h-6 gap-1.5 px-2.5 text-xs"
        title="pact is running as a plain web page, so there is no browser to start a party in. Load it as an extension."
      >
        <Info /> Preview mode
      </Badge>
    );
  }
  const m = summarise(status, isBackendConfigured);
  return (
    <Badge tone={m.tone} className="h-6 gap-1.5 px-2.5 text-xs" title={m.hint}>
      <span className="relative flex size-1.5">
        {m.pulse && <span className="absolute inline-flex size-full animate-ping rounded-full bg-current opacity-60" />}
        <span className="relative inline-flex size-1.5 rounded-full bg-current" />
      </span>
      {m.label}
    </Badge>
  );
}

/** The one-word state of a single room, for the "Happening now" list. */
function RoomState({ room }: { room: AppRoomStatus }) {
  const label: Record<ConnectionMode, string> = {
    live: 'Live',
    connecting: 'Connecting…',
    reconnecting: 'Reconnecting…',
    error: 'Offline',
    local: 'This browser',
  };
  const tone = { live: 'success', connecting: 'neutral', reconnecting: 'warning', error: 'destructive', local: 'neutral' } as const;
  return (
    <Badge tone={tone[room.mode]} title={room.message}>
      {label[room.mode]}
    </Badge>
  );
}

function ConnectionCard({ status, summary }: { status: AppStatus | null | undefined; summary: ConnectionSummary | null }) {
  if (status === undefined) return null;

  if (status === null || summary === null) {
    return (
      <Card className="border-dashed bg-transparent shadow-none">
        <p className="flex items-start gap-2 text-[13px] text-muted-foreground">
          <Info className="mt-0.5 size-4 shrink-0" />
          <span>
            You’re viewing pact as a regular web page, so VibeParty can’t reach a browser to start a party in. Load the built extension (
            <code className="font-mono text-xs">bun run dev</code> opens a browser with it installed) to try it for real.
          </span>
        </p>
      </Card>
    );
  }

  return (
    <Card title="How friends connect" action={<ShieldCheck className="size-4 text-muted-foreground" />}>
      <p className="text-[13px] leading-relaxed text-muted-foreground">{summary.hint}</p>
      {summary.retryable && (
        <div className="mt-3">
          <Button size="sm" variant="outline" onClick={() => void sendToBackground({ type: 'vibeparty:retry' })}>
            <RefreshCw /> Try again now
          </Button>
        </div>
      )}
      <ul className="mt-3 space-y-1.5 border-t pt-3 text-[12.5px] leading-snug text-muted-foreground">
        <li className="flex gap-2">
          <span aria-hidden="true" className="mt-[7px] size-1 shrink-0 rounded-full bg-brand" />
          Live parties use your pact account: that’s what lets friends on other computers connect — and keeps strangers out. Friends need pact and to be signed
          in too.
        </li>
        <li className="flex gap-2">
          <span aria-hidden="true" className="mt-[7px] size-1 shrink-0 rounded-full bg-brand" />
          What people in the room see of you is your account’s public profile: your display name, @username and picture — never your email.
        </li>
      </ul>
    </Card>
  );
}

// ── who you'll be ────────────────────────────────────────────────────────────

/** The signed-in account as a party shows it: name, @username and picture — the same record the YouTube panel and the host use. */
function useMyIdentity() {
  const me = useUserStore((s) => s.currentUser);
  const userId = useAuthStore((s) => s.user?.id);
  return useMemo(
    () => identityFromProfile({ userId, displayName: me.displayName, username: me.username, avatarPath: me.avatarPath }),
    [userId, me.displayName, me.username, me.avatarPath],
  );
}

function YouAs({ identity }: { identity: NonNullable<ReturnType<typeof useMyIdentity>> }) {
  const go = useNavStore((s) => s.go);
  return (
    <div className="flex items-center gap-3 rounded-lg border bg-background/50 px-3 py-2.5">
      <MemberAvatar who={identity} size="lg" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium leading-tight">{identity.name}</p>
        <p className="truncate text-xs text-muted-foreground">{identity.username ? `@${identity.username} · ` : ''}how friends see you in a party</p>
      </div>
      <Button size="xs" variant="ghost" onClick={() => go('settings')}>
        Edit profile
      </Button>
    </div>
  );
}

// ── the page ─────────────────────────────────────────────────────────────────

/** Switched off by the owner (lib/flags): the page says so in place of the page — none of its hooks (the status poll, the handoff) run. */
export function PartyView() {
  const on = useFlag('party');
  if (on) return <PartyPage />;
  return (
    <div className="mx-auto w-full max-w-3xl space-y-4">
      <PageHeader icon={Disc3} title="VibeParty" description="Watch YouTube in sync — with chat, reactions and a shared queue" />
      <FeatureOff flag="party" title="Watch together is paused" />
    </div>
  );
}

function PartyPage() {
  const friendIds = useUserStore((s) => s.friendIds);
  const go = useNavStore((s) => s.go);
  const signedIn = useAuthStore(selectSignedIn);
  const identity = useMyIdentity();
  const { recent, remember, forget, clearRecent } = usePartyStore();
  const status = useStatus();
  const summary = status ? summarise(status, isBackendConfigured) : null;

  const [code, setCode] = useState(() => useUiStore.getState().partyRoom ?? generateRoomCode());
  const [opening, setOpening] = useState(false);
  const [copied, setCopied] = useState<'code' | 'invite' | null>(null);
  const [spin, setSpin] = useState(0);
  const [unavailable, setUnavailable] = useState(false);

  // A code handed over from Chat ("Join the party" / "Watch together") — take it once.
  useEffect(() => {
    const incoming = useUiStore.getState().partyRoom;
    if (!incoming) return;
    useUiStore.getState().setPartyRoom(null);
    notify.info('Room code filled in from chat');
  }, []);

  // …or from the panel on YouTube ("Send in pact"): the service worker left it in storage (never in the address bar).
  useEffect(() => {
    let alive = true;
    void peekHandoff().then((room) => {
      if (!alive || !room) return;
      void clearHandoff();
      setCode(room);
      notify.info('Room code filled in from your party', 'Copy the invite, or send it to a friend.');
    });
    return () => {
      alive = false;
    };
  }, []);

  const room = normalizeRoomCode(code);
  const valid = isValidRoomCode(room);
  const touched = code.length > 0;
  const friends = friendIds.map(findPerson).filter((p): p is NonNullable<typeof p> => Boolean(p));

  const flash = (what: 'code' | 'invite') => {
    setCopied(what);
    window.setTimeout(() => setCopied(null), 1600);
  };

  const askToSignIn = () =>
    notify.action(
      'Sign in to use VibeParty',
      'Sign in',
      () => useUiStore.getState().setSignInOpen(true),
      'A party uses your pact account — it’s what friends see.',
    );

  const start = async (target = room) => {
    if (!isValidRoomCode(target)) return;
    if (!signedIn) {
      askToSignIn();
      return;
    }
    setOpening(true);
    setUnavailable(false);
    const res = await sendToBackground<OpenResult>({ type: 'vibeparty:open', room: target, intent: 'join' });
    setOpening(false);
    if (res === null) {
      setUnavailable(true);
      return;
    }
    if (!res.ok) {
      if (res.reason === 'signed-out') askToSignIn();
      else notify.error('Couldn’t start the party', res.error);
      return;
    }
    remember(target);
    notify.success(res.reusedTab ? 'Joined in your YouTube tab' : 'Opening YouTube…', `#${target}`);
  };

  const sendInvite = (personId: string) => {
    if (!valid) return;
    const person = findPerson(personId);
    const conversationId = useChatStore.getState().ensureDm(personId);
    sendMessage({ conversationId, body: inviteText(room, null) });
    remember(room);
    notify.success('Invite sent', `Posted in your chat with ${person?.displayName ?? 'them'}.`);
  };

  return (
    <motion.div variants={stagger(0.06)} initial="hidden" animate="show" className="mx-auto w-full max-w-3xl space-y-4">
      <motion.div variants={fadeUp}>
        <PageHeader
          icon={Disc3}
          title="VibeParty"
          description="Watch YouTube in sync — with chat, reactions and a shared queue"
          actions={<ModeBadge status={status} />}
        />
      </motion.div>

      <motion.div variants={fadeUp}>
        <Card className="gap-5 p-5 sm:p-6">
          {identity ? (
            <YouAs identity={identity} />
          ) : (
            <div className="flex items-center gap-3 rounded-lg border bg-warning-soft px-3 py-2.5 text-[13px] text-warning-text" role="status">
              <LogIn className="size-4 shrink-0" />
              <span className="min-w-0 flex-1">
                {signedIn
                  ? 'Add your name and @username in Settings → Profile — they’re what friends see in a party.'
                  : 'VibeParty uses your pact account, so friends see your name and picture. Sign in to start or join a party.'}
              </span>
              <Button size="xs" variant="outline" onClick={() => (signedIn ? go('settings') : useUiStore.getState().setSignInOpen(true))}>
                {signedIn ? 'Open profile' : 'Sign in'}
              </Button>
            </div>
          )}

          <div>
            <Label htmlFor="party-code">Room code</Label>
            <div className="flex items-center gap-2">
              <div className="relative min-w-0 flex-1">
                <Input
                  id="party-code"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  onPaste={(e) => {
                    // An invite (link or text) pasted here becomes the code inside it.
                    const found = extractRoomCode(e.clipboardData.getData('text'));
                    if (!found || found === normalizeRoomCode(e.clipboardData.getData('text'))) return;
                    e.preventDefault();
                    setCode(found);
                    notify.info('Room code taken from the invite');
                  }}
                  spellCheck={false}
                  autoComplete="off"
                  maxLength={48}
                  aria-invalid={touched && !valid ? true : undefined}
                  aria-describedby="party-code-hint"
                  className="h-10 pr-10 font-mono text-[15px] font-semibold tracking-tight"
                />
                <AnimatePresence>
                  {valid && (
                    <motion.span
                      initial={{ scale: 0.5, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      exit={{ scale: 0.5, opacity: 0 }}
                      transition={spring.bouncy}
                      className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-success-text"
                    >
                      <Check className="size-4" />
                    </motion.span>
                  )}
                </AnimatePresence>
              </div>
              <IconButton
                label="Generate a new code"
                variant="outline"
                size="icon-lg"
                onClick={() => {
                  setCode(generateRoomCode());
                  setSpin((n) => n + 1);
                }}
              >
                <motion.span animate={{ rotate: spin * 180 }} transition={spring.snappy} className="grid place-items-center">
                  <RefreshCw />
                </motion.span>
              </IconButton>
              <IconButton
                label={copied === 'code' ? 'Copied' : 'Copy code'}
                variant="outline"
                size="icon-lg"
                disabled={!valid}
                onClick={async () => {
                  if (await copyText(room, '')) flash('code');
                }}
              >
                <AnimatePresence mode="wait" initial={false}>
                  <motion.span
                    key={copied === 'code' ? 'ok' : 'copy'}
                    initial={{ scale: 0.6, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    exit={{ scale: 0.6, opacity: 0 }}
                    transition={{ duration: 0.12 }}
                    className="grid place-items-center"
                  >
                    {copied === 'code' ? <Check className="text-success-text" /> : <Copy />}
                  </motion.span>
                </AnimatePresence>
              </IconButton>
            </div>
            <p id="party-code-hint" className={cn('mt-1.5 text-xs', touched && !valid ? 'text-destructive-text' : 'text-subtle-foreground')}>
              {touched && !valid
                ? 'Room codes are 4–32 letters, numbers and dashes.'
                : code !== room && valid
                  ? `Will join as #${room}`
                  : 'Anyone with this code can join — treat it like a password. You can paste an invite link here too.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button size="lg" variant="primary" disabled={!valid} loading={opening} onClick={() => void start()}>
              <ExternalLink /> Open YouTube &amp; join
            </Button>
            <Button
              size="lg"
              variant="outline"
              disabled={!valid}
              onClick={async () => {
                if (await copyText(inviteText(room, null), '')) {
                  flash('invite');
                  notify.success('Invite copied', 'A link and the room code — friends open the link on YouTube, or paste the code here.');
                }
              }}
            >
              {copied === 'invite' ? <Check className="text-success-text" /> : <Copy />} Copy invite
            </Button>
            <DropdownMenu>
              <DropdownTrigger disabled={!valid} className={buttonClass('outline', 'lg')}>
                <MessageCircle /> Send to a friend
              </DropdownTrigger>
              <DropdownContent align="start" className="w-60">
                <DropdownLabel>Post the invite in chat</DropdownLabel>
                {friends.length === 0 && <DropdownItem disabled>Add friends in Chat first</DropdownItem>}
                {friends.map((p) => (
                  <DropdownItem key={p.id} icon={<PictureAvatar name={p.displayName} src={p.avatarUrl} size="xs" />} onClick={() => sendInvite(p.id)}>
                    <span className="block truncate">{p.displayName}</span>
                    {p.username && <span className="block truncate text-[11px] text-muted-foreground">@{p.username}</span>}
                  </DropdownItem>
                ))}
              </DropdownContent>
            </DropdownMenu>
          </div>

          <AnimatePresence>
            {unavailable && (
              <motion.p
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                role="status"
                className="flex items-start gap-2 rounded-lg bg-warning-soft px-3 py-2 text-[13px] text-warning-text"
              >
                <Info className="mt-0.5 size-4 shrink-0" />
                VibeParty needs pact to be installed as an extension — there’s no browser to open YouTube in from a plain web page.
              </motion.p>
            )}
          </AnimatePresence>
        </Card>
      </motion.div>

      <AnimatePresence initial={false}>
        {status && status.rooms.length > 0 && (
          <motion.div key="active" variants={fadeUp} initial="hidden" animate="show" exit={{ opacity: 0, height: 0 }}>
            <Card title="Happening now" action={<Badge tone="brand">{status.rooms.length}</Badge>}>
              <ul className="space-y-1.5">
                {status.rooms.map((r) => (
                  <li key={r.room} className="flex items-center gap-3 rounded-lg border bg-background/50 px-3 py-2">
                    <span className="relative flex size-2 shrink-0">
                      {r.playing && <span className="absolute inline-flex size-full animate-ping rounded-full bg-brand opacity-60" />}
                      <span className={cn('relative inline-flex size-2 rounded-full', r.playing ? 'bg-brand' : 'bg-muted-foreground/40')} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-mono text-xs font-medium">#{r.room}</span>
                      <span className="block truncate text-xs text-muted-foreground">{describeMembers(r.members)}</span>
                    </span>
                    <RoomState room={r} />
                    <span className="inline-flex shrink-0 items-center gap-1.5" title={`${r.peers} watching`}>
                      <MemberStack members={r.members} size="xs" max={3} />
                      <span className="sr-only">{r.peers} watching</span>
                      <span aria-hidden="true" className="text-xs text-muted-foreground tabular">
                        {r.peers}
                      </span>
                    </span>
                    <Button size="xs" variant="soft" onClick={() => void start(r.room)}>
                      Go to tab
                    </Button>
                  </li>
                ))}
              </ul>
            </Card>
          </motion.div>
        )}
      </AnimatePresence>

      <motion.div variants={fadeUp}>
        <ConnectionCard status={status} summary={summary} />
      </motion.div>

      {recent.length > 0 && (
        <motion.div variants={fadeUp}>
          <Card
            title="Recent rooms"
            action={
              <Button size="xs" variant="ghost" onClick={clearRecent}>
                Clear
              </Button>
            }
          >
            <ul className="flex flex-wrap gap-2">
              <AnimatePresence initial={false}>
                {recent.map((r) => (
                  <motion.li
                    key={r.code}
                    layout
                    initial={{ opacity: 0, scale: 0.9 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.9 }}
                    transition={spring.snappy}
                    className="group flex items-center rounded-lg border bg-background/50 pl-3 pr-1 transition-colors hover:border-foreground/25"
                  >
                    <button
                      type="button"
                      onClick={() => setCode(r.code)}
                      className="flex items-center gap-2 py-1 pr-1 text-left outline-offset-2"
                      title="Use this code again"
                    >
                      <span className="font-mono text-xs font-medium">#{r.code}</span>
                      <span className="flex items-center gap-1 text-[11px] text-subtle-foreground">
                        <Clock className="size-3" /> {relativeTime(r.at)}
                      </span>
                    </button>
                    <IconButton label={`Forget ${r.code}`} size="icon-xs" tooltip={false} onClick={() => forget(r.code)}>
                      <X />
                    </IconButton>
                  </motion.li>
                ))}
              </AnimatePresence>
            </ul>
          </Card>
        </motion.div>
      )}

      <motion.div variants={fadeUp} className="grid gap-4 md:grid-cols-2">
        <Card title="How it works">
          <ol className="space-y-3.5">
            {STEPS.map(([title, body], i) => (
              <li key={title} className="flex gap-3">
                <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-md bg-brand-soft text-[11px] font-bold text-brand-text">{i + 1}</span>
                <span>
                  <span className="block text-sm font-medium">{title}</span>
                  <span className="block text-[13px] leading-snug text-muted-foreground">{body}</span>
                </span>
              </li>
            ))}
          </ol>
        </Card>
        <Card title="Good to know">
          <ul className="space-y-2.5 text-[13px] leading-snug text-muted-foreground">
            {GOOD_TO_KNOW.map((line) => (
              <li key={line} className="flex gap-2">
                <span aria-hidden="true" className="mt-[7px] size-1 shrink-0 rounded-full bg-brand" />
                {line}
              </li>
            ))}
          </ul>
        </Card>
      </motion.div>
    </motion.div>
  );
}
