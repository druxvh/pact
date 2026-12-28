import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it } from 'vitest';
import { PromptHost, promptText } from './prompt';

const ask = async (optional: boolean) => {
  let answer: string | null | undefined;
  await act(async () => void promptText({ title: 'Why?', label: 'Reason', optional }).then((v) => (answer = v)));
  await act(async () => document.querySelector('form')?.requestSubmit());
  return () => answer;
};

it('an optional prompt takes an empty answer; any other says what is missing', async () => {
  const root = createRoot(document.body.appendChild(document.createElement('div')));
  await act(async () => root.render(createElement(PromptHost)));
  expect((await ask(true))()).toBe('');
  expect((await ask(false))()).toBeUndefined();
  expect(document.body.textContent).toContain('Please fill this in');
  await act(async () => root.unmount());
});
