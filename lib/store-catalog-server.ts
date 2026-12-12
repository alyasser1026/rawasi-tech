import {
  getProductImageUrl,
  LEGACY_DUMMY_PRODUCT_IDS,
  PRODUCT_CATEGORIES,
  type ProductCategoryId,
  type WebsiteProduct,
} from '@/app/site/store-catalog';

const BUCKET_NAME = 'store-catalog';
const META_TTL_MS = 60_000;
const INDEX_TTL_MS = 10 * 60_000;
const VALID_CATS = new Set<string>(PRODUCT_CATEGORIES.map((c) => c.id));

export interface StoreMediaEntry {
  id: string;
  productId?: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
  sha256: string;
  kind?: 'image' | 'datasheet' | 'document';
  telegramFileId: string;
  telegramMessageId?: string;
  telegramChatId?: string;
}

export interface StoreCatalogMeta {
  generatedAt?: string;
  totalProducts?: number;
  cheapestMatchedGroups?: number;
  telegramUploadedImages?: number;
  pendingTelegramImages?: number;
}

export interface StoreCatalogQueryParams {
  category?: string;
  q?: string;
  brands?: string[];
  onlyFeatured?: boolean;
  onlyInStock?: boolean;
  onlyDiscounted?: boolean;
  minPrice?: number | null;
  maxPrice?: number | null;
  sort?: 'featured' | 'default' | 'name_asc' | 'price_asc' | 'price_desc';
  page?: number;
  pageSize?: number;
}

export interface StoreCatalogQueryResult {
  items: WebsiteProduct[];
  totalMatched: number;
  totalCatalog: number;
  page: number;
  pageSize: number;
  totalPages: number;
  categoryCounts: Record<string, number>;
  brandCounts: Array<{ brand: string; count: number }>;
  hasPricedProducts: boolean;
  hasDiscountedProducts: boolean;
  priceBounds: { min: number; max: number };
  meta: StoreCatalogMeta;
}

interface CatalogCacheState {
  loadedAt: number;
  indexLoadedAt: number;
  products: WebsiteProduct[];
  mediaMap: Record<string, StoreMediaEntry>;
  meta: StoreCatalogMeta;
  synonymsMap: Map<string, string[]>;
  index: PrecomputedCatalogIndex;
}

const g = globalThis as typeof globalThis & {
  __phiStoreCatalogCache?: CatalogCacheState;
  __phiStoreCatalogInFlight?: Promise<CatalogCacheState>;
  __phiStoreCatalogEpoch?: number;
  __phiStoreSynonymsCache?: { loadedAt: number; map: Map<string, string[]> };
};

export function isLegacyCatalogStorageOnly(): boolean {
  return process.env.NEXT_PUBLIC_USE_LEGACY_CATALOG_STORAGE === 'true';
}

export function isUnifiedSynonymFunnelDisabled(): boolean {
  return process.env.NEXT_PUBLIC_DISABLE_UNIFIED_SYNONYM_FUNNEL === 'true';
}

export function invalidateStoreCatalogSynonymsCache(): void {
  g.__phiStoreSynonymsCache = undefined;
  g.__phiStoreCatalogEpoch = (g.__phiStoreCatalogEpoch || 0) + 1;
  if (g.__phiStoreCatalogCache) {
    g.__phiStoreCatalogCache.loadedAt = 0;
  }
}

export function invalidateStoreCatalogCache(): void {
  g.__phiStoreCatalogEpoch = (g.__phiStoreCatalogEpoch || 0) + 1;
  g.__phiStoreCatalogInFlight = undefined;
  if (g.__phiStoreCatalogCache) {
    g.__phiStoreCatalogCache.loadedAt = 0;
    g.__phiStoreCatalogCache.indexLoadedAt = 0;
  }
}

