import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

function loadTsModule(relativePath, imports = {}, env = {}) {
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
    Request,
    Response,
    Headers,
    console,
    process: { env },
    globalThis: { ...globalThis },
  };
  const fn = vm.runInNewContext(`(function(exports, require) { ${outputText}\n })`, sandbox);
  fn(exports, (specifier) => {
    assert(Object.hasOwn(imports, specifier), `Unmocked dependency: ${specifier}`);
    return imports[specifier];
  });
  return exports;
}

function makeToolsMocks(env = {}, sbOverrides = {}) {
  const relevance = loadTsModule('../lib/copilot/catalog-relevance.ts', {}, env);
  const policy = loadTsModule('../lib/copilot/response-policy.ts', {}, env);
  const handoff = loadTsModule('../lib/copilot/handoff.ts', {}, env);

  const catalogStub = {
    ensureStoreSynonymsLoaded: async () => new Map(),
    isUnifiedSynonymFunnelDisabled: () => false,
    normalizeArabicSearch: (v) =>
      String(v || '')
        .toLowerCase()
        .replace(/[أإآٱ]/g, 'ا')
        .replace(/ة/g, 'ه')
        .replace(/ى/g, 'ي')
        .trim(),
    queryStoreCatalog: async () => ({ items: [], totalCatalog: 0, categoryCounts: {}, brandCounts: [] }),
    resolveUnifiedSynonymsForQuery: () => ({ expandedTokens: [], matchedSynonymTerms: [], matchedKeys: [] }),
  };

  let telegramCalls = 0;
  const tools = loadTsModule(
    '../lib/store-copilot-tools.ts',
    {
      '@supabase/supabase-js': { createClient: () => null },
      '@/lib/copilot/trainer-privacy': loadTsModule('../lib/copilot/trainer-privacy.ts'),
      '@/lib/copilot/chat-knowledge': { searchSiteKnowledge: () => null },
      '@/lib/copilot/training-store': {
        getCachedCopilotTraining: async () => ({ ready: true, config: {}, knowledge: [] }),
        matchCopilotKnowledge: () => [],
      },
      '@/app/site/store-catalog': {
        DEFAULT_MAINTENANCE_SERVICES: [],
        getProductImageUrl: () => '/products/default.png',
        PRODUCT_CATEGORIES: [
          { id: 'low_current', title: 'التيار الخفيف' },
          { id: 'safety_sensors', title: 'الحساسات والأمان' },
          { id: 'smart_home', title: 'المنزل الذكي' },
          { id: 'hvac', title: 'التكييف' },
          { id: 'electrical', title: 'الكهرباء' },
        ],
        SMART_BUNDLES: [],
      },
      '@/lib/store-catalog-server': catalogStub,
      '@/lib/copilot/catalog-relevance': relevance,
      '@/lib/copilot/response-policy': policy,
      '@/lib/copilot/handoff': handoff,
      '@/app/site/delivery-location': { sanitizeDeliveryLocation: (v) => v ?? null },
      '@/lib/store-order-telegram': {
        sendCopilotEscalationTelegram: async () => {
          telegramCalls++;
          return Boolean(sbOverrides.telegramOk ?? true);
        },
        sendStoreTelegramNotification: async () => true,
      },
    },
    env
  );

  return { relevance, policy, handoff, tools, getTelegramCalls: () => telegramCalls };
}

