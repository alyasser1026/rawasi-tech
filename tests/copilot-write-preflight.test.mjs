import test from 'node:test';
import assert from 'node:assert/strict';
import {
  preflightValidateAndResolveWrites,
  createPendingLaborSelections,
  buildSelectionPromptView,
  resolveLaborPickerCallback,
} from '../scripts/copilot-write-preflight.mjs';
import { canUseCallback, callbackLevel } from '../scripts/copilot-access-control.mjs';

const CHART = [
  { id: 'acc-122', code: '122', name: 'الخزينة الرئيسية' },
  { id: 'acc-125', code: '125', name: 'عُهد الموظفين والمواقع' },
  { id: 'acc-129', code: '129', name: 'البنوك' },
  { id: 'acc-211', code: '211', name: 'الموردين (مواد بناء)' },
  { id: 'acc-212', code: '212', name: 'التزام مقاولي الباطن' },
  { id: 'acc-216', code: '216', name: 'رواتب وأجور مستحقة' },
  { id: 'acc-219', code: '219', name: 'التزامات اخرى' },
  { id: 'acc-511', code: '511', name: 'تكلفة مواد وخامات مباشرة' },
  { id: 'acc-512', code: '512', name: 'أجور ومرتبات عمالة الموقع' },
  { id: 'acc-516', code: '516', name: 'إعاشة وطعام عمالة' },
];

const PROJECTS = [
  { id: 'proj-657', Property: 'فيلا 657 (قيد الدراسة)', project_name: 'فيلا 657', project_code: 'V657', status: 'قيد التنفيذ' },
  { id: 'proj-658', Property: 'فيلا 658 (قيد التنفيذ)', project_name: 'فيلا 658', project_code: 'V658', status: 'قيد التنفيذ' },
];

const PARTNERS = [
  { id: 'p-1', name: 'محمد عادل', partner_type: 'عامل يومية', job_role: 'فني دهانات (يومية: 170 ر.س)', is_active: true },
  { id: 'p-2', name: 'أحمد رضا', partner_type: 'عامل يومية', job_role: 'فني دهانات (يومية: 170 ر.س)', is_active: true },
  { id: 'p-3', name: 'حبيشة سالم', partner_type: 'عامل يومية', job_role: 'صنايعي جبس', is_active: true },
  { id: 'p-4', name: 'حسام علي', partner_type: 'عامل يومية', job_role: 'فني جبس', is_active: true },
  { id: 'p-5', name: 'حسام محمود', partner_type: 'عامل يومية', job_role: 'مساعد', is_active: true },
  { id: 'p-6', name: 'شركة النور للمقاولات', partner_type: 'مقاول', job_role: 'مقاول دهانات', is_active: true },
  { id: 'p-7', name: 'مؤسسة الأمل للخامات', partner_type: 'مورد', job_role: 'توريد خامات', is_active: true },
];

const BOQ_BUDGET = [
  { id: 'boq-657-cat', project_id: 'proj-657', work_item: 'أعمال التشطيبات', unit: 'م2' },
  {
    id: 'boq-657-paint',
    project_id: 'proj-657',
    work_item: 'تأسيس حوائط وأسقف دهان (3 سكينة معجون) / Wall & ceiling paint foundation (3 putty coats)',
    unit: 'م2',
  },
  { id: 'boq-657-multi', project_id: 'proj-657', work_item: 'تركيب بلاط أرضيات بورسلين', unit: 'م2' },
  { id: 'boq-658-gypsum', project_id: 'proj-658', work_item: 'تقفيل ومعالجة فواصل الأسقف المعلقة', unit: 'م2' },
];

const JOB_ORDERS = [
  {
    id: 'jo-0009',
    order_number: 'JO-2026-0009',
    project_id: 'proj-657',
    boq_budget_id: 'boq-657-paint',
    status: 'مسودة',
    contractor_id: null,
    executor_type: 'تنفيذ ذاتي',
  },
  {
    id: 'jo-0005',
    order_number: 'JO-2026-0005',
    project_id: 'proj-657',
    boq_budget_id: 'boq-657-paint',
    status: 'مكتمل',
    contractor_id: 'p-6',
    executor_type: 'مقاول باطن',
  },
  {
    id: 'jo-0010',
    order_number: 'JO-2026-0010',
    project_id: 'proj-658',
    boq_budget_id: 'boq-658-gypsum',
    status: 'جاري التنفيذ',
    contractor_id: 'p-6',
    executor_type: 'مقاول باطن',
  },
  {
    id: 'jo-tile-1',
    order_number: 'JO-2026-0021',
    project_id: 'proj-657',
    boq_budget_id: 'boq-657-multi',
    status: 'جاري التنفيذ',
    contractor_id: 'p-6',
    executor_type: 'مقاول باطن',
  },
  {
    id: 'jo-tile-2',
    order_number: 'JO-2026-0022',
    project_id: 'proj-657',
    boq_budget_id: 'boq-657-multi',
    status: 'جاري التنفيذ',
    contractor_id: null,
    executor_type: 'تنفيذ ذاتي',
  },
];

