import { beforeEach, describe, expect, it, vi } from 'vitest';
import { APPEARANCE_DEFAULTS } from '@/store/useAppearanceStore';
import { applyAppearance, BOOT_KEY } from './apply';
import type { FontDef } from './fonts';

const waiting = new Map<string, { load: () => void; fail: () => void }>();
vi.mock('./fontLoader', () => ({
  ensureFont: () => Promise.resolve(),
  fontCss: (f: FontDef) =>
    new Promise<string>((resolve, reject) => waiting.set(f.id, { load: () => resolve(`/* ${f.id} */`), fail: () => reject(new Error('no file')) })),
}));

const boot = () => JSON.parse(localStorage.getItem(BOOT_KEY) ?? '{}') as { css?: string; fonts?: string };
const settle = () => new Promise((r) => setTimeout(r, 0));

describe('the first-paint cache', () => {
  beforeEach(() => {
    waiting.clear();
    localStorage.clear();
  });

  it('keeps the look you ended on when the font of an earlier one takes longer to load', async () => {
    applyAppearance({ ...APPEARANCE_DEFAULTS, font: 'inter' });
    await settle();
    applyAppearance({ ...APPEARANCE_DEFAULTS, font: 'lora' });
    await settle();
    waiting.get('lora')?.load();
    await settle();
    waiting.get('inter')?.load();
    await settle();
    expect(boot().fonts).toBe('/* lora */');
    expect(boot().css).toContain('Lora');
    expect(boot().css).not.toContain('Inter Variable');
  });

  it('a font that can’t be loaded is not an unhandled rejection, and the rest of the look is cached all the same', async () => {
    const rejected = vi.fn();
    process.on('unhandledRejection', rejected);
    applyAppearance({ ...APPEARANCE_DEFAULTS, font: 'sora' });
    await settle();
    waiting.get('sora')?.fail();
    await settle();
    await settle();
    process.off('unhandledRejection', rejected);
    expect(rejected).not.toHaveBeenCalled();
    expect(boot().css).toContain('Sora');
  });
});