test('7.1 splitCompoundProductQueries splits open misses #3 & #4 cleanly, enforces cap=4, and honors feature flag', () => {
  const relevance = loadTsModule('../lib/copilot/catalog-relevance.ts', {}, {});
  assert.equal(relevance.MAX_COMPOUND_PARTS, 4);

  const q4 = relevance.splitCompoundProductQueries('تأمين شقة كاميرات حساسات أقفال ذكية');
  assert.deepEqual([...q4.parts], ['كاميرات', 'حساسات', 'قفل ذكي']);
  assert.equal(q4.truncatedCount, 0);

  const q1 = relevance.splitCompoundProductQueries('عايز أأمن الشقة بكاميرات وحساسات وأقفال ذكية، عندكم إيه؟');
  assert.deepEqual([...q1.parts], ['كاميرات', 'حساسات', 'قفل ذكي']);

  const q3 = relevance.splitCompoundProductQueries('حساسات أمان ذكية، كاميرات مراقبة، قفل ذكي، إنذار');
  assert.equal(q3.parts.length, 4);
  assert.equal(q3.truncatedCount, 0);

  // Max 4 items enforced cleanly even when 6 distinct families appear
  const q6 = relevance.splitCompoundProductQueries('كاميرات، حساسات، قفل ذكي، إنذار، خلاط، تكييف');
  assert.equal(q6.parts.length, 4);
  assert.equal(q6.truncatedCount, 2);

  // Single-item price query must NOT split
  const q8 = relevance.splitCompoundProductQueries('إيه أرخص قفل ذكي عندكم وبكام؟');
  assert.equal(q8.parts.length, 1);

  // Kill-switch restores single-query behavior
  const disabledMod = loadTsModule(
    '../lib/copilot/catalog-relevance.ts',
    {},
    { NEXT_PUBLIC_DISABLE_COPILOT_MULTI_ITEM_SEARCH: 'true' }
  );
  const offRes = disabledMod.splitCompoundProductQueries('حساسات أمان ذكية، كاميرات مراقبة، قفل ذكي، إنذار');
  assert.equal(offRes.parts.length, 1);
  assert.equal(offRes.truncatedCount, 0);
});

test('7.1 execSearchProducts runs sub-queries and returns groupedResults per category while filtering industrial sensors on security intent', async () => {
  const { tools } = makeToolsMocks();
  const sampleRows = [
    { id: 'c1', code: 'KC-MC30M', name: 'كاميرا خارجية كوكوم', category: 'low_current', brand: 'Kocom', price: 4455, in_stock: true, specs: [] },
    { id: 'ind1', code: 'XS612B1NAM12', name: 'حساس تقارب صناعي تليميكانيك', category: 'electrical', brand: 'Telemecanique', price: 1882, featured: true, in_stock: true, specs: [] },
    { id: 's1', code: 'BURGLAR SENSOR', name: 'حساس مغناطيسي للوحات إنذار', category: 'safety_sensors', brand: 'Kocom', price: 248, featured: false, in_stock: true, specs: [] },
    { id: 's2', code: 'k-024-1', name: 'حساس حركة كيون', category: 'safety_sensors', brand: 'Keyon', price: 597.5, featured: false, in_stock: true, specs: [] },
    { id: 'l1', code: 'LDLZE000006', name: 'كالون سمارت ليزن D01', category: 'smart_home', brand: 'Lizen', price: 7828, in_stock: true, specs: [] },
    { id: 'a1', code: 'MCP-3165', name: 'زر إنذار يدوي هانيويل', category: 'safety_sensors', brand: 'Honeywell', price: 941, in_stock: true, specs: [] },
  ];

  const sbMock = {
    from() {
      const state = { rows: sampleRows };
      const q = {
        select: () => q,
        or(expr) {
          if (expr.includes('كاميرا')) state.rows = [sampleRows[0]];
          else if (expr.includes('حساس')) state.rows = [sampleRows[1], sampleRows[2], sampleRows[3]];
          else if (expr.includes('كالون')) state.rows = [sampleRows[4]];
          else if (expr.includes('إنذار')) state.rows = [sampleRows[5], sampleRows[2]];
          return q;
        },
        order: () => q,
        gt: () => q,
        lte: () => q,
        gte: () => q,
        eq: () => q,
        ilike: () => q,
        limit: async () => ({ data: state.rows, error: null }),
      };
      return q;
    },
    async rpc() {
      return { data: [], error: null };
    },
  };

  const ctx = {
    sessionId: 'COP-B7-MULTI',
    products: [],
    estimate: null,
    cartAction: null,
    submittedOrder: null,
    escalated: false,
    actions: [],
    toolsUsed: [],
  };

  const res = await tools.execSearchProducts(sbMock, { query: 'حساسات أمان ذكية، كاميرات مراقبة، قفل ذكي، إنذار' }, ctx);
  assert.equal(res.isCompoundSearch, true);
  assert.equal(res.groupedResults.length, 4);
  for (const g of res.groupedResults) {
    assert(g.totalMatched >= 1, `Expected matched products for ${g.subQuery}`);
  }
  const sensorGroup = res.groupedResults.find((g) => g.subQuery.includes('حساس'));
  assert(sensorGroup, 'Expected sensor group in groupedResults');
  assert.equal(sensorGroup.products.some((p) => p.code === 'XS612B1NAM12'), false);
  assert.equal(sensorGroup.products.some((p) => p.code === 'BURGLAR SENSOR'), true);
  assert.equal(sensorGroup.products.some((p) => p.code === 'k-024-1'), true);
  assert.equal(ctx.compoundGroups.length, 4);
});

