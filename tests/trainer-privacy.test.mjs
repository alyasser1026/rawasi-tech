import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as privacy from '../lib/copilot/trainer-privacy.ts';

function load(relative, imports, append = '') {
  imports = { '@/lib/api-rate-limit': { checkIpRateLimit: async () => ({ allowed: true, remaining: 20 }) }, '@/lib/company-permission-client': { companyScopedProfile: async profile => profile, companyProfileCacheKey: id => 'test-profile-'+id }, ...imports };
  const code = ts.transpileModule(readFileSync(new URL(relative, import.meta.url), 'utf8') + append, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  vm.runInNewContext(`(function(exports, require){${code}\n})`, {
    Request, Response, URL, URLSearchParams, Buffer, console, process: { env: {} },
  })(exports, name => { assert(Object.hasOwn(imports, name), `Unmocked dependency: ${name}`); return imports[name]; });
  return exports;
}

test('trainer text removes local, international, Arabic and Persian phone numbers', () => {
  for (const phone of ['01012345678', '+20 (101) 234-5678', '٠١٠١٢٣٤٥٦٧٨', '۰۱۰۱۲۳۴۵۶۷۸', '+966 50 123 4567', '00966501234567']) {
    const result = privacy.redactTrainerText(`شنيور رقمي${phone} واتساب`, {});
    assert.match(result, /محجوب/);
    assert.doesNotMatch(result, /12345678|١٢٣٤٥٦٧٨|۱۲۳۴۵۶۷۸/);
  }
});

test('short contacts and explicit self-identification are removed without consuming product terms', () => {
  for (const query of ['شنيور ورقمي12345678', 'شنيور رقم الهاتف ١٢٣٤٥٦٧٨', 'شنيور call me at 1234 5678',
    'شنيور 512345678', 'شنيور ٥١٢٣٤٥٦٧٨', '12345678', '۱۲۳۴۵۶۷۸']) {
    const result = privacy.redactTrainerText(query, {});
    assert.match(result, /محجوب/);
    assert.doesNotMatch(result, /12345678|١٢٣٤٥٦٧٨|۱۲۳۴۵۶۷۸/);
  }
  for (const query of ['اسمي محمد علي ورقمي 12345678 وعايز شنيور',
    'الاسم: محمد علي، محتاج شنيور', 'My name is Alice Smith and I need a drill']) {
    const result = privacy.redactTrainerText(query, {});
    assert.doesNotMatch(result, /محمد علي|Alice Smith|12345678/);
    assert.match(result, /شنيور|drill/);
  }
  for (const query of ['كابل 3*2.5 SKU12345678 SCH512345678', 'اسم المنتج شنيور 8x9 CAT-12345678']) {
    assert.equal(privacy.redactTrainerText(query, {}), query);
  }
});

test('trainer text removes email, Unicode-obscured email and common API secret formats', () => {
  const values = ['TEST+sales@example.invalid', 'ＴＥＳＴ＠example.invalid', 'test@exam\u200bple.invalid', 'اختبار@مثال.مصر',
    ("sb_secret_SYNTHETI" + "C_SECRET_1234567890"), 'sk-proj-SYNTHETIC_SECRET_1234567890',
    'ghp_SYNTHETIC_TOKEN_1234567890', 'AIzaSYNTHETIC_KEY_123456789012345',
    '123456789:ABCDEFGHIJKLMNOPQRSTUVWXYZ_12345', 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ0ZXN0In0.test_signature',
    'Bearer SYNTHETIC_ACCESS_TOKEN_12345', 'SUPABASE_SECRET_KEY=synthetic-value',
    '"api_key":"synthetic-value"', 'sk_live_SYNTHETIC_SECRET_1234567890',
    'postgresql://test:synthetic@db.invalid/test'];
  for (const value of values) {
    assert.match(privacy.redactTrainerText(`شنيور ${value}`, {}), /محجوب/, value.split(/[=:]/)[0]);
  }
});

test('runtime secrets and structured contact fields are scrubbed at every nesting level', () => {
  const result = privacy.sanitizeTrainerData({ raw_query: 'شنيور fixture-runtime-secret', normalized_query: 'TEST@example.invalid',
    nested: [{ customerName: 'اسم خاص', phone: 1012345678, message: 'رقمي 01012345678', name: 'شنيور بوش' }] },
  { CUSTOM_API_KEY: 'fixture-runtime-secret' });
  assert.equal(result.raw_query, `شنيور ${privacy.TRAINER_REDACTION}`);
  assert.equal(result.normalized_query, `شنيور ${privacy.TRAINER_REDACTION}`);
  assert.equal(result.nested[0].customerName, privacy.TRAINER_REDACTION);
  assert.equal(result.nested[0].phone, privacy.TRAINER_REDACTION);
  assert.equal(result.nested[0].name, 'شنيور بوش');
  const cycle = {}; cycle.self = cycle;
  assert.doesNotThrow(() => JSON.stringify(privacy.sanitizeTrainerData(cycle, {})));
});

test('product terms, capacities, quantities and embedded SKU digits remain useful', () => {
  const query = 'كابل السويدي 3*2.5 وسخان 10 لتر 25A SKU12345678901';
  assert.equal(privacy.redactTrainerText(query, {}), query);
  assert.equal(privacy.sanitizeSearchMissQuery('شنيور test@example.invalid 01012345678'), 'شنيور');
  assert.equal(privacy.sanitizeSearchMissQuery('test@example.invalid 01012345678'), '');
  assert.equal(privacy.containsSensitiveTrainerText('اختبر كابل ٣*٢.٥'), false);
});

test('trainer GET scrubs historic raw/normalized misses and dialogue before response', async () => {
  const contact = 'TEST@example.invalid 01012345678';
  const chain = { select() { return this; }, eq() { return this; }, order() { return this; },
    limit() { return Promise.resolve({ data: [{ id: 1, raw_query: `شنيور ${contact}`, normalized_query: 'test example invalid 01012345678' }], error: null }); } };
  const route = load('../app/api/store-copilot/trainer/route.ts', {
    'next/server': { NextResponse: { json: (body, options) => Response.json(body, options) } },
    '@/lib/copilot/trainer-privacy': privacy,
    '@/app/site/store-catalog': { PRODUCT_CATEGORIES: [] },
    '@/lib/copilot/proposal-security': { verifyTrainerKey: () => ({ ok: true }), TRAINER_AGENT_PERMISSION_MANIFEST: {} },
    '@/lib/copilot/training-store': { getCachedCopilotTraining: async () => ({ config: { tone: contact }, knowledge: [] }), isMissingTrainingTableError: () => false, VALID_KNOWLEDGE_CATEGORY_SET: new Set() },
    '@/lib/store-copilot-tools': { getServiceSupabase: () => ({ from: () => Object.create(chain) }), getCachedCatalogOverview: async () => ({}) },
    '@/lib/store-order-telegram': {},
    '@/lib/copilot/agent-dialogue-store': { loadAgentDialogue: async () => ({ unreadForAgent: [{ message: contact }], messages: [{ message: contact }] }) },
  });
  const response = await route.GET(new Request('https://test.invalid/api/store-copilot/trainer'));
  assert.equal(response.status, 200);
  const text = await response.text();
  assert.doesNotMatch(text, /example\.invalid|test example invalid|01012345678/);
  assert.match(text, /شنيور/);
});

test('search-miss logger writes scrubbed product terms and skips contact-only misses', async () => {
  const calls = [];
  const tools = load('../lib/store-copilot-tools.ts', {
    '@supabase/supabase-js': {}, '@/lib/copilot/chat-knowledge': {}, '@/lib/copilot/training-store': {},
    '@/app/site/store-catalog': { PRODUCT_CATEGORIES: [], DEFAULT_MAINTENANCE_SERVICES: [], SMART_BUNDLES: [] },
    '@/lib/store-catalog-server': { normalizeArabicSearch: text => text, resolveUnifiedSynonymsForQuery: () => ({ expandedTokens: [], matchedKeys: [], matchedSynonymTerms: [] }) },
    '@/lib/copilot/catalog-relevance': { inferCatalogIntent: () => ({ family: 'other' }), filterRelevantCatalogProducts: cards => cards },
    '@/lib/copilot/handoff': {}, '@/app/site/delivery-location': {}, '@/lib/store-order-telegram': {},
    '@/lib/copilot/trainer-privacy': privacy,
  }, '\nexport { execSingleSearchQuery };');
  const sb = { rpc(name, args) { calls.push({ name, args }); return Promise.resolve({ data: [], error: null }); } };
  for (const query of ['شنيور TEST@example.invalid 01012345678', '01012345678']) {
    await tools.execSingleSearchQuery(sb, { query, category: null, brand: null, minPrice: null, maxPrice: null, inStockOnly: true, sort: 'relevance', limit: 6 },
      { pageUrl: 'https://test.invalid/store?access_token=synthetic-access-value', sessionId: 'test-session', products: [], toolsUsed: [] });
  }
  const logs = calls.filter(call => call.name === 'copilot_log_search_miss');
  assert.equal(logs.length, 1);
  assert.match(logs[0].args.p_query, /شنيور/);
  assert.doesNotMatch(JSON.stringify(logs), /example\.invalid|01012345678|synthetic-access-value/);
});

function loadBridge() {
  const sent = [];
  const output = [];
  const env = { NEXT_PUBLIC_SUPABASE_URL: 'https://db.invalid', SUPABASE_SERVICE_ROLE_KEY: 'synthetic-service-key', EXTERNAL_TRAINER_AGENT_URL: 'https://agent.invalid' };
  const chain = { select() { return this; }, eq() { return this; }, order() { return this; }, limit() { return this; },
    then(resolve) { return Promise.resolve({ data: [{ raw_query: 'شنيور TEST@example.invalid 01012345678' }], count: 1 }).then(resolve); } };
  let source = readFileSync(new URL('../scripts/external-agent-mcp-server.mjs', import.meta.url), 'utf8')
    .replace(/^import .+;\r?\n/gm, '').replaceAll('import.meta.url', JSON.stringify(new URL('../scripts/external-agent-mcp-server.mjs', import.meta.url).href));
  source = source.slice(0, source.lastIndexOf("if (process.argv.includes('--cli'))")) + '\nglobalThis.bridge = { executeTool, toolSendCommandToExternalAgent, writeMcpMessage };';
  const context = vm.createContext({ fs: { existsSync: () => false }, path, fileURLToPath,
    createClient: () => ({ from: () => Object.create(chain) }), ...privacy, process: { env, argv: [], stdout: { write: text => output.push(text) } }, console, Buffer, AbortSignal,
    fetch: async (url, options) => { sent.push(JSON.parse(options.body)); return { ok: true, status: 200, text: async () => JSON.stringify({ reply: 'TEST@example.invalid 01012345678' }) }; } });
  vm.runInContext(source, context);
  return { bridge: context.bridge, sent, output };
}

test('Node trainer bridge scrubs training context, final outbound payload and all tool results', async () => {
  const { bridge, sent } = loadBridge();
  const context = await bridge.executeTool('get_copilot_training_context', {});
  assert.doesNotMatch(JSON.stringify(context), /example\.invalid|01012345678/);
  assert.match(JSON.stringify(context), /شنيور/);
  const result = await bridge.executeTool('send_command_to_external_agent', { command: 'راجع البحث', extra_payload: { customerName: 'اسم خاص' } });
  assert.equal(result.ok, true);
  assert.equal(sent.length, 1);
  assert.doesNotMatch(JSON.stringify(sent), /اسم خاص|example\.invalid|01012345678/);
  assert.doesNotMatch(JSON.stringify(result), /example\.invalid|01012345678/);
});

test('Node trainer bridge blocks explicit contact or API-secret commands without a send', async () => {
  const { bridge, sent } = loadBridge();
  for (const command of ['تواصل مع TEST@example.invalid', 'اتصل 01012345678', ("sb_secret_SYNTHETI" + "C_SECRET_1234567890")]) {
    const result = await bridge.executeTool('send_command_to_external_agent', { command });
    assert.equal(result.ok, false);
  }
  assert.equal(sent.length, 0);
});

test('MCP protocol errors are scrubbed while request IDs round-trip unchanged', () => {
  const { bridge, output } = loadBridge();
  bridge.writeMcpMessage({ jsonrpc: '2.0', id: '01012345678', error: { code: -32000, message: 'TEST@example.invalid 01012345678' } }, false);
  const response = JSON.parse(output[0]);
  assert.equal(response.id, '01012345678');
  assert.doesNotMatch(response.error.message, /example\.invalid|01012345678/);
});