const HISTORICAL_EXPENSES = [
  { description: 'فطار + غداء', main_category: 'إعاشة وتغذية', creditor_account: 'إعاشة وطعام عمالة', payment_account: 'التزامات اخرى' },
];

const CATALOG = {
  success: true,
  projects: PROJECTS,
  partners: PARTNERS,
  boqBudget: BOQ_BUDGET,
  jobOrders: JOB_ORDERS,
  accounts: CHART,
  historicalExpenses: HISTORICAL_EXPENSES,
  materialItems: [],
  latestLaborWagesByPartner: { 'p-3': 180 },
};

test('stops immediately with clear warning for unregistered worker and shows registration hint', () => {
  const res = preflightValidateAndResolveWrites(
    [{ name: 'add_labor_daily_log_draft', args: { worker_name: 'مصطفى غير مسجل', site_ref: 'فيلا 657', work_date: '2026-11-28' } }],
    CATALOG
  );
  assert.equal(res.ok, false);
  assert.equal(res.status, 'blocked');
  assert.match(res.warningText, /مصطفى غير مسجل/);
  assert.match(res.warningText, /partners/);
  assert.match(res.warningText, /اضافة عامل مصطفى غير مسجل/);
});

test('stops on ambiguous worker first name and lists matching registered names', () => {
  const res = preflightValidateAndResolveWrites(
    [{ name: 'add_labor_daily_log_draft', args: { worker_name: 'حسام', site_ref: 'فيلا 657', work_date: '2026-11-28' } }],
    CATALOG
  );
  assert.equal(res.ok, false);
  assert.match(res.warningText, /حسام علي/);
  assert.match(res.warningText, /حسام محمود/);
});

test('prevents partial digit villa matching (65 must NOT match 657) and warns on unregistered villa', () => {
  const res65 = preflightValidateAndResolveWrites(
    [{ name: 'add_labor_daily_log_draft', args: { worker_name: 'محمد عادل', site_ref: 'فيلا 65', work_date: '2026-11-28' } }],
    CATALOG
  );
  assert.equal(res65.ok, false);
  assert.match(res65.warningText, /فيلا 65/);
  assert.match(res65.warningText, /projects/);

  const res999 = preflightValidateAndResolveWrites(
    [
      { name: 'add_labor_daily_log_draft', args: { worker_name: 'محمد عادل', site_ref: 'فيلا 999', work_date: '2026-11-28' } },
      { name: 'add_labor_daily_log_draft', args: { worker_name: 'أحمد رضا', site_ref: 'فيلا 999', work_date: '2026-11-28' } },
    ],
    CATALOG
  );
  assert.equal(res999.ok, false);
  assert.equal(res999.errors.length, 1, 'deduplicates identical villa error across workers');
});

test('stops on unregistered explicit BOQ item, completed/missing job order, unregistered expense payee, and bad journal account', () => {
  const res = preflightValidateAndResolveWrites(
    [
      { name: 'add_labor_daily_log_draft', args: { worker_name: 'محمد عادل', site_ref: 'فيلا 657', work_item: 'بند وهمي غير موجود', work_date: '2026-11-28' } },
      { name: 'add_labor_daily_log_draft', args: { worker_name: 'أحمد رضا', site_ref: 'فيلا 657', job_order: 'JO-2026-0005', work_date: '2026-11-28' } },
      { name: 'add_expense_draft', args: { description: 'رمل', total_price: 500, payee_name: 'شركة الوهم للتوريدات' } },
      { name: 'add_journal_entry_draft', args: { description: 'قيد', amount: 100, debit_account: '9999', credit_account: '122' } },
    ],
    CATALOG
  );
  assert.equal(res.ok, false);
  assert.equal(res.errors.length, 4);
  assert.match(res.warningText, /بند وهمي غير موجود/);
  assert.match(res.warningText, /مكتمل/);
  assert.match(res.warningText, /شركة الوهم للتوريدات/);
  assert.match(res.warningText, /9999/);
});

