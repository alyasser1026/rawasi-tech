import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyExpenseWithHistory,
  resolveLaborAccounts,
  buildAccountingContextSummary,
  toWesternDigits,
} from '../scripts/copilot-accounting-classifier.mjs';
import {
  extractArabicDate,
  normalizeFlexibleDateToken,
  parseNaturalSiteEntries,
} from '../scripts/copilot-natural-entries.mjs';
import { runEnabledCopilotTool } from '../scripts/copilot-tool-policy.mjs';

const CHART_OF_ACCOUNTS = [
  { id: 'acc-111', code: '111', name: 'العدد و الآلات والمعدات و الادوات' },
  { id: 'acc-122', code: '122', name: 'الخزينة الرئيسية' },
  { id: 'acc-125', code: '125', name: 'عُهد الموظفين والمواقع' },
  { id: 'acc-129', code: '129', name: 'البنوك' },
  { id: 'acc-1291', code: '1291', name: 'بنك الراجحي' },
  { id: 'acc-211', code: '211', name: 'الموردين (مواد بناء)' },
  { id: 'acc-216', code: '216', name: 'رواتب وأجور مستحقة' },
  { id: 'acc-218', code: '218', name: 'إيجارات آجلة (سكن + انترنت)' },
  { id: 'acc-219', code: '219', name: 'التزامات اخرى' },
  { id: 'acc-511', code: '511', name: 'تكلفة مواد وخامات مباشرة' },
  { id: 'acc-512', code: '512', name: 'أجور ومرتبات عمالة الموقع' },
  { id: 'acc-514', code: '514', name: 'إيجار معدات ووقود وزيوت' },
  { id: 'acc-516', code: '516', name: 'إعاشة وطعام عمالة' },
  { id: 'acc-517', code: '517', name: 'انتقالات ومشالات' },
  { id: 'acc-518', code: '518', name: 'أدوات ومهمات صغيرة' },
  { id: 'acc-519', code: '519', name: 'تكاليف السكن و الانترنت' },
  { id: 'acc-520', code: '520', name: 'مصروفات صيانة وإصلاحات' },
];

const HISTORICAL_EXPENSES = [
  { description: 'فطار + غداء', main_category: 'إعاشة وتغذية', creditor_account: 'إعاشة وطعام عمالة', payment_account: 'التزامات اخرى' },
  { description: 'شاي و سكر و ماء', main_category: 'إعاشة وتغذية', creditor_account: 'إعاشة وطعام عمالة', payment_account: 'التزامات اخرى' },
  { description: 'مواصلات عمال المنفوحه', main_category: 'محروقات وانتقالات', creditor_account: 'انتقالات ومشالات', payment_account: 'التزامات اخرى' },
  { description: 'اكرامية نجارين', main_category: 'عمولات وبقشيش', creditor_account: 'أدوات ومهمات صغيرة', payment_account: 'التزامات اخرى' },
  { description: 'سطل + صاروخ + ميكسر', main_category: 'عدد ومعدات', creditor_account: 'العدد و الآلات والمعدات و الادوات', payment_account: 'التزامات اخرى' },
];

const MATERIAL_ITEMS = [
  { item_code: 'MAT-007', item_name: 'بستلة توباز', main_category: 'دهان مقاوم للبكتيريا اسقف', default_unit: 'بستلة' },
  { item_code: 'MAT-010', item_name: 'بستلة همبل فيلر', main_category: 'معجون خارجي', default_unit: 'بستلة' },
];

