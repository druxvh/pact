// Every tool renders and is driven through its main path in happy-dom; a crashing tool is contained by its own boundary.
import { act, type ComponentType, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui';
import '@/test/render'; // happy-dom: finish animations instantly, flush effects in act()
import { MAX_PICKER_OPTIONS, MAX_TEXT_CHARS } from '@/features/tools/limits';
import { TOOLS } from '@/features/tools/registry';
import { ToolBoundary, toolErrorDetails } from '@/features/tools/ToolBoundary';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('@/lib/toast', () => ({ notify: { success: vi.fn(), error: vi.fn(), info: vi.fn(), action: vi.fn(), undo: vi.fn() } }));
vi.mock('@/lib/clipboard', () => ({ copyText: vi.fn(async () => true) }));
vi.mock('@/features/tools/pdf/render', () => ({
  openPdf: vi.fn(async () => ({ numPages: 1 })),
  closePdf: vi.fn(async () => {}),
  pageSize: vi.fn(async () => ({ width: 600, height: 800 })),
  renderPage: vi.fn(async () => 800),
  rasterizePage: vi.fn(),
}));

let host: HTMLDivElement;
let root: Root;
const errorSpy = vi.spyOn(console, 'error');

beforeEach(() => {
  errorSpy.mockImplementation(() => {});
  if (!('IntersectionObserver' in globalThis))
    (globalThis as Record<string, unknown>).IntersectionObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  if (!('ResizeObserver' in globalThis))
    (globalThis as Record<string, unknown>).ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  errorSpy.mockReset();
});

const mount = (tool: ComponentType) => act(async () => root.render(createElement(TooltipProvider, null, createElement(tool))));
const text = () => host.textContent ?? '';
const setValue = (el: HTMLInputElement | HTMLTextAreaElement, value: string) =>
  act(async () => {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
const click = (el: Element | null | undefined) => act(async () => void el?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })));
const button = (label: RegExp | string) =>
  [...host.querySelectorAll('button')].find((b) =>
    typeof label === 'string' ? (b.textContent ?? '').trim() === label : label.test(`${b.textContent} ${b.getAttribute('aria-label') ?? ''}`),
  );

describe.each(TOOLS.map((t) => [t.id, t] as const))('tool "%s"', (_id, def) => {
  it('renders without errors and unmounts cleanly', async () => {
    const Tool = (await def.load()).default;
    await mount(Tool);
    expect(host.textContent?.length ?? 0).toBeGreaterThan(10);
    expect(host.querySelector('[role=alert]')?.textContent ?? '').not.toMatch(/went wrong|hit a problem/);
    await act(async () => root.render(createElement('div')));
    expect(errorSpy.mock.calls.filter((c) => /not wrapped in act|Maximum update|Cannot update/.test(String(c[0])))).toEqual([]);
  });
});

describe('main paths of the simple tools', () => {
  it('Calculator evaluates, refuses absurd input', async () => {
    await mount((await import('./tools/CalcTool')).default);
    const input = host.querySelector<HTMLInputElement>('input[aria-label=Expression]');
    if (!input) throw new Error('no input');
    await setValue(input, '2(3+4)^2/7');
    expect(text()).toContain('= 14');
    await setValue(input, '9'.repeat(5000));
    expect(text()).toMatch(/Too long/);
  });
  it('Text tools transform, and refuse a paste past the limit while keeping what was there', async () => {
    await mount((await import('./tools/TextTool')).default);
    const area = host.querySelector('textarea');
    if (!area) throw new Error('no textarea');
    await setValue(area, 'hello world');
    await click(button('camelCase'));
    expect(host.querySelector('textarea')?.value).toBe('helloWorld');
    await setValue(area, 'x'.repeat(MAX_TEXT_CHARS + 1));
    expect(host.querySelector('textarea')?.value).toBe('helloWorld');
    expect(text()).toMatch(/limited to 2,000,000 characters/);
  });
  it('Encode & format encodes, formats JSON, and caps what it shows', async () => {
    await mount((await import('./tools/EncodeTool')).default);
    await setValue(host.querySelector('textarea') as HTMLTextAreaElement, 'a b&c');
    expect(text()).toContain('a%20b%26c');
    await setValue(host.querySelector('textarea') as HTMLTextAreaElement, 'y'.repeat(1_000_001));
    expect(text()).toMatch(/limited to 1,000,000 characters/);
  });
  it('Unit converter converts', async () => {
    await mount((await import('./tools/ConvertTool')).default);
    await setValue(host.querySelector('input[aria-label="Value to convert"]') as HTMLInputElement, '1');
    expect(text()).toMatch(/0\.62/); // 1 km ≈ 0.6214 mi
  });
  it('Colour & contrast shows a ratio', async () => {
    await mount((await import('./tools/ColorTool')).default);
    expect(text()).toMatch(/\d+\.\d\d:1/);
  });
  it('QR code renders an image and refuses a payload that cannot fit', async () => {
    await mount((await import('./tools/QrTool')).default);
    expect(host.querySelector('img[alt^="Generated QR code"]')).not.toBeNull();
    await setValue(host.querySelector('textarea') as HTMLTextAreaElement, 'q'.repeat(10_000_000));
    expect(host.querySelector('img[alt^="Generated QR code"]')).toBeNull();
    expect(text()).toMatch(/too much data/);
  });
  it('Password & IDs generates a password of the chosen length', async () => {
    await mount((await import('./tools/PasswordTool')).default);
    expect(host.querySelector('#password-output')?.textContent?.length).toBe(20);
  });
  it('Picker only uses the first options past the cap', async () => {
    await mount((await import('./tools/RandomTool')).default);
    await click(button('Picker'));
    await setValue(host.querySelector('#picker-options') as HTMLTextAreaElement, Array.from({ length: 5000 }, (_, i) => `o${i}`).join('\n'));
    expect(text()).toContain(`Only the first ${MAX_PICKER_OPTIONS} of your 5,000 options are used.`);
    expect(host.querySelectorAll('span.rounded-lg').length).toBeLessThanOrEqual(MAX_PICKER_OPTIONS + 5);
  });
  it('Image compressor and Images to PDF show their drop zones', async () => {
    await mount((await import('./tools/ImageTool')).default);
    expect(host.querySelector('input[type=file]')).not.toBeNull();
    await mount((await import('./tools/ImagesToPdfTool')).default);
    expect(host.querySelector('input[type=file]')).not.toBeNull();
  });
});

