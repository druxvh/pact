// The small tools, driven through the moments that used to go wrong: settings changed while something runs, a format the browser refuses.
import { type ComponentType, createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui';
import { click, type Mounted, mount, press, run, type as typeInto } from '@/test/render';

vi.mock('@/lib/toast', () => ({ notify: { success: vi.fn(), error: vi.fn(), info: vi.fn(), action: vi.fn(), undo: vi.fn() } }));

let view: Mounted | null = null;
const show = async (tool: ComponentType) => {
  view = await mount(createElement(TooltipProvider, null, createElement(tool)));
  return view.container;
};
const button = (name: string | RegExp) => {
  const b = [...document.querySelectorAll('button')].find((x) => {
    const label = `${x.getAttribute('aria-label') ?? ''}${(x.textContent ?? '').trim()}`;
    return typeof name === 'string' ? label === name : name.test(label);
  });
  if (!b) throw new Error(`no button ${name}`);
  return b;
};
const q = <T extends Element>(selector: string): T => {
  const el = document.querySelector<T>(selector);
  if (!el) throw new Error(`no ${selector}`);
  return el;
};
const pass = (ms: number) => run(() => void vi.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  if (!('ResizeObserver' in globalThis))
    (globalThis as Record<string, unknown>).ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
});
afterEach(async () => {
  await view?.unmount();
  view = null;
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Dice, coin & picker', () => {
  const dice = () => [...document.querySelectorAll('.size-20')].map((d) => Number(d.textContent));

  it('changing the dice while they tumble ends the roll: no d20 numbers under “d4”, no two dice under “1×”', async () => {
    vi.useFakeTimers();
    await show((await import('./RandomTool')).default);
    await click(button('d20'));
    await click(button('Roll'));
    await pass(100);
    expect(dice()).toHaveLength(2);
    await click(button('d4'));
    await click(button('1×'));
    await pass(3000);
    expect(dice()).toEqual([]);
    expect(document.body.textContent).toContain('Roll 1 × d4');
    await click(button(/^Roll/));
    await pass(3000);
    expect(dice()).toHaveLength(1);
    expect(dice()[0]).toBeLessThanOrEqual(4);
  });

  const picker = async (options: string[]) => {
    vi.useFakeTimers();
    await show((await import('./RandomTool')).default);
    await click(button('Picker'));
    await typeInto(q<HTMLTextAreaElement>('#picker-options'), options.join('\n'));
  };

  it('picks from 300 options in seconds, not minutes', async () => {
    await picker(Array.from({ length: 300 }, (_, i) => `o${i}`));
    await click(button('Pick one'));
    await pass(7000);
    expect(document.body.textContent).toMatch(/The winner is o\d+/);
  });

  it('the running highlight stops on the winner', async () => {
    await picker(['a', 'b', 'c']);
    let last = '';
    await click(button('Pick one'));
    for (let i = 0; i < 400 && !/The winner is/.test(document.body.textContent ?? ''); i++) {
      last = document.querySelector('.bg-brand-soft.text-brand-text[dir=auto]')?.textContent ?? last;
      await pass(20);
    }
    expect(document.body.textContent).toContain(`The winner is ${last}`);
  });

  it('editing the list ends a pick that is running', async () => {
    await picker(['a', 'b', 'c', 'd']);
    await click(button('Pick one'));
    await pass(200);
    await typeInto(q<HTMLTextAreaElement>('#picker-options'), 'x\ny');
    await pass(10_000);
    expect(document.body.textContent).not.toContain('The winner is');
    expect(button('Pick one').disabled).toBe(false);
  });

  it('shuffling a list past the cap keeps every line', async () => {
    await picker(Array.from({ length: 350 }, (_, i) => `o${i}`));
    await click(button('Shuffle order'));
    expect(new Set(q<HTMLTextAreaElement>('#picker-options').value.split('\n')).size).toBe(350);
  });
});

