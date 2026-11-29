import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import * as signature from '../lib/whatsapp-signature.ts';

const secret = 'synthetic-webhook-app-secret';
const body = JSON.stringify({ object: 'whatsapp_business_account', entry: [{ changes: [{ value: { messages: [{ type: 'text', from: '201000000000', text: { body: 'help' } }] } }] }] });
function setup(env = {}) {
  const sends = [];
  const imports = { 'next/server': { NextResponse: { json: (body, init) => Response.json(body, init) } },
    '@/lib/whatsapp-signature': signature, '@/lib/whatsapp': { sendWhatsAppTextMessage: async (...args) => { sends.push(args); } } };
  const code = ts.transpileModule(readFileSync(new URL('../app/api/whatsapp/webhook/route.ts', import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  vm.runInNewContext(`(function(exports,require){${code}\n})`, { Response, process: { env }, console, Buffer })(exports, name => {
    assert(Object.hasOwn(imports, name)); return imports[name];
  });
  return { sends, route: exports, post: (header, text = body) => exports.POST(new Request('https://test.invalid/api/whatsapp/webhook', {
    method: 'POST', body: text, headers: header ? { 'x-hub-signature-256': header } : {},
  })) };
}

test('WhatsApp missing app secret fails before reading or sending any inbound message', async () => {
  const fixture = setup();
  const result = await fixture.route.POST({ text() { throw Error('Body should not be read'); } });
  assert.equal(result.status, 503);
  assert.equal(fixture.sends.length, 0);
});

test('WhatsApp rejects missing, invalid, and body-mismatched signatures without sending', async () => {
  const fixture = setup({ WHATSAPP_APP_SECRET: secret });
  const wrongBodySignature = 'sha256=' + createHmac('sha256', secret).update(body + ' ').digest('hex');
  for (const header of [undefined, 'invalid', 'sha256=' + '0'.repeat(64), wrongBodySignature]) {
    const result = await fixture.post(header);
    assert.equal(result.status, 401);
  }
  assert.equal(fixture.sends.length, 0);
});

test('legacy signature-off option cannot bypass verification in production or development', async () => {
  for (const NODE_ENV of ['production', 'development']) {
    const env = { WHATSAPP_APP_SECRET: secret, WHATSAPP_VERIFY_SIGNATURE: 'off', NODE_ENV };
    assert.equal(signature.signaturePolicy(env).enforce, true);
    const fixture = setup(env);
    assert.equal((await fixture.post()).status, 401);
    assert.equal(fixture.sends.length, 0);
  }
});

test('valid signed webhook reaches only the mocked sender and malformed messages are rejected', async () => {
  const fixture = setup({ WHATSAPP_APP_SECRET: secret });
  const header = 'sha256=' + createHmac('sha256', secret).update(body).digest('hex');
  assert.equal((await fixture.post(header)).status, 200);
  assert.equal(fixture.sends.length, 1);
  assert.equal(fixture.sends[0][0], '201000000000');
  const invalidBody = body.replace('201000000000', 'not-a-number');
  const invalidHeader = 'sha256=' + createHmac('sha256', secret).update(invalidBody).digest('hex');
  assert.equal((await fixture.post(invalidHeader, invalidBody)).status, 400);
  assert.equal(fixture.sends.length, 1);
});
