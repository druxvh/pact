import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuthStore } from '@/store/useAuthStore';
import { click, type Mounted, mount, run, type as typeInto } from '@/test/render';

let offline = false;
vi.mock('@/lib/offlineHooks', () => ({ useOffline: () => offline, useOnlineEpoch: () => 0 }));
const toasts: string[] = [];
vi.mock('@/lib/toast', () => ({
  notify: {
    success: (m: string) => void toasts.push(`ok:${m}`),
    error: (m: string) => void toasts.push(`err:${m}`),
    info: (m: string) => void toasts.push(`info:${m}`),
  },
}));

const { PersonSafetyMenu } = await import('@/features/blocks/PersonSafetyMenu');
const { setBlocksApiForTesting, useBlocksStore } = await import('@/features/blocks/hooks');
const { MemoryBlocksServer } = await import('@/features/blocks/memoryApi');
const { canReport, setSafetyApiForTesting } = await import('./hooks');
const { MemorySafetyServer } = await import('./memoryApi');
const { ReportDialogHost, reportTitle } = await import('./ReportDialog');
const { ReportButton, ReportMenuItem } = await import('./ReportEntry');
const { closeReport, openReport, useReportDialog } = await import('./reportStore');
const { DETAILS_MAX, explainReportError, REPORT_REASONS, SafetyError } = await import('./types');
const { DropdownContent, DropdownMenu, DropdownTrigger } = await import('@/components/ui');

const ME = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const MAYA = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const MSG = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const NOTE = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';

let server: InstanceType<typeof MemorySafetyServer>;
let mounted: Mounted | null = null;
const signIn = () => useAuthStore.setState({ status: 'signedIn', user: { id: ME, email: null, provider: 'github', name: null } });
const settle = () => run(async () => void (await new Promise((r) => setTimeout(r, 20))));
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
const send = () => [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.includes('Send report')) as HTMLButtonElement;
const alertText = () => dialog()?.querySelector('[role="alert"]')?.textContent ?? null;

beforeEach(() => {
  server = new MemorySafetyServer();
  setSafetyApiForTesting(server.api(ME));
  offline = false;
  toasts.length = 0;
  signIn();
});
afterEach(async () => {
  closeReport();
  await mounted?.unmount();
  mounted = null;
  setSafetyApiForTesting(null);
  useAuthStore.setState({ status: 'guest', user: null });
  document.body.innerHTML = '';
});

describe('who can report what', () => {
  it('a real thing that is not yours', () => {
    expect(canReport({ target: MSG, ownerId: MAYA })).toBe(true);
    expect(canReport({ target: MAYA, ownerId: MAYA })).toBe(true);
    expect(canReport({ target: MSG })).toBe(true); // a community has no owner to name
  });
  it('never your own, never as a guest, never a simulated friend or a comment still being sent', () => {
    expect(canReport({ target: MSG, ownerId: ME })).toBe(false);
    expect(canReport({ target: MSG, ownerId: ME.toUpperCase() })).toBe(false);
    expect(canReport({ target: 'alex', ownerId: 'alex' })).toBe(false);
    expect(canReport({ target: 'pending:123', ownerId: MAYA })).toBe(false);
    expect(canReport({ target: MSG, ownerId: '' })).toBe(false); // a deleted account has no one to report
    useAuthStore.setState({ status: 'guest', user: null });
    expect(canReport({ target: MSG, ownerId: MAYA })).toBe(false);
  });
});

describe('openReport', () => {
  it('opens the dialog for what it is given, and closeReport shuts it', () => {
    expect(openReport({ kind: 'message', target: MSG, ownerId: MAYA, name: 'Maya' })).toBe(true);
    expect(useReportDialog.getState().target).toMatchObject({ kind: 'message', target: MSG });
    closeReport();
    expect(useReportDialog.getState().target).toBeNull();
  });
  it('does nothing for a guest or for yourself', () => {
    expect(openReport({ kind: 'profile', target: ME, ownerId: ME })).toBe(false);
    useAuthStore.setState({ status: 'guest', user: null });
    expect(openReport({ kind: 'message', target: MSG, ownerId: MAYA })).toBe(false);
    expect(useReportDialog.getState().target).toBeNull();
  });
});