export function normalizeArabicSearch(text: string): string {
  return String(text || '')
    .toLowerCase()
    .replace(/[\u064b-\u065f\u0670\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ')
    .trim();
}

const STORE_SEARCH_SYNONYM_GROUPS_RAW: readonly (readonly string[])[] = [
  ['قفل', 'أقفال', 'كالون', 'كوالين', 'هاف سلندر', 'سلندر', 'ترباس', 'lock'],
  ['ذكي', 'ذكية', 'سمارت', 'تاتش', 'بصمة', 'ديجيتال', 'واي فاي', 'smart'],
  ['خلاط', 'خلاطات', 'حنفية', 'محبس', 'صنبور'],
  ['فيشة', 'فيش', 'بريزة', 'برايز', 'مقبس', 'سوكيت'],
  ['مفتاح', 'مفاتيح', 'لقمة', 'سويتش'],
  ['كشاف', 'سبوت', 'داون لايت', 'لمبة', 'إضاءة', 'إنارة'],
  ['بلاعة', 'بالوعة', 'بيبة', 'صرف', 'جرجوري'],
  ['سيراميك', 'بورسلان', 'بورسلين', 'بلاط', 'زليج', 'موزاييك'],
  ['انتركم', 'إنتركم', 'انتركوم', 'جرس'],
  ['تكييف', 'مكيف', 'سبليت'],
  ['بتشينو', 'بيتشينو', 'bticino'],
];

const STORE_SEARCH_SYNONYM_MAP: Map<string, string[]> = (() => {
  const map = new Map<string, string[]>();
  for (const rawGroup of STORE_SEARCH_SYNONYM_GROUPS_RAW) {
    const normalizedGroup = Array.from(
      new Set(rawGroup.map((term) => normalizeArabicSearch(term)).filter(Boolean))
    );
    for (const term of normalizedGroup) {
      const existing = map.get(term) || [];
      const merged = Array.from(new Set([...existing, ...normalizedGroup]));
      map.set(term, merged);
    }
  }
  return map;
})();

function resolveSynonymsForNormalizedToken(
  cleanTok: string,
  dynamicMap?: Map<string, string[]>
): string[] | undefined {
  const core = STORE_SEARCH_SYNONYM_MAP.get(cleanTok);
  if (core && core.length > 0) return core;
  const dyn = dynamicMap?.get(cleanTok);
  if (dyn && dyn.length > 0) return dyn;
  return undefined;
}

export function resolveUnifiedSynonymsForQuery(
  query: string,
  dynamicMap?: Map<string, string[]>
): { expandedTokens: string[]; matchedSynonymTerms: string[]; matchedKeys: string[] } {
  const qNorm = normalizeArabicSearch(query);
  if (!qNorm) {
    return { expandedTokens: [], matchedSynonymTerms: [], matchedKeys: [] };
  }
  const activeDynMap = isUnifiedSynonymFunnelDisabled()
    ? undefined
    : dynamicMap ?? g.__phiStoreSynonymsCache?.map;
  const words = qNorm.split(' ').filter(Boolean);
  const expandedSet = new Set<string>();
  const matchedTermsSet = new Set<string>();
  const matchedKeysSet = new Set<string>();

  if (!isUnifiedSynonymFunnelDisabled() && activeDynMap && words.length >= 2) {
    const candidates = [qNorm];
    for (let i = 0; i < words.length - 1; i++) {
      candidates.push(`${words[i]} ${words[i + 1]}`);
    }
    for (const phrase of candidates) {
      const phraseSyns = activeDynMap.get(phrase);
      if (phraseSyns && phraseSyns.length > 0) {
        matchedKeysSet.add(phrase);
        for (const s of phraseSyns) {
          expandedSet.add(s);
          if (s !== phrase) matchedTermsSet.add(s);
        }
      }
    }
  }

  for (const tok of words) {
    const bare = tok.startsWith('ال') && tok.length >= 4 ? tok.slice(2) : tok;
    const baseGroup = expandQueryToken(tok, activeDynMap);
    const dynDirect = activeDynMap?.get(tok);
    const dynBare = bare !== tok ? activeDynMap?.get(bare) : undefined;
    const combined = Array.from(
      new Set([...baseGroup, ...(dynDirect || []), ...(dynBare || [])])
    );
    const dictHit =
      resolveSynonymsForNormalizedToken(tok, activeDynMap) ||
      (bare !== tok ? resolveSynonymsForNormalizedToken(bare, activeDynMap) : undefined) ||
      dynDirect ||
      dynBare;
    if (dictHit && dictHit.length > 0) {
      matchedKeysSet.add(
        resolveSynonymsForNormalizedToken(tok, activeDynMap) || dynDirect ? tok : bare
      );
      for (const s of combined) {
        expandedSet.add(s);
        if (s !== tok && s !== bare) matchedTermsSet.add(s);
      }
    } else {
      for (const s of combined) expandedSet.add(s);
    }
  }

  return {
    expandedTokens: Array.from(expandedSet),
    matchedSynonymTerms: Array.from(matchedTermsSet),
    matchedKeys: Array.from(matchedKeysSet),
  };
}

function expandQueryToken(tok: string, dynamicMap?: Map<string, string[]>): string[] {
  const direct = resolveSynonymsForNormalizedToken(tok, dynamicMap);
  if (direct) return [tok, ...direct.filter((s) => s !== tok)];

  // Arabic definite article prefix (الـ): promote bare root word alongside prefixed form so "الخلاط" ranks like "خلاط"
  if (tok.startsWith('ال') && tok.length >= 4) {
    const bare = tok.slice(2);
    const bareSyns = resolveSynonymsForNormalizedToken(bare, dynamicMap);
    if (bareSyns) {
      return [bare, tok, ...bareSyns.filter((s) => s !== bare && s !== tok)];
    }
    return [bare, tok];
  }

  return [tok];
}

type IndexedPublicProduct = WebsiteProduct & {
  _idx: number;
  _public: WebsiteProduct;
  _hasTelegramMedia: boolean;
  _searchBlob: string;
  _nameNorm: string;
  _codeNorm: string;
  _brandNorm: string;
  _subCatNorm: string;
};

interface PrecomputedCatalogIndex {
  allItems: IndexedPublicProduct[];
  featuredSorted: IndexedPublicProduct[];
  byId: Map<string, IndexedPublicProduct>;
  byCodeLower: Map<string, IndexedPublicProduct>;
  categoryCounts: Record<string, number>;
  brandCountsByCategory: Record<string, Array<{ brand: string; count: number }>>;
  hasPricedProducts: boolean;
  hasDiscountedProducts: boolean;
  priceBounds: { min: number; max: number };
}

function stockRank(a: { inStock?: boolean }, b: { inStock?: boolean }): number {
  return a.inStock !== false && b.inStock === false
    ? -1
    : a.inStock === false && b.inStock !== false
      ? 1
      : 0;
}

function compareFeaturedBase(a: IndexedPublicProduct, b: IndexedPublicProduct): number {
  const stockDiff = stockRank(a, b);
  if (stockDiff !== 0) return stockDiff;
  if (a._hasTelegramMedia !== b._hasTelegramMedia) return a._hasTelegramMedia ? -1 : 1;
  if (Boolean(a.featured) !== Boolean(b.featured)) return a.featured ? -1 : 1;
  const aMulti = (a.cheapestSourceCount || 1) > 1;
  const bMulti = (b.cheapestSourceCount || 1) > 1;
  if (aMulti !== bMulti) return aMulti ? -1 : 1;
  const aDisc = Boolean(a.oldPrice && a.oldPrice > a.price);
  const bDisc = Boolean(b.oldPrice && b.oldPrice > b.price);
  if (aDisc !== bDisc) return aDisc ? -1 : 1;
  const aHasPrice = a.price > 0;
  const bHasPrice = b.price > 0;
  if (aHasPrice !== bHasPrice) return aHasPrice ? -1 : 1;
  return a._idx - b._idx;
}

function buildCatalogIndexFromResolved(allItems: IndexedPublicProduct[]): PrecomputedCatalogIndex {
  const byId = new Map<string, IndexedPublicProduct>();
  const byCodeLower = new Map<string, IndexedPublicProduct>();
  const categoryCounts: Record<string, number> = { all: allItems.length };
  for (const c of PRODUCT_CATEGORIES) categoryCounts[c.id] = 0;

  const allBrandsMap = new Map<string, number>();
  const perCategoryBrandMaps: Record<string, Map<string, number>> = {};

  let hasPricedProducts = false;
  let hasDiscountedProducts = false;
  let minPBound = Infinity;
  let maxPBound = 0;

  for (const item of allItems) {
    if (item.id && !byId.has(item.id)) byId.set(item.id, item);
    if (item.code) {
      const codeKey = item.code.toLowerCase();
      if (!byCodeLower.has(codeKey)) byCodeLower.set(codeKey, item);
    }
    categoryCounts[item.category] = (categoryCounts[item.category] || 0) + 1;
    if (item.price > 0) {
      hasPricedProducts = true;
      if (item.price < minPBound) minPBound = item.price;
      if (item.price > maxPBound) maxPBound = item.price;
    }
    if (item.oldPrice && item.oldPrice > item.price) {
      hasDiscountedProducts = true;
    }
    const brandName = item.brand.trim();
    if (brandName) {
      allBrandsMap.set(brandName, (allBrandsMap.get(brandName) || 0) + 1);
      let catBrandMap = perCategoryBrandMaps[item.category];
      if (!catBrandMap) {
        catBrandMap = new Map<string, number>();
        perCategoryBrandMaps[item.category] = catBrandMap;
      }
      catBrandMap.set(brandName, (catBrandMap.get(brandName) || 0) + 1);
    }
  }

  const sortBrandMap = (m: Map<string, number>) =>
    Array.from(m.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ar'))
      .map(([brand, count]) => ({ brand, count }));

  const brandCountsByCategory: Record<string, Array<{ brand: string; count: number }>> = {
    all: sortBrandMap(allBrandsMap),
  };
  for (const c of PRODUCT_CATEGORIES) {
    brandCountsByCategory[c.id] = perCategoryBrandMaps[c.id]
      ? sortBrandMap(perCategoryBrandMaps[c.id])
      : [];
  }
  for (const [cat, catMap] of Object.entries(perCategoryBrandMaps)) {
    if (!brandCountsByCategory[cat]) {
      brandCountsByCategory[cat] = sortBrandMap(catMap);
    }
  }

  const featuredSorted = [...allItems].sort(compareFeaturedBase);

  return {
    allItems,
    featuredSorted,
    byId,
    byCodeLower,
    categoryCounts,
    brandCountsByCategory,
    hasPricedProducts,
    hasDiscountedProducts,
    priceBounds: {
      min: Number.isFinite(minPBound) ? Math.floor(minPBound) : 0,
      max: maxPBound > 0 ? Math.ceil(maxPBound) : 0,
    },
  };
}

function buildCatalogIndex(
  products: WebsiteProduct[],
  mediaMap: Record<string, StoreMediaEntry>
): PrecomputedCatalogIndex {
  const allItems = products.map((p, index) => resolveProductForPublic(p, mediaMap, index));
  return buildCatalogIndexFromResolved(allItems);
}

const EMPTY_CATALOG_INDEX: PrecomputedCatalogIndex = buildCatalogIndexFromResolved([]);

function hasMediaMapChanged(
  prev: Record<string, StoreMediaEntry> | undefined,
  next: Record<string, StoreMediaEntry>
): boolean {
  if (!prev) return true;
  const prevKeys = Object.keys(prev);
  const nextKeys = Object.keys(next);
  if (prevKeys.length !== nextKeys.length) return true;
  for (const k of nextKeys) {
    if (prev[k]?.telegramFileId !== next[k]?.telegramFileId) return true;
  }
  return false;
}

function scoreCatalogItemMatch(
  item: IndexedPublicProduct,
  rawQueryNorm: string,
  tokenGroups: string[][]
): number | null {
  for (const group of tokenGroups) {
    if (!group.some((alt) => item._searchBlob.includes(alt))) {
      return null;
    }
  }

  let score = 0;
  if (item._codeNorm && item._codeNorm === rawQueryNorm) {
    score += 250;
  } else if (item._codeNorm && item._codeNorm.includes(rawQueryNorm)) {
    score += 110;
  }
  if (item._nameNorm && item._nameNorm.includes(rawQueryNorm)) {
    score += 120;
  }

  const nameWords = item._nameNorm ? item._nameNorm.split(' ').filter(Boolean) : [];
  let nameMatchedGroups = 0;
  let metaMatchedGroups = 0;

  for (const group of tokenGroups) {
    const primary = group[0];
    if (nameWords[0] && nameWords[0] === primary) {
      score += 70;
      nameMatchedGroups++;
    } else if (nameWords.some((w) => w === primary || w.startsWith(primary))) {
      score += 55;
      nameMatchedGroups++;
    } else if (item._nameNorm.includes(primary)) {
      score += 40;
      nameMatchedGroups++;
    } else if (
      group
        .slice(1)
        .some(
          (alt) =>
            nameWords.some((w) => w === alt || w.startsWith(alt)) ||
            item._nameNorm.includes(alt)
        )
    ) {
      score += 35;
      nameMatchedGroups++;
    } else if (
      group.some(
        (alt) =>
          item._codeNorm.includes(alt) ||
          item._brandNorm.includes(alt) ||
          item._subCatNorm.includes(alt)
      )
    ) {
      score += 18;
      metaMatchedGroups++;
    } else {
      score += 2;
    }
  }

  if (tokenGroups.length > 0 && nameMatchedGroups === tokenGroups.length) {
    score += 80;
  } else if (nameMatchedGroups === 0 && metaMatchedGroups === 0) {
    // Description/specs-only matches rank behind direct title/brand/code matches.
    score -= 35;
  }

  return score;
}

async function downloadJsonObject<T>(
  sbUrl: string,
  serviceKey: string | undefined,
  objectPath: string
): Promise<T | null> {
  const base = sbUrl.replace(/\/+$/, '');
  const cleanPath = objectPath.replace(/^\/+/, '');
  const publicUrl = `${base}/storage/v1/object/public/${BUCKET_NAME}/${cleanPath}`;
  const authedUrl = `${base}/storage/v1/object/${BUCKET_NAME}/${cleanPath}`;

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const pubRes = await fetch(publicUrl, { cache: 'no-store' });
      if (pubRes.ok) {
        return (await pubRes.json()) as T;
      }
    } catch {
      // Fall through to service-role endpoint or retry
    }

    if (serviceKey) {
      try {
        const authRes = await fetch(authedUrl, {
          headers: {
            apikey: serviceKey,
            Authorization: `Bearer ${serviceKey}`,
          },
          cache: 'no-store',
        });
        if (authRes.ok) {
          return (await authRes.json()) as T;
        }
      } catch {
        // Retry once after brief backoff
      }
    }

    if (attempt === 0) {
      await new Promise((r) => setTimeout(r, 250));
    }
  }
  return null;
}

function sanitizeStoredProduct(raw: any): WebsiteProduct | null {
  const name = typeof raw?.name === 'string' ? raw.name.trim() : '';
  if (!name) return null;
  const category = VALID_CATS.has(String(raw?.category))
    ? (String(raw.category) as ProductCategoryId)
    : 'building_materials';
  const price = Number(raw?.price);
  const oldPrice = raw?.oldPrice !== undefined && raw?.oldPrice !== null ? Number(raw.oldPrice) : undefined;
  const installPrice =
    raw?.installPrice !== undefined && raw?.installPrice !== null ? Number(raw.installPrice) : undefined;

  return {
    id: String(raw?.id || '').trim() || `cat-${Math.random().toString(36).slice(2, 9)}`,
    code: String(raw?.code || 'PHI-ITEM').trim(),
    name,
    category,
    subCategory: typeof raw?.subCategory === 'string' ? raw.subCategory.trim() : undefined,
    brand: String(raw?.brand || 'PhiTech').trim() || 'PhiTech',
    unit: String(raw?.unit || 'قطعة').trim() || 'قطعة',
    price: Number.isFinite(price) && price >= 0 ? price : 0,
    oldPrice: oldPrice && Number.isFinite(oldPrice) && oldPrice > 0 ? oldPrice : undefined,
    installPrice: installPrice !== undefined && Number.isFinite(installPrice) && installPrice >= 0 ? installPrice : undefined,
    currency: raw?.currency === 'ر.س' ? 'ر.س' : 'ج.م',
    badge: typeof raw?.badge === 'string' && raw.badge.trim() ? raw.badge.trim() : undefined,
    description:
      typeof raw?.description === 'string'
        ? raw.description.trim().replace(/الماركة\s+بيتشينو/g, 'الماركة بتشينو')
        : '',
    specs: Array.isArray(raw?.specs)
      ? raw.specs
          .map((s: unknown) =>
            String(s ?? '')
              .trim()
              .replace(/الماركة\s+بيتشينو/g, 'الماركة بتشينو')
          )
          .filter(Boolean)
          .slice(0, 8)
      : [],
    imageUrl: typeof raw?.imageUrl === 'string' ? raw.imageUrl.trim() : undefined,
    mediaId: typeof raw?.mediaId === 'string' && raw.mediaId.trim() ? raw.mediaId.trim() : undefined,
    spinImages: Array.isArray(raw?.spinImages)
      ? raw.spinImages
          .map((u: unknown) => (typeof u === 'string' ? u.trim() : ''))
          .filter(Boolean)
          .slice(0, 36)
      : undefined,
    attachments: Array.isArray(raw?.attachments)
      ? raw.attachments
          .filter((a: any) => a && typeof a.id === 'string' && a.id.trim())
          .map((a: any) => ({
            id: String(a.id).trim(),
            name: String(a.name || 'مرفق فني').trim(),
            mimeType: String(a.mimeType || 'application/octet-stream').trim(),
            size: typeof a.size === 'number' ? a.size : undefined,
            kind: a.kind === 'datasheet' || a.kind === 'document' ? a.kind : 'image',
          }))
      : undefined,
    variants: Array.isArray(raw?.variants) ? raw.variants.slice(0, 8) : undefined,
    cheapestSourceCount:
      typeof raw?.cheapestSourceCount === 'number' && raw.cheapestSourceCount > 0
        ? raw.cheapestSourceCount
        : undefined,
    inStock: raw?.inStock !== false,
    featured: Boolean(raw?.featured),
  };
}

async function loadDbSynonymsMap(
  sbUrl: string,
  apiKey: string | undefined
): Promise<Map<string, string[]>> {
  const now = Date.now();
  const cached = g.__phiStoreSynonymsCache;
  if (cached && now - cached.loadedAt < 5 * 60_000) {
    return cached.map;
  }
  const map = new Map<string, string[]>();
  if (!apiKey || isLegacyCatalogStorageOnly()) {
    return cached?.map || map;
  }
  try {
    const base = sbUrl.replace(/\/+$/, '');
    const res = await fetch(
      `${base}/rest/v1/store_search_synonyms?select=term,term_normalized,expand_terms,is_active&is_active=eq.true&limit=1000`,
      {
        headers: {
          apikey: apiKey,
          Authorization: `Bearer ${apiKey}`,
        },
        cache: 'no-store',
      }
    );
    if (!res.ok) return cached?.map || map;
    const rows = (await res.json()) as any[];
    if (Array.isArray(rows)) {
      const legacyMode = isUnifiedSynonymFunnelDisabled();
      for (const row of rows) {
        const keyNorm = normalizeArabicSearch(row?.term_normalized || row?.term || '');
        if (!keyNorm || (legacyMode && STORE_SEARCH_SYNONYM_MAP.has(keyNorm))) continue;
        const terms = Array.isArray(row?.expand_terms)
          ? row.expand_terms.map((t: unknown) => normalizeArabicSearch(String(t || ''))).filter(Boolean)
          : [];
        const existing = map.get(keyNorm) || [];
        const unique = Array.from(new Set([...existing, keyNorm, ...terms]));
        if (unique.length > 0) map.set(keyNorm, unique);
      }
    }
    g.__phiStoreSynonymsCache = { loadedAt: now, map };
    return map;
  } catch {
    return cached?.map || map;
  }
}

export async function ensureStoreSynonymsLoaded(
  sbUrl?: string,
  apiKey?: string
): Promise<Map<string, string[]>> {
  const url = (sbUrl || process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || '').trim();
  const key = (
    apiKey ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SECRET_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    ''
  ).trim() || undefined;
  if (!url || !key) {
    return g.__phiStoreSynonymsCache?.map || new Map<string, string[]>();
  }
  return loadDbSynonymsMap(url, key);
}

function mapDbRowToProductInput(row: any): any {
  const rawCheapest = Number(row?.cheapest_source_count);
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    category: row.category,
    subCategory: row.sub_category || undefined,
    brand: row.brand,
    unit: row.unit,
    price: row.price,
    oldPrice: row.old_price,
    installPrice: row.install_price,
    currency: row.currency,
    badge: row.badge,
    description: row.description,
    specs: row.specs,
    variants: Array.isArray(row.variants) && row.variants.length > 0 ? row.variants : undefined,
    imageUrl: row.image_url,
    mediaId: row.media_id,
    attachments: Array.isArray(row.attachments) && row.attachments.length > 0 ? row.attachments : undefined,
    cheapestSourceCount: Number.isFinite(rawCheapest) && rawCheapest > 1 ? rawCheapest : undefined,
    inStock: row.in_stock,
    featured: row.featured,
  };
}

