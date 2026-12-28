import { expect, it } from 'vitest';
import { brief, count, countOf, pictureLink, shorten, str, webLink } from './link';

it('lets only web addresses through', () => {
  expect(webLink('https://a.example/x?y=1')).toBe('https://a.example/x?y=1');
  expect(webLink('http://a.example')).toBe('http://a.example/');
  for (const bad of [
    'javascript:alert(1)',
    'data:text/html,x',
    'file:///etc/passwd',
    '//a.example',
    'nope',
    '',
    null,
    4,
    `https://a.example/${'x'.repeat(2000)}`,
  ])
    expect(webLink(bad)).toBeNull();
});
it('takes pictures only over https and only from the service', () => {
  const hosts = ['.wikimedia.org', 'image.tmdb.org'];
  expect(pictureLink('https://upload.wikimedia.org/a.jpg', hosts)).toBeTruthy();
  expect(pictureLink('https://image.tmdb.org/a.jpg', hosts)).toBeTruthy();
  expect(pictureLink('http://upload.wikimedia.org/a.jpg', hosts)).toBeNull();
  expect(pictureLink('https://upload.wikimedia.org.evil.example/a.jpg', hosts)).toBeNull();
  expect(pictureLink('https://evilwikimedia.org/a.jpg', hosts)).toBeNull();
});
it('trims words and numbers', () => {
  expect(str('  a \n b ', 9)).toBe('a b');
  expect(str(4, 9)).toBe('');
  expect([count(3.9), count(-1), count(Number.NaN), count('3')]).toEqual([3, 0, 0, 0]);
  expect(shorten('one two three', 40)).toBe('one two three');
  expect(shorten('one two, three four', 10)).toBe('one two…');
  expect(shorten('x'.repeat(50), 10)).toBe(`${'x'.repeat(9)}…`);
  expect([0, 999, 1000, 1234, 9949, 9950, 93_184, 999_499, 999_500, 2_000_000].map(brief)).toEqual([
    '0',
    '999',
    '1k',
    '1.2k',
    '9.9k',
    '10k',
    '93k',
    '999k',
    '1M',
    '2M',
  ]);
});
it('never cuts a character in half', () => {
  expect(str('ab\u{1F600}', 3)).toBe('ab');
  expect(shorten(`${'x'.repeat(8)}\u{1F600}yz`, 10)).toBe(`${'x'.repeat(8)}…`);
});
it('counts one as one', () => {
  expect([countOf(1, 'point'), countOf(0, 'point'), countOf(1234, 'point')]).toEqual(['1 point', '0 points', '1.2k points']);
});