describe('the report dialog', () => {
  const open = async (over: Partial<Parameters<typeof openReport>[0]> = {}) => {
    mounted = await mount(createElement(ReportDialogHost));
    await run(() => void openReport({ kind: 'message', target: MSG, ownerId: MAYA, name: 'Maya', snippet: 'a rude thing', ...over }));
    await settle();
  };

  it('names what is reported and quotes it', async () => {
    await open();
    expect(dialog()?.textContent).toContain('Report Maya’s message');
    expect(dialog()?.textContent).toContain('a rude thing');
    expect(dialog()?.textContent).toContain('The person isn’t told who reported');
    expect(reportTitle({ kind: 'community', name: 'Pact Club' })).toBe('Report Pact Club');
    expect(reportTitle({ kind: 'note' })).toBe('Report this note');
  });

  it('lists every reason in plain words, and sending waits for one', async () => {
    await open();
    const labels = [...(dialog()?.querySelectorAll('label') ?? [])].map((l) => l.textContent?.trim());
    for (const r of REPORT_REASONS) expect(labels).toContain(r.label);
    expect(labels).toContain('Harassment or bullying');
    expect(send().disabled).toBe(true);
    await click(dialog()?.querySelectorAll('input[type="radio"]')[1] as HTMLElement);
    expect(send().disabled).toBe(false);
  });

  it('holds the details to 500 characters and shows the count', async () => {
    await open();
    const ta = dialog()?.querySelector('textarea') as HTMLTextAreaElement;
    expect(ta.maxLength).toBe(DETAILS_MAX);
    await typeInto(ta, 'x'.repeat(900));
    expect(ta.value.length).toBe(DETAILS_MAX);
    expect(dialog()?.textContent).toContain('500/500');
  });

  it('sends kind, target, reason and details; says thanks; closes', async () => {
    await open();
    await click(dialog()?.querySelectorAll('input[type="radio"]')[0] as HTMLElement);
    await typeInto(dialog()?.querySelector('textarea') as HTMLTextAreaElement, 'it keeps happening');
    await click(send());
    await settle();
    expect(server.reports).toHaveLength(1);
    expect(server.reports[0]).toMatchObject({ reporterId: ME, kind: 'message', target: MSG, reason: 'spam', details: 'it keeps happening' });
    expect(toasts).toEqual(['ok:Report sent']);
    expect(useReportDialog.getState().target).toBeNull();
  });

  it('a repeat is a silent success (the toast is true either way)', async () => {
    server.seed({ reporterId: ME, kind: 'message', target: MSG });
    await open();
    await click(dialog()?.querySelectorAll('input[type="radio"]')[0] as HTMLElement);
    await click(send());
    await settle();
    expect(server.reports).toHaveLength(1);
    expect(toasts).toEqual(['ok:Report sent']);
  });

  it('too many reports: says so plainly and stays open', async () => {
    await open();
    await click(dialog()?.querySelectorAll('input[type="radio"]')[0] as HTMLElement);
    server.failNext = new SafetyError('rate_limited');
    await click(send());
    await settle();
    expect(alertText()).toBe(explainReportError({ code: 'rate_limited' }));
    expect(alertText()).toContain('20');
    expect(useReportDialog.getState().target).not.toBeNull();
    expect(toasts).toEqual([]);
  });

  it.each([
    ['not_allowed', /can’t be reported any more/],
    ['network', /Couldn’t reach the server/],
    ['unavailable', /isn’t available on this server yet/],
    ['not_signed_in', /Sign in/],
  ] as const)('%s reads as a sentence', async (code, pattern) => {
    await open();
    await click(dialog()?.querySelectorAll('input[type="radio"]')[0] as HTMLElement);
    server.failNext = new SafetyError(code);
    await click(send());
    await settle();
    expect(alertText()).toMatch(pattern);
  });

  it('an unknown failure reads as the generic one', async () => {
    await open();
    await click(dialog()?.querySelectorAll('input[type="radio"]')[0] as HTMLElement);
    setSafetyApiForTesting({ ...server.api(ME), report: async () => Promise.reject(new Error('pg: boom')) });
    await click(send());
    await settle();
    expect(alertText()).toBe('Something went wrong. Try again.');
  });

  it('offline: says it needs a connection and cannot be sent', async () => {
    offline = true;
    await open();
    await click(dialog()?.querySelectorAll('input[type="radio"]')[0] as HTMLElement);
    expect(dialog()?.textContent).toContain('Reporting needs a connection');
    expect(send().disabled).toBe(true);
    await click(send());
    expect(server.reports).toHaveLength(0);
  });

  it('starts empty for each thing reported', async () => {
    await open();
    await click(dialog()?.querySelectorAll('input[type="radio"]')[2] as HTMLElement);
    await typeInto(dialog()?.querySelector('textarea') as HTMLTextAreaElement, 'leftover');
    await run(() => void openReport({ kind: 'note', target: NOTE, ownerId: MAYA }));
    await settle();
    expect(dialog()?.querySelector('textarea')?.value).toBe('');
    expect(send().disabled).toBe(true);
  });

  it('closes itself when you sign out', async () => {
    await open();
    await run(() => void useAuthStore.setState({ status: 'guest', user: null }));
    await settle();
    expect(useReportDialog.getState().target).toBeNull();
  });
});