describe('Calculator', () => {
  it('“( )” closes after a percent, a factorial or a trailing point', async () => {
    vi.stubGlobal('requestAnimationFrame', () => 0);
    await show((await import('./CalcTool')).default);
    const input = q<HTMLInputElement>('input[aria-label=Expression]');
    for (const [before, after] of [
      ['(200+10%', '(200+10%)'],
      ['(5!', '(5!)'],
      ['(5.', '(5.)'],
      ['(5+', '(5+('],
    ] as const) {
      await typeInto(input, before);
      input.setSelectionRange(before.length, before.length);
      await click(button(/^\( \)/));
      expect(input.value).toBe(after);
    }
    await press(input, 'Escape');
    expect(input.value).toBe('');
  });
});

describe('Colour & contrast', () => {
  const set = (label: string, value: string) => typeInto(q<HTMLInputElement>(`input[aria-label="${label} colour value"]`), value);
  const ratio = () => /(\d+\.\d\d):1/.exec(document.body.textContent ?? '')?.[1];

  it('judges a see-through text colour as it looks, and fixes it', async () => {
    await show((await import('./ColorTool')).default);
    await set('Foreground', 'rgb(0 0 0 / 10%)');
    await set('Background', '#ffffff');
    expect(ratio()).toBe('1.24'); // it said 21.00 and passed everything
    await click(button('Fix foreground'));
    expect(Number(ratio())).toBeGreaterThanOrEqual(4.5);
  });

  it('never shows 4.50 for something that fails 4.5', async () => {
    await show((await import('./ColorTool')).default);
    await set('Foreground', '#0078d7');
    await set('Background', '#ffffff');
    expect(ratio()).toBe('4.49');
    expect(button('Fix foreground')).toBeTruthy();
    await set('Foreground', '#000000');
    expect(ratio()).toBe('21.00');
  });
});

describe('Image compressor', () => {
  const pick = async (name: string) => {
    const input = q<HTMLInputElement>('input[type=file]');
    Object.defineProperty(input, 'files', { value: [new File([new Uint8Array(50_000)], name, { type: 'image/png' })], configurable: true });
    await run(() => void input.dispatchEvent(new Event('change', { bubbles: true })));
  };
  /** A browser that decodes everything at once and encodes the types in `can`. */
  const browser = (can: () => string[]) => {
    vi.stubGlobal('createImageBitmap', async () => ({ width: 100, height: 20_000, close() {} }));
    vi.stubGlobal(
      'Image',
      class {
        naturalWidth = 100;
        naturalHeight = 20_000;
        onload: (() => void) | null = null;
        set src(_: string) {
          queueMicrotask(() => this.onload?.());
        }
      },
    );
    const ctx = { drawImage() {}, fillRect() {} } as unknown as CanvasRenderingContext2D;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ctx as never);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((cb, type = '') =>
      cb(can().includes(type) ? new Blob([new Uint8Array(type === 'image/webp' ? 100 : 1000)], { type }) : null),
    );
  };
  const settle = (ms = 400) => run(() => new Promise((r) => setTimeout(r, ms)));

  it('a screenshot too tall for WebP is still compressed as PNG', async () => {
    browser(() => ['image/png', 'image/webp']); // Chrome does answer for WebP, with the picture cut off at 16,383 px
    await show((await import('./ImageTool')).default);
    await pick('long.png');
    await settle();
    expect(document.body.textContent).toContain('98% smaller');
  });

  it('a failure says so, instead of spinning for ever or leaving the last result to be downloaded', async () => {
    let can = ['image/png'];
    browser(() => can);
    await show((await import('./ImageTool')).default);
    await pick('long.png');
    await settle();
    can = [];
    await click(button('WebP'));
    await settle();
    expect(document.body.textContent).toContain('No result');
    expect(document.body.textContent).not.toContain('smaller');
    expect(button('Download').disabled).toBe(true);
    can = ['image/jpeg'];
    await click(button('JPG'));
    await settle();
    expect(document.body.textContent).toContain('98% smaller');
  });
});