test('fails closed when catalog fetch is unavailable', () => {
  const res = preflightValidateAndResolveWrites(
    [{ name: 'add_labor_daily_log_draft', args: { worker_name: 'محمد عادل', site_ref: 'فيلا 657' } }],
    { success: false }
  );
  assert.equal(res.ok, false);
  assert.match(res.warningText, /تعذّر التحقق/);
});

test('prompts for BOQ item (active JO items sorted first) then auto-links single active JO into ready state', () => {
  const pre = preflightValidateAndResolveWrites(
    [{ name: 'add_labor_daily_log_draft', args: { worker_name: 'للعامل حبيشة سالم', site_ref: '657', work_date: '2026-11-25' } }],
    CATALOG
  );
  assert.equal(pre.ok, true);
  assert.equal(pre.status, 'needs_boq_pick');
  assert.equal(pre.calls[0].args.worker_name, 'حبيشة سالم');
  assert.equal(pre.calls[0].args.daily_wage, 180, 'auto-filled from latest labor log');
  assert.equal(pre.calls[0].args.debit_account, '512 - أجور ومرتبات عمالة الموقع');
  assert.equal(pre.calls[0].args.credit_account, '216 - رواتب وأجور مستحقة');

  // Active-JO items come before 0-JO items ('أعمال التشطيبات')
  const opts = pre.boqPrompts[0].options;
  assert.equal(opts[0].boq_id, 'boq-657-paint');
  assert.equal(opts[0].activeJobOrders.length, 1);
  assert.equal(opts[0].activeJobOrders[0].order_number, 'JO-2026-0009');
  assert.equal(opts[opts.length - 1].boq_id, 'boq-657-cat');

  const store = createPendingLaborSelections({ newId: () => '0123456789abcdef' });
  const session = store.create({
    chatId: 100,
    userId: 1,
    companyId: 'c1',
    calls: pre.calls,
    boqPrompts: pre.boqPrompts,
    joPrompts: pre.joPrompts,
  });
  const view = buildSelectionPromptView(session, { companyLabel: 'فاي تك' });
  assert.match(view.text, /حبيشة سالم/);
  assert.match(view.replyMarkup.inline_keyboard[0][0].text, /\[JO-2026-0009\]/);
  const cbData = view.replyMarkup.inline_keyboard[0][0].callback_data;
  assert.ok(Buffer.byteLength(cbData, 'utf8') <= 64);
  assert.deepEqual(resolveLaborPickerCallback(cbData), { kind: 'boq', action: 'pick', id: '0123456789abcdef', index: 0 });

  // Pick index 0 (single active JO JO-2026-0009)
  const picked = store.applyBoqPick({ id: session.id, chatId: 100, userId: 1, companyId: 'c1', optionIndex: 0 });
  assert.equal(picked.status, 'ready');
  assert.equal(picked.linkedJo.order_number, 'JO-2026-0009');
  assert.equal(picked.calls[0].args.work_item, BOQ_BUDGET[1].work_item);
  assert.equal(picked.calls[0].args.job_order, 'JO-2026-0009');
});

test('stops and warns when user picks a BOQ item with 0 active/draft job orders', () => {
  const pre = preflightValidateAndResolveWrites(
    [{ name: 'add_labor_daily_log_draft', args: { worker_name: 'محمد عادل', site_ref: 'فيلا 657', work_date: '2026-11-28' } }],
    CATALOG
  );
  const store = createPendingLaborSelections();
  const session = store.create({ chatId: 10, userId: 2, companyId: 'c1', calls: pre.calls, boqPrompts: pre.boqPrompts, joPrompts: pre.joPrompts });
  const zeroJoIndex = session.currentBoqPrompt.options.findIndex(o => o.activeJobOrders.length === 0);
  assert.ok(zeroJoIndex >= 0);

  const res = store.applyBoqPick({ id: session.id, chatId: 10, userId: 2, companyId: 'c1', optionIndex: zeroJoIndex });
  assert.equal(res.status, 'no_job_order');
  assert.match(res.warningText, /لا يملك أمر شغل نشط/);
  assert.equal(store.size(), 0);
});

