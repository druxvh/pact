import { beforeEach, describe, expect, it } from 'vitest';
import { useSettingsStore } from '@/store/useSettingsStore';
import { countingAllowedFor, countingAvailableFor } from './gate';
import { countingAvailable } from './index';
import { NOTICE_COPY, type NoticeDeps, startUsageNotice } from './notice';
import { NOTICE_KEY, usageNoticeSeen, useUsageNoticeStore } from './noticeState';

function fake(over: Partial<{ applicable: boolean; seen: boolean; visible: boolean }> = {}) {
  const state = { applicable: true, seen: false, visible: true, ...over, off: 0, shown: 0 };
  let timer: (() => void) | undefined;
  let visibleCb: (() => void) | undefined;
  let actions: Parameters<NoticeDeps['show']>[0] | undefined;
  const deps: NoticeDeps = {
    applicable: () => state.applicable,
    seen: () => state.seen,
    markSeen: () => {
      state.seen = true;
    },
    setCountingOff: () => {
      state.off++;
    },
    show: (a) => {
      state.shown++;
      actions = a;
    },
    visible: () => state.visible,
    onVisible: (cb) => {
      visibleCb = cb;
      return () => {
        visibleCb = undefined;
      };
    },
    setTimer: (cb) => {
      timer = cb;
      return 1;
    },
    clearTimer: () => {
      timer = undefined;
    },
  };
  return {
    state,
    deps,
    fire: () => timer?.(),
    becomeVisible: () => {
      state.visible = true;
      visibleCb?.();
    },
    actions: () => actions,
    waiting: () => visibleCb !== undefined,
  };
}

describe('the first-run usage notice', () => {
  it('is shown once, after a moment, to someone who would be counted — and counting begins only then', () => {
    const f = fake();
    startUsageNotice(f.deps);
    expect(f.state.shown).toBe(0);
    expect(f.state.seen).toBe(false); // nothing is "seen" before it is on screen
    f.fire();
    expect(f.state.shown).toBe(1);
    expect(f.state.seen).toBe(true);
  });

  it('is not shown again to someone who already saw it', () => {
    const f = fake({ seen: true });
    startUsageNotice(f.deps);
    f.fire();
    expect(f.state.shown).toBe(0);
  });

  it('is not shown where nothing would be counted (setting off, no backend, Firefox consent declined, a dev build)', () => {
    const f = fake({ applicable: false });
    startUsageNotice(f.deps);
    f.fire();
    expect(f.state.shown).toBe(0);
    expect(f.state.seen).toBe(false);
  });

  it('a background tab has not shown it to anyone: it waits for the page to become visible', () => {
    const f = fake({ visible: false });
    startUsageNotice(f.deps);
    f.fire();
    expect(f.state.shown).toBe(0);
    expect(f.state.seen).toBe(false);
    expect(f.waiting()).toBe(true);
    f.becomeVisible();
    expect(f.state.shown).toBe(1);
    expect(f.state.seen).toBe(true);
    expect(f.waiting()).toBe(false);
  });

  it('has a one-click opt-out that switches counting off, and OK leaves it on', () => {
    const f = fake();
    startUsageNotice(f.deps);
    f.fire();
    f.actions()?.dismiss();
    expect(f.state.off).toBe(0);
    f.actions()?.turnOff();
    expect(f.state.off).toBe(1);
  });

  it('can be cancelled before it fires (the page went away), and then shows nothing', () => {
    const f = fake();
    const stop = startUsageNotice(f.deps);
    stop();
    f.fire();
    expect(f.state.shown).toBe(0);
  });

  it('its words say what the privacy policy says: anonymous, never content, no IP stored, on by default, how to turn it off', () => {
    const text = `${NOTICE_COPY.title} ${NOTICE_COPY.body}`;
    for (const phrase of [
      'anonymous',
      'never what you write, search or open',
      'no IP address is stored',
      'on by default',
      'turn it off',
      'Settings → Your data',
    ]) {
      expect(text, phrase).toContain(phrase);
    }
    expect(NOTICE_COPY.turnOff).toBe('Turn off');
  });
});

describe('the notice flag (per browser, persisted)', () => {
  beforeEach(() => {
    localStorage.clear();
    useUsageNoticeStore.setState({ seenAt: 0 });
  });

  it('starts unseen, is set once with a time, and is written to localStorage', () => {
    expect(usageNoticeSeen()).toBe(false);
    useUsageNoticeStore.getState().markSeen(1_700_000_000_000);
    expect(usageNoticeSeen()).toBe(true);
    expect(useUsageNoticeStore.getState().seenAt).toBe(1_700_000_000_000);
    useUsageNoticeStore.getState().markSeen(1_800_000_000_000); // seeing it again does not move the time
    expect(useUsageNoticeStore.getState().seenAt).toBe(1_700_000_000_000);
    expect(JSON.parse(localStorage.getItem(NOTICE_KEY) ?? '{}')).toMatchObject({ state: { seenAt: 1_700_000_000_000 } });
  });

  it('a hand-edited or broken value means "not seen", never "seen"', async () => {
    for (const bad of ['{"state":{"seenAt":"yes"},"version":1}', '{"state":{"seenAt":-5},"version":1}', '{"state":null,"version":1}', 'not json']) {
      localStorage.setItem(NOTICE_KEY, bad);
      await useUsageNoticeStore.persist.rehydrate();
      expect(usageNoticeSeen(), bad).toBe(false);
    }
  });
});

describe('nothing is counted before the notice has been shown', () => {
  const all = { setting: true, consent: true, backend: true, dev: false, noticeSeen: true };

  it('counting needs every condition, and the notice is one of them', () => {
    expect(countingAllowedFor(all)).toBe(true);
    expect(countingAllowedFor({ ...all, noticeSeen: false })).toBe(false); // the point of this file
    expect(countingAllowedFor({ ...all, setting: false })).toBe(false);
    expect(countingAllowedFor({ ...all, consent: false })).toBe(false);
    expect(countingAllowedFor({ ...all, backend: false })).toBe(false);
    expect(countingAllowedFor({ ...all, dev: true })).toBe(false);
  });

  it('"available" is everything except the notice — what the notice asks before it appears', () => {
    const { noticeSeen: _n, ...rest } = all;
    expect(countingAvailableFor(rest)).toBe(true);
    expect(countingAvailableFor({ ...rest, setting: false })).toBe(false);
    expect(countingAvailableFor({ ...rest, backend: false })).toBe(false);
  });

  it('the real wiring: a dev build with no backend counts nothing even once the notice has been seen', () => {
    useSettingsStore.setState({ analytics: true });
    useUsageNoticeStore.getState().markSeen(1_700_000_000_000);
    expect(countingAvailable()).toBe(false);
    useSettingsStore.setState({ analytics: false });
    expect(countingAvailable()).toBe(false);
  });
});