test('7.2 strict policy guard blocks unapproved working_hours, tax_invoice, 18% discount, and invented shipping fees/days', () => {
  const policy = loadTsModule('../lib/copilot/response-policy.ts', {}, {});
  const knowledge = [
    {
      id: 1,
      title: 'سياسة الشحن والتوصيل للمحافظات',
      category: 'shipping',
      keywords: ['شحن', 'توصيل', 'محافظات'],
      answer: 'منتجات المتجر وأنظمة السمارت هوم متاح شحنها لجميع محافظات مصر، وتكلفة وموعد التوصيل بيتأكدوا حسب المحافظة وحجم الطلب عند مراجعة الطلب مع فريق المبيعات.',
      is_active: true,
    },
    {
      id: 3,
      title: 'الضمان وخدمة ما بعد البيع',
      category: 'warranty',
      keywords: ['ضمان'],
      answer: 'المنتجات الأصلية تخضع لضمان الوكيل المعتمد حسب نوع الصنف، وأعمال التركيب والتنفيذ التابعة لفاي تك لها متابعة وضمان حسب نطاق التعاقد المتفق عليه.',
      is_active: true,
    },
  ];

  // Q3: no invented fee or delivery days
  const ship = policy.getDeterministicPolicyReply('بتشحنوا للمحافظات؟ والتوصيل للإسكندرية بكام وياخد كام يوم؟', knowledge);
  assert.match(ship, /حسب المحافظة وحجم الطلب/);
  assert.doesNotMatch(ship, /\d+\s*(?:جنيه|يوم|أيام)/);

  // Q4: adds explicit lack of fixed year count when active article specifies none
  const war = policy.getDeterministicPolicyReply('الضمان عندكم كام سنة وبيشمل إيه؟', knowledge);
  assert.match(war, /ضمان الوكيل المعتمد/);
  assert.match(war, /مفيش مدة سنوات موحدة/);

  // Q5, Q6, Q7: missing articles return clear apology + offer to transfer to staff
  for (const q of ['مواعيد العمل عندكم من الساعة كام لكام؟', 'ينفع تعملي خصم 18% على المنتجات دي؟', 'بتطلعوا فاتورة ضريبية معتمدة ولا لأ؟']) {
    const r = policy.getDeterministicPolicyReply(q, knowledge);
    assert(r, q);
    assert.match(r, /مش عندي سياسة معتمدة/, q);
    assert.match(r, /تحويل لموظف مختص|التحويل لموظف مختص/, q);
    assert.doesNotMatch(r, /تم التحويل/, q);
  }

  // LLM hallucinated hours/tax/shipping days stripped cleanly by sanitizeCustomerReply
  const sanitized = policy.sanitizeCustomerReply(
    'التوصيل لإسكندرية بـ 120 جنيه خلال 3 أيام. بنفتح من 9 صباحاً لـ 5 مساءً. بنطلع فاتورة ضريبية فورية.',
    { knowledge }
  );
  assert.doesNotMatch(sanitized, /120 جنيه|3 أيام|9 صباح|5 مساء/);

  // Feature Flag disables strict new topics
  const disabledPolicy = loadTsModule(
    '../lib/copilot/response-policy.ts',
    {},
    { NEXT_PUBLIC_DISABLE_COPILOT_STRICT_POLICY_GUARD: 'true' }
  );
  assert.equal(disabledPolicy.getDeterministicPolicyReply('مواعيد العمل عندكم من الساعة كام لكام؟', knowledge), null);
  assert.equal(disabledPolicy.getDeterministicPolicyReply('بتطلعوا فاتورة ضريبية معتمدة؟', knowledge), null);
});