async function loadDbCatalogProductsOverlay(
  sbUrl: string,
  apiKey: string | undefined
): Promise<Map<string, WebsiteProduct> | null> {
  if (!apiKey || isLegacyCatalogStorageOnly()) return null;
  const base = sbUrl.replace(/\/+$/, '');
  const cols =
    'id,code,name,category,sub_category,brand,unit,price,old_price,install_price,currency,badge,description,specs,variants,media_id,image_url,attachments,cheapest_source_count,in_stock,featured';

  try {
    const pageSize = 1000;
    const allRows: any[] = [];
    // Fetch first page with count header so remaining pages can be fetched concurrently
    const firstRes = await fetch(
      `${base}/rest/v1/store_catalog_products?select=${cols}&order=id.asc&limit=${pageSize}&offset=0`,
      {
        headers: {
          apikey: apiKey,
          Authorization: `Bearer ${apiKey}`,
          Prefer: 'count=exact',
        },
        cache: 'no-store',
      }
    );
    if (!firstRes.ok) return null;
    const firstData = (await firstRes.json()) as any[];
    if (!Array.isArray(firstData) || firstData.length === 0) return null;
    allRows.push(...firstData);

    const contentRange = firstRes.headers.get('content-range') || '';
    const totalMatch = contentRange.match(/\/(\d+)$/);
    const total = totalMatch ? Number(totalMatch[1]) : firstData.length;

    const offsets: number[] = [];
    for (let off = pageSize; off < total; off += pageSize) {
      offsets.push(off);
    }

    for (let i = 0; i < offsets.length; i += 6) {
      const batch = offsets.slice(i, i + 6);
      const batchResults = await Promise.all(
        batch.map(async (off) => {
          const r = await fetch(
            `${base}/rest/v1/store_catalog_products?select=${cols}&order=id.asc&limit=${pageSize}&offset=${off}`,
            {
              headers: { apikey: apiKey, Authorization: `Bearer ${apiKey}` },
              cache: 'no-store',
            }
          );
          if (!r.ok) return [];
          const d = await r.json();
          return Array.isArray(d) ? d : [];
        })
      );
      batchResults.forEach((rows) => allRows.push(...rows));
    }

    const byId = new Map<string, WebsiteProduct>();
    for (const r of allRows) {
      const sanitized = sanitizeStoredProduct(mapDbRowToProductInput(r));
      if (sanitized) byId.set(sanitized.id, sanitized);
    }
    return byId.size > 0 ? byId : null;
  } catch {
    return null;
  }
}