test('Accounting Classifier: matches company historical expenses, catalog items, and payment overrides', () => {
  const food = classifyExpenseWithHistory({
    description: 'فطار وغداء للعمال',
    accounts: CHART_OF_ACCOUNTS,
    historicalExpenses: HISTORICAL_EXPENSES,
    materialItems: MATERIAL_ITEMS,
  });
  assert.equal(food.source, 'history');
  assert.equal(food.mainCategory, 'إعاشة وتغذية');
  assert.equal(food.debitAcc.code, '516');
  assert.equal(food.creditAcc.code, '219');

  const transport = classifyExpenseWithHistory({
    description: 'مواصلات',
    accounts: CHART_OF_ACCOUNTS,
    historicalExpenses: HISTORICAL_EXPENSES,
  });
  assert.equal(transport.debitAcc.code, '517');
  assert.equal(transport.creditAcc.code, '219');

  const tips = classifyExpenseWithHistory({
    description: 'اكرامية خلاطة',
    accounts: CHART_OF_ACCOUNTS,
    historicalExpenses: HISTORICAL_EXPENSES,
  });
  assert.equal(tips.debitAcc.code, '518');
  assert.equal(tips.creditAcc.code, '219');

  const material = classifyExpenseWithHistory({
    description: 'شراء بستلة توباز',
    accounts: CHART_OF_ACCOUNTS,
    historicalExpenses: HISTORICAL_EXPENSES,
    materialItems: MATERIAL_ITEMS,
  });
  assert.equal(material.source, 'material_catalog');
  assert.equal(material.debitAcc.code, '511');
  assert.equal(material.creditAcc.code, '211');

  const custody = classifyExpenseWithHistory({
    description: 'تيب ومسامير عهدة',
    accounts: CHART_OF_ACCOUNTS,
    historicalExpenses: HISTORICAL_EXPENSES,
  });
  assert.equal(custody.paymentMethod, 'عهدة');
  assert.equal(custody.creditAcc.code, '125');

  const bank = classifyExpenseWithHistory({
    description: 'اسمنت 500 تحويل بنكي الراجحي',
    accounts: CHART_OF_ACCOUNTS,
  });
  assert.equal(bank.paymentMethod, 'تحويل بنكي');
  assert.equal(bank.creditAcc.code, '1291');

  const cashMat = classifyExpenseWithHistory({
    description: 'اسمنت',
    paymentMethod: 'كاش',
    accounts: CHART_OF_ACCOUNTS,
  });
  assert.equal(cashMat.isPaid, true);
  assert.equal(cashMat.debitAcc.code, '511');
  assert.equal(cashMat.creditAcc.code, '211');

  const summary = buildAccountingContextSummary(CHART_OF_ACCOUNTS, HISTORICAL_EXPENSES, MATERIAL_ITEMS);
  assert.match(summary, /516/);
  assert.match(summary, /219/);
  assert.match(summary, /MAT-007/);
});

test('Labor Accounts: defaults to 512 debit and 216 credit (accrued wages)', () => {
  const def = resolveLaborAccounts(CHART_OF_ACCOUNTS);
  assert.equal(def.debitAcc.code, '512');
  assert.equal(def.creditAcc.code, '216');

  const cashOverride = resolveLaborAccounts(CHART_OF_ACCOUNTS, { paymentMethod: 'كاش' });
  assert.equal(cashOverride.debitAcc.code, '512');
  assert.equal(cashOverride.creditAcc.code, '122');
});

test('Flexible Arabic date extraction and validation', () => {
  const refNow = new Date('2026-11-28T10:00:00Z');
  assert.equal(toWesternDigits('٢٥/١١/٢٠٢٦'), '25/11/2026');
  assert.equal(normalizeFlexibleDateToken('٢٥/١١/٢٠٢٦', refNow), '2026-11-25');
  assert.equal(normalizeFlexibleDateToken('25/11', refNow), '2026-11-25');
  assert.equal(normalizeFlexibleDateToken('2026-02-30', refNow), null);
  assert.equal(extractArabicDate('بتاريخ ٢٤/١١/٢٠٢٦ فيلا 657', refNow)?.date, '2026-11-24');
  assert.equal(extractArabicDate('اول امبارح فيلا 657', refNow)?.date, '2026-11-26');
});

