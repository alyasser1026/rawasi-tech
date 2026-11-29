import test from 'node:test';
import assert from 'node:assert/strict';
import {
  scoreArabicMatch,
  normalizeArabicSmart,
  compactArabicKey,
  arabicEditDistance,
} from '../scripts/copilot-arabic-match.mjs';
import {
  findMatchingPartner,
  findMatchingProject,
  findMatchingBoqItem,
  findMatchingJobOrder,
  preflightValidateAndResolveWrites,
} from '../scripts/copilot-write-preflight.mjs';
import { parseNaturalSiteEntries } from '../scripts/copilot-natural-entries.mjs';
import { classifyExpenseWithHistory, resolveAccountFromChart } from '../scripts/copilot-accounting-classifier.mjs';

const PARTNERS = [
  'احمد عبد الله', 'عبد الرحمن', 'حسن ابو عبده', 'م/ بهاء الزهيري', 'ثابت', 'حبيشه', 'خالد عبد العظيم',
  'ازمت', 'مقاولات إبراهيم عبد العاطي', 'محمود عاطف', 'ابراهيم زغلول', 'حسين جمال', 'حامد ربيع',
  'مصطفي', 'محمد عادل', 'محمد علي', 'محمد علي كلاي', 'ابراهيم شداد', 'ابراهيم شداد',
  'احمد عبد الرؤوف تاجر خشب', 'مؤسسة الكيان المضيئ التجاريه',
].map((name, i) => ({
  id: `p${i}`,
  name,
  partner_type: name.startsWith('مقاولات') ? 'مقاول' : name.startsWith('مؤسسة') ? 'عميل' : 'عامل يومية',
  is_active: true,
}));

const PROJECTS = [
  { id: 'v657', Property: 'فيلا 657', status: 'قيد التنفيذ' },
  { id: 'v658', Property: 'فيلا 658', status: 'قيد التنفيذ' },
  { id: 'cap', Property: 'برج كابيتال', status: 'قيد التنفيذ' },
];

const BOQ = [
  { id: 'b1', project_id: 'v657', work_item: 'اعمده و كمر الميزانين - Pillar it and set the scales' },
  { id: 'b2', project_id: 'v657', work_item: 'تأسيس حوائط وأسقف دهان (3 سكينة معجون) / Wall & ceiling paint foundation (3 putty coats)' },
  { id: 'b3', project_id: 'v657', work_item: 'أعمال تقفيل مساطر / Screed guide closing works' },
  { id: 'b4', project_id: 'v657', work_item: 'فرشة نظافة عادية / Plain Concrete (P.C.) Blinding / Mud Slab' },
];

const name = (q, opts) => findMatchingPartner(PARTNERS, q, opts).match?.name ?? null;

test('normalizes invisible marks, tatweel, digits and compound spacing', () => {
  assert.equal(normalizeArabicSmart('\u200Fمحمـــد عــادل\u200E'), 'محمد عادل');
  assert.equal(compactArabicKey('احمد عبدالله'), compactArabicKey('احمد عبد الله'));
  assert.equal(compactArabicKey('حسن ابوعبده'), compactArabicKey('حسن ابو عبده'));
  assert.equal(normalizeArabicSmart('فيلا ٦٥٧'), 'فيلا 657');
  assert.equal(arabicEditDistance('657', '658'), Infinity);
});

test('partner matching tolerates spacing, punctuation and similar letters', () => {
  assert.equal(name('احمد عبدالله'), 'احمد عبد الله');
  assert.equal(name('عبدالرحمن'), 'عبد الرحمن');
  assert.equal(name('حسن ابوعبده'), 'حسن ابو عبده');
  assert.equal(name('م-بهاء الزهيري'), 'م/ بهاء الزهيري');
  assert.equal(name('بهاء الذهيري'), 'م/ بهاء الزهيري');
  assert.equal(name('سابت'), 'ثابت');
  assert.equal(name('حبيشة'), 'حبيشه');
  assert.equal(name('خبيشه'), 'حبيشه');
  assert.equal(name('خالد عبدالعزيم'), 'خالد عبد العظيم');
  assert.equal(name('اذمت'), 'ازمت');
  assert.equal(name('ابراهيم عبدالعاتي', { preferRoles: ['مقاول'] }), 'مقاولات إبراهيم عبد العاطي');
  assert.equal(name('محمووود عاطف'), 'محمود عاطف');
  assert.equal(name('\u200Fمحمـــد عــادل'), 'محمد عادل');
  assert.equal(name('احمد عبد الرووف'), 'احمد عبد الرؤوف تاجر خشب');
  assert.equal(name('موسسه الكيان المضيئ'), 'مؤسسة الكيان المضيئ التجاريه');
});

test('duplicate DB rows for the same person are not treated as ambiguous', () => {
  const res = findMatchingPartner(PARTNERS, 'ابراهيم شداد');
  assert.equal(res.match?.name, 'ابراهيم شداد');
  assert.equal(res.ambiguous.length, 0);
});

