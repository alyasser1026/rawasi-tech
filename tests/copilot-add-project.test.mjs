import test from 'node:test';
import assert from 'node:assert/strict';
import { parseNaturalSiteEntries } from '../scripts/copilot-natural-entries.mjs';
import { createCopilotEntryForms } from '../scripts/copilot-entry-forms.mjs';
import { isToolAllowed, canUseCallback } from '../scripts/copilot-access-control.mjs';
import { buildMainMenuMarkup } from '../scripts/copilot-main-menu.mjs';
import { preflightValidateAndResolveWrites } from '../scripts/copilot-write-preflight.mjs';
import { formatConfirmationText, isWriteCall } from '../scripts/copilot-write-confirm.mjs';
import { createCopilotTools } from '../scripts/copilot-tools.mjs';

test('parses single project natural Arabic entry with all attributes', () => {
  const res = parseNaturalSiteEntries(
    'ضيف مشروع فيلا 912 العميل شركة المواطن المساحة 450 نموذج AE مدير المشروع م/ كريم قيمة التعاقد 1500000'
  );
  assert.ok(res);
  assert.equal(res.name, 'add_project');
  assert.equal(res.args.property_name, 'فيلا 912');
  assert.equal(res.args.client_name, 'شركة المواطن');
  assert.equal(res.args.unit_area, 450);
  assert.equal(res.args.unit_type, 'AE');
  assert.equal(res.args.project_manager, 'م/ كريم');
  assert.equal(res.args.contract_value, 1500000);
});

test('parses multiple projects in a single comma-separated or multiline message', () => {
  const commaRes = parseNaturalSiteEntries(
    'ضيف المشاريع دي: فيلا 901، فيلا 902، فيلا 903 العميل شركة المواطن'
  );
  assert.equal(commaRes?.type, 'multi_tools');
  assert.equal(commaRes.calls.length, 3);
  assert.deepEqual(
    commaRes.calls.map((c) => c.args.property_name),
    ['فيلا 901', 'فيلا 902', 'فيلا 903']
  );
  assert.ok(commaRes.calls.every((c) => c.args.client_name === 'شركة المواطن'));

  const multiLineRes = parseNaturalSiteEntries(
    'ضيف مشاريع جديدة العميل شركة المواطن مدير المشروع م/ كريم\nفيلا 904 مساحة 450 نموذج AE\nفيلا 905 مساحة 500 نموذج B'
  );
  assert.equal(multiLineRes?.type, 'multi_tools');
  assert.equal(multiLineRes.calls.length, 2);
  assert.equal(multiLineRes.calls[0].args.property_name, 'فيلا 904');
  assert.equal(multiLineRes.calls[0].args.unit_area, 450);
  assert.equal(multiLineRes.calls[0].args.client_name, 'شركة المواطن');
  assert.equal(multiLineRes.calls[1].args.property_name, 'فيلا 905');
  assert.equal(multiLineRes.calls[1].args.unit_type, 'B');
});

test('does not hijack project queries or expenses/labor', () => {
  const exp = parseNaturalSiteEntries('سجل مصروف 500 ريال رمل فيلا 912');
  assert.notEqual(exp?.name, 'add_project');
  const query = parseNaturalSiteEntries('المشاريع والفلل اللي عندنا كلها');
  assert.equal(query, null);
});

test('step-by-step project wizard is admin-only and produces direct submitCall', () => {
  const forms = createCopilotEntryForms();
  const actor = { chatId: 1001, userId: 1001 };

  // Non-admin blocked
  const denied = forms.handle(actor, '/add_project', { canAddProject: false });
  assert.ok(denied?.text.includes('للمدير فقط'));

  // Admin walks through wizard with skips
  const step1 = forms.handle(actor, '/add_project', { canAddProject: true });
  assert.ok(step1?.text.includes('اسم المشروع'));
  forms.handle(actor, 'فيلا 950', { canAddProject: true });
  forms.handle(actor, 'شركة المواطن', { canAddProject: true });
  // Skip remaining 9 optional steps
  for (let i = 0; i < 9; i++) {
    forms.handle(actor, '⏭️ تخطّي', { canAddProject: true });
  }
  const done = forms.handle(actor, '✅ تجهيز للتأكيد والحفظ', { canAddProject: true });
  assert.equal(done?.submitCall?.name, 'add_project');
  assert.equal(done?.submitCall?.args?.property_name, 'فيلا 950');
  assert.equal(done?.submitCall?.args?.client_name, 'شركة المواطن');
});

