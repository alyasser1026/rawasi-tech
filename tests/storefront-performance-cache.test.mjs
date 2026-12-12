import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

function loadTsModule(relativePath, imports = {}, env = {}, extraGlobals = {}) {
  const source = readFileSync(new URL(relativePath, import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  });
  const exports = {};
  const sandbox = {
    console,
    process: { env },
    setTimeout,
    clearTimeout,
    URL,
    AbortSignal,
    performance,
    ...extraGlobals,
  };
  const fn = vm.runInNewContext(`(function(exports, require) { ${outputText}\n })`, sandbox);
  fn(exports, (specifier) => {
    assert(Object.hasOwn(imports, specifier), `Unmocked dependency: ${specifier}`);
    return imports[specifier];
  });
  return { exports, sandbox };
}

const catalogStub = {
  DEFAULT_MAINTENANCE_SERVICES: [],
  PRODUCT_CATEGORIES: [
    { id: 'electrical', title: 'الكهرباء والإنارة', shortTitle: 'الكهرباء' },
    { id: 'smart_home', title: 'السمارت هوم', shortTitle: 'سمارت' },
    { id: 'low_current', title: 'التيار الخفيف', shortTitle: 'تيار خفيف' },
    { id: 'safety_sensors', title: 'أجهزة الأمان', shortTitle: 'الأمان' },
    { id: 'building_materials', title: 'مواد البناء', shortTitle: 'مواد بناء' },
  ],
  SMART_BUNDLES: [],
  LEGACY_DUMMY_PRODUCT_IDS: new Set(),
  getProductImageUrl: (p) => `/products/${p?.category || 'default'}.png`,
};

function buildMockProducts(count = 11500) {
  const categories = ['electrical', 'smart_home', 'low_current', 'safety_sensors', 'building_materials'];
  const brands = ['PhiTech', 'Schneider', 'Bticino', 'Philips', 'Jotun'];
  const items = new Array(count);
  for (let i = 0; i < count; i += 1) {
    const category = categories[i % categories.length];
    const brand = brands[i % brands.length];
    const inStock = i % 5 !== 0; // 20% out of stock
    const isFeatured = i % 37 === 0;
    const isDiscounted = i % 19 === 0;
    const price = i === 12 ? 950 : ((i % 200) + 1) * 15;
    items[i] = {
      id: `prod-${i}`,
      code: `PHI-${String(i).padStart(5, '0')}`,
      name:
        i === 12
          ? 'قفل ذكي أبواب بالبصمة سمارت موديل خاص'
          : i === 25
            ? 'كالون سمارت نافد المخزون'
            : `منتج هندسي ${category} رقم ${i} ${brand}`,
      category,
      subCategory: category === 'smart_home' ? 'أقفال ذكية' : 'تأسيس',
      brand,
      unit: 'قطعة',
      price,
      oldPrice: isDiscounted ? price + 200 : undefined,
      currency: 'ج.م',
      description: `وصف فني للمنتج رقم ${i}`,
      specs: ['ضمان 5 سنوات'],
      inStock: i === 25 ? false : inStock,
      featured: i === 12 || isFeatured,
      cheapestSourceCount: i % 11 === 0 ? 3 : 1,
    };
  }
  return items;
}