async function loadCatalogState(forceRefresh = false): Promise<CatalogCacheState> {
  const now = Date.now();
  const existing = g.__phiStoreCatalogCache;
  const sbUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || '').trim();
  const serviceKey =
    (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || '').trim() || undefined;
  const anonKey = (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '').trim() || undefined;
  const apiKey = serviceKey || anonKey;
  if (!sbUrl) {
    return (
      existing || {
        loadedAt: 0,
        indexLoadedAt: 0,
        products: [],
        mediaMap: {},
        meta: {},
        synonymsMap: new Map<string, string[]>(),
        index: EMPTY_CATALOG_INDEX,
      }
    );
  }

  const runFetch = async (): Promise<CatalogCacheState> => {
    const fetchEpoch = g.__phiStoreCatalogEpoch || 0;
    const currentCached = g.__phiStoreCatalogCache;
    const refreshTs = Date.now();
    const [rawMeta, rawMediaMap, synonymsMap] = await Promise.all([
      downloadJsonObject<StoreCatalogMeta>(sbUrl, serviceKey, 'catalog/meta.json'),
      downloadJsonObject<Record<string, StoreMediaEntry>>(sbUrl, serviceKey, 'catalog/media-map.json'),
      loadDbSynonymsMap(sbUrl, apiKey),
    ]);

    const needIndexReload =
      forceRefresh ||
      !currentCached ||
      currentCached.products.length === 0 ||
      currentCached.indexLoadedAt === 0 ||
      Boolean(rawMeta?.generatedAt && rawMeta.generatedAt !== currentCached.meta?.generatedAt) ||
      refreshTs - currentCached.indexLoadedAt >= INDEX_TTL_MS;

    let nextProducts = currentCached?.products ?? [];
    let nextIndexLoadedAt = currentCached?.indexLoadedAt ?? 0;

    if (needIndexReload) {
      const [rawIndex, dbById] = await Promise.all([
        downloadJsonObject<any[]>(sbUrl, serviceKey, 'catalog/index.json'),
        loadDbCatalogProductsOverlay(sbUrl, apiKey),
      ]);
      const storageParsed = Array.isArray(rawIndex)
        ? (rawIndex.map(sanitizeStoredProduct).filter(Boolean) as WebsiteProduct[])
        : [];

      if (storageParsed.length > 0) {
        if (dbById && dbById.size > 0) {
          // Overlay authoritative SQL DB rows onto canonical Storage ordering, keeping _idx order 100% preserved
          const seenDbIds = new Set<string>();
          const merged = storageParsed.map((baseItem) => {
            const dbItem = dbById.get(baseItem.id);
            if (!dbItem) return baseItem;
            seenDbIds.add(baseItem.id);
            return {
              ...baseItem,
              ...dbItem,
              spinImages: dbItem.spinImages || baseItem.spinImages,
              subCategory: dbItem.subCategory || baseItem.subCategory,
              cheapestSourceCount: dbItem.cheapestSourceCount ?? baseItem.cheapestSourceCount,
            };
          });
          for (const [id, dbItem] of dbById.entries()) {
            if (!seenDbIds.has(id)) {
              merged.push(dbItem);
            }
          }
          nextProducts = merged;
        } else {
          nextProducts = storageParsed;
        }
        nextIndexLoadedAt = refreshTs;
      } else if (dbById && dbById.size > 0) {
        nextProducts = Array.from(dbById.values());
        nextIndexLoadedAt = refreshTs;
      } else if (!currentCached || currentCached.products.length === 0) {
        nextProducts = [];
        nextIndexLoadedAt = 0;
      }
    }

    const nextMediaMap =
      rawMediaMap && typeof rawMediaMap === 'object' ? rawMediaMap : currentCached?.mediaMap || {};
    const mediaChanged = hasMediaMapChanged(currentCached?.mediaMap, nextMediaMap);
    const shouldRebuildIndex =
      nextProducts.length > 0 &&
      (needIndexReload || mediaChanged || !currentCached?.index || currentCached.index.allItems.length !== nextProducts.length);

    const nextIndex =
      nextProducts.length === 0
        ? EMPTY_CATALOG_INDEX
        : shouldRebuildIndex
          ? buildCatalogIndex(nextProducts, nextMediaMap)
          : currentCached!.index;

    const nextState: CatalogCacheState = {
      loadedAt: nextProducts.length > 0 ? refreshTs : 0,
      indexLoadedAt: nextProducts.length > 0 ? nextIndexLoadedAt : 0,
      products: nextProducts,
      mediaMap: nextMediaMap,
      meta: rawMeta && typeof rawMeta === 'object' ? rawMeta : currentCached?.meta || {},
      synonymsMap,
      index: nextIndex,
    };
    if ((g.__phiStoreCatalogEpoch || 0) === fetchEpoch) {
      g.__phiStoreCatalogCache = nextState;
    }
    return nextState;
  };

  if (!forceRefresh && existing && existing.products.length > 0 && existing.loadedAt > 0) {
    if (now - existing.loadedAt < META_TTL_MS) {
      return existing;
    }
    if (!g.__phiStoreCatalogInFlight) {
      const bg = runFetch()
        .catch(() => existing)
        .finally(() => {
          if (g.__phiStoreCatalogInFlight === bg) {
            g.__phiStoreCatalogInFlight = undefined;
          }
        });
      g.__phiStoreCatalogInFlight = bg;
    }
    return existing;
  }

  if (!forceRefresh && g.__phiStoreCatalogInFlight) {
    return g.__phiStoreCatalogInFlight;
  }

  if (forceRefresh) {
    return runFetch();
  }

  const inFlight = runFetch().finally(() => {
    if (g.__phiStoreCatalogInFlight === inFlight) {
      g.__phiStoreCatalogInFlight = undefined;
    }
  });
  g.__phiStoreCatalogInFlight = inFlight;
  return inFlight;
}

