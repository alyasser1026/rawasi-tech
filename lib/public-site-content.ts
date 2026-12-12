import { sanitizeContent, type SiteContentOverride } from '@/app/site/site-content';

const PUBLISHED_CONTENT_TTL_MS = 30_000;

interface PublishedContentCacheEntry {
  loadedAt: number;
  content: SiteContentOverride;
}

const g = globalThis as typeof globalThis & {
  __phiPublishedSiteContentCache?: PublishedContentCacheEntry;
  __phiPublishedSiteContentInFlight?: Promise<SiteContentOverride>;
  __phiPublishedSiteContentEpoch?: number;
};

/**
 * Invalidates the in-memory published CMS cache so the next request fetches fresh data immediately.
 */
export function invalidatePublishedSiteContentCache(): void {
  g.__phiPublishedSiteContentEpoch = (g.__phiPublishedSiteContentEpoch || 0) + 1;
  g.__phiPublishedSiteContentCache = undefined;
  g.__phiPublishedSiteContentInFlight = undefined;
}

/**
 * Loads published website CMS overrides from Supabase with 30s TTL caching,
 * background stale-while-revalidate, and in-flight Promise deduplication.
 */
export async function getPublishedSiteContent(
  forceRefresh = false
): Promise<SiteContentOverride> {
  const now = Date.now();
  const cached = g.__phiPublishedSiteContentCache;

  if (!forceRefresh && cached && cached.loadedAt > 0) {
    if (now - cached.loadedAt < PUBLISHED_CONTENT_TTL_MS) {
      return cached.content;
    }
    if (!g.__phiPublishedSiteContentInFlight) {
      void startFetch(cached.content);
    }
    return cached.content;
  }

  if (!forceRefresh && g.__phiPublishedSiteContentInFlight) {
    return g.__phiPublishedSiteContentInFlight;
  }

  return startFetch(cached?.content ?? {});
}

function startFetch(fallbackContent: SiteContentOverride): Promise<SiteContentOverride> {
  const url = (process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || '').trim();
  const key = (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '').trim();
  if (!url || !key) {
    return Promise.resolve(fallbackContent);
  }

  const fetchEpoch = g.__phiPublishedSiteContentEpoch || 0;
  let promise!: Promise<SiteContentOverride>;
  promise = (async (): Promise<SiteContentOverride> => {
    try {
      const base = url.replace(/\/+$/, '');
      const r = await fetch(`${base}/rest/v1/rpc/website_public_content`, {
        method: 'POST',
        headers: {
          apikey: key,
          Authorization: `Bearer ${key}`,
          'Content-Type': 'application/json',
        },
        body: '{}',
        cache: 'no-store',
        signal: AbortSignal.timeout(6000),
      });
      if (!r.ok) {
        return fallbackContent;
      }
      const sanitized = sanitizeContent(await r.json());
      if ((g.__phiPublishedSiteContentEpoch || 0) === fetchEpoch) {
        g.__phiPublishedSiteContentCache = {
          loadedAt: Date.now(),
          content: sanitized,
        };
      }
      return sanitized;
    } catch {
      return fallbackContent;
    } finally {
      if (g.__phiPublishedSiteContentInFlight === promise) {
        g.__phiPublishedSiteContentInFlight = undefined;
      }
    }
  })();

  g.__phiPublishedSiteContentInFlight = promise;
  return promise;
}