describe('the entries', () => {
  const menu = (child: unknown) =>
    createElement(DropdownMenu, { defaultOpen: true }, createElement(DropdownTrigger, null, 'menu'), createElement(DropdownContent, null, child as never));
  const items = () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].map((e) => e.textContent?.trim());

  it('the menu item shows for someone else’s message, and opens the dialog', async () => {
    mounted = await mount(menu(createElement(ReportMenuItem, { report: { kind: 'message', target: MSG, ownerId: MAYA, name: 'Maya' } })));
    await settle();
    expect(items()).toEqual(['Report message']);
    await click(document.querySelector('[role="menuitem"]') as HTMLElement);
    expect(useReportDialog.getState().target).toMatchObject({ kind: 'message', target: MSG });
  });

  it('no item for your own message, for a guest, or for a simulated friend', async () => {
    const cases: Array<[string, () => void, string]> = [
      ['yours', () => {}, ME],
      ['a guest', () => useAuthStore.setState({ status: 'guest', user: null }), MAYA],
      ['a simulated friend', () => {}, 'alex'],
    ];
    for (const [why, setup, ownerId] of cases) {
      signIn();
      setup();
      mounted = await mount(menu(createElement(ReportMenuItem, { report: { kind: 'message', target: MSG, ownerId } })));
      await settle();
      expect(items(), why).toEqual([]);
      await mounted.unmount();
      mounted = null;
    }
  });

  it('the flag button on a comment: shown for others’, absent for yours and for a guest', async () => {
    mounted = await mount(createElement(ReportButton, { report: { kind: 'comment', target: NOTE, ownerId: MAYA, name: 'Maya' } }));
    expect(document.querySelector('button[aria-label="Report comment by Maya"]')).not.toBeNull();
    await mounted.unmount();
    mounted = await mount(createElement(ReportButton, { report: { kind: 'comment', target: NOTE, ownerId: ME } }));
    expect(document.querySelector('button')).toBeNull();
    await mounted.unmount();
    useAuthStore.setState({ status: 'guest', user: null });
    mounted = await mount(createElement(ReportButton, { report: { kind: 'comment', target: NOTE, ownerId: MAYA } }));
    expect(document.querySelector('button')).toBeNull();
  });
});

describe('the person menu (mute, block, report)', () => {
  const trigger = () => document.querySelector<HTMLButtonElement>('button[aria-label^="More options for"]');
  const items = () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].map((e) => e.textContent?.trim());

  beforeEach(() => {
    const blocks = new MemoryBlocksServer();
    setBlocksApiForTesting(blocks.api(ME));
    useBlocksStore.getState().reset();
  });
  afterEach(() => {
    setBlocksApiForTesting(null);
    useBlocksStore.getState().reset();
  });

  it('on a note it reports the note, with its words', async () => {
    mounted = await mount(createElement(PersonSafetyMenu, { userId: MAYA, name: 'Maya', report: { kind: 'note', target: NOTE, snippet: 'heads down' } }));
    await settle();
    await click(trigger() as HTMLElement);
    await settle();
    expect(items()).toEqual(['Mute', 'Block', 'Report note']);
    await click([...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((e) => e.textContent === 'Report note') as HTMLElement);
    expect(useReportDialog.getState().target).toMatchObject({ kind: 'note', target: NOTE, ownerId: MAYA, name: 'Maya', snippet: 'heads down' });
  });

  it('on a profile card it reports the profile', async () => {
    mounted = await mount(createElement(PersonSafetyMenu, { userId: MAYA, name: 'Maya' }));
    await settle();
    await click(trigger() as HTMLElement);
    await settle();
    await click([...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((e) => e.textContent === 'Report profile') as HTMLElement);
    expect(useReportDialog.getState().target).toMatchObject({ kind: 'profile', target: MAYA, ownerId: MAYA });
  });

  it('is absent for yourself, for a guest and for a simulated friend', async () => {
    for (const [userId, guest] of [
      [ME, false],
      ['alex', false],
      [MAYA, true],
    ] as const) {
      signIn();
      if (guest) useAuthStore.setState({ status: 'guest', user: null });
      mounted = await mount(createElement(PersonSafetyMenu, { userId, name: 'X' }));
      await settle();
      expect(trigger(), `${userId} guest=${guest}`).toBeNull();
      await mounted.unmount();
      mounted = null;
    }
  });
});

describe('a report that is still being sent', () => {
  it('does not close the next one when it gets through', async () => {
    let arrive = () => {};
    setSafetyApiForTesting({
      ...server.api(ME),
      report: () =>
        new Promise<void>((r) => {
          arrive = r;
        }),
    });
    mounted = await mount(createElement(ReportDialogHost));
    await run(() => void openReport({ kind: 'message', target: MSG, ownerId: MAYA }));
    await click(document.querySelector('input[type="radio"]') as HTMLElement);
    await click(send());
    closeReport();
    await run(() => void openReport({ kind: 'note', target: NOTE, ownerId: MAYA }));
    await run(() => arrive());
    await settle();
    expect(useReportDialog.getState().target).toMatchObject({ target: NOTE });
  });
});