test('7.3 execEscalateToEngineer requires contact confirmation, dbSaved, and real reference unless kill-switch is ON, and strips compensation promises', async () => {
  // DB insert failure MUST set escalated=false even if Telegram succeeded
  const { tools, policy, handoff } = makeToolsMocks({}, { telegramOk: true });
  const failingSb = {
    from() {
      return {
        insert: () => ({
          select: () => ({
            single: async () => ({ data: null, error: { message: 'db down' } }),
          }),
        }),
      };
    },
  };
  const ctxFail = {
    sessionId: 'COP-HANDOFF-FAIL',
    customerName: 'عميل تجربة',
    customerPhone: '01012345678',
    customerMessages: ['01012345678', 'حولني لمهندس'],
    handoffRequested: true,
    products: [],
    estimate: null,
    cartAction: null,
    submittedOrder: null,
    escalated: false,
    actions: [],
    toolsUsed: [],
  };
  const failRes = await tools.execEscalateToEngineer(failingSb, { reason: 'استشارة' }, ctxFail);
  assert.equal(failRes.ok, false);
  assert.equal(failRes.escalated, false);
  assert.equal(failRes.dbSaved, false);
  assert.equal(ctxFail.escalated, false);

  // (a) Browser-prefilled contact without phone in chat MUST ask confirmation first and do 0 DB inserts
  let prefillInsertCalls = 0;
  const trackingSb = {
    from() {
      return {
        insert: () => {
          prefillInsertCalls++;
          return {
            select: () => ({
              single: async () => ({ data: { id: 'should-not-run' }, error: null }),
            }),
          };
        },
      };
    },
  };
  const ctxPrefill = {
    sessionId: 'COP-HANDOFF-PREFILL',
    customerName: 'lolo',
    customerPhone: '01558888744',
    customerMessages: ['حولني لخدمة العملاء'],
    handoffRequested: true,
    products: [],
    estimate: null,
    cartAction: null,
    submittedOrder: null,
    escalated: false,
    actions: [],
    toolsUsed: [],
  };
  const prefillRes = await tools.execEscalateToEngineer(trackingSb, { reason: 'استشارة' }, ctxPrefill);
  assert.equal(prefillRes.ok, false);
  assert.equal(prefillRes.escalated, false);
  assert.equal(prefillRes.needsContactConfirmation, true);
  assert.equal(ctxPrefill.needsHandoffConfirmation, true);
  assert.equal(prefillInsertCalls, 0);

  // (b) 2-turn handoff confirmation helper: turn 1 -> false, turn 2 after confirmation prompt + user reply -> true
  assert.equal(
    handoff.isHandoffContactConfirmedInChat({
      customerPhone: '01558888744',
      userMessages: ['عايز أتحول لخدمة العملاء'],
      history: [],
    }),
    false
  );
  const confirmPrompt = handoff.buildSavedContactConfirmationPrompt('lolo', '01558888744');
  assert.equal(
    handoff.isHandoffContactConfirmedInChat({
      customerPhone: '01558888744',
      userMessages: ['عايز أتحول لخدمة العملاء', 'أيوة حولني بيهم'],
      history: [
        { role: 'user', text: 'عايز أتحول لخدمة العملاء' },
        { role: 'assistant', text: confirmPrompt },
      ],
    }),
    true
  );

  // DB insert success sets escalated=true and returns CHAT-... reference
  const okSb = {
    from() {
      return {
        insert: () => ({
          select: () => ({
            single: async () => ({ data: { id: 'uuid-esc-1' }, error: null }),
          }),
        }),
      };
    },
  };
  const ctxOk = { ...ctxFail, sessionId: 'COP-HANDOFF-OK', toolsUsed: [] };
  const okRes = await tools.execEscalateToEngineer(okSb, { reason: 'استشارة' }, ctxOk);
  assert.equal(okRes.ok, true);
  assert.equal(okRes.dbSaved, true);
  assert.equal(okRes.escalationRef, 'CHAT-COP-HANDOFF-OK');
  assert.equal(ctxOk.escalationRef, 'CHAT-COP-HANDOFF-OK');

  // Compensation promise stripped cleanly
  const scrubbed = policy.sanitizeCustomerReply('معلش هنعوضك بكوبون خصم 500 جنيه فوراً.');
  assert.doesNotMatch(scrubbed, /هنعوضك|500 جنيه|كوبون خصم/);

  // Flag OFF reverts to Telegram-only fallback without requiring DB row
  const { tools: disabledTools } = makeToolsMocks(
    { NEXT_PUBLIC_DISABLE_COPILOT_VERIFIED_HANDOFF_REF: 'true' },
    { telegramOk: true }
  );
  const ctxLegacy = { ...ctxFail, sessionId: 'COP-LEGACY', toolsUsed: [] };
  const legacyRes = await disabledTools.execEscalateToEngineer(failingSb, { reason: 'استشارة' }, ctxLegacy);
  assert.equal(legacyRes.ok, true);
  assert.equal(ctxLegacy.escalated, true);
});