export async function getStoreMediaEntry(mediaId: string): Promise<StoreMediaEntry | null> {
  const cleanId = mediaId.trim();
  if (!cleanId) return null;
  let state = await loadCatalogState(false);
  if (state.mediaMap[cleanId]) {
    return state.mediaMap[cleanId];
  }
  // If mediaId wasn't in the cached map and cache is older than 5s, refresh once so newly uploaded files resolve right away.
  if (Date.now() - state.loadedAt > 5_000) {
    state = await loadCatalogState(true);
    if (state.mediaMap[cleanId]) {
      return state.mediaMap[cleanId];
    }
  }
  return null;
}

function isSafeLocalAsset(url: string | undefined): boolean {
  if (!url) return false;
  return (
    url.startsWith('/products/') ||
    url.startsWith('/sections/') ||
    url.startsWith('/api/store-media/') ||
    url.startsWith('data:image/')
  );
}

function isSafeProductImageUrl(url: string | undefined): boolean {
  if (!url) return false;
  return isSafeLocalAsset(url) || /^https?:\/\//i.test(url);
}

function resolveProductForPublic(
  p: WebsiteProduct,
  mediaMap: Record<string, StoreMediaEntry>,
  idx = 0
): IndexedPublicProduct {
  const mediaEntry = p.mediaId ? mediaMap[p.mediaId] : undefined;
  let resolvedImage = '';
  if (mediaEntry?.telegramFileId) {
    resolvedImage = `/api/store-media/${encodeURIComponent(p.mediaId!)}`;
  } else if (isSafeProductImageUrl(p.imageUrl)) {
    resolvedImage = p.imageUrl!;
  } else {
    resolvedImage = getProductImageUrl({ id: p.id, category: p.category });
  }

  const resolvedSpinImages = Array.isArray(p.spinImages)
    ? p.spinImages.map((u) => String(u || '').trim()).filter(isSafeProductImageUrl).slice(0, 36)
    : undefined;

  const validAttachments = Array.isArray(p.attachments)
    ? p.attachments.filter((att) => Boolean(mediaMap[att.id]?.telegramFileId))
    : undefined;

  const cleanDescription =
    typeof p.description === 'string'
      ? p.description.replace(/الماركة\s+بيتشينو/g, 'الماركة بتشينو')
      : '';

  const pub: WebsiteProduct = {
    ...p,
    description: cleanDescription,
    imageUrl: resolvedImage,
    spinImages: resolvedSpinImages && resolvedSpinImages.length > 0 ? resolvedSpinImages : undefined,
    attachments: validAttachments && validAttachments.length > 0 ? validAttachments : undefined,
  };

  const searchBlob = normalizeArabicSearch(
    [pub.name, pub.code, pub.brand, pub.subCategory || '', cleanDescription, ...(pub.specs || [])].join(' ')
  );

  return {
    ...pub,
    _idx: idx,
    _public: pub,
    _hasTelegramMedia: Boolean(
      mediaEntry?.telegramFileId || (resolvedSpinImages && resolvedSpinImages.length >= 2)
    ),
    _searchBlob: searchBlob,
    _nameNorm: normalizeArabicSearch(pub.name),
    _codeNorm: normalizeArabicSearch(pub.code),
    _brandNorm: normalizeArabicSearch(pub.brand),
    _subCatNorm: normalizeArabicSearch(pub.subCategory || ''),
  };
}

