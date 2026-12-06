import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import ts from 'typescript';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import * as jsxRuntime from 'react/jsx-runtime';
import { decodeHtmlEntities, inferNewsTopicAndHref, parseRssXml } from '../lib/rssNewsParser.ts';

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

function loadTs(rel, imports = {}, globals = {}) {
  imports = { '@/lib/CompanyContext': {useOptionalCompany:()=>null}, '@/lib/api-rate-limit': { checkIpRateLimit: async () => ({ allowed: true, remaining: 20 }) }, '@/lib/company-permission-client': { companyScopedProfile: async profile => profile, companyProfileCacheKey: id => 'test-profile-'+id }, ...imports };
  const code = ts.transpileModule(read(rel), { compilerOptions: {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true,
  } }).outputText;
  const exports = {};
  vm.runInNewContext(`(function(exports,require){${code}\n})`, {
    console, process: { env: {} }, Request, Response, URL, URLSearchParams, ...globals,
  })(exports, name => { assert(Object.hasOwn(imports, name), `Unmocked import ${name}`); return imports[name]; });
  return exports;
}
const catalogData = loadTs('app/site/store-catalog.ts');
const chatConfig = loadTs('app/site/chat-bot-config.ts');
const siteData = loadTs('app/site/site-content.ts', { './store-catalog': catalogData, './chat-bot-config': chatConfig });
const sectionData = loadTs('app/site/section-defs.ts');
const publicRoutes = loadTs('lib/public-routes.ts');
function elements(node, matches) {
  if (Array.isArray(node)) return node.flatMap(child => elements(child, matches));
  if (!node || typeof node !== 'object') return [];
  return [...(matches(node) ? [node] : []), ...elements(node.props?.children, matches)];
}
function component(rel, imports = {}, globals = {}, collectEffects = false) {
  const state = [];
  const effects = [];
  let cursor = 0;
  const hooks = { ...React, useEffect(fn) { if (collectEffects) effects.push(fn); }, useRef: initial => ({ current: initial }), useMemo: fn => fn(), useCallback: fn => fn,
    useState(initial) { const index = cursor++; if (!(index in state)) state[index] = typeof initial === 'function' ? initial() : initial;
      return [state[index], next => { state[index] = typeof next === 'function' ? next(state[index]) : next; }]; } };
  const module = loadTs(rel, { react: hooks, 'react/jsx-runtime': jsxRuntime, ...imports }, globals);
  return { module, effects, render(props) { cursor = 0; effects.length = 0; return module.default(props); } };
}
function homeComponent(Ticker = () => null) {
  return component('app/site/HomePortalSections.tsx', {
    'next/link': { __esModule: true, default: () => null }, './store-catalog': catalogData, './section-defs': sectionData,
    './OrderJourneyShowcase': { __esModule: true, default: () => null },
    './ProductDetailModal': { __esModule: true, default: () => null }, './NewsTicker': { __esModule: true, default: Ticker },
  });
}

test('sold-out products keep their details but hide all numeric prices in both product dialogs', () => {
  const imports = {
    'next/link': { __esModule: true, default: () => null }, './store-catalog': catalogData,
    './Product4DSpinViewer': { __esModule: true, default: () => null },
    './copilot-events': { dispatchOpenCopilotEvent() {} },
    './StoreIcons': { CheckIcon: () => null, CloseIcon: () => null },
  };
  const fixture = { id: 'price-fixture', code: 'TEST-STOCK', name: 'TEST stock visibility', category: 'electrical', brand: 'TEST', unit: 'قطعة', price: 8765.43, oldPrice: 9987.12, installPrice: 123.45, currency: 'ج.م', description: 'TEST description', specs: [], variants: [{ name: 'TEST variant', price: 654.32 }] };
  for (const inStock of [false, true]) {
    const product = { ...fixture, inStock };
    const generic = component('app/site/ProductDetailModal.tsx', imports).render({ product, withInstall: true, onToggleInstall() {}, onClose() {} });
    const store = component('app/site/StoreProductDetailModal.tsx', imports).render({ detailProduct: product, categoryMap: {}, installSelections: {}, globalInstallMode: true, detailQty: 2, setDetailQty() {}, addedId: null, onClose() {}, onToggleInstall() {}, onAddProduct() {} });
    for (const view of [generic, store]) {
      const html = renderToStaticMarkup(view);
      assert.match(html, /TEST stock visibility/);
      assert.match(html, /TEST variant/);
      if (!inStock) {
        assert.match(html, /نفد حاليًا/);
        assert.doesNotMatch(html, /8,765\.43|9,987\.12|123\.45|654\.32|ج\.م|تسعير فوري/);
      } else {
        assert.match(html, /123\.45/);
        assert.match(html, /654\.32/);
        assert.match(html, /8,888\.88|17,777\.76/);
      }
    }
    assert.equal(product.price, fixture.price, 'hiding a price must not erase the stored product price');
  }
});