test('Natural Parser: worker additions, multi-villa labor with/without wages, batch expenses, and mixed entries', () => {
  const refNow = new Date('2026-11-28T10:00:00Z');

  // 1) Add single worker
  const singleWorker = parseNaturalSiteEntries('اضافة عامل محمد حسن سباك 200 رقم 01012345678', refNow);
  assert.equal(singleWorker.name, 'add_partner');
  assert.equal(singleWorker.args.name, 'محمد حسن');
  assert.equal(singleWorker.args.job_role, 'سباك');
  assert.equal(singleWorker.args.daily_wage, 200);
  assert.equal(singleWorker.args.phone, '01012345678');

  // 2) Date + Villa + Workers with Arabic digits
  const laborBlock = parseNaturalSiteEntries('بتاريخ ٢٥/١١/٢٠٢٦\nفيلا 657\nمحمد عادل ١٧٠\nأحمد رضا 170', refNow);
  assert.equal(laborBlock.type, 'multi_tools');
  assert.equal(laborBlock.calls.length, 2);
  assert.deepEqual(laborBlock.calls[0].args, {
    worker_name: 'محمد عادل',
    daily_wage: 170,
    site_ref: 'فيلا 657',
    work_date: '2026-11-25',
  });
  assert.deepEqual(laborBlock.calls[1].args, {
    worker_name: 'أحمد رضا',
    daily_wage: 170,
    site_ref: 'فيلا 657',
    work_date: '2026-11-25',
  });

  // 3) Workers listed WITHOUT wages
  const laborNoWages = parseNaturalSiteEntries('امبارح فيلا 658 اشتغل فيها محمد ابراهيم وأحمد رضا ومحمد عادل', refNow);
  assert.equal(laborNoWages.type, 'multi_tools');
  assert.equal(laborNoWages.calls.length, 3);
  assert.deepEqual(
    laborNoWages.calls.map(c => c.args.worker_name),
    ['محمد ابراهيم', 'أحمد رضا', 'محمد عادل']
  );
  assert.equal(laborNoWages.calls[0].args.site_ref, 'فيلا 658');
  assert.equal(laborNoWages.calls[0].args.work_date, '2026-11-27');
  assert.equal(laborNoWages.calls[0].args.daily_wage, undefined);

  // 4) Mixed message: Multi-villa labor + Expenses together
  const mixed = parseNaturalSiteEntries(
    'بتاريخ 24/11/2026\nفيلا 658: محمد ابراهيم 170\nفيلا 657: محمد عادل 170، أحمد رضا 170\nمصروفات:\nفطار وغداء 43\nمواصلات 40\n5 شكاير اسمنت 150 كاش',
    refNow
  );
  assert.equal(mixed.type, 'multi_tools');
  assert.equal(mixed.calls.length, 6);
  assert.equal(mixed.calls[0].name, 'add_labor_daily_log_draft');
  assert.equal(mixed.calls[0].args.site_ref, 'فيلا 658');
  assert.equal(mixed.calls[1].args.site_ref, 'فيلا 657');
  assert.equal(mixed.calls[3].name, 'add_expense_draft');
  assert.equal(mixed.calls[3].args.description, 'فطار وغداء');
  assert.equal(mixed.calls[3].args.total_price, 43);
  assert.equal(mixed.calls[3].args.exp_date, '2026-11-24');
  assert.equal(mixed.calls[5].name, 'add_expense_draft');
  assert.equal(mixed.calls[5].args.quantity, 5);
  assert.equal(mixed.calls[5].args.total_price, 150);
  assert.equal(mixed.calls[5].args.is_paid, true);

  // 4b) Inline multiple expenses with conjunction: "مصروفات فطار وغداء 45 ومواصلات 40"
  const inlineExp = parseNaturalSiteEntries('مصروفات فطار وغداء 45 ومواصلات 40', refNow);
  assert.equal(inlineExp.type, 'multi_tools');
  assert.equal(inlineExp.calls.length, 2);
  assert.equal(inlineExp.calls[0].args.description, 'فطار وغداء');
  assert.equal(inlineExp.calls[0].args.total_price, 45);
  assert.equal(inlineExp.calls[1].args.description, 'مواصلات');
  assert.equal(inlineExp.calls[1].args.total_price, 40);

  // 5) Negative guardrails & natural payment voucher parsing
  assert.equal(parseNaturalSiteEntries('كام مصروفات النهارده؟', refNow), null);
  assert.equal(parseNaturalSiteEntries('وريني العمالة اللي نزلت فيلا 657', refNow), null);
  assert.equal(parseNaturalSiteEntries('عدل العملية رقم 101 خلي المبلغ 500', refNow), null);
  assert.equal(parseNaturalSiteEntries('اعمل أمر شغل محارة لفيلا 5', refNow), null);
  const voucherParsed = parseNaturalSiteEntries('صرفنا 1000 ريال للمقاول خالد فيلا 657', refNow);
  assert.equal(voucherParsed?.name, 'add_payment_voucher_draft');
  assert.equal(voucherParsed.args.payee_name, 'خالد');
  assert.equal(voucherParsed.args.amount, 1000);
  assert.equal(voucherParsed.args.site_ref, 'فيلا 657');
});

