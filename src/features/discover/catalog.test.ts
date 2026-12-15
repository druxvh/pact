import { describe, expect, it } from 'vitest';
import { checkUrl, cleanUrls } from '../../../supabase/functions/feeds/lib';
import { CATALOG, isTopicId, SOURCE_BY_ID, STARTER_SOURCES, sourcesForTopic, TOPIC_BY_ID, TOPIC_IDS, TOPICS } from './catalog';

describe('the source catalog', () => {
  it('is a real catalog: ids, names and feed addresses are unique', () => {
    expect(CATALOG.length).toBeGreaterThanOrEqual(45);
    expect(new Set(CATALOG.map((s) => s.id)).size).toBe(CATALOG.length);
    expect(new Set(CATALOG.map((s) => s.feed)).size).toBe(CATALOG.length);
    expect(new Set(CATALOG.map((s) => s.name)).size).toBe(CATALOG.length);
    expect(Object.keys(SOURCE_BY_ID)).toHaveLength(CATALOG.length);
  });

  it('every source has https addresses, valid topics and a language', () => {
    for (const s of CATALOG) {
      expect(s.id, s.id).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
      expect(new URL(s.feed).protocol, s.id).toBe('https:');
      expect(new URL(s.site).protocol, s.id).toBe('https:');
      expect(s.topics.length, s.id).toBeGreaterThan(0);
      for (const t of s.topics) expect(isTopicId(t), `${s.id}: ${t}`).toBe(true);
      expect(s.language, s.id).toMatch(/^[a-z]{2}$/);
      expect(s.name.length, s.id).toBeGreaterThan(1);
    }
  });

  it('every feed address is one the function accepts and echoes back unchanged (the page finds a feed’s stories by that address)', () => {
    for (const s of CATALOG) {
      expect(checkUrl(s.feed).ok, s.id).toBe(true);
      expect(cleanUrls([s.feed]), s.id).toEqual({ urls: [s.feed], rejected: [] });
      expect(new URL(s.feed).hostname, s.id).toMatch(/[a-z]/i); // a name, not an IP address
    }
  });

  it('keeps the sources that were verified against the live internet, and the one dropped for going quiet stays dropped', () => {
    // scripts/check-feeds.ts found A List Apart's newest article 142 days old on 2026-11-19
    expect(SOURCE_BY_ID['a-list-apart']).toBeUndefined();
    expect(SOURCE_BY_ID['design-milk']).toBeDefined();
    // Nintendo Life's picture server answers every browser with a Cloudflare challenge: the feed worked, no picture ever could
    expect(SOURCE_BY_ID['nintendo-life']).toBeUndefined();
    expect(SOURCE_BY_ID.eurogamer?.topics).toContain('gaming');
    // the ones that came back "blocked" while the function treated 192.0.0.0/16 as private: they live on WordPress.com / WordPress VIP
    for (const id of ['nasa', 'github-blog', 'mit-tech-review', 'variety', 'consequence', 'kff-health-news']) expect(SOURCE_BY_ID[id], id).toBeDefined();
  });

  it('covers every topic from the brief, each with several English sources (and few enough for one request)', () => {
    expect(TOPICS.map((t) => t.label)).toEqual([
      'Top stories',
      'Technology',
      'AI',
      'Developer',
      'Science',
      'World',
      'Business',
      'Design',
      'Culture & Entertainment',
      'Sports',
      'Health',
      'Gaming',
    ]);
    for (const t of TOPIC_IDS) {
      const n = sourcesForTopic(t).length;
      expect(n, t).toBeGreaterThanOrEqual(4);
      expect(n, t).toBeLessThanOrEqual(12);
      expect(TOPIC_BY_ID[t].id).toBe(t);
    }
  });

  it('only English sources make up a topic by default', () => {
    for (const t of TOPIC_IDS) for (const s of sourcesForTopic(t)) expect(s.language).toBe('en');
    expect(CATALOG.some((s) => s.language !== 'en')).toBe(true);
  });

  it('the starter set exists, is a spread, and fits in what the function takes at once', () => {
    expect(STARTER_SOURCES.length).toBeLessThanOrEqual(12);
    for (const id of STARTER_SOURCES) expect(SOURCE_BY_ID[id], id).toBeDefined();
    const topics = new Set(STARTER_SOURCES.flatMap((id) => SOURCE_BY_ID[id]?.topics ?? []));
    expect(topics.size).toBeGreaterThanOrEqual(5);
  });

  it('knows a topic id when it sees one', () => {
    expect(isTopicId('tech')).toBe(true);
    expect(isTopicId('foryou')).toBe(false);
    expect(isTopicId(5)).toBe(false);
  });
});