function resolveEffectiveCatalogIndex(
  state: CatalogCacheState,
  cmsProducts?: WebsiteProduct[]
): PrecomputedCatalogIndex {
  const baseIndex =
    state.products.length > 0
      ? state.index && state.index.allItems.length === state.products.length
        ? state.index
        : buildCatalogIndex(state.products, state.mediaMap)
      : EMPTY_CATALOG_INDEX;

  if (state.products.length > 0) {
    const customCmsProducts = Array.isArray(cmsProducts)
      ? cmsProducts.filter(
          (item) =>
            item?.id &&
            !LEGACY_DUMMY_PRODUCT_IDS.has(item.id) &&
            (Number(item.price) > 0 || (Array.isArray(item.spinImages) && item.spinImages.length > 0))
        )
      : [];

    if (customCmsProducts.length === 0) {
      return baseIndex;
    }

    const seenIds = new Set<string>();
    const seenCodes = new Set<string>();
    const combinedResolved: IndexedPublicProduct[] = [];

    for (const item of customCmsProducts) {
      if (seenIds.has(item.id)) continue;
      const baseMatch =
        baseIndex.byId.get(item.id) ||
        (item.code ? baseIndex.byCodeLower.get(item.code.toLowerCase()) : undefined);
      const mergedItem: WebsiteProduct = baseMatch
        ? {
            ...baseMatch._public,
            ...item,
            mediaId: item.mediaId || baseMatch.mediaId,
            attachments: item.attachments || baseMatch.attachments,
            subCategory: item.subCategory || baseMatch.subCategory,
            cheapestSourceCount: item.cheapestSourceCount ?? baseMatch.cheapestSourceCount,
          }
        : item;
      seenIds.add(mergedItem.id);
      if (mergedItem.code) seenCodes.add(mergedItem.code.toLowerCase());
      combinedResolved.push(resolveProductForPublic(mergedItem, state.mediaMap, combinedResolved.length));
    }

    for (const indexedItem of baseIndex.allItems) {
      if (seenIds.has(indexedItem.id)) continue;
      if (indexedItem.code && seenCodes.has(indexedItem.code.toLowerCase())) continue;
      seenIds.add(indexedItem.id);
      const nextIdx = combinedResolved.length;
      combinedResolved.push(nextIdx === indexedItem._idx ? indexedItem : { ...indexedItem, _idx: nextIdx });
    }

    return buildCatalogIndexFromResolved(combinedResolved);
  }

  const seenIds = new Set<string>();
  const seenCodes = new Set<string>();
  const fallbackRaw: WebsiteProduct[] = [];
  const fallbackList = (Array.isArray(cmsProducts) ? cmsProducts : []).filter(
    (item) => item?.id && !LEGACY_DUMMY_PRODUCT_IDS.has(item.id)
  );
  for (const item of fallbackList) {
    if (seenIds.has(item.id)) continue;
    seenIds.add(item.id);
    if (item.code) seenCodes.add(item.code.toLowerCase());
    fallbackRaw.push(item);
  }
  return buildCatalogIndex(fallbackRaw, state.mediaMap);
}