test('Policy validation accepts add_expense_draft with is_paid, accounts, and DD/MM/YYYY dates while rejecting invalid dates', async () => {
  const prevFlag = process.env.COPILOT_LIVE_FIELD_OPS_ENABLED;
  process.env.COPILOT_LIVE_FIELD_OPS_ENABLED = 'true';
  try {
    const company = {
      companyId: 'company-test',
      userId: 'user-test',
      companyName: 'شركة اختبار',
      permissions: { expenses: ['view'], labor_logs: ['view'] },
    };
    let seenArgs = null;
    const tools = {
      add_expense_draft: async (args) => {
        seenArgs = args;
        return {
          success: true,
          record: {
            id: '11111111-1111-1111-1111-111111111111',
            exp_date: args.exp_date,
            description: args.description,
            quantity: args.quantity,
            unit_price: args.total_price,
            total_price: args.total_price,
            vat_amount: 0,
            is_paid: args.is_paid,
            payment_method: args.payment_method,
            main_category: args.main_category,
            creditor_account: args.creditor_account,
            payment_account: args.payment_account,
          },
        };
      },
    };

    const reply = await runEnabledCopilotTool(
      {
        name: 'add_expense_draft',
        args: {
          description: 'فطار وغداء',
          total_price: 45,
          is_paid: true,
          payment_method: 'كاش',
          main_category: 'إعاشة وتغذية',
          creditor_account: '516 - إعاشة وطعام عمالة',
          payment_account: '219 - التزامات اخرى',
          exp_date: '25/11/2026',
        },
      },
      tools,
      company
    );
    assert.equal(seenArgs.exp_date, '2026-11-25');
    assert.equal(seenArgs.is_paid, true);
    assert.equal(seenArgs.creditor_account, '516 - إعاشة وطعام عمالة');
    assert.match(reply, /516 - إعاشة وطعام عمالة/);

    const badDateReply = await runEnabledCopilotTool(
      {
        name: 'add_expense_draft',
        args: { description: 'فطار', total_price: 45, exp_date: '2026-02-30' },
      },
      tools,
      company
    );
    assert.equal(seenArgs.exp_date, '2026-11-25');
    assert.match(badDateReply, /بيان المصروف|تاريخ|بيانات/);
  } finally {
    if (prevFlag === undefined) delete process.env.COPILOT_LIVE_FIELD_OPS_ENABLED;
    else process.env.COPILOT_LIVE_FIELD_OPS_ENABLED = prevFlag;
  }
});