test('homepage and its search results hide sold-out prices while available prices remain visible', () => {
  for (const inStock of [false, true]) {
    const product = { id: 'home-stock', code: 'TEST-STOCK', name: 'TEST stock visibility', category: 'electrical', brand: 'TEST', unit: 'قطعة', price: 8765.43, oldPrice: 9987.12, currency: 'ج.م', description: 'TEST', specs: [], inStock };
    const home = homeComponent();
    let view = home.render({ products: [product], maintenanceServices: [] });
    elements(view, n => n.type === 'input' && n.props.type === 'search')[0].props.onChange({ target: { value: 'TEST-STOCK' } });
    view = home.render({ products: [product], maintenanceServices: [] });
    const html = renderToStaticMarkup(view);
    if (inStock) assert.match(html, /8,765\.43/);
    else {
      assert.match(html, /نفد حاليًا/);
      assert.doesNotMatch(html, /8,765\.43|9,987\.12/);
    }
  }
});

test('store-catalog defines all 9 engineering/finishing categories, default products, bundles, and properties', () => {
  const catalog = read('app/site/store-catalog.ts');

  const requiredCategories = [
    'electrical',
    'plumbing',
    'paint',
    'ceramics',
    'marble',
    'decor',
    'smart_home',
    'low_current',
    'safety_sensors',
  ];

  for (const catId of requiredCategories) {
    assert.match(catalog, new RegExp(`id:\\s*'${catId}'`), `Missing category ${catId}`);
  }

  assert.match(catalog, /export const DEFAULT_PRODUCTS/);
  assert.match(catalog, /export const SMART_BUNDLES/);
  assert.match(catalog, /export const DEFAULT_PROPERTIES/);
  assert.match(catalog, /حساس/);
});

test('site-content merges and sanitizes products, properties, and promoBanner', () => {
  const legacyId = [...catalogData.LEGACY_DUMMY_PRODUCT_IDS][0];
  const clean = siteData.sanitizeContent({ products: [{ id: 'TEST-PRODUCT', name: 'صنف اختبار', price: -5, category: 'invalid' },
    { id: legacyId, name: 'Legacy demo' }, { name: '' }], properties: [], promoBanner: { enabled: false, text: ' عرض اختبار ' } });
  const merged = siteData.mergeContent(clean);
  assert.equal(merged.PRODUCTS.length, 1);
  assert.equal(merged.PRODUCTS[0].id, 'TEST-PRODUCT');
  assert.equal(merged.PRODUCTS[0].price, 0);
  assert.equal(merged.PRODUCTS[0].category, 'electrical');
  assert(merged.PRODUCTS[0].imageUrl);
  assert.equal(merged.PROPERTIES.length, 0);
  assert.equal(merged.PROMO_BANNER.enabled, false);
  assert.equal(merged.PROMO_BANNER.text, 'عرض اختبار');
  assert.equal(siteData.mergeContent().PROPERTIES.length, catalogData.DEFAULT_PROPERTIES.length);
});