export async function queryStoreCatalog(
  params: StoreCatalogQueryParams = {},
  cmsProducts?: WebsiteProduct[]
): Promise<StoreCatalogQueryResult> {
  const state = await loadCatalogState(false);
  const activeIndex = resolveEffectiveCatalogIndex(state, cmsProducts);

  const activeCategory =
    params.category && VALID_CATS.has(params.category) ? (params.category as ProductCategoryId) : 'all';

  const brandCounts = activeIndex.brandCountsByCategory[activeCategory] || [];
  const hasPricedProducts = activeIndex.hasPricedProducts;

  const qNorm = normalizeArabicSearch(params.q || '');
  const tokens = qNorm ? qNorm.split(' ').filter(Boolean) : [];
  const tokenGroups = tokens.map((tok) => expandQueryToken(tok, state.synonymsMap));
  const brandSet = new Set((params.brands || []).map((b) => b.trim()).filter(Boolean));
  const minPrice =
    params.minPrice !== undefined && params.minPrice !== null && Number.isFinite(params.minPrice)
      ? params.minPrice
      : null;
  const maxPrice =
    params.maxPrice !== undefined && params.maxPrice !== null && Number.isFinite(params.maxPrice)
      ? params.maxPrice
      : null;

  const sortMode = params.sort || 'featured';
  const pageSize = Math.min(60, Math.max(12, Number(params.pageSize) || 24));
  const hasAnyFilter =
    activeCategory !== 'all' ||
    Boolean(params.onlyFeatured) ||
    Boolean(params.onlyInStock) ||
    Boolean(params.onlyDiscounted) ||
    brandSet.size > 0 ||
    (hasPricedProducts && (minPrice !== null || maxPrice !== null)) ||
    tokenGroups.length > 0;

  let matched: IndexedPublicProduct[];

  if (sortMode === 'featured' && tokenGroups.length === 0) {
    if (!hasAnyFilter) {
      matched = activeIndex.featuredSorted;
    } else {
      matched = activeIndex.featuredSorted.filter((item) => {
        if (activeCategory !== 'all' && item.category !== activeCategory) return false;
        if (params.onlyFeatured && !item.featured) return false;
        if (params.onlyInStock && !item.inStock) return false;
        if (params.onlyDiscounted && !(item.oldPrice && item.oldPrice > item.price)) return false;
        if (brandSet.size > 0 && !brandSet.has(item.brand.trim())) return false;
        if (hasPricedProducts) {
          if (minPrice !== null && item.price < minPrice) return false;
          if (maxPrice !== null && item.price > maxPrice) return false;
        }
        return true;
      });
    }
  } else {
    const scoreById = new Map<string, number>();
    matched = activeIndex.allItems.filter((item) => {
      if (activeCategory !== 'all' && item.category !== activeCategory) return false;
      if (params.onlyFeatured && !item.featured) return false;
      if (params.onlyInStock && !item.inStock) return false;
      if (params.onlyDiscounted && !(item.oldPrice && item.oldPrice > item.price)) return false;
      if (brandSet.size > 0 && !brandSet.has(item.brand.trim())) return false;
      if (hasPricedProducts) {
        if (minPrice !== null && item.price < minPrice) return false;
        if (maxPrice !== null && item.price > maxPrice) return false;
      }
      if (tokenGroups.length > 0) {
        const matchScore = scoreCatalogItemMatch(item, qNorm, tokenGroups);
        if (matchScore === null) return false;
        scoreById.set(item.id, matchScore);
      }
      return true;
    });

    // الأولوية دائماً للمنتجات المتاحة (بأسعارها) — المنتجات النافدة تظهر فقط بعد انتهاء كل المتاح
    // في كل أنماط الترتيب وعبر كل الصفحات.
    if (sortMode === 'featured' || sortMode === 'default') {
      matched.sort((a, b) => {
        const stockDiff = stockRank(a, b);
        if (stockDiff !== 0) return stockDiff;
        if (tokenGroups.length > 0) {
          const diff = (scoreById.get(b.id) ?? 0) - (scoreById.get(a.id) ?? 0);
          if (diff !== 0) return diff;
        }
        if (sortMode === 'featured') {
          if (a._hasTelegramMedia !== b._hasTelegramMedia) return a._hasTelegramMedia ? -1 : 1;
          if (Boolean(a.featured) !== Boolean(b.featured)) return a.featured ? -1 : 1;
          const aMulti = (a.cheapestSourceCount || 1) > 1;
          const bMulti = (b.cheapestSourceCount || 1) > 1;
          if (aMulti !== bMulti) return aMulti ? -1 : 1;
          const aDisc = Boolean(a.oldPrice && a.oldPrice > a.price);
          const bDisc = Boolean(b.oldPrice && b.oldPrice > b.price);
          if (aDisc !== bDisc) return aDisc ? -1 : 1;
          const aHasPrice = a.price > 0;
          const bHasPrice = b.price > 0;
          if (aHasPrice !== bHasPrice) return aHasPrice ? -1 : 1;
        }
        return a._idx - b._idx;
      });
    } else if (sortMode === 'name_asc') {
      matched.sort((a, b) => stockRank(a, b) || a.name.localeCompare(b.name, 'ar'));
    } else if (sortMode === 'price_asc') {
      matched.sort((a, b) => {
        const stockDiff = stockRank(a, b);
        if (stockDiff !== 0) return stockDiff;
        const ap = a.price > 0 ? a.price : Number.MAX_SAFE_INTEGER;
        const bp = b.price > 0 ? b.price : Number.MAX_SAFE_INTEGER;
        return ap - bp || a._idx - b._idx;
      });
    } else if (sortMode === 'price_desc') {
      matched.sort((a, b) => stockRank(a, b) || b.price - a.price || a._idx - b._idx);
    }
  }

  const totalMatched = matched.length;
  const totalPages = Math.max(1, Math.ceil(totalMatched / pageSize));
  const page = Math.min(totalPages, Math.max(1, Number(params.page) || 1));
  const start = (page - 1) * pageSize;

  const items: WebsiteProduct[] = matched.slice(start, start + pageSize).map((it) => it._public);

  return {
    items,
    totalMatched,
    totalCatalog: activeIndex.allItems.length,
    page,
    pageSize,
    totalPages,
    categoryCounts: activeIndex.categoryCounts,
    brandCounts,
    hasPricedProducts,
    hasDiscountedProducts: activeIndex.hasDiscountedProducts,
    priceBounds: activeIndex.priceBounds,
    meta: state.meta,
  };
}