test('prompts Job Order picker when selected BOQ item has >1 active job orders, then finalizes on JO pick', () => {
  const pre = preflightValidateAndResolveWrites(
    [{ name: 'add_labor_daily_log_draft', args: { worker_name: 'محمد عادل', site_ref: 'فيلا 657', work_date: '2026-11-28' } }],
    CATALOG
  );
  const store = createPendingLaborSelections();
  const session = store.create({ chatId: 10, userId: 2, companyId: 'c1', calls: pre.calls, boqPrompts: pre.boqPrompts, joPrompts: pre.joPrompts });
  const multiIdx = session.currentBoqPrompt.options.findIndex(o => o.boq_id === 'boq-657-multi');
  assert.ok(multiIdx >= 0);

  const step1 = store.applyBoqPick({ id: session.id, chatId: 10, userId: 2, companyId: 'c1', optionIndex: multiIdx });
  assert.equal(step1.status, 'next_prompt');
  assert.equal(step1.session.step, 'jo');
  const joView = buildSelectionPromptView(step1.session);
  assert.match(joView.replyMarkup.inline_keyboard[0][0].callback_data, /^ljo:/);
  assert.match(joView.replyMarkup.inline_keyboard[0][0].text, /JO-2026-0021/);

  const step2 = store.applyJoPick({ id: session.id, chatId: 10, userId: 2, companyId: 'c1', optionIndex: 1 });
  assert.equal(step2.status, 'ready');
  assert.equal(step2.calls[0].args.work_item, 'تركيب بلاط أرضيات بورسلين');
  assert.equal(step2.calls[0].args.job_order, 'JO-2026-0022');
});

test('steps through multi-villa + mixed expenses batch, resolving each villa BOQ & JO while keeping classified expenses', () => {
  const batch = [
    { name: 'add_labor_daily_log_draft', args: { worker_name: 'محمد عادل', site_ref: 'فيلا 657', daily_wage: 170, work_date: '2026-11-25' } },
    { name: 'add_labor_daily_log_draft', args: { worker_name: 'أحمد رضا', site_ref: 'فيلا 657', daily_wage: 170, work_date: '2026-11-25' } },
    { name: 'add_labor_daily_log_draft', args: { worker_name: 'حبيشة سالم', site_ref: 'فيلا 658', work_date: '2026-11-25' } },
    { name: 'add_expense_draft', args: { description: 'فطار وغداء للعمال', total_price: 43, exp_date: '2026-11-25' } },
  ];
  const pre = preflightValidateAndResolveWrites(batch, CATALOG);
  assert.equal(pre.ok, true);
  assert.equal(pre.status, 'needs_boq_pick');
  assert.equal(pre.boqPrompts.length, 2);
  assert.equal(pre.calls[3].args.creditor_account, '516 - إعاشة وطعام عمالة');
  assert.equal(pre.calls[3].args.payment_account, '219 - التزامات اخرى');

  const store = createPendingLaborSelections();
  const s = store.create({ chatId: 77, userId: 9, companyId: 'c1', calls: pre.calls, boqPrompts: pre.boqPrompts, joPrompts: pre.joPrompts });

  // Villa 657 -> paint foundation -> JO-2026-0009
  const s1 = store.applyBoqPick({ id: s.id, chatId: 77, userId: 9, companyId: 'c1', optionIndex: 0 });
  assert.equal(s1.status, 'next_prompt');
  assert.equal(s1.linkedJo.order_number, 'JO-2026-0009');
  assert.equal(s1.session.currentBoqPrompt.siteRef, 'فيلا 658 (قيد التنفيذ)');

  // Villa 658 -> gypsum joints -> JO-2026-0010
  const s2 = store.applyBoqPick({ id: s.id, chatId: 77, userId: 9, companyId: 'c1', optionIndex: 0 });
  assert.equal(s2.status, 'ready');
  assert.equal(s2.calls[0].args.job_order, 'JO-2026-0009');
  assert.equal(s2.calls[1].args.job_order, 'JO-2026-0009');
  assert.equal(s2.calls[2].args.job_order, 'JO-2026-0010');
  assert.equal(s2.calls[3].args.creditor_account, '516 - إعاشة وطعام عمالة');
});

test('explicit work_item skips BOQ picker and auto-links active JO; explicit job_order auto-fills linked work_item', () => {
  const withWorkItem = preflightValidateAndResolveWrites(
    [{ name: 'add_labor_daily_log_draft', args: { worker_name: 'محمد عادل', site_ref: 'فيلا 657', work_item: 'تأسيس حوائط وأسقف دهان', work_date: '2026-11-28' } }],
    CATALOG
  );
  assert.equal(withWorkItem.ok, true);
  assert.equal(withWorkItem.status, 'ready');
  assert.equal(withWorkItem.calls[0].args.work_item, BOQ_BUDGET[1].work_item);
  assert.equal(withWorkItem.calls[0].args.job_order, 'JO-2026-0009');

  const withJobOrder = preflightValidateAndResolveWrites(
    [{ name: 'add_labor_daily_log_draft', args: { worker_name: 'حبيشة سالم', site_ref: 'فيلا 658', job_order: 'JO-2026-0010', work_date: '2026-11-28' } }],
    CATALOG
  );
  assert.equal(withJobOrder.ok, true);
  assert.equal(withJobOrder.status, 'ready');
  assert.equal(withJobOrder.calls[0].args.work_item, 'تقفيل ومعالجة فواصل الأسقف المعلقة');
  assert.equal(withJobOrder.calls[0].args.job_order, 'JO-2026-0010');
});