test('enforces admin-only RBAC and menu visibility for add_project', () => {
  assert.equal(isWriteCall({ name: 'add_project' }), true);
  assert.equal(isToolAllowed('admin', 'add_project'), true);
  assert.equal(isToolAllowed('accountant', 'add_project'), false);
  assert.equal(isToolAllowed('engineer', 'add_project'), false);
  assert.equal(isToolAllowed('viewer', 'add_project'), false);
  assert.equal(canUseCallback('admin', 'menu:add_project'), true);
  assert.equal(canUseCallback('accountant', 'menu:add_project'), false);

  const adminButtons = buildMainMenuMarkup({ role: 'admin' }).inline_keyboard.flat().map((b) => b.callback_data);
  const accButtons = buildMainMenuMarkup({ role: 'accountant' }).inline_keyboard.flat().map((b) => b.callback_data);
  assert.ok(adminButtons.includes('menu:add_project'));
  assert.ok(!accButtons.includes('menu:add_project'));
});

test('preflight blocks duplicate project and normalizes matching client name', () => {
  const catalog = {
    success: true,
    projects: [{ id: 'p-1', Property: 'فيلا 657', status: 'قيد التنفيذ' }],
    partners: [{ id: 'c-1', name: 'شركة المواطن الدولية', partner_type: 'عميل', is_active: true }],
    boqBudget: [],
    jobOrders: [],
    accounts: [],
    expenses: [],
  };

  const dup = preflightValidateAndResolveWrites(
    [{ name: 'add_project', args: { property_name: 'فيلا 657' } }],
    catalog
  );
  assert.equal(dup.ok, false);
  assert.ok(dup.warningText.includes('مسجّل بالفعل'));

  const ok = preflightValidateAndResolveWrites(
    [{ name: 'add_project', args: { property_name: 'فيلا 912', client_name: 'المواطن' } }],
    catalog
  );
  assert.equal(ok.ok, true);
  assert.equal(ok.calls[0].args.client_name, 'شركة المواطن الدولية');
  const confirmText = formatConfirmationText(ok.calls, { companyLabel: 'فاي تك' });
  assert.ok(confirmText.includes('🏗️ مشروع جديد') && confirmText.includes('فيلا 912'));
});

test('add_project tool auto-generates project_code, links client_id, and scopes company_id', async () => {
  const requests = [];
  const mkRes = (payload) => ({
    ok: true,
    headers: new Headers({ 'content-range': `0-${Math.max(0, payload.length - 1)}/${payload.length}` }),
    json: async () => payload,
  });
  const fetchImpl = async (rawUrl, opts = {}) => {
    const url = String(rawUrl);
    requests.push({ url, method: opts.method || 'GET', body: opts.body ? JSON.parse(opts.body) : null });
    if ((opts.method || 'GET') === 'GET' && url.includes('/projects?')) {
      return mkRes([{ id: 'p1', project_code: 'PRJ-002', Property: 'فيلا 657' }]);
    }
    if ((opts.method || 'GET') === 'GET' && url.includes('/partners?')) {
      return mkRes([{ id: 'client-uuid-1', name: 'شركة المواطن الدولية', partner_type: 'عميل', is_active: true }]);
    }
    if (opts.method === 'POST' && url.endsWith('/projects')) {
      const b = JSON.parse(opts.body);
      return mkRes([{ id: 'new-proj-id', ...b }]);
    }
    return mkRes([]);
  };

  const validCompanyId = '72918f4d-10c3-43a0-884e-2f84f1224335';
  const dummyJwt = `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({ role: 'authenticated', sub: '11111111-1111-4111-8111-111111111111', exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url')}.sig`;
  const tools = createCopilotTools({
    supabaseUrl: 'https://example.supabase.co',
    supabaseKey: 'sb_publishable_test_key',
    accessToken: dummyJwt,
    companyId: validCompanyId,
    fetchImpl,
  });

  const res = await tools.add_project({
    property_name: 'فيلا 912',
    client_name: 'شركة المواطن الدولية',
    unit_type: 'AE',
    unit_area: 450,
    contract_value: 1500000,
    project_manager: 'م/ كريم',
  });

  assert.equal(res.success, true);
  assert.equal(res.created, true);
  assert.equal(res.record.project_code, 'PRJ-003');
  assert.equal(res.record.client_id, 'client-uuid-1');
  const postReq = requests.find((r) => r.method === 'POST');
  assert.equal(postReq.body.company_id, validCompanyId);
  assert.equal(postReq.body.Property, 'فيلا 912');
  assert.equal(postReq.body.project_name, 'فيلا 912');
  assert.equal(postReq.body.status, 'قيد التنفيذ');
});