test('Natural Parser: parses definite-article المصاريف headers and multiple glued-currency items', () => {
  const refNow = new Date('2026-11-28T10:00:00Z');

  // 1) Exact user prompt: المصاريف يوم 25/11 + 3 items with glued "ريال"
  const exactMsg = parseNaturalSiteEntries('المصاريف يوم 25/11\nفطار 12ريال\nغدا 45ريال\nمواصلات 40ريال', refNow);
  assert.equal(exactMsg?.type, 'multi_tools');
  assert.equal(exactMsg.calls.length, 3);
  assert.deepEqual(
    exactMsg.calls.map(c => [c.name, c.args.description, c.args.total_price, c.args.exp_date]),
    [
      ['add_expense_draft', 'فطار', 12, '2026-11-25'],
      ['add_expense_draft', 'غدا', 45, '2026-11-25'],
      ['add_expense_draft', 'مواصلات', 40, '2026-11-25'],
    ]
  );

  // 2) Date-first header + numbered bullets
  const dateFirst = parseNaturalSiteEntries('بتاريخ 25/11 المصاريف\n1) فطار 12ريال\n2) غدا 45ريال\n3) مواصلات 40ريال', refNow);
  assert.equal(dateFirst?.calls?.length, 3);
  assert.deepEqual(dateFirst.calls.map(c => [c.args.description, c.args.total_price, c.args.exp_date]), [
    ['فطار', 12, '2026-11-25'],
    ['غدا', 45, '2026-11-25'],
    ['مواصلات', 40, '2026-11-25'],
  ]);

  // 3) Single-line chained expenses with glued currency vs combined item description
  const chained = parseNaturalSiteEntries('المصاريف فطار 12ريال وغدا 45ريال ومواصلات 40ريال', refNow);
  assert.equal(chained?.calls?.length, 3);
  assert.deepEqual(chained.calls.map(c => [c.args.description, c.args.total_price]), [
    ['فطار', 12],
    ['غدا', 45],
    ['مواصلات', 40],
  ]);
  const combined = parseNaturalSiteEntries('مصروف فطار وغداء 45 ريال', refNow);
  assert.equal(combined?.name, 'add_expense_draft');
  assert.equal(combined.args.description, 'فطار وغداء');
  assert.equal(combined.args.total_price, 45);

  // 4) Mid-message switch from labor to المصاريف يوم 25/11
  const mixedSwitch = parseNaturalSiteEntries('فيلا 657 محمد عادل 170\nالمصاريف يوم 25/11\nفطار 12ريال\nمواصلات 40ريال', refNow);
  assert.equal(mixedSwitch?.type, 'multi_tools');
  assert.equal(mixedSwitch.calls.length, 3);
  assert.equal(mixedSwitch.calls[0].name, 'add_labor_daily_log_draft');
  assert.equal(mixedSwitch.calls[1].name, 'add_expense_draft');
  assert.equal(mixedSwitch.calls[2].name, 'add_expense_draft');
  assert.equal(mixedSwitch.calls[1].args.exp_date, '2026-11-25');
});

test('Natural Parser: parses single and multi-line payment vouchers while keeping cash purchases as expenses', () => {
  const refNow = new Date('2026-11-28T10:00:00Z');

  // 1) Exact user message: 26-11 سند صرف + multi-line payees with glued and spaced ريال
  const multiPv = parseNaturalSiteEntries('26-11 سند صرف\nمحمود الدهان 200ريال \nمحمد عادل 850 ريال', refNow);
  assert.equal(multiPv?.type, 'multi_tools');
  assert.equal(multiPv.calls.length, 2);
  assert.deepEqual(
    multiPv.calls.map(c => [c.name, c.args.payee_name, c.args.amount, c.args.payment_method, c.args.date]),
    [
      ['add_payment_voucher_draft', 'محمود الدهان', 200, 'نقدي', '2026-11-26'],
      ['add_payment_voucher_draft', 'محمد عادل', 850, 'نقدي', '2026-11-26'],
    ]
  );

  // 2) Single-line voucher formats
  const singlePv = parseNaturalSiteEntries('سند صرف محمود الدهان 200ريال', refNow);
  assert.equal(singlePv?.name, 'add_payment_voucher_draft');
  assert.equal(singlePv.args.payee_name, 'محمود الدهان');
  assert.equal(singlePv.args.amount, 200);

  const contractorPv = parseNaturalSiteEntries('صرفنا 1000 ريال للمقاول اسرار المحيط فيلا 657', refNow);
  assert.equal(contractorPv?.name, 'add_payment_voucher_draft');
  assert.equal(contractorPv.args.payee_name, 'اسرار المحيط');
  assert.equal(contractorPv.args.amount, 1000);
  assert.equal(contractorPv.args.site_ref, 'فيلا 657');

  const bankPv = parseNaturalSiteEntries('دفعنا 500 لمحمود الدهان تحويل بنكي', refNow);
  assert.equal(bankPv?.name, 'add_payment_voucher_draft');
  assert.equal(bankPv.args.payee_name, 'لمحمود الدهان');
  assert.equal(bankPv.args.amount, 500);
  assert.equal(bankPv.args.payment_method, 'تحويل بنكي');

  // 3) Cash material purchase stays add_expense_draft, NOT payment voucher
  const cashPurchase = parseNaturalSiteEntries('فاتورة أسمنت 500 ريال ودفعنا تمنها كاش', refNow);
  assert.equal(cashPurchase?.name, 'add_expense_draft');
  assert.equal(cashPurchase.args.total_price, 500);
  assert.equal(cashPurchase.args.is_paid, true);
});

