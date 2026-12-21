import { MotionConfig } from 'motion/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui';
import { PasswordTool } from '@/features/tools/tools/PasswordTool';
import { QrTool } from '@/features/tools/tools/QrTool';
import { RandomTool } from '@/features/tools/tools/RandomTool';
import { click, type Mounted, mount, run, type as typeInto } from '@/test/render';

let view: Mounted | null = null;
const show = async (tool: () => ReturnType<typeof createElement>) => {
  // reduced motion: the dice and the picker answer at once instead of tumbling for a second or two
  view = await mount(createElement(MotionConfig, { reducedMotion: 'always' }, createElement(TooltipProvider, null, createElement(tool))));
  return view.container;
};
const q = <T extends Element>(root: ParentNode, selector: string) => root.querySelector(selector) as T | null;
const button = (root: ParentNode, name: string) =>
  [...root.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === name || b.textContent?.trim() === name);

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
});

describe('QR code tool', () => {
  it('names the picture after what it encodes, and every field has a name', async () => {
    const root = await show(QrTool);
    expect(q(root, 'img')?.getAttribute('alt')).toBe('Generated QR code for “https://pact.app”');
    await click(button(root, 'Wi-Fi') as Element);
    await typeInto(q<HTMLInputElement>(root, 'input[aria-label="Network name (SSID)"]') as HTMLInputElement, 'Cafe');
    await typeInto(q<HTMLInputElement>(root, 'input[aria-label="Wi-Fi password"]') as HTMLInputElement, 'hunter2hunter2');
    const alt = q(root, 'img')?.getAttribute('alt') ?? '';
    expect(alt).toBe('Generated QR code for joining the Wi-Fi network “Cafe”');
    expect(alt).not.toContain('hunter2'); // the password is in the code, not in what is read aloud
    for (const el of root.querySelectorAll('input:not([type=color]):not([aria-hidden=true]), textarea, [role=switch]')) {
      expect(el.getAttribute('aria-label') || root.querySelector(`label[for="${el.id}"]`), el.outerHTML).toBeTruthy();
    }
  });

  it('says when there is too much data as an alert tied to the field, and keeps the placeholder legible', async () => {
    const root = await show(QrTool);
    const field = q<HTMLTextAreaElement>(root, 'textarea') as HTMLTextAreaElement;
    expect(q(root, '[role=alert]')).toBeNull();
    await typeInto(field, 'q'.repeat(10_000_000));
    const alert = q(root, '[role=alert]');
    expect(alert?.textContent).toMatch(/too much data/);
    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(field.getAttribute('aria-describedby')).toBe(alert?.id);
    expect(q(root, 'img')).toBeNull();
    // the placeholder in the preview is drawn in a colour computed from the code's background, not a fixed pale grey
    const note = [...root.querySelectorAll('p')].find((p) => p.textContent === 'No code to show');
    expect(note?.parentElement?.getAttribute('style') ?? '').toMatch(/color:\s*(#|rgb)/);
    await typeInto(field, 'ok again');
    expect(q(root, '[role=alert]')).toBeNull();
    expect(field.getAttribute('aria-invalid')).toBeNull();
  });
});

describe('Password tool announcements', () => {
  it('does not read the password out loud as a live region; it says one short status when a new one is asked for', async () => {
    vi.useFakeTimers();
    const root = await show(PasswordTool);
    const password = q(root, '#password-output') as HTMLElement;
    expect(password.textContent).toHaveLength(20);
    expect(password.closest('[aria-live]')).toBeNull();
    expect(root.querySelectorAll('[aria-live]')).toHaveLength(0);
    const status = q(root, '[role=status]') as HTMLElement;
    expect(status.textContent).toBe(''); // nothing spoken when the page opens
    const before = password.textContent;
    await run(() => void button(root, 'Generate a new password')?.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    await run(() => void vi.advanceTimersByTime(100));
    expect(password.textContent).not.toBe(before);
    expect(status.textContent).toMatch(/^New password generated: 20 characters, (weak|fair|strong|excellent)\.$/);
    expect(status.textContent).not.toContain(password.textContent as string);
  });

  it('says the same thing again when the same button is pressed twice, and nothing when an option is changed', async () => {
    vi.useFakeTimers();
    const root = await show(PasswordTool);
    const status = q(root, '[role=status]') as HTMLElement;
    const generate = button(root, 'Generate a new password') as HTMLElement;
    await run(() => void generate.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    await run(() => void vi.advanceTimersByTime(100));
    const first = status.textContent;
    expect(first).toBeTruthy();
    await run(() => void generate.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    expect(status.textContent).toBe(''); // cleared first, so the screen reader sees a change…
    await run(() => void vi.advanceTimersByTime(100));
    expect(status.textContent).toBe(first); // …and speaks it again
    // toggling a character set regenerates the password but says nothing
    await run(() => void vi.advanceTimersByTime(60_000));
    const symbols = q<HTMLElement>(root, '[role=switch][aria-label="Symbols (!@#…)"]') as HTMLElement;
    await run(() => void symbols.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    await run(() => void vi.advanceTimersByTime(100));
    expect(status.textContent).toBe(first);
  });

  it('the strength meter reads as words, not just a number', async () => {
    const root = await show(PasswordTool);
    expect(q(root, '[role=meter]')?.getAttribute('aria-valuetext')).toMatch(/^(Weak|Fair|Strong|Excellent), \d+ bits of entropy$/);
  });
});

describe('Picker / dice announcements', () => {
  it('announces the dice once they land and the picker’s winner — and the option list itself is not a live region', async () => {
    const root = await show(RandomTool);
    await click(button(root, 'Roll') as Element);
    const dice = [...root.querySelectorAll('[role=status]')].find((s) => /^Rolled \d+/.test(s.textContent ?? ''));
    expect(dice?.textContent).toMatch(/^Rolled \d+(, \d+)*(, total \d+)?\.$/);
    await click(button(root, 'Picker') as Element);
    expect(root.querySelectorAll('[aria-live]')).toHaveLength(0);
    await typeInto(q<HTMLTextAreaElement>(root, '#picker-options') as HTMLTextAreaElement, 'Tea\nCoffee');
    const status = q(root, '[role=status]') as HTMLElement;
    expect(status.textContent).toBe('');
    await click(button(root, 'Pick one') ?? ([...root.querySelectorAll('button')].find((b) => /pick/i.test(b.textContent ?? '') && !b.disabled) as Element));
    expect(status.textContent).toMatch(/^The winner is (Tea|Coffee)\.$/);
  });
});
