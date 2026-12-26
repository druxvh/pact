/**
 * The real pact app, signed in to nothing, filled with a made-up world (a few friends making a zine), for the landing page's pictures and clips.
 * Served by `vite.config.ts` in this folder; driven by `shoot.ts`. Nothing here talks to a server.
 *
 *   ?style=dusk&theme=dark&tone=black&effect=fire&preset=dashboard   what it looks like
 *   #/kanban, #/chat …                                               where it is
 */
import ReactDOM from 'react-dom/client';
import '@/styles/globals.css';
import '@/store/useThemeStore';
import App from '@/entrypoints/newtab/App';
import { setActivityApiForTesting } from '@/features/activity/hooks';
import { MemoryActivityServer } from '@/features/activity/memoryApi';
import { setBlocksApiForTesting } from '@/features/blocks/hooks';
import { MemoryBlocksServer } from '@/features/blocks/memoryApi';
import { MemoryServer } from '@/features/community/memoryApi';
import { setCommunityApiForTesting } from '@/features/community/useCommunityStore';
import { type PresetId, useHomeLayoutStore } from '@/features/home/layout';
import { useHomeStore } from '@/features/home/store';
import { useMainFocusStore } from '@/features/home/widgets/mainFocusStore';
import { useKanbanStore } from '@/features/kanban/store';
import { useNotesStore } from '@/features/notes/store';
import { setNowPlayingApiForTesting } from '@/features/nowplaying/hooks';
import { MemoryNowPlayingServer } from '@/features/nowplaying/memoryApi';
import { useTimerStore } from '@/features/timer/store';
import { useTourStore } from '@/features/tour/store';
import { startAppearance } from '@/lib/appearance/apply';
import type { OmniEffectId } from '@/lib/appearance/omniEffect';
import type { ThemeStyleId } from '@/lib/appearance/themeStyle';
import { useProfileSync } from '@/lib/supabase/profile';
import { useAppearanceStore } from '@/store/useAppearanceStore';
import { useAuthStore } from '@/store/useAuthStore';
import { useSettingsStore } from '@/store/useSettingsStore';
import { useThemeStore } from '@/store/useThemeStore';
import { useUserStore } from '@/store/useUserStore';

const q = new URLSearchParams(location.search);
const ME = '00000000-0000-4000-8000-000000000001';

// ── looks ──
void startAppearance();
const look = useAppearanceStore.getState();
useThemeStore.getState().setMode(q.get('theme') === 'light' ? 'light' : 'dark');
look.setStyle((q.get('style') ?? 'default') as ThemeStyleId);
if (q.get('tone')) look.setStyleTone(q.get('tone') as string);
if (q.get('plate')) look.setPlate(q.get('plate') as string);
if (q.get('effect')) look.setOmniEffect(q.get('effect') as OmniEffectId);
useSettingsStore.setState({ clock: '12h', sounds: false, analytics: false, motion: 'full', activityFeed: q.has('activity') ? 'on' : 'off' });
if (q.get('preset')) useHomeLayoutStore.getState().applyPreset(q.get('preset') as PresetId);

// ── who ──
useAuthStore.setState({ status: 'signedIn', user: { id: ME, email: 'kit@example.com', provider: 'github', name: 'Kit' } });
useUserStore.setState((s) => ({ onboarded: true, currentUser: { ...s.currentUser, displayName: 'Kit', username: 'kit', designation: 'Layout & snacks' } }));
useProfileSync.setState({ ready: true });
for (const kind of Object.keys(useTourStore.getState().completed) as Array<keyof ReturnType<typeof useTourStore.getState>['completed']>)
  useTourStore.getState().markSeen(kind);
useHomeStore.getState().seedStarters();

