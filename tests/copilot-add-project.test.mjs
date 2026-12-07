import test from 'node:test';
import assert from 'node:assert/strict';
import { parseNaturalSiteEntries } from '../scripts/copilot-natural-entries.mjs';
import { createCopilotEntryForms } from '../scripts/copilot-entry-forms.mjs';
import { isToolAllowed, canUseCallback } from '../scripts/copilot-access-control.mjs';
import { buildMainMenuMarkup } from '../scripts/copilot-main-menu.mjs';
import { preflightValidateAndResolveWrites } from '../scripts/copilot-write-preflight.mjs';
import { formatConfirmationText, isWriteCall } from '../scripts/copilot-write-confirm.mjs';
import { createCopilotTools } from '../scripts/copilot-tools.mjs';
import {
  buildFieldSuggestions,
  buildModelTemplates,
  extractModelOptions,
} from '../scripts/copilot-project-templates.mjs';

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
  // Skip unit_type (step 2), unit_area (step 3)
  forms.handle(actor, '⏭️ تخطّي', { canAddProject: true });
  forms.handle(actor, '⏭️ تخطّي', { canAddProject: true });
  forms.handle(actor, 'شركة المواطن', { canAddProject: true });
  // Skip remaining 6 optional steps (no estimated_budget step)
  for (let i = 0; i < 6; i++) {
    forms.handle(actor, '⏭️ تخطّي', { canAddProject: true });
  }
  const done = forms.handle(actor, '✅ تجهيز للتأكيد والحفظ', { canAddProject: true });
  assert.equal(done?.submitCall?.name, 'add_project');
  assert.equal(done?.submitCall?.args?.property_name, 'فيلا 950');
  assert.equal(done?.submitCall?.args?.client_name, 'شركة المواطن');
  assert.equal(done?.submitCall?.args?.estimated_budget, undefined);
});