test('pre-indexed catalog handles 11,500 products with < 10ms avg query latency and preserves ranking/overrides', async () => {
  const mockProducts = buildMockProducts(11500);
  let indexFetchCount = 0;
  let dbOverlayFetchCount = 0;

  const mockFetch = async (url) => {
    const str = String(url);
    if (str.includes('catalog/meta.json')) {
      return {
        ok: true,
        json: async () => ({ generatedAt: 'v1', totalProducts: mockProducts.length }),
      };
    }
    if (str.includes('catalog/media-map.json')) {
      return { ok: true, json: async () => ({}) };
    }
    if (str.includes('store_search_synonyms')) {
      return { ok: true, json: async () => [] };
    }
    if (str.includes('catalog/index.json')) {
      indexFetchCount += 1;
      return { ok: true, json: async () => mockProducts };
    }
    if (str.includes('store_catalog_products')) {
      dbOverlayFetchCount += 1;
      return { ok: false, status: 404, json: async () => [] };
    }
    return { ok: false, status: 404, json: async () => ({}) };
  };

  const { exports: catalogServer, sandbox } = loadTsModule(
    '../lib/store-catalog-server.ts',
    { '@/app/site/store-catalog': catalogStub },
    { NEXT_PUBLIC_SUPABASE_URL: 'https://example.supabase.co', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon' },
    { fetch: mockFetch }
  );

  // Cold load builds the precomputed index once
  const initialShowcase = await catalogServer.getStoreCatalogShowcase(36);
  assert.equal(initialShowcase.totalCatalog, 11500);
  assert.equal(initialShowcase.items.length, 36);
  assert.equal(initialShowcase.smartItems.length, 12);
  assert.equal(indexFetchCount, 1);
  assert.ok(dbOverlayFetchCount >= 1);

  // Verify in-stock-first + synonym search accuracy
  const searchRes = await catalogServer.queryStoreCatalog({ q: 'قفل ذكي', sort: 'featured', pageSize: 24 });
  assert.ok(searchRes.totalMatched >= 2);
  assert.equal(searchRes.items[0].id, 'prod-12');
  const firstOutOfStockIdx = searchRes.items.findIndex((p) => p.inStock === false);
  if (firstOutOfStockIdx !== -1) {
    assert.ok(
      searchRes.items.slice(firstOutOfStockIdx).every((p) => p.inStock === false),
      'Out-of-stock products must stay after all in-stock products'
    );
  }

  // Verify CMS custom product override merges cleanly on top of pre-indexed catalog and updates search/price
  const overrideRes = await catalogServer.queryStoreCatalog(
    { q: 'محدث من لوحة التحكم', page: 1, pageSize: 24, sort: 'featured' },
    [
      {
        id: 'prod-12',
        code: 'PHI-00012',
        name: 'قفل ذكي محدث من لوحة التحكم',
        category: 'smart_home',
        brand: 'PhiTech',
        unit: 'قطعة',
        price: 1299,
        currency: 'ج.م',
        description: 'نسخة محدثة',
        specs: ['واي فاي'],
        inStock: true,
        featured: true,
      },
    ]
  );
  const overridden = overrideRes.items.find((p) => p.id === 'prod-12');
  assert.ok(overridden);
  assert.equal(overridden.price, 1299);
  assert.equal(overridden.name, 'قفل ذكي محدث من لوحة التحكم');
  assert.equal(overrideRes.totalCatalog, 11500);

  // Warm micro-benchmark: 20 catalog queries + 10 showcase calls over 11,500 items
  const t0 = performance.now();
  for (let i = 0; i < 20; i += 1) {
    await catalogServer.queryStoreCatalog({
      category: i % 2 === 0 ? 'all' : 'smart_home',
      q: i % 4 === 0 ? 'قفل ذكي' : '',
      sort: i % 3 === 0 ? 'price_asc' : 'featured',
      page: 1,
      pageSize: 24,
    });
  }
  for (let i = 0; i < 10; i += 1) {
    await catalogServer.getStoreCatalogShowcase(36);
  }
  const elapsedMs = performance.now() - t0;
  assert.ok(
    elapsedMs < 250,
    `Expected 20 queries + 10 showcases over 11,500 items in < 250ms, got ${elapsedMs.toFixed(1)}ms`
  );

  // Natural TTL expiry serves warm cache immediately without blocking (background refresh triggers async)
  sandbox.__phiStoreCatalogCache.loadedAt = Date.now() - 120_000;
  const fetchesBeforeTtl = indexFetchCount;
  const ttlWarmRes = await catalogServer.queryStoreCatalog({ page: 1, pageSize: 12 });
  assert.equal(ttlWarmRes.totalCatalog, 11500);
  // Let background refresh settle before testing explicit invalidation
  await new Promise((r) => setTimeout(r, 25));

  // Explicit admin invalidation forces synchronous reload on next query
  catalogServer.invalidateStoreCatalogCache();
  await catalogServer.queryStoreCatalog({ page: 1, pageSize: 12 });
  assert.ok(indexFetchCount > fetchesBeforeTtl, 'Explicit cache invalidation must trigger a fresh index reload');
});

test('getPublishedSiteContent deduplicates concurrent RPC fetches and invalidates cleanly', async () => {
  let rpcCalls = 0;
  let version = 1;
  const { exports: siteContentServer } = loadTsModule(
    '../lib/public-site-content.ts',
    {
      '@/app/site/site-content': {
        sanitizeContent: (raw) => ({ seo: raw?.seo || {} }),
      },
    },
    { NEXT_PUBLIC_SUPABASE_URL: 'https://example.supabase.co', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon' },
    {
      fetch: async () => {
        rpcCalls += 1;
        await new Promise((r) => setTimeout(r, 15));
        return {
          ok: true,
          json: async () => ({ seo: { title: `PhiTech v${version}` } }),
        };
      },
    }
  );

  const concurrent = await Promise.all(
    Array.from({ length: 10 }, () => siteContentServer.getPublishedSiteContent())
  );
  assert.equal(rpcCalls, 1, '10 concurrent calls must share 1 in-flight RPC request');
  assert.ok(concurrent.every((c) => c.seo?.title === 'PhiTech v1'));

  // Immediate hit uses memory cache
  await siteContentServer.getPublishedSiteContent();
  assert.equal(rpcCalls, 1);

  // Admin invalidation clears cache immediately
  version = 2;
  siteContentServer.invalidatePublishedSiteContentCache();
  const updated = await siteContentServer.getPublishedSiteContent();
  assert.equal(rpcCalls, 2);
  assert.equal(updated.seo?.title, 'PhiTech v2');
});

test('public storefront pages use ISR revalidate = 60 and news-feed uses cached stale-while-revalidate', () => {
  const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');

  for (const rel of [
    'app/page.tsx',
    'app/store/page.tsx',
    'app/sections/[slug]/page.tsx',
    'app/real-estate/page.tsx',
  ]) {
    const src = read(rel);
    assert.match(src, /export const revalidate = 60;/, `${rel} should enable 60s ISR`);
    assert.doesNotMatch(src, /force-dynamic/, `${rel} must not opt out of ISR via force-dynamic`);
    assert.match(src, /getPublishedSiteContent/, `${rel} must use shared getPublishedSiteContent`);
  }

  const newsRoute = read('app/api/news-feed/route.ts');
  assert.match(newsRoute, /__phiNewsFeedCache/);
  assert.match(newsRoute, /__phiNewsFeedInFlight/);
  assert.match(newsRoute, /stale-while-revalidate=/);
  assert.match(newsRoute, /snabusiness\.com\/rss\/iqtisad\/rss\.xml/);
  assert.match(newsRoute, /cnnbusinessarabic\.com\/rssFeed\/0/);
  assert.match(newsRoute, /news\.google\.com\/rss\/search/);

  const newsTicker = read('app/site/NewsTicker.tsx');
  assert.doesNotMatch(newsTicker, /fetch\(['"]\/api\/news-feed[^'"]*['"],\s*\{[^}]*no-store/);

  const catalogRoute = read('app/api/store-catalog/route.ts');
  assert.match(catalogRoute, /getPublishedSiteContent/);
  assert.match(catalogRoute, /s-maxage=20,\s*stale-while-revalidate=60/);

  const revalidateRoute = read('app/api/website-revalidate/route.ts');
  assert.match(revalidateRoute, /invalidatePublishedSiteContentCache/);
  assert.match(revalidateRoute, /invalidateStoreCatalogCache/);

  const adminCatalogRoute = read('app/api/store-catalog/admin/route.ts');
  assert.match(adminCatalogRoute, /invalidatePublishedSiteContentCache/);
  assert.match(adminCatalogRoute, /invalidateStoreCatalogCache/);

  const nextConfig = read('next.config.ts');
  assert.doesNotMatch(nextConfig, /source:\s*['"]\/store['"]/);
});
