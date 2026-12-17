import { describe, expect, it } from 'vitest';
import type { DiscoverySummary } from '../src/modules/trends/trends.types';
import { TrendsController } from '../src/modules/trends/trends.controller';
import { classifyTrend } from '../src/modules/trends/classifier';
import { computeTrendScore, normalizeEngagement } from '../src/modules/trends/ranking';
import { normalizeTrendName, formatCompactCount } from '../src/modules/trends/trends.types';
import type { DiscoveredTrend } from '../src/modules/trends/trends.types';

function item(partial: Partial<DiscoveredTrend>): DiscoveredTrend {
  return {
    source: 'GOOGLE_TRENDS',
    externalId: 'x',
    name: 'something',
    ...partial,
  };
}

describe('classifyTrend', () => {
  it('treats Imgflip catalogue entries as high-confidence memes', () => {
    const result = classifyTrend(
      item({ source: 'IMGFLIP', name: 'Distracted Boyfriend', imageUrl: 'https://i.imgflip.com/x.jpg' }),
    );
    expect(result.isMeme).toBe(true);
    expect(result.confidence).toBeGreaterThanOrEqual(0.85);
  });

  it('does not substring-match keywords inside other words', () => {
    // "triple" contains "ipl" — must not classify as Cricket.
    const result = classifyTrend(item({ name: 'Spider Man Triple', source: 'IMGFLIP' }));
    expect(result.category).not.toBe('Cricket');
  });

  it('detects Bollywood and Cricket categories from Indian signals', () => {
    expect(classifyTrend(item({ name: 'Pushpa 2 trailer breaks the internet' })).category).toBe('Bollywood');
    expect(classifyTrend(item({ name: 'Virat Kohli century in IPL thriller' })).category).toBe('Cricket');
  });

  it('marks plain news searches as non-memes', () => {
    const result = classifyTrend(item({ name: 'Sensex hits record high as budget announced' }));
    expect(result.isMeme).toBe(false);
  });

  it('uses region hints from the source feed', () => {
    const result = classifyTrend(
      item({ name: 'viral meme template', regionHint: 'IN' }),
    );
    expect(result.region).toBe('IN');
  });

  it('never invents engagement in the explanation', () => {
    const result = classifyTrend(item({ name: 'Drake Hotline Bling reaction', source: 'IMGFLIP' }));
    expect(result.explanation).not.toMatch(/\d+\s*(upvotes|likes|views)/i);
    expect(result.captionSuggestions.length).toBeGreaterThan(0);
  });
});

describe('computeTrendScore', () => {
  const now = new Date('2026-12-18T00:00:00Z');

  it('ranks a fresh, engaged, cross-platform Indian trend above a stale one', () => {
    const fresh = computeTrendScore(
      {
        firstSeenAt: now,
        lastSeenAt: now,
        engagementNormalized: 0.9,
        sourcesSeen: 3,
        region: 'IN',
      },
      now,
    );
    const stale = computeTrendScore(
      {
        firstSeenAt: new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000),
        lastSeenAt: new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000),
        engagementNormalized: 0.9,
        sourcesSeen: 1,
        region: 'GLOBAL',
      },
      now,
    );
    expect(fresh).toBeGreaterThan(stale);
    expect(fresh).toBeLessThanOrEqual(100);
  });

  it('normalises engagement on a log scale', () => {
    expect(normalizeEngagement(0, 1000)).toBe(0);
    expect(normalizeEngagement(1000, 1000)).toBe(1);
    expect(normalizeEngagement(10, 1000)).toBeLessThan(0.5);
    expect(normalizeEngagement(null, 1000)).toBe(0);
  });
});

describe('helpers', () => {
  it('normalises names for cross-source deduplication', () => {
    expect(normalizeTrendName('Drake Hotline Bling!')).toBe('drake hotline bling');
    expect(normalizeTrendName('  Two   Buttons ')).toBe('two buttons');
  });

  it('formats compact counts', () => {
    expect(formatCompactCount(999)).toBe('999');
    expect(formatCompactCount(1500)).toBe('1.5K');
    expect(formatCompactCount(1_600_000)).toBe('1.6M');
  });
});

describe('TrendsController.discover (async manual trigger)', () => {
  function mockRes() {
    const res = {
      statusCode: 0,
      body: undefined as unknown,
      status(code: number) {
        this.statusCode = code;
        return this;
      },
      json(body: unknown) {
        this.body = body;
        return this;
      },
    };
    return res;
  }

  it('returns 202 immediately and collapses concurrent triggers', async () => {
    let release!: (summary: DiscoverySummary) => void;
    const summary: DiscoverySummary = {
      startedAt: '2026-12-18T00:00:00.000Z',
      finishedAt: '2026-12-18T00:01:00.000Z',
      expired: 0,
      sources: [{ source: 'IMGFLIP', configured: true, ok: true, fetched: 1, created: 1, updated: 0 }],
    };
    const stubService = {
      runDiscovery: () =>
        new Promise<DiscoverySummary>((resolve) => {
          release = resolve;
        }),
    };
    const controller = new TrendsController(stubService as never);

    const first = mockRes();
    await controller.discover({} as never, first as never, (() => undefined) as never);
    expect(first.statusCode).toBe(202);
    expect((first.body as { data: { status: string } }).data.status).toBe('started');

    // The discovery promise is still pending; a second trigger must not
    // start another pass nor block.
    const second = mockRes();
    await controller.discover({} as never, second as never, (() => undefined) as never);
    expect(second.statusCode).toBe(202);
    expect((second.body as { data: { status: string } }).data.status).toBe('already_running');
    expect(typeof release).toBe('function');

    // After completion the next trigger starts a fresh run.
    release(summary);
    await new Promise((resolve) => setTimeout(resolve, 10));
    const third = mockRes();
    await controller.discover({} as never, third as never, (() => undefined) as never);
    expect((third.body as { data: { status: string } }).data.status).toBe('started');
    release(summary);
    await new Promise((resolve) => setTimeout(resolve, 10));
  });
});
