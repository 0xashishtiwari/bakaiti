import type { AppConfig } from '../../config/env';
import { formatCompactCount, type DiscoveredTrend } from './trends.types';

/**
 * External trend/template sources. Verified access (Dec 2026):
 * - Imgflip get_memes: free, unauthenticated, CORS-open images.
 * - Google Trends RSS (/trending/rss?geo=): free public feed, text-only.
 * - Reddit: unauthenticated JSON is blocked (403); requires an APPROVED
 *   OAuth app's credentials (REDDIT_CLIENT_ID/SECRET) — skipped otherwise.
 *   Reddit closed new public Data API access requests on 31 Oct 2026 and
 *   existing approved apps must migrate to Devvit by Mar 2027, so treat
 *   this adapter as legacy-only.
 * - X: pay-per-use API ($0.005/post read, no free tier); requires
 *   X_BEARER_TOKEN — skipped otherwise. Trends endpoint costs $0.01/request.
 * - TikTok: no commercial trends API exists (Research API is academic/
 *   non-profit only; Creative Center is web-only). Intentionally not
 *   integrated — scraping would violate TikTok's terms.
 */

export interface TrendSourceAdapter {
  name: DiscoveredTrend['source'];
  configured: boolean;
  fetch(): Promise<DiscoveredTrend[]>;
}

async function fetchText(url: string, timeoutMs: number, headers: Record<string, string>): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { headers, signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status} from ${new URL(url).hostname}`);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

async function fetchJson<T>(url: string, timeoutMs: number, headers: Record<string, string>): Promise<T> {
  return JSON.parse(await fetchText(url, timeoutMs, headers)) as T;
}

/* ------------------------------- Imgflip ------------------------------- */

interface ImgflipResponse {
  success: boolean;
  data: {
    memes: Array<{
      id: string;
      name: string;
      url: string;
      width: number;
      height: number;
      box_count: number;
      captions: number;
    }>;
  };
}

export function createImgflipAdapter(config: AppConfig): TrendSourceAdapter {
  return {
    name: 'IMGFLIP',
    configured: true,
    async fetch() {
      const data = await fetchJson<ImgflipResponse>('https://api.imgflip.com/get_memes', config.trendDiscovery.timeoutMs, {
        accept: 'application/json',
      });
      return data.data.memes.map((meme) => ({
        source: 'IMGFLIP' as const,
        externalId: meme.id,
        name: meme.name,
        imageUrl: meme.url,
        imageWidth: meme.width,
        imageHeight: meme.height,
        attribution: `Template via Imgflip (id ${meme.id})`,
        engagement: meme.captions,
        engagementLabel: `${formatCompactCount(meme.captions)} captions`,
      }));
    },
  };
}

/* ---------------------------- Google Trends --------------------------- */

function decodeXml(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, code: string) => String.fromCharCode(Number(code)))
    .replace(/&amp;/g, '&');
}

function stripTags(html: string): string {
  return decodeXml(html.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}

function parseApproxTraffic(raw: string | undefined): number | null {
  if (!raw) return null;
  const match = raw.trim().match(/^([\d.]+)\s*([KMB])?\+?$/i);
  if (!match) return null;
  const value = Number(match[1]);
  const suffix = (match[2] ?? '').toUpperCase();
  const mult = suffix === 'K' ? 1_000 : suffix === 'M' ? 1_000_000 : suffix === 'B' ? 1_000_000_000 : 1;
  return Math.round(value * mult);
}

export function createGoogleTrendsAdapter(config: AppConfig): TrendSourceAdapter {
  const feeds: Array<{ geo: string; region: 'IN' | 'GLOBAL' }> = [
    { geo: 'IN', region: 'IN' },
    { geo: 'US', region: 'GLOBAL' },
  ];
  return {
    name: 'GOOGLE_TRENDS',
    configured: true,
    async fetch() {
      const out: DiscoveredTrend[] = [];
      for (const feed of feeds) {
        const xml = await fetchText(
          `https://trends.google.com/trending/rss?geo=${feed.geo}`,
          config.trendDiscovery.timeoutMs,
          { accept: 'application/rss+xml, application/xml' },
        );
        const items = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)];
        for (const [, block] of items) {
          if (!block) continue;
          const title = decodeXml(block.match(/<title>([\s\S]*?)<\/title>/)?.[1]?.trim() ?? '');
          if (!title) continue;
          const descriptionRaw = block.match(/<description>([\s\S]*?)<\/description>/)?.[1] ?? '';
          const traffic = parseApproxTraffic(
            block.match(/<ht:approx_traffic>([\s\S]*?)<\/ht:approx_traffic>/)?.[1],
          );
          out.push({
            source: 'GOOGLE_TRENDS',
            externalId: `${feed.geo}:${title.toLowerCase()}`,
            name: title,
            description: stripTags(descriptionRaw).slice(0, 500) || null,
            engagement: traffic,
            engagementLabel: traffic ? `${formatCompactCount(traffic)}+ searches` : null,
            regionHint: feed.region,
          });
        }
      }
      return out;
    },
  };
}

