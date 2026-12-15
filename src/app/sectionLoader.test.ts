import type { ComponentType } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { createSectionLoader } from './sectionLoader';

const view = (name: string): ComponentType => Object.assign(() => null, { displayName: name });

describe('createSectionLoader', () => {
  it('has no view until the chunk has arrived, then hands it out synchronously', async () => {
    const Home = view('Home');
    const sections = createSectionLoader({ home: () => Promise.resolve({ default: Home }) });
    expect(sections.peek('home')).toBeNull();
    await sections.load('home');
    expect(sections.peek('home')).toBe(Home);
  });

  it('fetches a chunk once however often it is asked for, and shares the answer', async () => {
    const fetchHome = vi.fn(() => Promise.resolve({ default: view('Home') }));
    const sections = createSectionLoader({ home: fetchHome });
    const first = sections.load('home');
    const second = sections.load('home');
    expect(second).toBe(first);
    await Promise.all([first, second]);
    await sections.load('home');
    expect(fetchHome).toHaveBeenCalledTimes(1);
  });

  it('keeps pages apart', async () => {
    const Home = view('Home');
    const Notes = view('Notes');
    const sections = createSectionLoader({ home: () => Promise.resolve({ default: Home }), notes: () => Promise.resolve({ default: Notes }) });
    await sections.load('notes');
    expect(sections.peek('notes')).toBe(Notes);
    expect(sections.peek('home')).toBeNull();
  });

  it('forgets a failure, so the next ask fetches again (a lazy import would stay failed)', async () => {
    const Home = view('Home');
    const fetchHome = vi
      .fn<() => Promise<{ default: ComponentType }>>()
      .mockRejectedValueOnce(new Error('Failed to fetch dynamically imported module'))
      .mockResolvedValue({ default: Home });
    const sections = createSectionLoader({ home: fetchHome });

    await expect(sections.load('home')).rejects.toThrow('dynamically imported');
    expect(sections.peek('home')).toBeNull();

    await sections.load('home');
    expect(sections.peek('home')).toBe(Home);
    expect(fetchHome).toHaveBeenCalledTimes(2);
  });
});