// ── tasks ──
const day = (n: number) => {
  const d = new Date(Date.now() + n * 86_400_000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
{
  const board = 'board-personal';
  let n = 0;
  const t = (columnId: 'todo' | 'in_progress' | 'done', title: string, priority: 'none' | 'low' | 'medium' | 'high', due: string | null, description = '') => {
    n += 1;
    const at = new Date(Date.now() - (20 - n) * 3_600_000).toISOString();
    return {
      id: `t${n}`,
      boardId: board,
      columnId,
      number: n,
      title,
      description,
      assigneeId: null,
      priority,
      due,
      order: n * 1000,
      createdAt: at,
      updatedAt: at,
      completedAt: columnId === 'done' ? at : null,
    };
  };
  useKanbanStore.setState({
    boards: [{ id: board, name: 'Zine, issue 03', memberIds: ['local-user'], nextNumber: 12, createdAt: new Date().toISOString() }],
    activeBoardId: board,
    tasks: [
      t('todo', 'Book the risograph printer', 'high', day(1)),
      t('todo', 'Ask Noor for the rooftop photos', 'medium', day(2)),
      t('todo', 'Write the back cover', 'low', null),
      t('todo', 'Fold 200 copies (bring snacks)', 'none', day(6)),
      t('in_progress', 'Lay out pages 8 to 12', 'high', day(0), 'Two columns, big page numbers, no drop caps this time.'),
      t('in_progress', 'Pick the cover yellow', 'medium', null),
      t('done', 'Choose a theme: rooftops', 'none', null),
      t('done', 'Order the paper', 'medium', null),
      t('done', 'Interview the pigeon man', 'low', null),
    ],
  });
}

// ── notes ──
{
  const note = (i: number, title: string, body: string, pinned: boolean, hoursAgo: number) => {
    const at = new Date(Date.now() - hoursAgo * 3_600_000).toISOString();
    return { id: `n${i}`, notebookId: 'nb-personal', number: i, title, body, pinned, assigneeId: null, createdAt: at, updatedAt: at };
  };
  useNotesStore.setState({
    notebooks: [{ id: 'nb-personal', name: 'Zine', memberIds: ['local-user'], nextNumber: 9, createdAt: new Date().toISOString() }],
    activeNotebookId: 'nb-personal',
    selectedId: 'n1',
    notes: [
      note(
        1,
        'Issue 03: rooftops',
        '## The idea\nEverything in this issue happens **above the fourth floor**.\n\n- [x] Interview the pigeon man\n- [x] Noor’s sunset photos\n- [ ] A map of every rooftop garden we can see from the flat\n- [ ] Back cover: something quiet\n\n> “You don’t train them. You turn up at the same time every day.”\n\n### Page plan\n| Page | What |\n| --- | --- |\n| 1 | Cover, one big yellow |\n| 2–7 | The pigeon man |\n| 8–12 | Rooftops, a photo essay |\n',
        true,
        1,
      ),
      note(2, 'Playlist for folding night', 'Nothing with a drop. Two hours at least.', true, 5),
      note(3, 'Things the printer said', 'Yellow first, then blue. Leave 3 mm.', false, 26),
      note(4, 'Dinner rota', 'Mon Theo, Tue me, Wed whoever loses.', false, 30),
      note(5, 'Names we did not use', 'Gutter. Fourth Floor. Pigeon Post.', false, 80),
    ],
  });
}

// ── focus ──
{
  const at = (h: number, m: number) => {
    const d = new Date();
    d.setHours(h, m, 0, 0);
    return d.toISOString();
  };
  const s = (i: number, minutes: number, completedAt: string, intent: string) => ({
    id: `s${i}`,
    phase: 'focus' as const,
    minutes,
    completedAt,
    intent,
    taskId: null,
  });
  useTimerStore.setState({
    intent: 'Lay out pages 8 to 12',
    cycle: 2,
    sessions: [
      s(1, 25, at(9, 32), 'Page plan'),
      s(2, 25, at(10, 4), 'Cover yellow'),
      ...[1, 2, 3, 4].map((d) => ({ ...s(10 + d, 50, new Date(Date.now() - d * 86_400_000).toISOString(), 'Interview'), id: `p${d}` })),
    ],
  });
  useMainFocusStore.getState().setToday('Finish page 12');
}

// ── people ──
{
  const server = new MemoryServer();
  server.users.set(ME, { id: ME, username: 'kit', displayName: 'Kit', designation: 'Layout & snacks' });
  const noor = server.addUser('noor', 'Noor', undefined, { designation: 'Photos', bio: 'Mostly on the roof.' });
  const theo = server.addUser('theo', 'Theo', undefined, { designation: 'Words', bio: 'Will rewrite it once more.' });
  const juno = server.addUser('juno', 'Juno', undefined, { designation: 'Printing' });
  const wes = server.addUser('wes', 'Wes', undefined, { designation: 'Moral support' });
  const ago = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
  const post = (communityId: string, channelId: string, authorId: string, body: string, m: number, replyTo: string | null = null) => {
    const id = crypto.randomUUID();
    server.messages.push({
      id,
      communityId,
      channelId,
      authorId,
      body,
      attachments: [],
      replyTo,
      createdAt: ago(m),
      editedAt: null,
      deletedAt: null,
      hiddenAt: null,
      hiddenBy: null,
      hiddenReason: '',
      linksRemovedAt: null,
    });
    return id;
  };
  const react = (communityId: string, messageId: string, emoji: string, ...users: string[]) => {
    for (const userId of users) server.reactions.push({ messageId, communityId, userId, emoji });
  };
  const channel = (communityId: string, name: string, topic: string) => {
    const id = crypto.randomUUID();
    server.channels.push({ id, communityId, name, topic, slowmodeSeconds: 0 });
    return id;
  };
  const read = (channelId: string, m: number) => server.reads.set(`${ME}|${channelId}`, ago(m));
  void (async () => {
    const mine = server.api(ME);
    const club = await mine.createCommunity({ name: 'Zine Club', description: 'Issue 03 or bust.', hue: 335 });
    const inv = await mine.createInvite(club, { maxUses: null, expiresInHours: null });
    for (const id of [noor, theo, juno, wes]) await server.api(id).joinCommunity(inv.code);
    const general = server.channels.find((c) => c.communityId === club && c.name === 'general')?.id as string;
    const layouts = channel(club, 'layouts', 'Pages, grids, arguments about margins');
    const photos = channel(club, 'rooftop-photos', 'Noor is up there again');
    const folding = channel(club, 'folding-night', 'Thursday, 7 pm, bring snacks');
    const movies = channel(club, 'movie-night', 'Whoever picks last time picks last');
    post(club, general, theo, 'the pigeon man said yes!!', 214);
    const a = post(club, general, noor, 'he let me hold one. his name is Gerald', 209);
    react(club, a, '😭', theo, juno, ME, wes);
    react(club, a, '🐦', juno, ME);
    post(club, general, juno, 'printer has a slot on Friday if the files are in by 5', 96);
    const b = post(club, general, ME, 'pages 8 to 12 are nearly there, I just need the sunset one', 91);
    post(club, general, noor, 'uploading it now, the good one with the washing line', 88, b);
    const c = post(club, general, wes, 'I have done nothing but I have bought crisps', 34);
    react(club, c, '👑', noor, theo, juno, ME);
    post(club, general, theo, 'back cover: “look up more”. too much?', 12);
    const d = post(club, general, juno, 'no. that’s the one', 9);
    react(club, d, '💛', theo, noor, ME);
    post(club, layouts, ME, 'New grid. Two columns, page numbers the size of a fist.', 300);
    post(club, photos, noor, 'Third roof this week.', 60);
    post(club, folding, wes, 'Is it a potluck or do we just eat crisps', 45);
    post(club, movies, juno, 'My turn. No, you don’t get a vote.', 20);
    read(general, 0);
    read(layouts, 0);
    read(photos, 200);
    read(folding, 200);
    read(movies, 0);
    const flat = await server.api(theo).createCommunity({ name: 'Flat 4B', description: 'Bins are Tuesday.', hue: 45 });
    const fi = await server.api(theo).createInvite(flat, { maxUses: null, expiresInHours: null });
    await mine.joinCommunity(fi.code);
    const phys = await server.api(juno).createCommunity({ name: 'Physics survivors', description: 'Problem sets, tears.', hue: 220 });
    const pi = await server.api(juno).createInvite(phys, { maxUses: null, expiresInHours: null });
    await mine.joinCommunity(pi.code);
    Object.assign(window, { __club: club, __channels: { general, layouts, photos, folding, movies }, __ready: true });
  })();
  const music = new MemoryNowPlayingServer();
  const act = new MemoryActivityServer();
  (act as unknown as { id: () => string }).id = () => crypto.randomUUID();
  const m = 60_000;
  const nn = act.seedNote(noor, 'on the roof until the light goes', null, 24 * m);
  act.seedNote(theo, 'rewriting page 3. again.', null, 70 * m);
  act.seedNote(wes, 'crisps: acquired', null, 34 * m);
  const ref = { ownerId: noor, kind: 'note' as const, key: nn.id };
  for (const by of [theo, juno, wes]) act.seedLike(ref, by);
  act.seedComment(ref, juno, 'save us a chair', 12 * m);
  const blocks = new MemoryBlocksServer();
  act.hides = blocks.hides;
  setCommunityApiForTesting(server.api(ME));
  setNowPlayingApiForTesting(music.api(ME));
  setBlocksApiForTesting(blocks.api(ME));
  setActivityApiForTesting(act.api(ME));
  Object.assign(window, { __server: server, __api: (id: string) => server.api(id), __people: { noor, theo, juno, wes, me: ME } });
}

Object.assign(window, {
  __feed: (tool: string) => import('./feed').then((m) => m.feed(tool)),
  __look: useAppearanceStore,
  __timer: useTimerStore,
  __kanban: useKanbanStore,
  __theme: useThemeStore,
});

// "Dusk style on · Undo" is right in the app and noise in a clip
const quiet = document.createElement('style');
quiet.textContent = '[data-sonner-toaster] { display: none !important; }';
document.head.append(quiet);

const root = document.getElementById('root');
if (!root) throw new Error('#root not found');
ReactDOM.createRoot(root).render(<App />);
