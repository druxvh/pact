import { beforeEach, describe, expect, it, vi } from 'vitest';
import { type AppearanceCommand, appearanceCommands, MIN_QUERY, MIN_WORDS_QUERY, matchAppearance } from '@/app/appearanceCommands';
import { staticActions } from '@/app/paletteSources';
import { OMNI_EFFECTS } from '@/lib/appearance/omniEffect';
import { THEME_STYLES } from '@/lib/appearance/themeStyle';
import { useAppearanceStore } from '@/store/useAppearanceStore';
import { useThemeStore } from '@/store/useThemeStore';

vi.mock('@/lib/toast', () => ({ notify: { success: vi.fn(), error: vi.fn(), info: vi.fn(), action: vi.fn(), undo: vi.fn() } }));

beforeEach(() => {
  document.documentElement.className = 'dark';
  useThemeStore.setState({ mode: 'dark', resolved: 'dark' });
  useAppearanceStore.getState().resetAppearance();
});

const byId = (id: string) => appearanceCommands().find((c) => c.id === id) as AppearanceCommand;

describe('the command list', () => {
  it('has one command per light / dark / system / toggle, per style in the registry and per search bar effect', () => {
    const cmds = appearanceCommands();
    expect(cmds.filter((c) => c.kind === 'theme').map((c) => c.id)).toEqual(['action:theme', 'theme:light', 'theme:dark', 'action:system-theme']);
    expect(cmds.filter((c) => c.kind === 'style').map((c) => c.id)).toEqual(THEME_STYLES.map((s) => `style:${s.id}`));
    expect(cmds.filter((c) => c.kind === 'effect').map((c) => c.id)).toEqual(OMNI_EFFECTS.map((e) => `effect:${e.id}`));
  });

  it('has unique ids, an icon and a short action label on every command, and a hint of what a style or effect is', () => {
    const cmds = appearanceCommands();
    expect(new Set(cmds.map((c) => c.id)).size).toBe(cmds.length);
    for (const c of cmds) {
      expect(c.icon, c.id).toBeTruthy();
      expect(c.action.length, c.id).toBeLessThanOrEqual(20); // the row prints it beside ↵ in a narrow column
      if (c.kind !== 'theme') expect(c.subtitle?.length, c.id).toBeGreaterThan(0);
    }
  });

  it('marks exactly one option per kind as the current one, and follows the stores', () => {
    const current = (kind: string) =>
      appearanceCommands()
        .filter((c) => c.kind === kind && c.current)
        .map((c) => c.id);
    expect(current('theme')).toEqual(['theme:dark']);
    expect(current('style')).toEqual(['style:default']);
    expect(current('effect')).toEqual(['effect:none']);
    useThemeStore.setState({ mode: 'light', resolved: 'light' });
    useAppearanceStore.getState().setStyle('dusk');
    useAppearanceStore.getState().setOmniEffect('lava');
    expect(current('theme')).toEqual(['theme:light']);
    expect(current('style')).toEqual(['style:dusk']);
    expect(current('effect')).toEqual(['effect:lava']);
    useThemeStore.setState({ mode: 'system', resolved: 'dark' });
    expect(current('theme')).toEqual(['action:system-theme']); // System, not "Dark", even though the OS is dark
  });

  it('the toggle says what it would leave behind', () => {
    expect(byId('action:theme').subtitle).toBe('Dark now');
    useThemeStore.setState({ mode: 'light', resolved: 'light' });
    expect(byId('action:theme').subtitle).toBe('Light now');
  });

  it('the two theme commands that predate the group are the static actions the alias list knows (their ids and titles cannot drift)', () => {
    const legacy = staticActions().filter((a) => a.appearance);
    expect(legacy.map((a) => `action:${a.id}`).sort()).toEqual(['action:system-theme', 'action:theme']);
    for (const a of legacy) {
      const c = byId(`action:${a.id}`);
      expect(c.title, a.id).toBe(a.title);
      expect(c.icon, a.id).toBe(a.icon);
    }
  });

  it('never searches on the word "search" (ten effect rows would answer every web search that starts with it)', () => {
    for (const c of appearanceCommands()) {
      expect(`${c.label} ${c.keywords}`.toLowerCase(), c.id).not.toMatch(/search/);
      expect(c.title.toLowerCase(), c.id).not.toMatch(/search/);
    }
  });
});