test('model template suggestions auto-fill similar area and data in 1 click and allow single-field edit', () => {
  const existingProjects = [
    {
      id: 'p-1', Property: 'فيلا 888', unit_type: 'AM', unit_area: 523.27,
      client_name: 'شركة المواطن الدولية', contract_value: 1540, estimated_budget: 1010,
      project_manager: 'م/ كريم', engineer_in_charge: 'م/ فاروق', status: 'قيد التنفيذ',
    },
    {
      id: 'p-2', Property: 'فيلا 623', unit_type: 'AM', unit_area: 523.27,
      client_name: 'شركة المواطن الدولية', contract_value: 3725.89, estimated_budget: 2460,
      project_manager: 'م/ كريم', engineer_in_charge: 'م/ أحمد سعيد', status: 'قيد التنفيذ',
    },
    {
      id: 'p-3', Property: 'فيلا 657', unit_type: 'AE', unit_area: 600.19,
      client_name: 'شركة المواطن الدولية', contract_value: 4201.33, estimated_budget: 3060,
      project_manager: 'م/ كريم', status: 'قيد الدراسة',
    },
  ];

  const models = extractModelOptions(existingProjects);
  assert.deepEqual(models, ['AM', 'AE']);

  const amTemplates = buildModelTemplates(existingProjects, 'AM');
  assert.equal(amTemplates.length, 2);
  assert.equal(amTemplates[0].values.unit_area, 523.27);
  assert.equal(amTemplates[0].values.estimated_budget, undefined);
  assert.ok(!amTemplates[0].label.includes('ميزانية'));
  assert.deepEqual(buildFieldSuggestions(existingProjects, 'unit_area', 'AM'), ['523.27', '600.19']);

  // Wizard flow: pick model AM -> shows matching templates -> select template 1 -> edit engineer -> submit
  const forms = createCopilotEntryForms();
  const actor = { chatId: 2002, userId: 2002 };
  forms.handle(actor, '/add_project', { canAddProject: true, companyProjects: existingProjects });
  const stepModel = forms.handle(actor, 'فيلا 999', { canAddProject: true, companyProjects: existingProjects });
  assert.ok(stepModel.replyMarkup.keyboard.flat().includes('AM'));
  assert.ok(stepModel.replyMarkup.keyboard.flat().includes('AE'));

  const tplPrompt = forms.handle(actor, 'AM', { canAddProject: true, companyProjects: existingProjects });
  assert.ok(tplPrompt.text.includes('نماذج بيانات مشابهة'));
  assert.ok(tplPrompt.text.includes('523.27'));

  const review = forms.handle(actor, amTemplates[0].label, { canAddProject: true, companyProjects: existingProjects });
  assert.ok(review.text.includes('تم نسخ المساحة والبيانات المشابهة'));
  assert.ok(review.text.includes('523.27'));
  assert.ok(review.text.includes('شركة المواطن الدولية'));

  // Edit just the engineer field
  forms.handle(actor, '✏️ تعديل خانة', { canAddProject: true, companyProjects: existingProjects });
  forms.handle(actor, 'المهندس المسؤول بالموقع', { canAddProject: true, companyProjects: existingProjects });
  const updatedReview = forms.handle(actor, 'م/ محمد عميره', { canAddProject: true, companyProjects: existingProjects });
  assert.ok(updatedReview.text.includes('م/ محمد عميره'));

  const finalRes = forms.handle(actor, '✅ تجهيز للتأكيد والحفظ', { canAddProject: true, companyProjects: existingProjects });
  assert.equal(finalRes.submitCall?.name, 'add_project');
  assert.equal(finalRes.submitCall?.args?.property_name, 'فيلا 999');
  assert.equal(finalRes.submitCall?.args?.unit_type, 'AM');
  assert.equal(finalRes.submitCall?.args?.unit_area, 523.27);
  assert.equal(finalRes.submitCall?.args?.client_name, 'شركة المواطن الدولية');
  assert.equal(finalRes.submitCall?.args?.engineer_in_charge, 'م/ محمد عميره');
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

test('interactive budget wizard supports full-villa bundle cloning, single-item presets, and admin-only RBAC', () => {
  assert.equal(isToolAllowed('admin', 'add_boq_budget'), true);
  assert.equal(isToolAllowed('accountant', 'add_boq_budget'), false);
  assert.equal(canUseCallback('admin', 'menu:add_budget'), true);
  assert.equal(canUseCallback('engineer', 'menu:add_budget'), false);

  const adminButtons = buildMainMenuMarkup({ role: 'admin' }).inline_keyboard.flat().map((b) => b.callback_data);
  const engButtons = buildMainMenuMarkup({ role: 'engineer' }).inline_keyboard.flat().map((b) => b.callback_data);
  assert.ok(adminButtons.includes('menu:add_budget'));
  assert.ok(!engButtons.includes('menu:add_budget'));

  const budgetCatalog = {
    projects: [
      { id: 'p-new', Property: 'فيلا 602', unit_type: 'AM', unit_area: 532.27 },
      { id: 'p-am', Property: 'فيلا 658', unit_type: 'AM', unit_area: 523.27 },
      { id: 'p-ae', Property: 'فيلا 657', unit_type: 'AE', unit_area: 600.19 },
    ],
    boqBudgets: [
      {
        id: 'b-1', project_id: 'p-am', Property: 'فيلا 658', item_type: 'فرعي',
        work_item: 'تأسيس حوائط وأسقف دهان (3 سكينة معجون)', main_category: 'أعمال التشطيبات',
        unit: 'م2', contract_quantity: 523.27, unit_contract_price: 6, retention_percentage: 10,
        estimated_labor_cost: 1120, estimated_material_cost: 875, estimated_subcontractor_cost: 0, estimated_expenses_cost: 175,
      },
      {
        id: 'b-2', project_id: 'p-am', Property: 'فيلا 658', item_type: 'فرعي',
        work_item: 'أعمال تقفيل مساطر', main_category: 'أعمال التشطيبات',
        unit: 'مقطوعية', contract_quantity: 523.27, unit_contract_price: 1, retention_percentage: 10,
        estimated_labor_cost: 0, estimated_material_cost: 0, estimated_subcontractor_cost: 435, estimated_expenses_cost: 0,
      },
    ],
    boqItems: [],
  };

  const forms = createCopilotEntryForms();
  const actor = { chatId: 3003, userId: 3003 };
  // Non-admin blocked
  const denied = forms.handle(actor, '/add_budget', { canAddProject: false, budgetCatalog });
  assert.ok(denied.text.includes('للمدير فقط'));

  // Admin starts budget wizard -> picks فيلا 602 (AM) -> gets فيلا 658 [AM] bundle first -> picks bundle!
  const step1 = forms.handle(actor, '/add_budget', { canAddProject: true, budgetCatalog });
  assert.ok(step1.replyMarkup.keyboard.flat().includes('فيلا 602 (AM)'));
  const tplStep = forms.handle(actor, 'فيلا 602 (AM)', { canAddProject: true, budgetCatalog });
  assert.ok(tplStep.text.includes('كامل ميزانية فيلا 658'));
  const bundleLabel = tplStep.replyMarkup.keyboard[0][0];
  assert.ok(bundleLabel.startsWith('📦'));

  const bundleRes = forms.handle(actor, bundleLabel, { canAddProject: true, budgetCatalog });
  assert.equal(Array.isArray(bundleRes.submitCalls), true);
  assert.equal(bundleRes.submitCalls.length, 2);
  assert.equal(bundleRes.submitCalls[0].name, 'add_boq_budget');
  assert.equal(bundleRes.submitCalls[0].args.site_ref, 'فيلا 602');
  assert.equal(bundleRes.submitCalls[0].args.estimated_labor_cost, 1120);
  assert.equal(bundleRes.submitCalls[1].args.estimated_subcontractor_cost, 435);
});

test('add_boq_budget tool creates missing parent phase and inserts sub-item with company scope', async () => {
  const validCompanyId = '72918f4d-10c3-43a0-884e-2f84f1224335';
  const dummyJwt = `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({ role: 'authenticated', sub: '11111111-1111-4111-8111-111111111111', exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url')}.sig`;
  const posts = [];
  const mkRes = (payload) => ({
    ok: true,
    headers: new Headers({ 'content-range': `0-${Math.max(0, payload.length - 1)}/${payload.length}` }),
    json: async () => payload,
  });
  const fetchImpl = async (rawUrl, opts = {}) => {
    const url = String(rawUrl);
    if ((opts.method || 'GET') === 'GET' && url.includes('/projects?')) {
      return mkRes([{ id: 'proj-602', Property: 'فيلا 602', unit_type: 'AM', unit_area: 532.27 }]);
    }
    if ((opts.method || 'GET') === 'GET' && url.includes('/boq_budget?')) {
      return mkRes([]);
    }
    if ((opts.method || 'GET') === 'GET' && url.includes('/boq_items?')) {
      return mkRes([{ id: 'item-paint', item_name: 'تأسيس حوائط وأسقف دهان (3 سكينة معجون)', main_category: 'أعمال التشطيبات', sub_category: 'دهانات', unit_of_measure: 'م2' }]);
    }
    if (opts.method === 'POST' && url.endsWith('/boq_budget')) {
      const b = JSON.parse(opts.body);
      posts.push(b);
      return mkRes([{ id: b.item_type === 'رئيسي' ? 'phase-uuid-1' : 'sub-uuid-1', budget_code: 'BGT-1099', ...b }]);
    }
    return mkRes([]);
  };

  const tools = createCopilotTools({
    supabaseUrl: 'https://example.supabase.co',
    supabaseKey: 'sb_publishable_test_key',
    accessToken: dummyJwt,
    companyId: validCompanyId,
    fetchImpl,
  });

  const res = await tools.add_boq_budget({
    site_ref: 'فيلا 602',
    work_item: 'تأسيس حوائط وأسقف دهان',
    contract_quantity: 532.27,
    unit_contract_price: 6,
    retention_percentage: 10,
    estimated_labor_cost: 1120,
    estimated_material_cost: 875,
    estimated_expenses_cost: 175,
  });

  assert.equal(res.success, true);
  assert.equal(res.created, true);
  assert.equal(posts.length, 2);
  assert.equal(posts[0].item_type, 'رئيسي');
  assert.equal(posts[1].item_type, 'فرعي');
  assert.equal(posts[1].parent_id, 'phase-uuid-1');
  assert.equal(posts[1].boq_item_id, 'item-paint');
  assert.equal(posts[1].company_id, validCompanyId);
  assert.equal(res.record.total_estimated_budget, 2170);
});