test('safety: distinct short names and digits never fuzzy-match', () => {
  assert.equal(scoreArabicMatch('حسن', 'حسين'), null);
  assert.ok((scoreArabicMatch('خالد', 'حامد')?.tier ?? 9) >= 5);
  assert.equal(findMatchingPartner([{ id: 'h1', name: 'حسين جمال', partner_type: 'عامل يومية', is_active: true }], 'حسن').match, null);
  assert.equal(name('مصطفي غير مسجل'), null);
  assert.equal(findMatchingProject(PROJECTS, 'فيلا 65'), null);
  assert.equal(findMatchingProject(PROJECTS, 'فيلا 659'), null);
  // اسم ناقص حرف: لا يتسجل تلقائياً لكن يظهر كاقتراح
  const near = findMatchingPartner(PARTNERS, 'محود عاطف');
  assert.equal(near.match, null);
  assert.equal(near.suggestions[0]?.name, 'محمود عاطف');
});

test('project matching handles glued / punctuated villas and similar spellings', () => {
  for (const q of ['فيلا657', 'فيلا-657', 'فيلا/657', 'فيله ٦٥٧', 'فلة 657', '657']) {
    assert.equal(findMatchingProject(PROJECTS, q)?.id, 'v657', q);
  }
  assert.equal(findMatchingProject(PROJECTS, 'برج-كابيتال')?.id, 'cap');
  assert.equal(findMatchingProject(PROJECTS, 'برج كابيتل')?.id, 'cap');
});

test('BOQ and job order matching tolerate spacing and similar letters while keeping digits strict', () => {
  assert.equal(findMatchingBoqItem(BOQ, 'اعمده وكمر الميزانين')?.id, 'b1');
  assert.equal(findMatchingBoqItem(BOQ, 'تأسيس حوايط واسقف دهان')?.id, 'b2');
  assert.equal(findMatchingBoqItem(BOQ, 'اعمال تقفيل مساتر')?.id, 'b3');
  assert.equal(findMatchingBoqItem(BOQ, 'فرشه نضافه عاديه')?.id, 'b4');

  const jos = [
    { id: 'j9', order_number: 'JO-2026-0009', project_id: 'v657', status: 'مسودة' },
    { id: 'j8', order_number: 'JO-2026-0008', project_id: 'v657', status: 'جاري التنفيذ' },
  ];
  assert.equal(findMatchingJobOrder(jos, [], 'JO20260009').match?.id, 'j9');
  assert.equal(findMatchingJobOrder(jos, [], 'jo 2026 0009').match?.id, 'j9');
  assert.equal(findMatchingJobOrder(jos, [], '0009').match?.id, 'j9');
  assert.equal(findMatchingJobOrder(jos, [], '0007').match, null);
});

test('unregistered near-miss shows "هل تقصد" suggestion in the warning', () => {
  const res = preflightValidateAndResolveWrites(
    [{ name: 'add_labor_daily_log_draft', args: { worker_name: 'محود عاطف', site_ref: 'فيلا 657' } }],
    {
      success: true, partners: PARTNERS, projects: PROJECTS, boqBudget: BOQ, jobOrders: [],
      accounts: [{ id: 'a512', code: '512', name: 'أجور ومرتبات عمالة الموقع' }, { id: 'a216', code: '216', name: 'رواتب وأجور مستحقة' }],
    }
  );
  assert.equal(res.ok, false);
  assert.match(res.warningText, /هل تقصد: محمود عاطف/);
});

test('natural parser handles punctuation, glued villas and multi-villa single line', () => {
  const now = new Date('2026-11-28T10:00:00Z');
  const a = parseNaturalSiteEntries('بتاريخ:25.11 فيلا657 محمد عادل:170 - احمد رضا=170', now);
  assert.equal(a.calls.length, 2);
  assert.deepEqual(a.calls.map(c => [c.args.worker_name, c.args.daily_wage, c.args.work_date]), [
    ['محمد عادل', 170, '2026-11-25'],
    ['احمد رضا', 170, '2026-11-25'],
  ]);

  const b = parseNaturalSiteEntries('فيلا657 محمد عادل واحمد رضا وفيلا-658 حبيشة', now);
  assert.deepEqual(b.calls.map(c => [c.args.worker_name, c.args.site_ref]), [
    ['محمد عادل', 'فيلا657'],
    ['احمد رضا', 'فيلا657'],
    ['حبيشة', 'فيلا-658'],
  ]);

  const c = parseNaturalSiteEntries('مصروفات فطار:45، مواصلات-40', now);
  assert.deepEqual(c.calls.map(x => [x.args.description, x.args.total_price]), [['فطار', 45], ['مواصلات', 40]]);

  const d = parseNaturalSiteEntries('سجل مصروف 500 ريال رمل فيلا 657', now);
  assert.equal(d.args.site_ref, 'فيلا 657');
});

test('accounting classifier and chart tolerate similar letters', () => {
  const accounts = [
    { id: 'a122', code: '122', name: 'الخزينة الرئيسية' },
    { id: 'a219', code: '219', name: 'التزامات اخرى' },
    { id: 'a518', code: '518', name: 'أدوات ومهمات صغيرة' },
    { id: 'a516', code: '516', name: 'إعاشة وطعام عمالة' },
  ];
  assert.equal(resolveAccountFromChart('الخذينة الرئيسيه', accounts)?.code, '122');
  const r = classifyExpenseWithHistory({
    description: 'نضافة الموقع',
    accounts,
    historicalExpenses: [{ description: 'نظافة الموقع', main_category: 'مصاريف تشغيل عامة', creditor_account: 'أدوات ومهمات صغيرة', payment_account: 'التزامات اخرى' }],
  });
  assert.equal(r.source, 'history');
  assert.equal(r.debitAcc.code, '518');
});
