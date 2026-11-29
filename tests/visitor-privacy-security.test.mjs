import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import * as jsxRuntime from 'react/jsx-runtime';

function load(file, imports = {}, globals = {}) {
  const source = readFileSync(new URL(file, import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true,
  } });
  const exports = {};
  vm.runInNewContext(`(function(exports,require){${outputText}\n})`, {
    Request, Response, URL, URLSearchParams, TextEncoder, TextDecoder, Uint8Array, Event, Blob,
    console, process: { env: { NEXT_PUBLIC_SUPABASE_URL: 'https://example.invalid', SUPABASE_SECRET_KEY: 'test' } },
    ...globals,
  })(exports, name => {
    assert(Object.hasOwn(imports, name), `Unexpected dependency: ${name}`);
    return imports[name];
  });
  return exports;
}

const guards = load('../lib/visitor-request-guards.ts');
const baseURL = 'https://example.invalid/api/website-visitors';
const session = 'SES-TEST-ANALYTICS';
const body = { sessionId: session, event: 'pageview', path: '/store', analyticsConsent: true };
function request(value = body, extraHeaders = {}, url = baseURL) {
  return new Request(url, { method: 'POST', headers: {
    origin: 'https://example.invalid', 'content-type': 'application/json',
    cookie: `phi_store_sid=${session}; phi_analytics_consent_v1=granted`,
    'user-agent': 'Mozilla/5.0 Chrome/120', ...extraHeaders,
  }, body: JSON.stringify(value) });
}

test('essential session acknowledgement cannot silently enable analytics; grant and revoke are explicit', () => {
  const storage = new Map();
  const cookies = new Map();
  const events = [];
  const document = {};
  Object.defineProperty(document, 'cookie', {
    get: () => [...cookies].map(([k, v]) => `${k}=${v}`).join('; '),
    set: value => { const [k, v] = value.split(';')[0].split('='); cookies.set(k, v); },
  });
  const mod = load('../app/site/browser-session.ts', {}, { document, window: {
    location: { protocol: 'https:' }, dispatchEvent: event => events.push(event.type),
    localStorage: { getItem: k => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v) },
  } });
  mod.acknowledgePrivacyNotice();
  assert.equal(mod.hasAcknowledgedPrivacyNotice(), true);
  assert.equal(mod.getAnalyticsConsent(), null);
  mod.setAnalyticsConsent(true);
  assert.equal(mod.getAnalyticsConsent(), 'granted');
  assert.equal(cookies.get('phi_analytics_consent_v1'), 'granted');
  mod.setAnalyticsConsent(false);
  assert.equal(mod.getAnalyticsConsent(), 'denied');
  assert.deepEqual(events, [mod.ANALYTICS_CONSENT_EVENT, mod.ANALYTICS_CONSENT_EVENT]);
});

test('privacy panel offers separate explicit choices instead of treating dismissal as consent', () => {
  const choices = [];
  const banner = load('../app/site/SessionPrivacyBanner.tsx', {
    react: { useState: () => [true, () => {}], useEffect() {} },
    'react/jsx-runtime': jsxRuntime,
    './browser-session': {
      getOrCreateBrowserSessionId() {}, getAnalyticsConsent: () => null,
      setAnalyticsConsent: value => choices.push(value),
    },
  });
  const buttons = [];
  const walk = node => {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'button') buttons.push(node);
    for (const child of [node.props?.children].flat(Infinity)) walk(child);
  };
  walk(banner.default());
  assert.equal(buttons.length, 2);
  assert.equal(buttons[0].props.children, 'الضروري فقط');
  buttons[0].props.onClick();
  buttons[1].props.onClick();
  assert.deepEqual(choices, [false, true]);
});

test('visitor guards reject cross-site events, missing consent and mismatched session cookies', () => {
  for (const headers of [{ origin: 'https://evil.invalid' }, { origin: '' }, { 'sec-fetch-site': 'cross-site' }]) {
    assert.throws(() => guards.assertVisitorOrigin(request(body, headers)), error => error.status === 403);
  }
  guards.assertVisitorOrigin(request());
  for (const headers of [{ cookie: '' }, { cookie: `phi_store_sid=${session}; phi_analytics_consent_v1=denied` }]) {
    assert.throws(() => guards.assertVisitorSession(request(body, headers), body), error => error.status === 403);
  }
  assert.throws(() => guards.assertVisitorSession(request(), { ...body, sessionId: 'SES-FORGED-SESSION' }), error => error.status === 400);
  assert.throws(() => guards.assertVisitorSession(request(), { ...body, analyticsConsent: 'true' }), error => error.status === 403);
  assert.equal(guards.assertVisitorSession(request(), body), session);
});

