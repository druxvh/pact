import { describe, expect, it, vi } from 'vitest';
import { cleanTabTitle, parseActiveTab, withTimeout } from './popupModel';

describe('the tab the popup is open over', () => {
  it('a YouTube video page: the video id', () => {
    expect(parseActiveTab('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toEqual({ kind: 'watch', videoId: 'dQw4w9WgXcQ' });
    expect(parseActiveTab('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s&list=PL123&pact=amber-lofi-k7q2x9dm')).toEqual({
      kind: 'watch',
      videoId: 'dQw4w9WgXcQ',
    });
  });

  it.each([
    ['the home page', 'https://www.youtube.com/'],
    ['a channel', 'https://www.youtube.com/@somebody'],
    ['Shorts (the panel doesn’t run there)', 'https://www.youtube.com/shorts/dQw4w9WgXcQ'],
    ['an embed', 'https://www.youtube.com/embed/dQw4w9WgXcQ'],
    ['a watch page with no video', 'https://www.youtube.com/watch'],
    ['a watch page with a malformed id', 'https://www.youtube.com/watch?v=short'],
    ['YouTube Music', 'https://music.youtube.com/watch?v=dQw4w9WgXcQ'],
    ['the short link', 'https://youtu.be/dQw4w9WgXcQ'],
    ['the mobile site', 'https://m.youtube.com/watch?v=dQw4w9WgXcQ'],
    ['a look-alike host', 'https://www.youtube.com.evil.example/watch?v=dQw4w9WgXcQ'],
    ['plain http', 'http://www.youtube.com/watch?v=dQw4w9WgXcQ'],
    ['another site', 'https://example.com/watch?v=dQw4w9WgXcQ'],
    ['a tab whose address isn’t readable', undefined],
    ['nonsense', 'not a url'],
    ['empty', ''],
  ])('is not a video: %s', (_what, url) => {
    expect(parseActiveTab(url)).toEqual({ kind: 'other' });
  });
});

describe('the video’s title from the tab', () => {
  it('drops YouTube’s notification count and its name', () => {
    expect(cleanTabTitle('Big Buck Bunny - YouTube')).toBe('Big Buck Bunny');
    expect(cleanTabTitle('(3) Big Buck Bunny - YouTube')).toBe('Big Buck Bunny');
    expect(cleanTabTitle('(12) A - B - C - YouTube')).toBe('A - B - C');
    expect(cleanTabTitle('  spaced   - youtube ')).toBe('spaced');
  });

  it('is empty when there is no real title yet', () => {
    for (const t of ['YouTube', '(2) YouTube', ' - YouTube', '', undefined]) expect(cleanTabTitle(t)).toBe('');
  });
});

describe('waiting for an answer, but not for long', () => {
  it('gives the answer when it comes in time, the fallback when it does not, and never throws', async () => {
    vi.useFakeTimers();
    expect(await withTimeout(Promise.resolve('fast'), 100, 'slow')).toBe('fast');
    const slow = withTimeout(new Promise<string>(() => {}), 100, 'fallback');
    await vi.advanceTimersByTimeAsync(101);
    expect(await slow).toBe('fallback');
    expect(await withTimeout(Promise.reject(new Error('boom')), 100, 'fallback')).toBe('fallback');
    vi.useRealTimers();
  });
});