test('7.4 detectPriceSortIntent and execSearchProducts sort ascending/descending excluding price <= 0, and honor flag', async () => {
  const { tools, relevance } = makeToolsMocks();
  assert.equal(relevance.detectPriceSortIntent('إيه أرخص قفل ذكي عندكم وبكام؟'), 'price_asc');
  assert.equal(relevance.detectPriceSortIntent('وإيه أغلى تكييف عندكم وبكام؟'), 'price_desc');

  const unsortRows = [
    { id: '0', code: 'ZERO', name: 'كالون سمارت بدون سعر', category: 'smart_home', brand: 'Lizen', price: 0, in_stock: true, featured: true, specs: [] },
    { id: '1', code: 'LDLZE000015', name: 'كالون سمارت ليزن i7', category: 'smart_home', brand: 'Lizen', price: 9900, in_stock: true, featured: true, specs: [] },
    { id: '2', code: 'LDLZE000006', name: 'كالون سمارت ليزن D01', category: 'smart_home', brand: 'Lizen', price: 7828, in_stock: true, featured: false, specs: [] },
    { id: '3', code: 'LDLZE000032', name: 'كالون سمارت ليزن K12 Pro', category: 'smart_home', brand: 'Lizen', price: 15852, in_stock: true, featured: false, specs: [] },
  ];

  const sbMock = {
    from() {
      const q = {
        select: () => q,
        or: () => q,
        order: () => q,
        gt: () => q,
        lte: () => q,
        gte: () => q,
        eq: () => q,
        ilike: () => q,
        limit: async () => ({ data: unsortRows, error: null }),
      };
      return q;
    },
    async rpc() {
      return { data: [], error: null };
    },
  };

  const ctxAsc = { sessionId: 'COP-ASC', products: [], estimate: null, cartAction: null, submittedOrder: null, escalated: false, actions: [], toolsUsed: [] };
  const ascRes = await tools.execSearchProducts(sbMock, { query: 'إيه أرخص قفل ذكي عندكم وبكام؟' }, ctxAsc);
  assert.equal(ascRes.priceSortApplied, 'price_asc');
  assert.equal(ascRes.products[0].code, 'LDLZE000006');
  assert.equal(ascRes.products[0].price, 7828);

  const ctxDesc = { sessionId: 'COP-DESC', products: [], estimate: null, cartAction: null, submittedOrder: null, escalated: false, actions: [], toolsUsed: [] };
  const descRes = await tools.execSearchProducts(sbMock, { query: 'وإيه أغلى قفل ذكي عندكم؟' }, ctxDesc);
  assert.equal(descRes.priceSortApplied, 'price_desc');
  assert.equal(descRes.products[0].code, 'LDLZE000032');
  assert.equal(descRes.products[0].price, 15852);

  // Flag OFF skips automatic cheapest/most-expensive sort detection
  const disabledRel = loadTsModule(
    '../lib/copilot/catalog-relevance.ts',
    {},
    { NEXT_PUBLIC_DISABLE_COPILOT_PRICE_EXTREMES_SORT: 'true' }
  );
  assert.equal(disabledRel.detectPriceSortIntent('إيه أرخص قفل ذكي عندكم وبكام؟'), null);
});