const Boom = ({ fail }: { fail: { on: boolean } }) => {
  if (fail.on) throw new Error('kaboom in the tool');
  return createElement('p', null, 'tool is fine');
};

describe('ToolBoundary', () => {
  it('contains a crashing tool, offers Try again and Copy details, and recovers', async () => {
    const fail = { on: true };
    const { copyText } = await import('@/lib/clipboard');
    await act(async () =>
      root.render(
        createElement(
          'div',
          null,
          createElement('nav', null, 'the rest of the page'),
          createElement(ToolBoundary, { toolId: 'qr', title: 'QR code' }, createElement(Boom, { fail })),
        ),
      ),
    );
    expect(text()).toContain('the rest of the page');
    expect(text()).toContain('This tool hit a problem');
    expect(host.querySelector('[role=alert]')).not.toBeNull();

    await click(button(/Copy details/));
    const copied = vi.mocked(copyText).mock.calls.at(-1)?.[0] ?? '';
    expect(copied).toContain('pact tool: qr');
    expect(copied).toContain('kaboom in the tool');

    fail.on = false;
    await click(button(/Try again/));
    expect(text()).toContain('tool is fine');
    expect(text()).not.toContain('hit a problem');
  });

  it('copy details carry the error and where it happened, nothing else', () => {
    const d = toolErrorDetails('pdf-merge', new TypeError('x is not a function'), '\n at Foo');
    expect(d).toMatch(/pact tool: pdf-merge/);
    expect(d).toMatch(/TypeError: x is not a function/);
    expect(d).toMatch(/component stack/);
  });
});

describe('Tools page routing', () => {
  it('a file let go beside a drop target is refused, not opened by the browser in place of the page', async () => {
    const { ToolsView } = await import('./ToolsView');
    const { useNavStore } = await import('@/store/useNavStore');
    useNavStore.setState({ section: 'tools', sub: 'calc' });
    await act(async () => root.render(createElement(TooltipProvider, null, createElement(ToolsView))));
    const drop = (types: string[]) => {
      const e = Object.assign(new Event('drop', { bubbles: true, cancelable: true }), { dataTransfer: { types, dropEffect: 'copy' } });
      host.dispatchEvent(e);
      return e.defaultPrevented;
    };
    expect(drop(['Files'])).toBe(true);
    expect(drop(['text/plain'])).toBe(false); // text dragged into a field is the browser's business
    await act(async () => root.render(createElement('div')));
    expect(drop(['Files'])).toBe(false);
  });

  it('shows the gallery (not a crash) for a hand-typed #/tools/constructor or #/tools/__proto__', async () => {
    const { ToolsView } = await import('./ToolsView');
    const { useNavStore } = await import('@/store/useNavStore');
    for (const sub of ['constructor', '__proto__', 'toString', 'nope']) {
      useNavStore.setState({ section: 'tools', sub });
      await act(async () => root.render(createElement(TooltipProvider, null, createElement(ToolsView))));
      expect(text()).toContain('Tiny utilities that run entirely');
      expect(host.querySelector('[role=alert]')).toBeNull();
    }
  });
});
