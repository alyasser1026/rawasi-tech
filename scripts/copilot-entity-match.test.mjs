// اختبارات المطابقة الذكية للأسماء (عمال/شركاء، فلل، بنود، حسابات) + ربطها بأدوات البوت.
// node --experimental-strip-types --no-warnings scripts/copilot-entity-match.test.mjs
import assert from 'node:assert/strict';
import { resolveWorker, resolvePartner, resolveProject, resolveBoqItem, resolveAccount, matchHint } from './copilot-entity-match.mjs';
import { createCopilotTools } from './copilot-tools.mjs';
import { runEnabledCopilotTool } from './copilot-tool-policy.mjs';

let n = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); n++; };
const name = (r) => r.match?.name?.trim();

const NAMES = ['ابراهيم شداد', 'ابراهيم بدر', 'حسن ابو عبده', 'محمد جول', 'محمد جول رحمن', 'محمد جمال', 'محمد عبده', 'حمادة ربيع', 'حماده بس',
  'محمود سلام', 'محمود سلامة', 'خالد ', 'خالد عبد العظيم', 'عبدالله', 'مصطفي', 'يحيى', 'ثابت', 'وائل', 'مقاولات وائل', 'محمد علي كلاي'];
const partners = NAMES.map((nm, i) => ({ id: `p${i}`, name: nm, partner_type: nm.startsWith('مقاولات') ? 'مقاول' : 'عامل يومية' }));

// 1) همزات وتشكيل ومسافات ورموز وحروف متشابهة وألقاب ومهن
for (const q of ['إبراهيم شدّاد', 'ابراهيم-شداد', 'ابراهيم  شداد.', 'ابراهيم شذاذ', 'ابرهيم شداد', 'الحاج ابراهيم شداد', 'ابراهيم شداد النجار', 'شداد']) {
  ok(name(resolveWorker(partners, q)) === 'ابراهيم شداد', `«${q}» → ابراهيم شداد`);
}
ok(name(resolveWorker(partners, 'المعلم حسن ابوعبده')) === 'حسن ابو عبده', 'لقب + اسم مركب ملزوق');
ok(name(resolveWorker(partners, 'محمد على كلاى')) === 'محمد علي كلاي', 'ى/ي');
ok(name(resolveWorker(partners, 'مصطفى')) === 'مصطفي', 'مصطفى/مصطفي');
ok(name(resolveWorker(partners, 'يحي')) === 'يحيى', 'يحي/يحيى');
ok(name(resolveWorker(partners, 'عبد الله')) === 'عبدالله', 'عبد الله/عبدالله');

// 2) التطابق التام بيكسب على الاسم الأطول اللي فيه نفس الكلمات
ok(name(resolveWorker(partners, 'محمد جول')) === 'محمد جول', 'محمد جول مش محمد جول رحمن');
ok(name(resolveWorker(partners, 'محمود سلامه')) === 'محمود سلامة', 'سلامه/سلامة');
ok(name(resolveWorker(partners, 'محمود سلام')) === 'محمود سلام', 'سلام مش سلامة');
ok(name(resolveWorker(partners, 'خالد')) === 'خالد', 'خالد لوحده');

// 3) اسم يطابق أكتر من حد → اختيارات، مش تخمين
const amb = resolveWorker(partners, 'محمد');
ok(!amb.match && amb.ambiguous.length >= 3, 'محمد لوحده = أكتر من اختيار');
ok(/فيه أكتر من عامل/.test(matchHint(amb, 'عامل')), 'رسالة الاختيارات');
ok(!resolveWorker(partners, 'حمادة').match, 'حمادة = حمادة ربيع / حماده بس');

// 4) قريب بس مش متأكد → اقتراح
const sug = resolveWorker(partners, 'زابت');
ok(!sug.match && sug.suggestions[0]?.name === 'ثابت', 'زابت → تقصد ثابت');
ok(/تقصد «ثابت»/.test(matchHint(sug, 'عامل')), 'رسالة الاقتراح');

// 5) تفضيل النوع: المقاول في أوامر الشغل
ok(name(resolvePartner(partners, 'مقاولات وائل', { preferTypes: ['مقاول'] })) === 'مقاولات وائل', 'مقاولات وائل');

