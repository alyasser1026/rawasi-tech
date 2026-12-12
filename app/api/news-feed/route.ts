import { NextRequest, NextResponse } from 'next/server';
import { parseRssXml, type ParsedNewsFeedItem } from '@/lib/rssNewsParser';

export const dynamic = 'force-dynamic';

type FeedPresetKey = 'all' | 'real_estate_eg' | 'real_estate_sa' | 'economy';

const NEWS_CACHE_TTL_MS = 10 * 60_000;

interface NewsFeedCacheEntry {
  loadedAt: number;
  fetchedAt: string;
  items: ParsedNewsFeedItem[];
}

const g = globalThis as typeof globalThis & {
  __phiNewsFeedCache?: Map<FeedPresetKey, NewsFeedCacheEntry>;
  __phiNewsFeedInFlight?: Map<FeedPresetKey, Promise<NewsFeedCacheEntry>>;
};

function getNewsCacheMap(): Map<FeedPresetKey, NewsFeedCacheEntry> {
  if (!g.__phiNewsFeedCache) {
    g.__phiNewsFeedCache = new Map<FeedPresetKey, NewsFeedCacheEntry>();
  }
  return g.__phiNewsFeedCache;
}

function getNewsInFlightMap(): Map<FeedPresetKey, Promise<NewsFeedCacheEntry>> {
  if (!g.__phiNewsFeedInFlight) {
    g.__phiNewsFeedInFlight = new Map<FeedPresetKey, Promise<NewsFeedCacheEntry>>();
  }
  return g.__phiNewsFeedInFlight;
}

interface FeedSource {
  name: string;
  url: string;
  defaultTag: string;
}

const FEED_CATALOG: Record<Exclude<FeedPresetKey, 'all'>, FeedSource[]> = {
  real_estate_eg: [
    {
      name: 'أخبار جوجل — عقارات ومواد بناء مصر',
      url: `https://news.google.com/rss/search?q=${encodeURIComponent('السوق العقاري التطوير العقاري أسعار الأسمنت الحديد مصر')}&hl=ar&gl=EG&ceid=EG:ar`,
      defaultTag: 'عقارات مصر',
    },
  ],
  real_estate_sa: [
    {
      name: 'أخبار جوجل — عقارات السعودية والرياض',
      url: `https://news.google.com/rss/search?q=${encodeURIComponent('السوق العقاري الرياض مشاريع عقارية التطوير العقاري السعودية')}&hl=ar&gl=SA&ceid=SA:ar`,
      defaultTag: 'عقارات السعودية',
    },
  ],
  economy: [
    {
      name: 'سكاي نيوز عربية — اقتصاد',
      url: 'https://www.snabusiness.com/rss/iqtisad/rss.xml',
      defaultTag: 'اقتصاد',
    },
    {
      name: 'CNN الاقتصادية',
      url: 'https://cnnbusinessarabic.com/rssFeed/0',
      defaultTag: 'أسواق واقتصاد',
    },
    {
      name: 'أخبار جوجل — اقتصاد مصر والسعودية',
      url: `https://news.google.com/rss/search?q=${encodeURIComponent('اقتصاد الاستثمار البنوك الفائدة مصر السعودية')}&hl=ar&gl=EG&ceid=EG:ar`,
      defaultTag: 'اقتصاد',
    },
  ],
};

function normalizeTopicKey(topic: string | null): FeedPresetKey {
  if (topic === 'real_estate_eg' || topic === 'real_estate_sa' || topic === 'economy') {
    return topic;
  }
  return 'all';
}

function resolveSources(topicKey: FeedPresetKey): FeedSource[] {
  if (topicKey === 'real_estate_eg' || topicKey === 'real_estate_sa' || topicKey === 'economy') {
    return FEED_CATALOG[topicKey];
  }
  return [
    ...FEED_CATALOG.real_estate_eg,
    ...FEED_CATALOG.real_estate_sa,
    ...FEED_CATALOG.economy.slice(0, 2),
  ];
}

async function fetchTopicFeed(topicKey: FeedPresetKey, fallbackEntry?: NewsFeedCacheEntry): Promise<NewsFeedCacheEntry> {
  const inFlightMap = getNewsInFlightMap();
  const existingPromise = inFlightMap.get(topicKey);
  if (existingPromise) return existingPromise;

  const promise = (async (): Promise<NewsFeedCacheEntry> => {
    const sources = resolveSources(topicKey);
    const results = await Promise.all(
      sources.map(async (src) => {
        try {
          const res = await fetch(src.url, {
            headers: {
              'User-Agent': 'Mozilla/5.0 (compatible; PhiTechNewsReader/1.0)',
              Accept: 'application/rss+xml, application/xml, text/xml;q=0.9',
            },
            signal: AbortSignal.timeout(4500),
            cache: 'no-store',
          });
          if (!res.ok) return [] as ParsedNewsFeedItem[];
          const xml = await res.text();
          return parseRssXml(xml, src.name, src.defaultTag, 10);
        } catch {
          return [] as ParsedNewsFeedItem[];
        }
      })
    );

    // Interleave items cleanly across sources and remove duplicate headlines.
    const seen = new Set<string>();
    const combined: ParsedNewsFeedItem[] = [];
    const maxLen = Math.max(0, ...results.map((list) => list.length));

    for (let i = 0; i < maxLen; i += 1) {
      for (const list of results) {
        const item = list[i];
        if (!item) continue;
        const key = item.title.replace(/\s+/g, ' ').trim();
        if (seen.has(key)) continue;
        seen.add(key);
        combined.push(item);
        if (combined.length >= 24) break;
      }
      if (combined.length >= 24) break;
    }

    if (combined.length > 0) {
      const entry: NewsFeedCacheEntry = {
        loadedAt: Date.now(),
        fetchedAt: new Date().toISOString(),
        items: combined,
      };
      getNewsCacheMap().set(topicKey, entry);
      return entry;
    }

    if (fallbackEntry && fallbackEntry.items.length > 0) {
      return fallbackEntry;
    }

    return {
      loadedAt: 0,
      fetchedAt: new Date().toISOString(),
      items: [],
    };
  })().finally(() => {
    if (inFlightMap.get(topicKey) === promise) {
      inFlightMap.delete(topicKey);
    }
  });

  inFlightMap.set(topicKey, promise);
  return promise;
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const topicKey = normalizeTopicKey(searchParams.get('topic'));
  const cacheMap = getNewsCacheMap();
  const cached = cacheMap.get(topicKey);
  const now = Date.now();

  let entry: NewsFeedCacheEntry;
  if (cached && cached.items.length > 0) {
    if (now - cached.loadedAt < NEWS_CACHE_TTL_MS) {
      entry = cached;
    } else {
      void fetchTopicFeed(topicKey, cached);
      entry = cached;
    }
  } else {
    entry = await fetchTopicFeed(topicKey, cached);
  }

  return NextResponse.json(
    {
      ok: true,
      topic: topicKey,
      fetchedAt: entry.fetchedAt,
      items: entry.items,
    },
    {
      headers: {
        'Cache-Control':
          entry.items.length > 0
            ? 'public, max-age=300, s-maxage=600, stale-while-revalidate=1800'
            : 'no-store',
      },
    }
  );
}
