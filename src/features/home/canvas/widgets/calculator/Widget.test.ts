import { afterEach, beforeEach, expect, it } from 'vitest';
import { click, type Mounted, press } from '@/test/render';
import { useWidgetDataStore } from '../../data';
import { reset, show } from '../crypto/testing';
import Widget from './Widget';

let m: Mounted;
beforeEach(() => useWidgetDataStore.setState({ data: {} }));
afterEach(async () => {
  await m.unmount();
  reset();
});
const input = () => m.container.querySelector('input') as HTMLInputElement;
const tap = async (...names: string[]) => {
  for (const n of names) await click(m.container.querySelector(`button[aria-label="${n}"]`) as Element);
};
const status = () => m.container.querySelector('[role=status]')?.textContent;

it('calculates with its keys and keeps a tape', async () => {
  m = await show(Widget, {}, { w: 700, h: 320 });
  await tap('7', 'Times', '8');
  expect(status()).toBe('= 56');
  await tap('Equals');
  expect(input().value).toBe('56');
  expect(useWidgetDataStore.getState().data.t1).toEqual({ tape: [{ e: '7×8', v: '56' }] });
  await tap('Plus');
  await click(m.container.querySelector('li button') as Element);
  expect(input().value).toBe('56 + 56');
  await tap('Clear the tape');
  expect(useWidgetDataStore.getState().data.t1).toEqual({ tape: [] });
});
it('takes the keyboard only while it has the focus, and leaves shortcuts alone', async () => {
  m = await show(Widget, {}, { w: 240, h: 312 });
  await press(document.body, '5');
  expect(input().value).toBe('0');
  await press(input(), 'v', { metaKey: true });
  for (const k of ['5', '/', '0', 'Enter']) await press(input(), k);
  expect(status()).toBe('Can’t divide by zero');
  await press(input(), 'Backspace');
  expect(input().value).toBe('5 ÷');
  await press(input(), 'Escape');
  expect(input().value).toBe('0');
});
it('leaves Escape to the page once everything is deleted', async () => {
  m = await show(Widget, {}, { w: 240, h: 312 });
  let heard = 0;
  const listen = () => heard++;
  document.addEventListener('keydown', listen);
  for (const k of ['5', 'Backspace', 'Escape']) await press(input(), k);
  document.removeEventListener('keydown', listen);
  expect(heard).toBe(1);
});
it('does not put a bare number on the tape', async () => {
  m = await show(Widget, {}, { w: 240, h: 312 });
  await tap('5', 'Equals');
  expect(useWidgetDataStore.getState().data.t1).toBeUndefined();
});
it('saves nothing in the gallery', async () => {
  m = await show(Widget, {}, { w: 700, h: 320, preview: true });
  expect(m.container.querySelectorAll('li').length).toBeGreaterThan(3);
  await tap('Equals');
  expect(useWidgetDataStore.getState().data).toEqual({});
});