/* -------------------------------- Reddit ------------------------------ */

const REDDIT_SUBS: Array<{ sub: string; region: 'IN' | 'GLOBAL' }> = [
  { sub: 'IndianDankMemes', region: 'IN' },
  { sub: 'indianmemer', region: 'IN' },
  { sub: 'memes', region: 'GLOBAL' },
  { sub: 'wholesomememes', region: 'GLOBAL' },
];

interface RedditTokenResponse {
  access_token: string;
}

interface RedditListing {
  data: {
    children: Array<{
      data: {
        name: string;
        title: string;
        url: string;
        permalink: string;
        score: number;
        num_comments: number;
        link_flair_text?: string | null;
      };
    }>;
  };
}

export function createRedditAdapter(config: AppConfig): TrendSourceAdapter {
  const { redditClientId, redditClientSecret, redditUserAgent, timeoutMs } = config.trendDiscovery;
  const configured = Boolean(redditClientId && redditClientSecret);
  return {
    name: 'REDDIT',
    configured,
    async fetch() {
      const basic = Buffer.from(`${redditClientId}:${redditClientSecret}`).toString('base64');
      const tokenRes = await fetch('https://www.reddit.com/api/v1/access_token', {
        method: 'POST',
        headers: {
          Authorization: `Basic ${basic}`,
          'Content-Type': 'application/x-www-form-urlencoded',
          'User-Agent': redditUserAgent,
        },
        body: 'grant_type=client_credentials',
      });
      if (!tokenRes.ok) throw new Error(`Reddit token HTTP ${tokenRes.status}`);
      const { access_token: token } = (await tokenRes.json()) as RedditTokenResponse;

      const out: DiscoveredTrend[] = [];
      for (const { sub, region } of REDDIT_SUBS) {
        const listing = await fetchJson<RedditListing>(
          `https://oauth.reddit.com/r/${sub}/hot?limit=25&raw_json=1`,
          timeoutMs,
          { Authorization: `Bearer ${token}`, 'User-Agent': redditUserAgent },
        );
        for (const child of listing.data.children) {
          const post = child.data;
          const isImage = /^https:\/\/(i\.redd\.it|i\.imgur\.com)\//.test(post.url);
          out.push({
            source: 'REDDIT',
            externalId: post.name,
            name: post.title.slice(0, 200),
            imageUrl: isImage ? post.url : null,
            sourceUrl: `https://www.reddit.com${post.permalink}`,
            attribution: `r/${sub} on Reddit`,
            engagement: post.score,
            engagementLabel: `${formatCompactCount(post.score)} upvotes · ${formatCompactCount(post.num_comments)} comments`,
            regionHint: region,
          });
        }
      }
      return out;
    },
  };
}

/* --------------------------------- X ---------------------------------- */

interface XTrendsResponse {
  data?: Array<{
    trends: Array<{ name: string; tweet_volume: number | null; url?: string }>;
  }>;
}

export function createXAdapter(config: AppConfig): TrendSourceAdapter {
  const token = config.trendDiscovery.xBearerToken;
  const configured = Boolean(token);
  return {
    name: 'X',
    configured,
    async fetch() {
      const out: DiscoveredTrend[] = [];
      const places: Array<{ woeid: number; region: 'IN' | 'GLOBAL'; label: string }> = [
        { woeid: 23424848, region: 'IN', label: 'IN' },
        { woeid: 1, region: 'GLOBAL', label: 'GLOBAL' },
      ];
      for (const place of places) {
        const data = await fetchJson<XTrendsResponse>(
          `https://api.x.com/2/trends/by/woeid/${place.woeid}`,
          config.trendDiscovery.timeoutMs,
          { Authorization: `Bearer ${token}` },
        );
        for (const trend of data.data?.[0]?.trends ?? []) {
          out.push({
            source: 'X',
            externalId: `${place.label}:${trend.name}`.slice(0, 200),
            name: trend.name.replace(/^#/, ''),
            engagement: trend.tweet_volume,
            engagementLabel: trend.tweet_volume ? `${formatCompactCount(trend.tweet_volume)} posts` : null,
            regionHint: place.region,
          });
        }
      }
      return out;
    },
  };
}

export function createTrendAdapters(config: AppConfig): TrendSourceAdapter[] {
  return [
    createImgflipAdapter(config),
    createGoogleTrendsAdapter(config),
    createRedditAdapter(config),
    createXAdapter(config),
  ];
}