// 6) الفلل: الأرقام صارمة
const projects = ['برج كابيتال', 'فيلا 657', 'فيلا 658', 'فيلا 652', 'فيلا 120'].map((P, i) => ({ id: `v${i}`, Property: P, project_name: P, status: 'قيد التنفيذ' }));
for (const q of ['657', 'فيلا 657', 'فيلا٦٥٧', 'ف657', 'الفيلا رقم 657']) ok(resolveProject(projects, q).match?.Property === 'فيلا 657', `«${q}» → فيلا 657`);
ok(!resolveProject(projects, '65').match, '65 ≠ 657');
ok(!resolveProject(projects, '12').match, '12 ≠ 120');
ok(resolveProject(projects, 'البرج كبيتال').match?.Property === 'برج كابيتال', 'كبيتال → كابيتال');
ok(resolveProject(projects, 'كابتال').suggestions[0]?.Property === 'برج كابيتال', 'كابتال → اقتراح');

// 7) البنود والحسابات
const boq = ['كمرة الاستراوس / Strauss Pile Cap Beam', 'أعمدة الدور الأرضي / Ground Floor Columns', 'أعمدة الدور الأول / 1st Floor Columns', 'لبشة مسلحة / Raft']
  .map((w, i) => ({ id: `b${i}`, work_item: w }));
ok(resolveBoqItem(boq, 'كمره استراوس').match?.id === 'b0', 'كمره استراوس');
ok(resolveBoqItem(boq, 'اعمده الدور الاول').match?.id === 'b2', 'اعمده الدور الاول');
ok(resolveBoqItem(boq, 'أعمدة الدور').ambiguous.length === 2, 'أعمدة الدور = اختيارين');
const acc = [{ id: 'a1', code: '122', name: 'الخزينة الرئيسية' }, { id: 'a2', code: '125', name: 'عُهد الموظفين والمواقع' }];
ok(resolveAccount(acc, '122').match?.id === 'a1', 'حساب بالكود');
ok(resolveAccount(acc, 'عهد الموظفين').match?.id === 'a2', 'عُهد/عهد');

// 8) داخل أدوات البوت: قراءة اليوميات بتحدد العامل وبتفلتر بالـ ID
const CID = '72918f4d-10c3-43a0-884e-2f84f1224335';
const requests = [];
const fetchImpl = async (url) => {
  const u = new URL(url);
  requests.push(u);
  const table = u.pathname.split('/').pop();
  const body = table === 'partners' ? partners : table === 'projects' ? projects : [];
  return { ok: true, json: async () => body, headers: { get: () => `0-${body.length}/${body.length}` } };
};
const tools = createCopilotTools({ supabaseUrl: 'https://x.supabase.co', supabaseKey: 'service-key-long-enough', companyId: CID, allowServiceRole: true, detailedReads: true, fetchImpl });
const r1 = await tools.get_labor_daily_logs({ date: '2026-11-20', worker_name: 'الحاج إبراهيم شدّاد' });
ok(r1.success === true, 'قراءة اليوميات نجحت');
const logReq = requests.find(u => u.pathname.endsWith('/labor_daily_logs'));
ok(/worker_partner_id\.eq\.p0/.test(logReq.searchParams.get('or') || ''), 'فلتر العامل بالـ ID');

const r2 = await tools.get_labor_daily_logs({ date: '2026-11-20', worker_name: 'محمد' });
ok(r2.success === false && /مش متأكد/.test(r2.error), 'اسم ملتبس في القراءة → سؤال');

// 9) رسالة الأداة بتوصل للمستخدم (مش «ما قدرتش أكمّل الاستعلام»)
const admin = { companyId: CID, userId: 'u1', companyName: 'فاي تك', fullCompanyAccess: true, telegramRole: 'admin', companyCurrency: 'ر.س' };
const reply = await runEnabledCopilotTool({ name: 'get_labor_daily_logs', args: { date: '2026-11-20', worker_name: 'محمد' } }, tools, admin);
ok(typeof reply === 'string' && reply.startsWith('⚠️') && /محمد جول/.test(reply), `الرسالة واضحة: ${String(reply).slice(0, 80)}`);

console.log(`copilot-entity-match: ${n} tests OK`);