test('Natural Parser: handles Arabic ڤيلا variant and ignores standalone labor/journal header commands', () => {
  const refNow = new Date('2026-11-28T10:00:00Z');
  const expected = [
    ['add_labor_daily_log_draft', 'عبد الرحمن', 'فيلا 623'],
    ['add_labor_daily_log_draft', 'محمد عادل', 'فيلا 623'],
    ['add_labor_daily_log_draft', 'محمد ابراهيم', 'فيلا 658'],
  ];

  // 1) Bare ڤيلا + workers (without "يوميات" header)
  const bareVeh = parseNaturalSiteEntries('ڤيلا 623\nعبد الرحمن\nمحمد عادل\nڤيلا 658\nمحمد ابراهيم', refNow);
  assert.equal(bareVeh?.type, 'multi_tools');
  assert.deepEqual(bareVeh.calls.map(c => [c.name, c.args.worker_name, c.args.site_ref]), expected);

  // 2) "يوميات" header + ڤيلا + workers
  const withHeader = parseNaturalSiteEntries('يوميات \nڤيلا 623\nعبد الرحمن\nمحمد عادل\nڤيلا 658\nمحمد ابراهيم', refNow);
  assert.equal(withHeader?.type, 'multi_tools');
  assert.deepEqual(withHeader.calls.map(c => [c.name, c.args.worker_name, c.args.site_ref]), expected);

  // 3) "اضافه يوميه" header + ڤيلا + workers (must NEVER create fake worker "اضافه" or "ڤيلا")
  const withAddHeader = parseNaturalSiteEntries('اضافه يوميه \nڤيلا 623\nعبد الرحمن\nمحمد عادل\nڤيلا 658\nمحمد ابراهيم', refNow);
  assert.equal(withAddHeader?.type, 'multi_tools');
  assert.deepEqual(withAddHeader.calls.map(c => [c.name, c.args.worker_name, c.args.site_ref]), expected);

  // 4) Single-line header + villa followed by worker
  const singleSite = parseNaturalSiteEntries('اضافه يوميه فيلا 623\nعبد الرحمن', refNow);
  assert.equal(singleSite?.name, 'add_labor_daily_log_draft');
  assert.equal(singleSite.args.worker_name, 'عبد الرحمن');
  assert.equal(singleSite.args.site_ref, 'فيلا 623');

  // 5) Standalone command/header phrases without workers must return null
  assert.equal(parseNaturalSiteEntries('اضافه عماله يوميه', refNow), null);
  assert.equal(parseNaturalSiteEntries('اضافه قيد يوميه', refNow), null);
  assert.equal(parseNaturalSiteEntries('يوميه ميدان', refNow), null);

  // 6) Colloquial read/query phrases and date-range queries must return null (never hijack as write drafts)
  assert.equal(parseNaturalSiteEntries('اديني سندات صرف من يوم 24', refNow), null);
  assert.equal(parseNaturalSiteEntries('ابعتلي سندات الصرف من يوم 20', refNow), null);
  assert.equal(parseNaturalSiteEntries('هاتلي مصروفات من يوم 24', refNow), null);
  assert.equal(parseNaturalSiteEntries('طلعلي يوميات العمال من يوم 25', refNow), null);
  assert.equal(parseNaturalSiteEntries('شوفلي سندات صرف الشهر ده', refNow), null);
  assert.equal(parseNaturalSiteEntries('سندات صرف من يوم 24', refNow), null);
});