test('picker security: wrong_user does not consume session, expiry, company_changed, and cancel work', () => {
  let now = 1000;
  const store = createPendingLaborSelections({ ttlMs: 5000, now: () => now });
  const pre = preflightValidateAndResolveWrites(
    [{ name: 'add_labor_daily_log_draft', args: { worker_name: 'محمد عادل', site_ref: 'فيلا 657' } }],
    CATALOG
  );
  const s = store.create({ chatId: 1, userId: 10, companyId: 'c1', calls: pre.calls, boqPrompts: pre.boqPrompts, joPrompts: [] });

  assert.equal(store.applyBoqPick({ id: s.id, chatId: 1, userId: 99, companyId: 'c1', optionIndex: 0 }).status, 'wrong_user');
  assert.equal(store.size(), 1);
  assert.equal(store.applyBoqPick({ id: s.id, chatId: 1, userId: 10, companyId: 'c2', optionIndex: 0 }).status, 'company_changed');
  assert.equal(store.size(), 0);

  const s2 = store.create({ chatId: 1, userId: 10, companyId: 'c1', calls: pre.calls, boqPrompts: pre.boqPrompts, joPrompts: [] });
  now = 7000;
  assert.equal(store.applyBoqPick({ id: s2.id, chatId: 1, userId: 10, companyId: 'c1', optionIndex: 0 }).status, 'expired');

  const s3 = store.create({ chatId: 1, userId: 10, companyId: 'c1', calls: pre.calls, boqPrompts: pre.boqPrompts, joPrompts: [] });
  assert.equal(store.cancel({ id: s3.id, chatId: 1, userId: 10 }).status, 'ok');
  assert.equal(store.size(), 0);
});

test('access control authorizes lboq: and ljo: callbacks for writers and blocks viewer', () => {
  assert.equal(callbackLevel('lboq:0123456789abcdef:0'), 'write');
  assert.equal(callbackLevel('ljo:0123456789abcdef:1'), 'write');
  for (const role of ['admin', 'accountant', 'engineer']) {
    assert.equal(canUseCallback(role, 'lboq:0123456789abcdef:0'), true);
    assert.equal(canUseCallback(role, 'ljo:x:0123456789abcdef'), true);
  }
  assert.equal(canUseCallback('viewer', 'lboq:0123456789abcdef:0'), false);
  assert.equal(canUseCallback(null, 'ljo:0123456789abcdef:0'), false);
});

test('payment voucher preflight resolves worker (216/122 or 129) and contractor (212/122), attached-ل names, and blocks unknown payees', () => {
  const res = preflightValidateAndResolveWrites(
    [
      { name: 'add_payment_voucher_draft', args: { payee_name: 'لمحمد عادل', amount: 850, payment_method: 'نقدي', date: '2026-11-26' } },
      { name: 'add_payment_voucher_draft', args: { payee_name: 'أحمد رضا', amount: 300, payment_method: 'تحويل بنكي', date: '2026-11-26' } },
      { name: 'add_payment_voucher_draft', args: { payee_name: 'شركة النور للمقاولات', amount: 1000, payment_method: 'نقدي', site_ref: 'فيلا 657', date: '2026-11-26' } },
    ],
    CATALOG
  );
  assert.equal(res.ok, true);
  assert.equal(res.status, 'ready');
  assert.equal(res.calls[0].args.payee_name, 'محمد عادل');
  assert.equal(res.calls[0].args.debit_account, '216 - رواتب وأجور مستحقة');
  assert.equal(res.calls[0].args.credit_account, '122 - الخزينة الرئيسية');
  assert.equal(res.calls[1].args.debit_account, '216 - رواتب وأجور مستحقة');
  assert.equal(res.calls[1].args.credit_account, '129 - البنوك');
  assert.equal(res.calls[2].args.debit_account, '212 - التزام مقاولي الباطن');
  assert.equal(res.calls[2].args.credit_account, '122 - الخزينة الرئيسية');

  const blocked = preflightValidateAndResolveWrites(
    [{ name: 'add_payment_voucher_draft', args: { payee_name: 'عامل غير مسجل', amount: 200, date: '2026-11-26' } }],
    CATALOG
  );
  assert.equal(blocked.ok, false);
  assert.match(blocked.warningText, /عامل غير مسجل|غير مسجل/);
});