test('body limits count UTF-8 bytes and stop oversized chunked bodies before parsing', async () => {
  assert.equal((await guards.readVisitorJson(request())).event, 'pageview');
  await assert.rejects(guards.readVisitorJson(request(body, { 'content-length': '999999' })), error => error.status === 413);
  await assert.rejects(guards.readVisitorJson(request({ text: 'ع'.repeat(9000) })), error => error.status === 413);
  await assert.rejects(guards.readVisitorJson(request([], {})), error => error.status === 400);
  await assert.rejects(guards.readVisitorJson(request(body, { 'content-type': 'text/plain' })), error => error.status === 415);
  let cancelled = false;
  const stream = new ReadableStream({
    start(controller) { controller.enqueue(new Uint8Array(17000)); },
    cancel() { cancelled = true; },
  });
  const req = new Request(baseURL, { method: 'POST', body: stream, duplex: 'half', headers: { 'content-type': 'application/json' } });
  await assert.rejects(guards.readVisitorJson(req), error => error.status === 413);
  assert.equal(cancelled, true);
});

function routeFixture({ deniedBucket, lookupError, writeError, existing } = {}) {
  const calls = { clients: 0, reads: 0, writes: [], buckets: [] };
  const mod = load('../app/api/website-visitors/route.ts', {
    'next/server': { NextResponse: { json: Response.json } },
    '@supabase/supabase-js': { createClient() {
      calls.clients++;
      return { from() { return {
        select() { return { eq() { return this; }, async maybeSingle() { calls.reads++; return { data: existing, error: lookupError }; } }; },
        async insert(row) { calls.writes.push(row); return { error: writeError }; },
        update(row) { return { async eq() { calls.writes.push(row); return { error: writeError }; } }; },
      }; } };
    } },
    '@/lib/telegram-notifier': { extractClientIp: () => '203.0.113.1' },
    '@/lib/api-rate-limit': { checkIpRateLimit: (_req, bucket) => { calls.buckets.push(bucket); return { allowed: bucket !== deniedBucket }; } },
    '@/lib/visitor-request-guards': guards,
  });
  return { ...mod, calls };
}

test('visitor route rejects invalid and throttled traffic before database writes', async () => {
  for (const [value, headers, code] of [
    [body, { origin: 'https://evil.invalid' }, 403],
    [body, { cookie: '' }, 403],
    [{ ...body, sessionId: 'SES-OTHER-CLIENT' }, {}, 400],
    [{ ...body, event: 'action', action: 'phone_captured', phone: '01012345678' }, {}, 400],
    [{ ...body, event: 'invented' }, {}, 400],
    [{ ...body, text: 'ع'.repeat(9000) }, {}, 413],
  ]) {
    const fixture = routeFixture();
    assert.equal((await fixture.POST(request(value, headers))).status, code);
    assert.equal(fixture.calls.clients, 0);
    assert.equal(fixture.calls.writes.length, 0);
  }
  const blocked = routeFixture({ deniedBucket: 'website-visitors' });
  assert.equal((await blocked.POST(request())).status, 429);
  assert.equal(blocked.calls.clients, 0);
  const churn = routeFixture({ deniedBucket: 'website-visitor-new-session' });
  assert.equal((await churn.POST(request())).status, 429);
  assert.equal(churn.calls.writes.length, 0);
});

test('consented pageviews exclude contact and URL secrets; failed persistence never reports success', async () => {
  const fixture = routeFixture();
  assert.equal((await fixture.POST(request({ ...body, path: '/store?token=private#secret',
    visitorName: 'TEST PRIVATE', visitorPhone: '01012345678', phone: '01012345678',
    deviceDetails: { knownPhone: '01012345678', knownName: 'TEST PRIVATE' },
  }))).status, 200);
  const saved = JSON.parse(fixture.calls.writes[0].details);
  assert.equal(saved.currentPath, '/store');
  assert.equal(saved.visitorName, undefined);
  assert.equal(saved.visitorPhone, undefined);
  assert(!JSON.stringify(saved).includes('01012345678'));
  for (const options of [{ lookupError: { message: 'private sql' } }, { writeError: { message: 'private sql' } }]) {
    const failed = await routeFixture(options).POST(request());
    assert.equal(failed.status, 503);
    assert.equal((await failed.json()).ok, false);
  }
});