test('authenticated customer shopping cart and live chat components exist with required features', () => {
  const cartDrawer = read('app/site/CartDrawer.tsx');
  assert.match(cartDrawer, /export function useCustomerCart/);
  assert.match(cartDrawer, /export function CartDrawer/);
  assert.match(cartDrawer, /withInstall/);
  assert.match(cartDrawer, /\/api\/website-store/);
  assert.match(cartDrawer, /phi_pending_cart_add_v1/);

  const floatingChat = read('app/site/FloatingContactChat.tsx');
  assert.doesNotMatch(floatingChat, /wa\.me/);
  assert.match(floatingChat, /StoreCopilotPanel/);
  assert.match(floatingChat, /مساعد المتجر الذكي/);
  const panel = read('app/site/StoreCopilotPanel.tsx');
  assert.match(panel, /fetch\('\/api\/store-copilot'/);
  const dynamicLoads = [];
  const LazyPanel = () => null;
  const widget = component('app/site/FloatingContactChat.tsx', {
    'next/dynamic': { __esModule: true, default: (loader, options) => { dynamicLoads.push(options); return LazyPanel; } },
    './copilot-events': {}, './SessionPrivacyBanner': { __esModule: true, default: () => null },
  });
  assert.equal(elements(widget.render({}), node => node.type === LazyPanel).length, 0);
  const openButton = elements(widget.render({}), node => node.type === 'button')[0];
  openButton.props.onClick();
  assert.equal(elements(widget.render({}), node => node.type === LazyPanel).length, 1);
  assert.equal(dynamicLoads[0].ssr, false);

  const phiSite = read('app/site/PhiSite.tsx');
  assert.match(phiSite, /<ContactModal/);
  assert.match(read('app/site/ContactModal.tsx'), /wa\.me/);
  assert.match(phiSite, /PublicHeader/);

  const publicHeader = read('app/site/PublicHeader.tsx');
  assert.match(publicHeader, /pw-header-glass/);
  assert.match(publicHeader, /pw-mobile-dock/);
});

test('store and real-estate pages and clients are wired with cart, live chat, and login modal', () => {
  const storePage = read('app/store/page.tsx');
  assert.match(storePage, /StoreClient/);

  const storeClient = read('app/site/StoreClient.tsx');
  assert.match(storeClient, /PRODUCT_CATEGORIES/);
  assert.match(storeClient, /SMART_BUNDLES/);
  assert.match(storeClient, /CartDrawer/);
  assert.match(storeClient, /FloatingContactChat/);
  assert.match(storeClient, /LoginModal/);

  const realEstatePage = read('app/real-estate/page.tsx');
  assert.match(realEstatePage, /RealEstateClient/);

  const realEstateClient = read('app/site/RealEstateClient.tsx');
  assert.match(realEstateClient, /property_inquiry/);
  assert.match(realEstateClient, /CartDrawer/);
  assert.match(realEstateClient, /FloatingContactChat/);
});

test('website-admin includes full control over products, properties, orders, and livechat', () => {
  const adminPage = read('app/website-admin/page.tsx');
  assert.match(adminPage, /id:\s*'products',\s*label:\s*'📦 المنتجات والعروض'/);
  assert.match(adminPage, /id:\s*'properties',\s*label:\s*'🏢 عروض العقارات'/);
  assert.match(adminPage, /id:\s*'orders',\s*label:\s*'🛍️ طلبات السلة والعقارات'/);
  assert.match(adminPage, /id:\s*'livechat',\s*label:\s*'💬 الشات الحي مع الزوار'/);
  assert.match(adminPage, /compressImageToDataUrl/);
  assert.match(adminPage, /\/api\/website-store/);
  assert.match(adminPage, /\/api\/website-chat/);
});

test('store API saves all request kinds before Telegram and refuses confirmation on failed persistence', async () => {
  const storeApi = read('app/api/website-store/route.ts');
  assert.match(storeApi, /sendStoreTelegramNotification/);
  assert.match(storeApi, /store_order/);
  assert.match(storeApi, /property_inquiry/);

  const chatApi = read('app/api/website-chat/route.ts');
  assert.match(chatApi, /api\.telegram\.org/);
  assert.match(chatApi, /live_chat/);
  for (const orderType of ['store_order', 'property_inquiry', 'maintenance_request']) {
    for (const saved of [true, false]) {
      const calls = [];
      const sb = { from: table => ({ insert(row) { calls.push(['save', table, row]); return {
        select: () => ({ maybeSingle: async () => ({ data: saved ? { id: 'saved-test' } : null, error: null }) }),
      }; } }) };
      const route = loadTs('app/api/website-store/route.ts', {
        'next/server': { NextResponse: { json: Response.json } }, '@supabase/supabase-js': { createClient: () => sb },
        '@/lib/api-rate-limit': { checkIpRateLimit: () => ({ allowed: true }) },
        '@/lib/admin-authorization': { resolveOptionalRequestUserId: async () => null },
        '@/app/site/delivery-location': { sanitizeDeliveryLocation: () => null },
        '@/lib/store-order-telegram': { sendStoreTelegramNotification: async payload => calls.push(['notify', payload]) },
      }, { process: { env: { NEXT_PUBLIC_SUPABASE_URL: 'https://test.invalid', SUPABASE_SERVICE_ROLE_KEY: 'synthetic-test-key' } } });
      const result = await route.POST(new Request('https://test.invalid/api/website-store', { method: 'POST',
        body: JSON.stringify({ orderType, customerName: 'اسم اختبار', customerPhone: '01000000000' }) }));
      assert.equal(result.status, saved ? 200 : 503);
      assert.equal(calls[0][2].type, orderType);
      assert.equal(calls.filter(call => call[0] === 'notify').length, saved ? 1 : 0);
      if (saved) { const response = await result.json(); assert.equal(response.id, 'saved-test'); assert(response.refCode); }
    }
  }
});

test('execution & maintenance services tab covers all trades with recommendations and CMS/API support', () => {
  const catalog = read('app/site/store-catalog.ts');
  assert.match(catalog, /export const DEFAULT_MAINTENANCE_SERVICES/);
  assert.match(catalog, /category:\s*'hvac'/);
  assert.match(catalog, /executionScope:/);
  assert.match(catalog, /maintenanceScope:/);
  assert.match(catalog, /recommendation:/);
  assert.match(catalog, /visitFee:\s*0/);

  const siteContent = read('app/site/site-content.ts');
  assert.match(siteContent, /maintenanceServices\?:\s*WebsiteMaintenanceService\[\]/);
  assert.match(siteContent, /MAINTENANCE_SERVICES:\s*o\.maintenanceServices\s*\?\?\s*DEFAULT_MAINTENANCE_SERVICES/);

  const storeClient = read('app/site/StoreClient.tsx');
  assert.match(storeClient, /handleOpenMaintenanceModal/);
  assert.match(storeClient, /handleAddMaintenanceToCart/);
  assert.match(storeClient, /handleSubmitMaintenanceRequest/);
  assert.match(storeClient, /<StoreMaintenanceModal/);
  assert.match(read('app/site/StoreMaintenanceModal.tsx'), /حجز خدمة تنفيذ أو صيانة هندسية/);

  const publicHeader = read('app/site/PublicHeader.tsx');
  assert.match(publicHeader, /\/sections\/contracting/);
  const phiSite = read('app/site/PhiSite.tsx');
  assert.match(phiSite, /PUBLIC_NAV_ITEMS/);

  const sectionClient = read('app/site/SectionDetailClient.tsx');
  assert.match(sectionClient, /\/store\?tab=maintenance/);

  const adminPage = read('app/website-admin/page.tsx');
  assert.match(adminPage, /id:\s*'maintenance',\s*label:\s*'🛠️ التنفيذ والصيانة'/);
  assert.match(adminPage, /maintenance_request/);

  const storeApi = read('app/api/website-store/route.ts');
  assert.match(storeApi, /maintenance_request/);
});

test('interactive live-chat auto-responder covers expected scenarios, human escalation, and CMS controls', () => {
  const responder = read('lib/copilot/chat-auto-responder.ts');
  const botConfig = read('app/site/chat-bot-config.ts');
  assert.match(responder, /export function generateSmartAutoReply/);
  assert.match(botConfig, /export const DEFAULT_CHAT_BOT_CONFIG/);
  for (const intentName of [
    'human_handoff',
    'lead_qualified',
    'finishing_quote',
    'safety_sensors',
    'smart_home_low_current',
    'maintenance_execution',
    'real_estate',
    'fallback_escalate',
  ]) {
    assert.match(responder, new RegExp(`intent:\\s*'${intentName}'`), `Missing intent ${intentName}`);
  }
  assert.match(responder, /needsHuman:\s*true/);

  const siteContent = read('app/site/site-content.ts');
  assert.match(siteContent, /chatBotConfig\?:\s*Partial<ChatBotConfig>/);
  assert.match(siteContent, /CHAT_BOT:/);

  const chatApi = read('app/api/website-chat/route.ts');
  assert.match(chatApi, /generateEgyptianColloquialAiReply/);
  assert.match(chatApi, /escalatedToHuman/);
  assert.match(chatApi, /botPaused/);
  assert.match(chatApi, /تحويل عاجل من الرد الآلي/);

  assert.match(responder, /export async function generateEgyptianColloquialAiReply/);
  assert.match(responder, /تشرفنا يا أستاذ/);
  assert.match(responder, /skipGreeting:\s*true/);
  assert.match(responder, /ع الطوب/);
  assert.match(responder, /من غير تكسير/);

  const floatingChat = read('app/site/FloatingContactChat.tsx');
  assert.match(floatingChat, /StoreCopilotPanel/);
  const panel = read('app/site/StoreCopilotPanel.tsx');
  assert.match(panel, /quickReplies/);
  assert.match(panel, /actions/);
  assert.match(panel, /تحويل لمهندس/);
  assert.match(floatingChat, /phi-chat-input/);
  assert.match(floatingChat, /-webkit-text-fill-color:\s*#0f172a/);

  assert.match(responder, /export function extractNameFromMessage/);
  assert.match(responder, /export function extractPhoneFromMessage/);
  const policy = loadTs('lib/copilot/response-policy.ts');
  const responderModule = loadTs('lib/copilot/chat-auto-responder.ts', {
    '@/app/site/store-catalog': catalogData, '@/app/site/chat-bot-config': chatConfig, './response-policy': policy,
  });
  const disabled = responderModule.generateSmartAutoReply({ messageText: 'عايز مساعدة', siteContent: { CHAT_BOT: { enabled: false } } });
  assert.equal(disabled.shouldReply, false);
  const requestHuman = responderModule.generateSmartAutoReply({ messageText: 'حولني لمهندس', requestHuman: true });
  assert.equal(requestHuman.shouldReply, true);
  assert.equal(requestHuman.needsHuman, true);
  assert.doesNotMatch(requestHuman.replyText, /تم (?:التحويل|تسجيل الطلب)/);
  assert.match(responder, /nextStage:\s*'awaiting_name'/);
  assert.match(responder, /nextStage:\s*'awaiting_phone'/);

  const adminPage = read('app/website-admin/page.tsx');
  assert.match(adminPage, /chatBotConfig/);
  assert.match(adminPage, /escalatedToHuman/);
  assert.match(adminPage, /botPaused/);
});

test('all public website pages share unified Homepage standard header, hero band, and footer', () => {
  const publicHeader = read('app/site/PublicHeader.tsx');
  assert.match(publicHeader, /export const PUBLIC_NAV_ITEMS/);
  assert.match(publicHeader, /pw-header-glass/);
  assert.match(publicHeader, /pw-mobile-dock/);

  const siteStyles = read('app/site/site-styles.ts');
  assert.match(siteStyles, /\.pw-unified-hero\{/);
  assert.match(siteStyles, /\.pw-unified-crumb\{/);
  assert.match(siteStyles, /\.pw-header\.pw-header-glass \.pw-nav a\.is-nav-active/);

  for (const rel of [
    'app/site/PhiSite.tsx',
    'app/site/SectionDetailClient.tsx',
    'app/site/StoreClient.tsx',
    'app/site/RealEstateClient.tsx',
  ]) {
    const src = read(rel);
    assert.match(src, /<PublicHeader/, `${rel} must mount shared PublicHeader`);
    assert.match(src, /PUBLIC_NAV_ITEMS/, `${rel} footer must use PUBLIC_NAV_ITEMS`);
    assert.match(src, /className="pw-footer"/, `${rel} must use unified .pw-footer`);
    assert.doesNotMatch(src, /pw-header-solid/, `${rel} must not use legacy dark header`);
  }

  for (const rel of [
    'app/site/SectionDetailClient.tsx',
    'app/site/StoreClient.tsx',
    'app/site/RealEstateClient.tsx',
  ]) {
    const src = read(rel);
    assert.match(src, /pw-unified-hero/, `${rel} must use light unified hero`);
    assert.match(src, /pw-unified-crumb/, `${rel} must use clean unified breadcrumb`);
  }

  const realEstateClient = read('app/site/RealEstateClient.tsx');
  assert.doesNotMatch(realEstateClient, /\.re-hero/);
  assert.match(realEstateClient, /filteredProps\.length === 0/);

  const storeClient = read('app/site/StoreClient.tsx');
  assert.doesNotMatch(storeClient, /\.st-hero/);
});

test('home screen renders seamless infinite looping news ticker with CMS controls', () => {
  const tickerComp = read('app/site/NewsTicker.tsx');
  assert.match(tickerComp, /phi-ticker-bar/);
  assert.match(tickerComp, /phi-ticker-track/);
  assert.match(tickerComp, /requestAnimationFrame/);
  assert.match(tickerComp, /\/api\/news-feed/);
  assert.match(tickerComp, /renderGroup\('g1', false\)/);
  assert.match(tickerComp, /renderGroup\('g2', true\)/);

  const siteStyles = read('app/site/site-styles.ts');
  assert.match(siteStyles, /\.phi-ticker-viewport\{[^}]*direction:ltr/);
  assert.match(siteStyles, /\.phi-ticker-track\{display:flex;flex-direction:row/);
  assert.doesNotMatch(siteStyles, /\.phi-ticker-track\{animation:none\}/);

  const siteContent = read('app/site/site-content.ts');
  assert.match(siteContent, /export const DEFAULT_NEWS_TICKER/);
  assert.match(siteContent, /NEWS_TICKER:/);
  assert.match(siteContent, /if \(raw\.newsTicker/);

  const homePortal = read('app/site/HomePortalSections.tsx');
  assert.match(homePortal, /<NewsTicker/);
  const Ticker = () => null;
  const home = homeComponent(Ticker);
  for (const enabled of [true, false]) {
    const config = { enabled, autoFeedEnabled: false, label: 'اختبار الأخبار', speedSeconds: 38, items: [{ id: 'test-news', text: 'خبر اختبار', href: '/store' }] };
    const mounted = elements(home.render({ newsTicker: config }), node => node.type === Ticker);
    assert.equal(mounted.length, 1);
    assert.equal(mounted[0].props.config, config, 'Home must forward the actual CMS config unchanged');
    const ticker = component('app/site/NewsTicker.tsx', { 'next/link': { __esModule: true, default: () => null } });
    const rendered = ticker.render({ config: mounted[0].props.config });
    assert.equal(rendered === null, !enabled, 'CMS off must hide the ticker, not replace it with defaults');
    if (enabled) assert.equal(elements(rendered, node => node.props?.className === 'phi-ticker-text')[0].props.children, 'خبر اختبار');
  }

  const phiSite = read('app/site/PhiSite.tsx');
  assert.match(phiSite, /NEWS_TICKER/);
  assert.match(phiSite, /newsTicker=\{NEWS_TICKER\}/);

  const adminPage = read('app/website-admin/page.tsx');
  assert.match(adminPage, /newsTicker/);
  assert.match(adminPage, /شريط آخر الأخبار المتحرك/);
  assert.match(adminPage, /\/api\/news-feed/);
  assert.match(adminPage, /fetchDailyNews/);
});

test('news ticker renders one static linked group without RAF under reduced motion or low graphics', () => {
  for (const mode of ['normal', 'reduced', 'low-graphics']) {
    let rafCalls = 0;
    const query = { matches: mode === 'reduced', addEventListener() {}, removeEventListener() {} };
    const ticker = component('app/site/NewsTicker.tsx', { 'next/link': { __esModule: true, default: () => null } }, {
      window: { matchMedia: () => query, addEventListener() {}, removeEventListener() {}, requestAnimationFrame() { rafCalls++; return 1; }, cancelAnimationFrame() {} },
      document: { documentElement: { classList: { contains: name => name === 'low-graphics-mode' && mode === 'low-graphics' } } },
      performance: { now: () => 0 },
    }, true);
    const config = { enabled: true, autoFeedEnabled: false, speedSeconds: 38, items: [{ id: 'test-news', text: 'خبر اختبار', href: '/store' }] };
    const first = ticker.render({ config });
    for (const node of elements(first, node => node.props?.ref && typeof node.props.ref === 'object')) {
      node.props.ref.current = { getBoundingClientRect: () => ({ width: 300 }), style: {} };
    }
    for (const effect of [...ticker.effects]) effect();
    const rendered = ticker.render({ config });
    assert.equal(rafCalls > 0, mode === 'normal');
    assert.equal(elements(rendered, node => node.props?.className === 'phi-ticker-group').length, mode === 'normal' ? 2 : 1);
    assert.equal(elements(rendered, node => node.props?.href === '/store').length, mode === 'normal' ? 12 : 1);
    const control = elements(rendered, node => node.type === 'button')[0];
    assert.equal(control.props.disabled, mode !== 'normal');
  }
});

test('rssNewsParser parses Arabic RSS feeds cleanly and maps topics to PhiTech sections', () => {
  assert.equal(decodeHtmlEntities('<![CDATA[ارتفاع &quot;أسعار الأسمنت&quot; &amp; الحديد]]>'), 'ارتفاع "أسعار الأسمنت" & الحديد');
  assert.deepEqual(inferNewsTopicAndHref('استقرار أسعار الأسمنت والحديد اليوم'), {
    tag: 'مواد البناء',
    suggestedHref: '/sections/materials',
  });
  assert.deepEqual(inferNewsTopicAndHref('انتعاش السوق العقاري وبيع شقق جديدة'), {
    tag: 'عقارات',
    suggestedHref: '/sections/real-estate',
  });

  const sampleXml = `<rss><channel>
    <item>
      <title><![CDATA[ارتفاع الرقم القياسي لأسعار العقارات في السعودية بنسبة 1.2% - العربية]]></title>
      <link>https://example.com/news/1</link>
      <pubDate>Mon, 16 Nov 2026 07:00:00 GMT</pubDate>
    </item>
    <item>
      <title>تجاهل رابط غير آمن</title>
      <link>javascript:alert(1)</link>
    </item>
  </channel></rss>`;

  const parsed = parseRssXml(sampleXml, 'مصدر افتراضي', 'اقتصاد', 10);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].title, 'ارتفاع الرقم القياسي لأسعار العقارات في السعودية بنسبة 1.2%');
  assert.equal(parsed[0].source, 'العربية');
  assert.equal(parsed[0].tag, 'عقارات');
  assert.equal(parsed[0].suggestedHref, '/sections/real-estate');
  assert.equal(parsed[1].link, '');

  const apiRoute = read('app/api/news-feed/route.ts');
  assert.match(apiRoute, /snabusiness\.com\/rss\/iqtisad\/rss\.xml/);
  assert.match(apiRoute, /cnnbusinessarabic\.com\/rssFeed\/0/);
  assert.match(apiRoute, /news\.google\.com\/rss\/search/);
});

test('home exposes current sales and contracting portals while legacy section aliases resolve to canonical sections', () => {
  assert.deepEqual(Array.from(sectionData.PORTAL_SECTIONS, section => section.slug), ['contracting', 'materials', 'info']);
  for (const [alias, canonical] of Object.entries({ maintenance: 'contracting', contracting: 'contracting', 'real-estate': 'materials',
    materials: 'materials', 'smart-home': 'materials', info: 'info' })) {
    assert.equal(sectionData.resolveCanonicalSectionSlug(alias), canonical);
    const meta = sectionData.getPortalSectionMeta(alias);
    assert.equal(meta.slug, canonical);
    assert.equal(meta.href, `/sections/${canonical}`);
    const image = path.join(root, 'public', meta.image);
    assert(fs.existsSync(image));
    assert(fs.statSync(image).size > 20_000);
    assert(meta.imageAlt);
  }
  const rendered = homeComponent().render({});
  const portals = elements(rendered, node => node.props?.id?.startsWith('portal-station-'));
  assert.deepEqual(portals.map(node => node.props.href), ['/store', '/sections/contracting']);
  for (const portal of portals) {
    const image = elements(portal, node => node.type === 'img')[0];
    assert(image.props.alt);
    assert(fs.existsSync(path.join(root, 'public', image.props.src)));
  }

  const detailClient = read('app/site/SectionDetailClient.tsx');
  assert.match(detailClient, /pw-sec-hero-visual/);
  assert.match(detailClient, /src=\{sectionMeta\.image\}/);
  assert.match(detailClient, /alt=\{sectionMeta\.imageAlt\}/);

  assert(sectionData.PORTAL_SECTIONS.every(section => section.highlights.length === 3));
});

test('all public sections allow optional guest browsing while keeping employee portal button accessible after login', () => {
  const authGuard = read('components/authGuard.tsx');
  const guard = loadTs('components/authGuard.tsx', {
    react: React, 'react/jsx-runtime': jsxRuntime, 'next/navigation': {}, '@/components/LoadingScreen': {}, '@/lib/supabase': {},
    'lucide-react': {}, '@/lib/notify': {}, '@/components/QueryProvider': {}, '@/lib/profile-permissions': {},
  });
  for (const route of ['/sections', '/sections/contracting', '/sections/materials', '/store']) {
    assert.equal(guard.isPublicRoute(route), true);
    assert.equal(publicRoutes.isPublicRoute(route), true);
  }
  for (const route of ['/team', '/invoices', '/settings']) assert.equal(guard.isPublicRoute(route), false);

  const visitorTracker = read('components/VisitorTracker.tsx');
  assert.match(visitorTracker, /pathname\?\.startsWith\('\/sections\/'\)/);

  const loginLogic = read('app/login/login_logic.ts');
  assert.match(loginLogic, /stayOnPage = false/);
  assert.match(loginLogic, /shouldRedirectToPortal/);
  assert.match(loginLogic, /portalParam === 'employee'/);

  const loginModal = read('app/site/LoginModal.tsx');
  assert.match(loginModal, /stayOnPage:\s*true/);
  assert.match(loginModal, /اختياري/);

  const publicHeader = read('app/site/PublicHeader.tsx');
  assert.match(publicHeader, /بوابة الموظفين/);
  assert.match(publicHeader, /portalHref/);
  assert.match(publicHeader, /\/login\?portal=employee/);

  const cartDrawer = read('app/site/CartDrawer.tsx');
  assert.match(cartDrawer, /phi_guest_cart_v1/);
  assert.match(cartDrawer, /portalHref/);
  assert.match(cartDrawer, /signOut/);
  assert.match(cartDrawer, /بوابة الموظفين/);
  assert.doesNotMatch(cartDrawer, /select\([^)]*default_page/);
  assert.doesNotMatch(loginLogic, /select\([^)]*default_page/);

  assert.match(publicHeader, /pw-user-menu/);
  assert.match(publicHeader, /دخول بوابة الموظفين/);
  assert.match(publicHeader, /onSignOut/);

  for (const pageFile of [
    'app/site/PhiSite.tsx',
    'app/site/SectionDetailClient.tsx',
    'app/site/StoreClient.tsx',
    'app/site/RealEstateClient.tsx',
  ]) {
    const src = read(pageFile);
    assert.match(src, /portalHref=\{cart\.portalHref\}/, `${pageFile} missing portalHref`);
    assert.match(src, /onSignOut=\{cart\.signOut\}/, `${pageFile} missing onSignOut`);
  }
});

test('estimative calculator is removed from Homepage and housed inside Info & Tools', () => {
  const homePortal = read('app/site/HomePortalSections.tsx');
  assert.doesNotMatch(homePortal, /pw-quick-finder/);

  const engTools = read('app/site/EngTools.tsx');
  assert.match(engTools, /function QuickEstimator/);
  assert.match(engTools, /pw-quick-finder/);
  assert.match(engTools, /الحاسبة التقديرية السريعة/);

  const detailClient = read('app/site/SectionDetailClient.tsx');
  assert.match(detailClient, /<EngTools propertiesCount=\{PROPERTIES\.length\} \/>/);
});

test('pearl theme is preserved and lightweight vector split-converge LogoMotionIntro plays then docks into the navbar brand mark', () => {
  const legacyGif = path.join(root, 'public/brand/logo-intro.gif');
  const legacyPoster = path.join(root, 'public/brand/logo-intro-poster.webp');
  assert.equal(fs.existsSync(legacyGif), false, 'heavy legacy logo-intro.gif must be removed');
  assert.equal(fs.existsSync(legacyPoster), false, 'legacy logo-intro-poster.webp must be removed');

  const markSvg = path.join(root, 'public/brand/phitech-mark-color.svg');
  const lockupSvg = path.join(root, 'public/brand/phitech-lockup-color.svg');
  assert.equal(fs.existsSync(markSvg), true, 'public/brand/phitech-mark-color.svg must exist');
  assert.equal(fs.existsSync(lockupSvg), true, 'public/brand/phitech-lockup-color.svg must exist');
  assert.ok(fs.statSync(markSvg).size < 50_000, 'phitech-mark-color.svg must stay lightweight (< 50 KB)');
  assert.ok(fs.statSync(lockupSvg).size < 50_000, 'phitech-lockup-color.svg must stay lightweight (< 50 KB)');

  const introSrc = read('components/LogoMotionIntro.tsx');
  assert.match(introSrc, /\/brand\/phitech-mark-color\.svg/);
  assert.match(introSrc, /\/brand\/phitech-lockup-color\.svg/);
  assert.doesNotMatch(introSrc, /logo-intro\.gif/);
  assert.match(introSrc, /phi-lmi-half is-left/);
  assert.match(introSrc, /phi-lmi-half is-right/);
  assert.match(introSrc, /phi-lmi-seam/);
  assert.match(introSrc, /\.pw-header \.pw-brand-mark/);
  assert.match(introSrc, /phi-brand-landed/);
  assert.match(introSrc, /startDocking/);

  const phiSite = read('app/site/PhiSite.tsx');
  assert.match(phiSite, /LogoMotionIntro/);
  const portalsIdx = phiSite.indexOf('<HomePortalSections');
  const contactHeroIdx = phiSite.indexOf('id="contact"');
  assert.ok(portalsIdx > 0 && contactHeroIdx > portalsIdx, 'Pearl HomePortalSections renders first and Contact replaces philosophy section below');
  assert.doesNotMatch(phiSite, /فلسفة فاي تك الهندسية/);
  assert.doesNotMatch(phiSite, /دقّة <em>التخطيط<\/em>/);

  const siteStyles = read('app/site/site-styles.ts');
  assert.match(siteStyles, /--bg:#fbfaf7/);
  assert.match(siteStyles, /phi-brand-landed/);
  assert.match(introSrc, /introPlayedThisPageLoad/);
  assert.match(introSrc, /prefers-reduced-motion/);
  assert.match(siteStyles, /pw-hero-pearl/);
});

test('bandwidth quota-draining loops are disabled on public website routes', () => {
  const heroVideo = read('components/HeroVideoBackdrop.tsx');
  assert.match(heroVideo, /preload="none"/);
  assert.match(heroVideo, /shouldStreamVideo/);
  assert.match(heroVideo, /loop=\{false\}/);

  const floatingChat = read('app/site/FloatingContactChat.tsx');
  assert.doesNotMatch(floatingChat, /fetch\(/);
  assert.doesNotMatch(read('app/site/StoreCopilotPanel.tsx'), /setInterval\(/);
  const backdrop = component('components/HeroVideoBackdrop.tsx');
  const initial = backdrop.render({});
  const video = elements(initial, node => node.type === 'video')[0];
  assert.equal(video.props.preload, 'none');
  assert.equal(video.props.loop, false);
  assert.equal(video.props.src, undefined);
  assert.equal(video.props.autoPlay, false);
  const controls = elements(initial, node => node.type === backdrop.module.HeroVideoControls)[0];
  controls.props.controls.togglePlay();
  const requested = elements(backdrop.render({}), node => node.type === 'video')[0];
  assert.equal(requested.props.src, '/brand/hero-bg.mp4');
  assert.equal(requested.props.autoPlay, true);

  const realtimeSync = read('lib/useRealtimeSync.tsx');
  assert.match(realtimeSync, /isPublicRoute\(pathname\)/);
  assert.match(realtimeSync, /onPublicSite/);

  const refCache = read('lib/offline/referenceCache.ts');
  assert.match(refCache, /WARM_COOLDOWN_MS/);

  const layoutClient = read('components/layout/LayoutClient.tsx');
  assert.match(layoutClient, /isPublicRoute\(pathname\)/);
});