describe('style tone commands', () => {
  it('are listed only while the style in use has two or more tones, in the registry’s order, with the one in use marked', () => {
    expect(appearanceCommands().filter((c) => c.kind === 'tone')).toEqual([]); // Default has none
    useAppearanceStore.getState().setStyle('dusk');
    expect(appearanceCommands().filter((c) => c.kind === 'tone')).toEqual([]);
    useAppearanceStore.getState().setStyle('ultramarine');
    const tones = appearanceCommands().filter((c) => c.kind === 'tone');
    expect(tones.map((c) => c.id)).toEqual(['tone:blue', 'tone:black']);
    expect(tones.map((c) => c.current)).toEqual([true, false]);
    expect(tones.map((c) => c.label)).toEqual(['Blue', 'Black']);
    for (const c of tones) {
      expect(c.subtitle, c.id).toContain('Ultramarine'); // it names the style it recolours, from the registry
      expect(c.action.length, c.id).toBeLessThanOrEqual(20);
    }
  });

  it('"black" finds the tone from three letters, a kind word lists the tones, and a name finds no other kind of thing', () => {
    useAppearanceStore.getState().setStyle('ultramarine');
    const score = (q: string, id: string) => matchAppearance(q, byId(id)).score;
    expect(score('bla', 'tone:black')).toBeGreaterThan(0);
    expect(score('blu', 'tone:blue')).toBeGreaterThan(0);
    expect(score('bla', 'tone:blue')).toBe(0);
    expect(score('tone', 'tone:black')).toBeGreaterThan(0);
    expect(score('tones', 'tone:blue')).toBeGreaterThan(0);
    expect(score('tone', 'style:ultramarine')).toBe(0);
    expect(score('style', 'tone:black')).toBe(0);
    expect(score('appearance', 'tone:black')).toBeGreaterThan(score('appearance', 'effect:lava')); // themes, styles, tones, then effects
    expect(score('appearance', 'style:dusk')).toBeGreaterThan(score('appearance', 'tone:black'));
    // the one in use comes first when the kind is named, so ↵ on a word you only meant to explore changes nothing
    expect(score('tone', 'tone:blue')).toBeGreaterThan(score('tone', 'tone:black'));
  });

  it('running one does what Settings → Tone does, says so with an Undo that puts the tone back, and a second run changes nothing', async () => {
    const { applyTone } = await import('@/app/appearanceCommands');
    const { notify } = await import('@/lib/toast');
    useAppearanceStore.getState().setStyle('ultramarine');
    applyTone('black');
    expect(useAppearanceStore.getState().styleTone).toBe('black');
    expect(notify.undo).toHaveBeenCalledTimes(1);
    const undo = (notify.undo as ReturnType<typeof vi.fn>).mock.calls.at(-1)?.[1] as () => void;
    applyTone('black');
    expect(notify.info).toHaveBeenCalled();
    expect(notify.undo).toHaveBeenCalledTimes(1);
    undo();
    expect(useAppearanceStore.getState().styleTone).toBe('blue');
    applyTone('nope');
    expect(useAppearanceStore.getState().styleTone).toBe('blue');
  });

  it('an effect says it is shown around the Home search box — except in a style that draws none (Stark), which keeps the choice and says so', async () => {
    const { applyEffect } = await import('@/app/appearanceCommands');
    const { notify } = await import('@/lib/toast');
    const said = () => (notify.success as ReturnType<typeof vi.fn>).mock.calls.at(-1) as [string, string?];
    applyEffect('aurora');
    expect(said()).toEqual(['Aurora effect on', 'Shown around the Home search box.']);
    useAppearanceStore.getState().setStyle('stark');
    applyEffect('fire');
    expect(useAppearanceStore.getState().omniEffect).toBe('fire'); // kept for the next style
    expect(said()[0]).toBe('Fire effect chosen');
    expect(said()[1]).toContain('Stark keeps the search box plain');
    applyEffect('none');
    expect(said()).toEqual(['Search bar effect off']);
  });

  it('picking a style puts the tone back to the new style’s own, and Undo on a style takes the tone back too', async () => {
    const { applyStyle } = await import('@/app/appearanceCommands');
    const { notify } = await import('@/lib/toast');
    useAppearanceStore.getState().setStyle('ultramarine');
    useAppearanceStore.getState().setStyleTone('black');
    applyStyle('dusk');
    expect(useAppearanceStore.getState().styleTone).toBe('');
    const undo = (notify.undo as ReturnType<typeof vi.fn>).mock.calls.at(-1)?.[1] as () => void;
    undo();
    expect(useAppearanceStore.getState().style).toBe('ultramarine');
    expect(useAppearanceStore.getState().styleTone).toBe('black');
  });
});