export async function getStoreCatalogShowcase(
  limit = 28,
  cmsProducts?: WebsiteProduct[]
): Promise<{ items: WebsiteProduct[]; smartItems: WebsiteProduct[]; totalCatalog: number }> {
  const safeLimit = Math.min(60, Math.max(12, limit));
  const state = await loadCatalogState(false);
  const activeIndex = resolveEffectiveCatalogIndex(state, cmsProducts);
  const sorted = activeIndex.featuredSorted;

  const items = sorted.slice(0, safeLimit).map((it) => it._public);
  const smartHome: WebsiteProduct[] = [];
  const lowCurrent: WebsiteProduct[] = [];
  const safetySensors: WebsiteProduct[] = [];

  for (const item of sorted) {
    if (item.category === 'smart_home' && smartHome.length < 6) {
      smartHome.push(item._public);
    } else if (item.category === 'low_current' && lowCurrent.length < 4) {
      lowCurrent.push(item._public);
    } else if (item.category === 'safety_sensors' && safetySensors.length < 4) {
      safetySensors.push(item._public);
    }
    if (smartHome.length === 6 && lowCurrent.length === 4 && safetySensors.length === 4) {
      break;
    }
  }

  const seenSmart = new Set<string>();
  const smartItems: WebsiteProduct[] = [];
  for (const group of [smartHome, lowCurrent, safetySensors]) {
    for (const item of group) {
      if (seenSmart.has(item.id)) continue;
      seenSmart.add(item.id);
      smartItems.push(item);
      if (smartItems.length >= 12) break;
    }
    if (smartItems.length >= 12) break;
  }

  return {
    items,
    smartItems,
    totalCatalog: activeIndex.allItems.length,
  };
}

export async function registerStoreMediaEntry(
  entry: StoreMediaEntry
): Promise<{ ok: boolean; error?: string }> {
  const sbUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || '').trim();
  const serviceKey =
    (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || '').trim() || undefined;

  if (!sbUrl || !serviceKey) {
    return { ok: false, error: 'missing_service_key' };
  }

  const base = sbUrl.replace(/\/+$/, '');
  const currentMap =
    (await downloadJsonObject<Record<string, StoreMediaEntry>>(sbUrl, serviceKey, 'catalog/media-map.json')) || {};

  // Strip sensitive Telegram routing metadata before writing to public bucket
  const sanitizedMap: Record<string, StoreMediaEntry> = {};
  for (const [k, v] of Object.entries(currentMap)) {
    if (!v || !v.telegramFileId) continue;
    sanitizedMap[k] = {
      id: v.id || k,
      productId: v.productId,
      fileName: v.fileName,
      mimeType: v.mimeType,
      fileSize: v.fileSize,
      sha256: v.sha256,
      kind: v.kind,
      telegramFileId: v.telegramFileId,
    };
  }

  const sanitizedEntry: StoreMediaEntry = {
    id: entry.id,
    productId: entry.productId,
    fileName: entry.fileName,
    mimeType: entry.mimeType,
    fileSize: entry.fileSize,
    sha256: entry.sha256,
    kind: entry.kind || 'image',
    telegramFileId: entry.telegramFileId,
  };
  sanitizedMap[entry.id] = sanitizedEntry;

  const uploadRes = await fetch(`${base}/storage/v1/object/${BUCKET_NAME}/catalog/media-map.json`, {
    method: 'POST',
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      'Content-Type': 'application/json',
      'x-upsert': 'true',
    },
    body: JSON.stringify(sanitizedMap),
  });

  if (!uploadRes.ok) {
    return { ok: false, error: `storage_${uploadRes.status}` };
  }

  if (g.__phiStoreCatalogCache) {
    g.__phiStoreCatalogCache.mediaMap[entry.id] = sanitizedEntry;
    if (g.__phiStoreCatalogCache.products.length > 0) {
      g.__phiStoreCatalogCache.index = buildCatalogIndex(
        g.__phiStoreCatalogCache.products,
        g.__phiStoreCatalogCache.mediaMap
      );
    }
    g.__phiStoreCatalogCache.loadedAt = Date.now();
  }
  return { ok: true };
}