test('notification endpoint requires analytics consent but keeps explicitly submitted inquiries working', async () => {
  const sends = [];
  const mod = load('../app/api/notify/visit/route.ts', {
    'next/server': { NextResponse: { json: Response.json } },
    '@/lib/api-rate-limit': { checkIpRateLimit: () => ({ allowed: true }) },
    '@/lib/visitor-request-guards': guards,
    '@/lib/telegram-notifier': {
      extractClientIp: () => '203.0.113.1',
      sendLeadActionNotification: async payload => { sends.push(payload); return true; },
      sendVisitorNotification: async payload => { sends.push(payload); return { ok: true }; },
    },
  });
  const url = 'https://example.invalid/api/notify/visit';
  assert.equal((await mod.POST(request({}, { cookie: '' }, url))).status, 403);
  assert.equal(sends.length, 0);
  assert.equal((await mod.POST(request({ type: 'lead_action', action: 'inquiry_form', name: 'TEST CONTACT', phone: '01012345678' }, { cookie: '' }, url))).status, 200);
  assert.equal(sends[0].phone, '01012345678');
  assert.equal((await mod.POST(request({ ...body, type: 'lead_action', action: 'whatsapp_click', phone: '01012345678', deviceDetails: { knownPhone: '01012345678', gpu: 'PRIVATE' } }, {}, url))).status, 200);
  assert.equal(sends[1].phone, undefined);
  assert.equal(sends[1].deviceDetails.knownPhone, undefined);
  assert.equal(sends[1].deviceDetails.gpu, undefined);
});

function trackerFixture(allowed) {
  let consent = allowed ? 'granted' : null;
  const callbacks = new Map();
  const effects = [];
  const timers = [];
  const fetches = [];
  const storage = new Map();
  const listeners = () => ({
    addEventListener: (name, fn) => callbacks.set(name, fn),
    removeEventListener: name => callbacks.delete(name),
  });
  const fixture = load('../components/VisitorTracker.tsx', {
    react: {
      useState: () => [allowed, () => {}], useRef: initial => ({ current: initial }), useEffect: fn => effects.push(fn),
    },
    'next/navigation': { usePathname: () => '/store' },
    '@/app/site/browser-session': {
      ANALYTICS_CONSENT_EVENT: 'consent', getAnalyticsConsent: () => consent, getOrCreateBrowserSessionId: () => session,
    },
  }, {
    window: { ...listeners(), location: { pathname: '/store', search: '?token=PRIVATE' }, screen: { width: 390, height: 844 }, innerWidth: 390, innerHeight: 844,
      setTimeout: fn => (timers.push(fn), timers.length), clearTimeout() {}, setInterval: fn => (timers.push(fn), timers.length), clearInterval() {},
    },
    document: { ...listeners(), title: 'TEST STORE', referrer: '', visibilityState: 'visible' },
    navigator: { webdriver: false, language: 'ar', getBattery() { throw Error('Hardware collection is prohibited'); } },
    sessionStorage: { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value) },
    fetch: async (url, options) => { fetches.push({ url, body: JSON.parse(options.body) }); return Response.json({ ok: true }); },
  });
  fixture.default();
  const cleanups = effects.map(fn => fn());
  return { timers, fetches, callbacks, revoke: () => { consent = 'denied'; }, cleanup: () => cleanups.forEach(fn => fn?.()) };
}

test('actual tracker stays silent before consent and never subscribes to form fields after consent', async () => {
  const before = trackerFixture(false);
  assert.equal(before.timers.length, 0);
  assert.equal(before.fetches.length, 0);
  assert(!before.callbacks.has('blur'));
  assert(!before.callbacks.has('change'));
  before.cleanup();
  const after = trackerFixture(true);
  for (const timer of after.timers) await timer();
  await new Promise(resolve => setImmediate(resolve));
  assert(after.fetches.some(event => event.url === '/api/website-visitors'));
  assert(!after.callbacks.has('blur'));
  assert(!after.callbacks.has('change'));
  for (const event of after.fetches) {
    assert.equal(event.body.analyticsConsent, true);
    assert(!JSON.stringify(event.body).includes('PRIVATE'));
    assert.equal(event.body.deviceDetails?.knownPhone, undefined);
  }
  const count = after.fetches.length;
  after.revoke();
  for (const timer of after.timers) await timer();
  assert.equal(after.fetches.length, count);
  after.cleanup();
});