describe('matchAppearance', () => {
  const score = (q: string, id: string) => matchAppearance(q, byId(id)).score;

  it('matches nothing under the minimum length, so one or two letters never pull a dozen rows into a search', () => {
    expect(MIN_QUERY).toBe(3);
    for (const q of ['d', 'du', 'fi']) for (const c of appearanceCommands()) expect(matchAppearance(q, c).score, `${q} ${c.id}`).toBe(0);
    expect(score('dus', 'style:dusk')).toBeGreaterThan(0);
  });

  it('an empty query scores everything 1 (the provider decides what the empty box shows)', () => {
    for (const c of appearanceCommands()) expect(matchAppearance('', c)).toEqual({ score: 1, matches: [] });
  });

  it('a kind word lists the kind — and only that kind — in Settings’ order, the one in use first', () => {
    useAppearanceStore.getState().setStyle('dotmatrix');
    const styles = THEME_STYLES.map((s) => `style:${s.id}`);
    const ranked = [...styles].sort((a, b) => score('style', b) - score('style', a));
    expect(ranked[0]).toBe('style:dotmatrix');
    expect(ranked.slice(1)).toEqual(styles.filter((id) => id !== 'style:dotmatrix'));
    for (const c of appearanceCommands().filter((x) => x.kind !== 'style')) expect(matchAppearance('style', c).score, c.id).toBe(0);
  });

  it('three letters find an option by its own name only; the other ways in start at four', () => {
    expect(MIN_WORDS_QUERY).toBe(4);
    for (const q of ['sty', 'eff', 'the', 'mod', 'app']) for (const c of appearanceCommands()) expect(matchAppearance(q, c).score, `${q} ${c.id}`).toBe(0);
    expect(score('dar', 'theme:dark')).toBeGreaterThan(0);
    expect(score('lig', 'theme:light')).toBeGreaterThan(0);
    expect(score('ult', 'style:ultramarine')).toBeGreaterThan(0);
    expect(score('flam', 'effect:fire')).toBeGreaterThan(0); // a synonym, from four
    expect(score('mist', 'effect:haze')).toBeGreaterThan(0);
  });

  it('knows the plural, the other word for it, and the start of a kind word four letters in', () => {
    for (const q of ['styles', 'look', 'styl']) expect(score(q, 'style:dusk'), q).toBeGreaterThan(0);
    for (const q of ['effects', 'effe']) expect(score(q, 'effect:fire'), q).toBeGreaterThan(0);
    for (const q of ['themes', 'mode', 'them']) expect(score(q, 'theme:light'), q).toBeGreaterThan(0);
    expect(score('appea', 'style:dusk')).toBeGreaterThan(0);
    expect(score('appearance', 'effect:fire')).toBeGreaterThan(0);
    expect(score('appearance', 'theme:light')).toBeGreaterThan(score('appearance', 'style:dusk')); // themes, then styles, then effects
    expect(score('appearance', 'style:dusk')).toBeGreaterThan(score('appearance', 'effect:lava'));
  });

  it('"app" (an ordinary word start) names nothing', () => {
    for (const c of appearanceCommands()) expect(matchAppearance('app', c).score, c.id).toBe(0);
  });

  it('otherwise ranks by what the option is called, and highlights it in the title, not in the verb', () => {
    const dusk = matchAppearance('dusk', byId('style:dusk'));
    expect(dusk.score).toBeGreaterThan(900);
    expect(dusk.matches).toEqual([4, 5, 6, 7]);
    expect(byId('style:dusk').title.slice(4, 8)).toBe('Dusk');
    // a name that is not in the title (None → "Turn off the effect") still finds the row, with nothing to highlight
    const none = matchAppearance('none', byId('effect:none'));
    expect(none.score).toBeGreaterThan(0);
    expect(none.matches).toEqual([]);
  });

  it('a partial name finds it, and a name does not find a different kind of thing', () => {
    expect(score('ultra', 'style:ultramarine')).toBeGreaterThan(0);
    expect(score('stard', 'effect:stardust')).toBeGreaterThan(0);
    expect(score('dusk', 'effect:stardust')).toBe(0);
    expect(score('fire', 'style:dusk')).toBe(0);
  });
});
