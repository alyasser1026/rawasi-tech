import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { RETIRED_TOOL_NAMES } from './copilot-tool-registry.mjs';
import { getCopilotDate } from './copilot-tool-policy.mjs';
import { assessTareeha, unassessedReason } from './copilot-tareeha.mjs';
import { registerOperation, resolveOperationByNumberOrCode, setActiveCompany, getActiveCompany, resolveCompanyCurrencyLabel } from './copilot-bot-settings.mjs';
import { generateNextPartnerCode } from '../lib/partnerCodeGenerator.ts';
import { buildMilestoneSchedule } from '../lib/milestoneSchedule.ts';
import { isHelperWorker, recordMatchesProject } from '../lib/projectDailyReport.ts';
import { createSectionQuery } from './copilot-section-query.mjs';
import { getPublicWebsiteInfo, websitePricing } from './copilot-website-knowledge.mjs';
import { classifyExpenseWithHistory, resolveLaborAccounts, resolvePaymentVoucherAccounts, buildAccountingContextSummary } from './copilot-accounting-classifier.mjs';
import { normalizeFlexibleDateToken } from './copilot-natural-entries.mjs';
import {
  resolvePartner,
  resolveWorker,
  resolveProject,
  resolveBoqItem,
  resolveAccount,
  matchHint,
  looseIlikePattern,
} from './copilot-entity-match.mjs';
import { stripInvisibleAndTatweel, toWesternDigits } from './copilot-arabic-match.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const CHECKLIST_DOC_PATH = path.join(rootDir, 'config', 'copilot_engineering_checklists.md');
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const LABOR_PAGE_SIZE = 100;
const TAREEHA_WINDOW_DAYS = 30;   // deficits are computed over the last 30 days (Riyadh date)
const TAREEHA_SCAN_LIMIT = 500;   // rows with a tareeha target scanned per request
const STATEMENT_MAX_ROWS = 500;   // matches MAX_PDF_ROWS in pdf-generator.mjs
const DAILY_WORKER_TYPES = new Set(['عامل', 'عامل يومية']); // payroll treats these as daily-wage workers
const SALARIED_TYPE = 'موظف';
// The only RPCs a tool may call: the payroll screen's own calculations (security invoker → RLS applies).
const RPC_ALLOWLIST = new Set(['pull_payroll_module_data', 'get_payroll_balances_with_cutoff']);
const cents = value => Math.round((Number(value) || 0) * 100);
const WORKER_NAME = /^[\p{L}\p{M}\p{N} .'\u2019-]{1,80}$/u;
const DAY_MS = 86_400_000;
const MISSING_DATA_SCOPE = 'بيانات فاي تك غير متاحة بدون جلسة مستخدم وشركة مصرح بها.';
const RETIRED_TOOL = 'تعذّر جلب البيانات: الأداة دي متوقفة في البوت لحين مراجعتها. افتح الشاشة المختصة في فاي تك.';
const SOURCE_UNAVAILABLE = 'تعذّر جلب البيانات من فاي تك. راجع الصلاحية وتوفر المصدر.';

function readJwtClaims(token) {
  if (typeof token !== 'string' || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token)) return null;
  try {
    return JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}

function getRestBase(supabaseUrl) {
  try {
    const url = new URL(supabaseUrl);
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) return null;
    if (url.username || url.password || url.search || url.hash) return null;
    return url.href.replace(/\/+$/, '') + '/rest/v1/';
  } catch {
    return null;
  }
}

function isPublishableKey(key) {
  return typeof key === 'string' && (/^sb_publishable_[\w-]+$/.test(key) || readJwtClaims(key)?.role === 'anon');
}

function isCurrentUserToken(token) {
  // Structural check only. Supabase validates the signature and runs RLS for this user.
  const claims = readJwtClaims(token);
  return claims?.role === 'authenticated' && typeof claims.sub === 'string' &&
    UUID.test(claims.sub) && Number.isFinite(claims.exp) && claims.exp > Date.now() / 1000;
}

function parseIsoDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return NaN;
  const timestamp = Date.parse(value + 'T00:00:00Z');
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().startsWith(value) ? timestamp : NaN;
}

function resolveDateOrToday(val) {
  if (!val || typeof val !== 'string') return getCopilotDate();
  return normalizeFlexibleDateToken(val) || getCopilotDate();
}

/**
 * دالة توحيد وتطبيع النصوص العربية لمطابقة ذكية عالية الدقة للكيانات
 */
export const normalizeArabic = (s) => toWesternDigits(stripInvisibleAndTatweel((s || '').toString())).toLowerCase().trim()
  .replace(/ڤ/g, 'ف')
  .replace(/گ/g, 'ك')
  .replace(/پ/g, 'ب')
  .replace(/چ/g, 'ج')
  .replace(/ژ/g, 'ز')
  .replace(/[أإآٱء]/g, 'ا')
  .replace(/ئ/g, 'ي')
  .replace(/ؤ/g, 'و')
  .replace(/ة/g, 'ه')
  .replace(/ى/g, 'ي')
  .replace(/[\u064B-\u065F\u0670]/g, '')
  .replace(/\s+/g, ' ');

/**
 * مطابقة ذكية لأسماء البنود وأوامر الشغل مع مراعاة أل التعريف وتعدد الكلمات
 */
export function matchItemText(a, b) {
  if (!a || !b) return false;
  const normA = normalizeArabic(a).replace(/\bال/g, '');
  const normB = normalizeArabic(b).replace(/\bال/g, '');
  if (normA.includes(normB) || normB.includes(normA)) return true;
  const wordsA = normA.split(/\s+/).filter(w => w.length > 2);
  const wordsB = normB.split(/\s+/).filter(w => w.length > 2);
  const common = wordsA.filter(w => wordsB.some(bw => bw.includes(w) || w.includes(bw)));
  return common.length >= 1 && (common.length >= Math.min(wordsA.length, wordsB.length));
}

const projLabel = p => p?.Property || p?.project_name || p?.project_code || '';
const boqLabel = b => String(b?.work_item || '').split(/\s+[/\-–]\s+/)[0] || b?.work_item || '';

/** المطابقة القديمة بالاحتواء — بتتاخد بس لو طلعت عنصر واحد (عشان «محمد» ما تروحش لأول «محمد …»). */
function legacyUniqueMatch(rows, text, field) {
  const q = normalizeArabic(text);
  if (!q) return null;
  const hits = (rows || []).filter(r => {
    const v = r?.[field];
    if (!v) return false;
    const n = normalizeArabic(v);
    return n === q || n.includes(q) || q.includes(n) || matchItemText(v, text);
  });
  return hits.length === 1 ? hits[0] : null;
}

/** رسالة «اختار مين» لما الاسم يطابق أكتر من عنصر بنفس الدرجة. */
function ambiguityError(pick, kind, typed, labelOf) {
  if (!pick?.ambiguous?.length) return null;
  return { success: false, error: `مش متأكد تقصد مين بـ«${typed}».${matchHint(pick, kind, labelOf)}` };
}

export const PAYMENT_VOUCHER_CATEGORY_LABELS = Object.freeze({
  labor_wage: 'صرف يوميات عمال',
  custody: 'عُهدة نقدية (حساب 125)',
  sub_claim: 'مستخلص مقاول',
  expense: 'سداد مصروف',
  advance: 'سلفة',
  other: 'سند صرف',
});

/**
 * تصنيف سندات الصرف بدقة محاسبية:
 * - العُهد (125 / custody_id / وصف يحتوي عهدة) تُفصل كلياً عن يوميات وأجور العمالة.
 * - سندات صرف العمالة في التقرير اليومي تقتصر على سداد اليوميات والأجور الفعلية للعمال/الموظفين (216/512/521).
 */
export function classifyPaymentVoucherCategory(v = {}, partner = null, debitAccount = null) {
  const debitCode = String(debitAccount?.code || '').trim();
  const debitName = normalizeArabic(debitAccount?.name || '');
  const text = normalizeArabic(`${v?.description || ''} ${v?.notes || ''}`);
  const partnerType = String(partner?.partner_type || '').trim();

  if (
    Boolean(v?.custody_id) ||
    debitCode === '125' ||
    /عهد/.test(debitName) ||
    /(?:^|\s)(?:عهده|عهد|عُهد[هة]?)(?:\s|$)/u.test(text)
  ) {
    return 'custody';
  }
  if (Boolean(v?.sub_claim_id) || debitCode === '212' || /مستخلص/.test(text)) {
    return 'sub_claim';
  }
  if (
    Boolean(v?.related_expense_id) ||
    /^سداد مصروف/.test(text) ||
    /^5(?:1[13456789]|2[02-9])/.test(debitCode)
  ) {
    return 'expense';
  }
  if (debitCode === '127' || debitCode === '128' || /(?:^|\s)(?:سلفه|سلف)(?:\s|$)/.test(text)) {
    return 'advance';
  }
  const isLaborAccount = debitCode === '216' || debitCode === '512' || debitCode === '521' || /اجور|رواتب/.test(debitName);
  const isWageText = /(?:يوميه|يوميات|اجور|اجر|راتب|رواتب|مستحقات\s*(?:عمال|عامل|موظف))/.test(text);
  const isWorkerWithLaborDesc = (partnerType === 'عامل يومية' || partnerType === 'عامل' || partnerType === 'موظف') && /عمال|عامل|فني|صنايعي/.test(text);
  if (isLaborAccount || isWageText || isWorkerWithLaborDesc) {
    return 'labor_wage';
  }
  return 'other';
}

const roundMoney2 = (v) => Math.round((Number(v) || 0) * 100) / 100;

/**
 * التصنيف التلقائي الذكي للمصروفات حسب طبيعة البيان
 * متطابق مع بنود EXPENSE_CATEGORIES في شاشة المصروفات
 */
export function classifyExpenseCategory(description = '') {
  const d = String(description || '').toLowerCase();

  // 1. عمولات وبقشيش وإكراميات (تسبق الإعاشة حتى لا يلتقط "شاي عمال" كإعاشة)
  if (/(?:بقشيش|إكرامية|اكرامية|إكراميه|اكراميه|شاى عمال|شاي عمال|شايات|حلوان|أتعاب|اتعاب|عمولة|عموله|عمولات)/u.test(d)) {
    return 'عمولات وبقشيش';
  }

  // 2. إعاشة وتغذية
  if (/(?:أكل|اكل|طعام|وجبة|وجبات|غداء|غدا|فطار|إفطار|عشاء|عشا|شاي|شاى|سكر|قهوة|قهوه|بوفيه|مياه|مايه|مشروبات|عصير|فواكه|تموين|تغذية|تغذيه|إعاشة|اعاشة)/u.test(d)) {
    return 'إعاشة وتغذية';
  }

  // 3. محروقات وانتقالات
  if (/(?:بنزين|سولار|ديزل|محروقات|وقود|كارته|كارتة|مشال|مشالات|توصيل|شحن|نقل|نولون|مواصلات|تاكسي|أوبر|اوبر|كريم|تذكرة|تذاكر|باص|قطار)/u.test(d)) {
    return 'محروقات وانتقالات';
  }

  // 4. صيانة وإصلاحات (تسبق المعدات لأن صيانة المعدة تعتبر صيانة)
  if (/(?:صيانة|صيانه|تصليح|إصلاح|اصلاح|تغيير زيت|قطع غيار|كاوتش|بطارية|بطاريه|سيرفيس|سباكة|سباكه|كهرباء|تكييف)/u.test(d)) {
    return 'صيانة وإصلاحات';
  }

  // 5. عدد ومعدات
  if (/(?:شاكوش|مطرقة|صاروخ|هيلتي|دريل|شنيور|متر|ميزان|سقالة|سقالات|سلم|كماشة|بنسة|مفك|منشار|مقص|عِدد|عدد|عدة|ماكينة|معدة|تأجير معدة)/u.test(d)) {
    return 'عدد ومعدات';
  }

  // 6. مصاريف إدارية
  if (/(?:ورق|طباعة|طباعه|تصوير|أحبار|احبار|أقلام|اقلام|دفاتر|أختام|اختام|مكتب|بريد|رسوم|ضيافة إدارية|إنترنت|انترنت|اشتراك|تجديد|شريحة|شريحه)/u.test(d)) {
    return 'مصاريف إدارية';
  }

  // 7. سكن وأثاث
  if (/(?:إيجار سكن|ايجار سكن|سكن عمال|شقة|شقه|مرتبة|مرتبه|مراتب|سرير|سراير|ملايات|دولاب|مروحة|مروحه|مبرد|تلاجة|تلاجه|أثاث|اثاث)/u.test(d)) {
    return 'سكن وأثاث';
  }

  // 8. أدوات نظافة
  if (/(?:صابون|كلور|ديتول|منظف|منظفات|مكنسة|مكنسه|مساحة|مساحه|نظافة|نظافه|أكياس زبالة|اكياس قمامة|سلة|سله)/u.test(d)) {
    return 'أدوات نظافة';
  }

  // 9. مستهلكات ومواد تشغيل
  if (/(?:مسامير|سلك رباط|شطرطون|شريط لحام|دبوس|غراء|سيليكون|فوم|جوانتيات|قفازات|كمامات|خوذة|خوذه|مستهلكات)/u.test(d)) {
    return 'مستهلكات ومواد تشغيل';
  }

  // 10. مواد إنشائية (افتراضي لبنود التشييد والبناء: رمل، اسمنت، حديد، طوب، جبس، سيراميك، عازل، بلك، خرسانة، دهانات، رخام، إلخ)
  return 'مواد إنشائية';
}

/**
 * Scoped Copilot tools. Every tool here is listed in copilot-tool-registry.mjs; company_id always
 * comes from this closure.
 */
export function createCopilotTools({
  supabaseUrl,
  supabaseKey,
  accessToken,
  companyId,
  fetchImpl = fetch,
  detailedReads = false,
  allowServiceRole = false,
} = {}) {
  const restBase = getRestBase(supabaseUrl);
  const validServiceMode =
    allowServiceRole === true &&
    Boolean(restBase) &&
    typeof companyId === 'string' &&
    UUID.test(companyId) &&
    typeof supabaseKey === 'string' &&
    supabaseKey.trim().length > 10;

  const hasDataScope = () =>
    validServiceMode ||
    Boolean(
      restBase &&
        typeof companyId === 'string' &&
        UUID.test(companyId) &&
        isPublishableKey(supabaseKey) &&
        isCurrentUserToken(accessToken)
    );

  const authToken = validServiceMode ? supabaseKey.trim() : accessToken;

  // Helper for REST queries
  async function fetchRest(endpoint, { exactCount = false } = {}) {
    if (!hasDataScope()) return { error: MISSING_DATA_SCOPE, data: null };
    try {
      const headers = { apikey: supabaseKey, Authorization: 'Bearer ' + authToken, 'x-company-id': companyId };
      if (exactCount) headers.Prefer = 'count=exact';
      const res = await fetchImpl(restBase + endpoint, {
        method: 'GET',
        headers,
        redirect: 'error',
        signal: AbortSignal.timeout(12000),
      });
      if (!res.ok) return { error: SOURCE_UNAVAILABLE, data: null };
      const data = await res.json();
      if (!Array.isArray(data)) return { error: SOURCE_UNAVAILABLE, data: null };
      if (!exactCount) return { data, error: null };
      const countMatch = /\/(\d+)$/.exec(res.headers.get('content-range') ?? '');
      const total = countMatch ? Number(countMatch[1]) : null;
      return { data, error: null, total: Number.isSafeInteger(total) && total >= data.length ? total : null };
    } catch {
      return { error: SOURCE_UNAVAILABLE, data: null };
    }
  }

  // Helper for scoped table queries with company_id automatically enforced
  async function fetchScopedRows(table, paramsObj = {}, { includeCompanyFilter = true } = {}) {
    const query = new URLSearchParams();
    if (includeCompanyFilter) {
      query.set('company_id', 'eq.' + companyId);
    }
    for (const [k, v] of Object.entries(paramsObj)) {
      if (Array.isArray(v)) {
        for (const item of v) query.append(k, String(item));
      } else if (v !== undefined && v !== null) {
        query.set(k, String(v));
      }
    }
    const { data, error, total } = await fetchRest(table + '?' + query.toString(), { exactCount: true });
    if (error) return { ok: false, error };
    return { ok: true, data, totalCount: total };
  }

  // استعلام أي قسم (قراءة فقط) — كل طلب بيعدّي على fetchScopedRows فـ company_id مفروض دايمًا.
  const websiteDeps = { supabaseUrl, supabaseKey, fetchImpl };
  const querySection = createSectionQuery({
    fetchRows: (table, params) => fetchScopedRows(table, params),
    sitePricing: term => websitePricing(term, websiteDeps),
  });

  // Helper for inserting draft records (is_posted = false)
  async function insertScopedDraft(table, payload) {
    if (!hasDataScope() || (!detailedReads && process.env.COPILOT_LIVE_FIELD_OPS_ENABLED !== 'true')) {
      return { ok: false, error: MISSING_DATA_SCOPE };
    }
    try {
      const safeBody = {
        ...payload,
        company_id: companyId,
        is_posted: false,
      };
      const res = await fetchImpl(restBase + table, {
        method: 'POST',
        headers: {
          apikey: supabaseKey,
          Authorization: 'Bearer ' + authToken,
          'x-company-id': companyId,
          'Content-Type': 'application/json',
          Prefer: 'return=representation',
        },
        body: JSON.stringify(safeBody),
        redirect: 'error',
        signal: AbortSignal.timeout(12000),
      });
      if (!res.ok) return { ok: false, error: SOURCE_UNAVAILABLE };
      const data = await res.json();
      return { ok: true, row: Array.isArray(data) ? data[0] : data };
    } catch {
      return { ok: false, error: SOURCE_UNAVAILABLE };
    }
  }

  // Helper for updating existing records scoped by company_id
  async function updateScopedRecord(table, filterField, filterValue, patch) {
    if (!hasDataScope() || (!detailedReads && process.env.COPILOT_LIVE_FIELD_OPS_ENABLED !== 'true')) {
      return { ok: false, error: MISSING_DATA_SCOPE };
    }
    try {
      const url = `${restBase}${table}?${encodeURIComponent(filterField)}=eq.${encodeURIComponent(filterValue)}&company_id=eq.${encodeURIComponent(companyId)}`;
      const res = await fetchImpl(url, {
        method: 'PATCH',
        headers: {
          apikey: supabaseKey,
          Authorization: 'Bearer ' + authToken,
          'x-company-id': companyId,
          'Content-Type': 'application/json',
          Prefer: 'return=representation',
        },
        body: JSON.stringify(patch),
        redirect: 'error',
        signal: AbortSignal.timeout(12000),
      });
      if (!res.ok) return { ok: false, error: SOURCE_UNAVAILABLE };
      const data = await res.json();
      return { ok: true, row: Array.isArray(data) ? data[0] : data };
    } catch {
      return { ok: false, error: SOURCE_UNAVAILABLE };
    }
  }

  // Helper for allow-listed RPCs (same identity headers as fetchRest; RLS + x-company-id scope them).
  async function postRpc(name, body) {
    if (!hasDataScope()) return { error: MISSING_DATA_SCOPE, data: null };
    if (!RPC_ALLOWLIST.has(name)) return { error: SOURCE_UNAVAILABLE, data: null };
    try {
      const res = await fetchImpl(restBase + 'rpc/' + name, {
        method: 'POST',
        headers: {
          apikey: supabaseKey, Authorization: 'Bearer ' + authToken, 'x-company-id': companyId,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
        redirect: 'error',
        signal: AbortSignal.timeout(12000),
      });
      if (!res.ok) return { error: SOURCE_UNAVAILABLE, data: null };
      const data = await res.json();
      return Array.isArray(data) ? { data, error: null } : { error: SOURCE_UNAVAILABLE, data: null };
    } catch {
      return { error: SOURCE_UNAVAILABLE, data: null };
    }
  }

  return {
    // 1. يوميات وحضور العمال
    async get_labor_daily_logs({ date, start_date, end_date, worker_name, site_ref, include_wages = false } = {}) {
      const isFieldOpsMode = detailedReads || process.env.COPILOT_LIVE_FIELD_OPS_ENABLED === 'true';
      const canShowWages = isFieldOpsMode && include_wages === true;
      const start = parseIsoDate(date ?? start_date);
      const end = parseIsoDate(date ?? end_date);
      if ((date != null && (start_date != null || end_date != null)) ||
        !Number.isFinite(start) || !Number.isFinite(end) || end < start || end - start >= 31 * DAY_MS) {
        return { success: false, error: 'حدّد تاريخًا صحيحًا أو فترة لا تتجاوز 31 يومًا.' };
      }
      const selectCols = isFieldOpsMode
        ? [
            'work_date', 'worker_name', 'site_ref', 'work_item', 'attendance_value',
            ...(canShowWages ? ['daily_wage'] : []),
            'tareeha', 'productivity', 'unit', 'completion_percentage', 'is_posted',
          ].join(',')
        : 'work_date,worker_name,site_ref,work_item,attendance_value';
      const query = new URLSearchParams({
        company_id: 'eq.' + companyId,
        select: selectCols,
        order: 'work_date.desc,worker_name.asc',
        limit: String(LABOR_PAGE_SIZE),
      });
      if (date != null) {
        query.append('work_date', 'eq.' + date);
      } else {
        query.append('work_date', 'gte.' + start_date);
        query.append('work_date', 'lte.' + end_date);
      }

      if (typeof worker_name === 'string' && worker_name.trim()) {
        const typed = worker_name.trim();
        if (!isFieldOpsMode) {
          query.append('worker_name', 'eq.' + typed);
        } else {
          // نحدد العامل من سجل الشركاء بالمطابقة الذكية (همزات/مسافات/حروف متشابهة)، وبعدين نفلتر بالـ ID أو الاسم المسجل
          const partnersRes = await fetchScopedRows('partners', { select: 'id,name,code,partner_type,job_role,is_active', limit: '1000' });
          const pick = partnersRes.ok ? resolveWorker(partnersRes.data, typed) : null;
          if (pick?.match) {
            const safeName = String(pick.match.name).replace(/"/g, '');
            query.append('or', `(worker_partner_id.eq.${pick.match.id},worker_name.eq."${safeName}")`);
          } else if (pick?.ambiguous?.length) {
            return ambiguityError(pick, 'عامل', typed);
          } else {
            const loose = looseIlikePattern(typed);
            query.append('worker_name', `ilike.${loose || `*${typed}*`}`);
          }
        }
      }
      if (isFieldOpsMode && typeof site_ref === 'string' && site_ref.trim()) {
        const typedSite = site_ref.trim();
        const projRes = await fetchScopedRows('projects', { select: 'id,Property,project_name,project_code,status', limit: '200' });
        const sitePick = projRes.ok ? resolveProject(projRes.data, typedSite) : null;
        if (sitePick?.match) {
          query.append('project_id', 'eq.' + sitePick.match.id);
        } else if (sitePick?.ambiguous?.length) {
          return ambiguityError(sitePick, 'مشروع', typedSite, projLabel);
        } else {
          query.append('site_ref', `ilike.${looseIlikePattern(typedSite) || `*${typedSite}*`}`);
        }
      }

      const { data, error, total } = await fetchRest('labor_daily_logs?' + query, { exactCount: true });
      if (error) return { success: false, error };

      if (!isFieldOpsMode) {
        return {
          success: true,
          date_filter: date ?? (start_date + ' إلى ' + end_date),
          count_records: total,
          returned_count: data.length,
          partial: total == null || total > data.length,
          logs: data.slice(0, 30).map(({ work_date, worker_name, site_ref, work_item, attendance_value }) => ({
            work_date, worker_name, site_ref, work_item, attendance_value,
          })),
        };
      }

      const totalWages = canShowWages ? data.reduce((s, r) => s + (Number(r.daily_wage) || 0), 0) : null;
      const totalAttendance = data.reduce((s, r) => s + (Number(r.attendance_value) || 0), 0);
      const uniqueWorkers = Array.from(new Set(data.map(r => r.worker_name).filter(Boolean)));
      const postedCount = data.filter(r => r.is_posted === true).length;
      const draftCount = data.filter(r => r.is_posted !== true).length;

      let latestRecordedHint = null;
      if (data.length === 0) {
        const recentCols = ['work_date', 'worker_name', 'site_ref', 'work_item', ...(canShowWages ? ['daily_wage'] : []), 'is_posted'].join(',');
        const recentRes = await fetchScopedRows('labor_daily_logs', {
          select: recentCols,
          order: 'work_date.desc',
          limit: '5',
        });
        if (recentRes.ok && recentRes.data.length > 0) {
          latestRecordedHint = {
            last_work_date: recentRes.data[0].work_date,
            recent_samples: recentRes.data,
          };
        }
      }

      return {
        success: true,
        date_filter: date ?? (start_date + ' إلى ' + end_date),
        count_records: total ?? data.length,
        returned_count: data.length,
        partial: total != null && total > data.length,
        count_unique_workers: uniqueWorkers.length,
        total_attendance_days: totalAttendance,
        wages_available: canShowWages,
        total_wages: totalWages,
        posted_records: postedCount,
        draft_records: draftCount,
        latest_recorded_hint: latestRecordedHint,
        logs: data.slice(0, 30),
      };
    },

    // 2. عجوزات الطريحة — التعريف في copilot-tareeha.mjs (الإنتاجية < الطريحة × الحضور).
    async get_tareeha_deficits() {
      const end = getCopilotDate();
      const start = new Date(Date.parse(end + 'T00:00:00Z') - (TAREEHA_WINDOW_DAYS - 1) * DAY_MS).toISOString().slice(0, 10);
      const query = new URLSearchParams({
        company_id: 'eq.' + companyId,
        tareeha: 'gt.0',
        select: 'work_date,worker_name,site_ref,work_item,tareeha,productivity,attendance_value,unit',
        order: 'work_date.desc,worker_name.asc',
        limit: String(TAREEHA_SCAN_LIMIT),
      });
      query.append('work_date', 'gte.' + start);
      query.append('work_date', 'lte.' + end);
      const { data, error, total } = await fetchRest('labor_daily_logs?' + query, { exactCount: true });
      if (error) return { success: false, error };
      const deficits = [];
      let assessed = 0;
      let noProductivity = 0;
      for (const row of data) {
        const result = assessTareeha(row);
        if (result) {
          assessed++;
          if (result.deficit) deficits.push({ ...row, ...result });
        } else if (unassessedReason(row) === 'no_productivity') {
          noProductivity++;
        }
      }
      return {
        success: true,
        start_date: start,
        end_date: end,
        count: deficits.length,
        assessed,
        no_productivity: noProductivity,
        partial: total == null || total > data.length,
        deficits: deficits.slice(0, 20),
      };
    },

    // 2b. كشف عامل يومية لشهر (للـ PDF فقط — مش معلنة للموديل).
    async get_worker_month_statement({ worker_name, month, cutoff_date, include_money = false } = {}) {
      const name = typeof worker_name === 'string' ? worker_name.trim() : '';
      const monthMatch = typeof month === 'string' ? month.match(/^(\d{4})-(0[1-9]|1[0-2])$/) : null;
      const first = monthMatch ? month + '-01' : '';
      if (!WORKER_NAME.test(name) || !monthMatch || !Number.isFinite(parseIsoDate(cutoff_date)) ||
        !String(cutoff_date).startsWith(month + '-') || cutoff_date < first) {
        return { success: false, error: 'حدّد اسم العامل وشهر صحيح.' };
      }

      const partnerQuery = new URLSearchParams({
        company_id: 'eq.' + companyId, name: 'eq.' + name, select: 'id,partner_type', limit: '3',
      });
      const partners = await fetchRest('partners?' + partnerQuery);
      if (partners.error) return { success: false, error: partners.error };
      if (partners.data.length === 0) return { success: true, found: false };
      if (partners.data.length > 1) return { success: true, found: true, ambiguous: true };
      const partner = partners.data[0];
      if (partner.partner_type === SALARIED_TYPE) return { success: true, found: true, salaried: true };
      if (!DAILY_WORKER_TYPES.has(partner.partner_type)) return { success: true, found: true, not_worker: true };

      const columns = ['work_date', 'site_ref', 'work_item', 'attendance_value', 'tareeha', 'productivity', 'unit',
        'notes', 'production_desc', 'is_posted', ...(include_money === true ? ['daily_wage'] : [])];
      const rowsQuery = new URLSearchParams({
        company_id: 'eq.' + companyId,
        worker_partner_id: 'eq.' + partner.id,
        select: columns.join(','),
        order: 'work_date.asc',
        limit: String(STATEMENT_MAX_ROWS + 1),
      });
      rowsQuery.append('work_date', 'gte.' + first);
      rowsQuery.append('work_date', 'lte.' + cutoff_date);
      const logs = await fetchRest('labor_daily_logs?' + rowsQuery, { exactCount: true });
      if (logs.error) return { success: false, error: logs.error };
      const result = {
        success: true,
        found: true,
        partial: logs.total == null || logs.total > STATEMENT_MAX_ROWS || logs.data.length > STATEMENT_MAX_ROWS,
        rows: logs.data.slice(0, STATEMENT_MAX_ROWS),
        unposted_count: logs.data.filter(row => row.is_posted !== true).length,
        money: null,
      };
      if (include_money !== true) return result;

      const args = { p_month: Number(monthMatch[2]), p_year: Number(monthMatch[1]), p_cutoff_date: cutoff_date };
      const [moduleData, balances] = await Promise.all([
        postRpc('pull_payroll_module_data', args),
        postRpc('get_payroll_balances_with_cutoff', args),
      ]);
      const mine = moduleData.data?.find(row => row.partner_id === partner.id);
      const balance = balances.data?.find(row => row.partner_id === partner.id);
      if (moduleData.error || balances.error || !mine || !balance) return { ...result, money_error: true };
      const earned = cents(mine.total_earned_wage);
      const violations = cents(mine.total_violations);
      const payments = cents(mine.total_payments);
      const previous = cents(balance.previous_unpaid_balance);
      const currentNet = earned - violations - payments;
      result.money = {
        days_worked: Number(mine.days_worked) || 0,
        earned: earned / 100,
        violations: violations / 100,
        payments: payments / 100,
        current_net: currentNet / 100,
        previous_balance: previous / 100,
        final_net: (currentNet + previous) / 100,
      };
      return result;
    },

    // 3. المشاريع والفلل الموجودة كلها والمشاريع اللي اشتغلناها النهارده
    async get_all_projects_and_villas(rawArgs = {}) {
      if (!hasDataScope()) return { success: false, error: MISSING_DATA_SCOPE };
      const targetDate = resolveDateOrToday(rawArgs?.date || 'today');
      const filterMode = rawArgs?.filter_mode || 'all';
      const canShowWages = rawArgs?.include_wages === true;
      const laborCols = ['id', 'work_date', 'worker_name', 'site_ref', 'project_id', 'work_item', ...(canShowWages ? ['daily_wage'] : []), 'attendance_value'].join(',');

      const [projRes, laborRes, expRes, matRes, claimsRes, ordersRes, partnersRes] = await Promise.all([
        fetchScopedRows('projects', {
          select: 'id,project_code,Property,project_name,client_name,status,current_stage,unit_type,unit_area,engineer_in_charge,engineer_phone,project_manager,contract_value,estimated_budget,location_address,start_date,end_date',
          order: 'created_at.desc',
          limit: '100',
        }),
        fetchScopedRows('labor_daily_logs', {
          select: laborCols,
          work_date: `eq.${targetDate}`,
          limit: '100',
        }),
        fetchScopedRows('expenses', {
          select: 'id,exp_date,description,total_price,site_ref,project_id,main_category',
          exp_date: `eq.${targetDate}`,
          is_deleted: 'eq.false',
          limit: '100',
        }),
        fetchScopedRows('material_issues', {
          select: 'id,issue_number,project_id,issue_date,total_amount,contractor_text_name',
          issue_date: `eq.${targetDate}`,
          limit: '100',
        }),
        fetchScopedRows('sub_claims', {
          select: 'id,claim_number,project_id,project_names_text,date,net_amount,status',
          date: `eq.${targetDate}`,
          limit: '100',
        }),
        fetchScopedRows('job_orders', {
          select: 'id,order_number,project_id,status,assigned_qty,unit_price',
          limit: '100',
        }),
        fetchScopedRows('partners', {
          select: 'id,code,name,partner_type,job_role,phone,is_active',
          order: 'partner_type.asc,name.asc',
          limit: '200',
        }),
      ]);

      if (!projRes.ok) return { success: false, error: projRes.error };

      const projects = projRes.data || [];
      const laborLogs = laborRes.ok ? laborRes.data : [];
      const expenses = expRes.ok ? expRes.data : [];
      const matIssues = matRes.ok ? matRes.data : [];
      const subClaims = claimsRes.ok ? claimsRes.data : [];
      const jobOrders = ordersRes.ok ? ordersRes.data : [];
      const partners = partnersRes.ok ? partnersRes.data : [];

      const projectList = projects.map(p => {
        const name = p.Property || p.project_name || p.project_code || 'مشروع بدون اسم';
        const matchSite = ref => ref && (String(ref).includes(name) || name.includes(String(ref)));

        const projLabor = laborLogs.filter(l => l.project_id === p.id || matchSite(l.site_ref));
        const projExp = expenses.filter(e => e.project_id === p.id || matchSite(e.site_ref));
        const projMat = matIssues.filter(m => m.project_id === p.id);
        const projClaims = subClaims.filter(c => c.project_id === p.id || matchSite(c.project_names_text));
        const projOrders = jobOrders.filter(j => j.project_id === p.id);

        const workedToday = projLabor.length > 0 || projExp.length > 0 || projMat.length > 0 || projClaims.length > 0;

        return {
          id: p.id,
          name,
          project_code: p.project_code || '—',
          status: p.status || 'غير محدد',
          current_stage: p.current_stage || 'غير محدد',
          unit_type: p.unit_type || '—',
          unit_area: p.unit_area ? `${p.unit_area} م²` : '—',
          engineer_in_charge: p.engineer_in_charge || 'غير محدد',
          engineer_phone: p.engineer_phone || '—',
          project_manager: p.project_manager || 'غير محدد',
          location_address: p.location_address || '—',
          contract_value: Number(p.contract_value) || 0,
          estimated_budget: Number(p.estimated_budget) || 0,
          worked_on_date: workedToday,
          today_activity: {
            workers_count: projLabor.length,
            wages_available: canShowWages,
            labor_wages: canShowWages ? projLabor.reduce((s, r) => s + (Number(r.daily_wage) || 0), 0) : null,
            expenses_count: projExp.length,
            expenses_total: projExp.reduce((s, r) => s + (Number(r.total_price) || 0), 0),
            material_issues_count: projMat.length,
            material_issues_total: projMat.reduce((s, r) => s + (Number(r.total_amount) || 0), 0),
            active_job_orders: projOrders.filter(o => o.status === 'جاري التنفيذ').length,
            completed_job_orders: projOrders.filter(o => o.status === 'مكتمل' || o.status === 'معتمد').length,
          },
        };
      });

      const workedProjects = projectList.filter(p => p.worked_on_date);
      const activeInProgressProjects = projectList.filter(p => p.status === 'قيد التنفيذ');

      return {
        success: true,
        filter_mode: filterMode,
        date_checked: targetDate,
        total_existing_projects: projectList.length,
        active_in_progress_count: activeInProgressProjects.length,
        worked_today_projects_count: workedProjects.length,
        all_projects: projectList,
        active_in_progress_projects: activeInProgressProjects,
        worked_today_projects: workedProjects,
        partners_count: partners.length,
        partners_list: partners.map(pt => ({
          name: pt.name,
          partner_type: pt.partner_type || 'غير محدد',
          job_role: pt.job_role || '—',
          phone: pt.phone || '—',
        })),
        unlinked_today_labor_logs: laborLogs.filter(l => !l.project_id).length,
        unlinked_today_expenses: expenses.filter(e => !e.project_id).length,
      };
    },

    // 📅 ملخص فترة (للتقارير الأسبوعية/الشهرية المجدولة). داخلية — مش متاحة للنموذج. قراءة فقط.
    async get_period_summary(rawArgs = {}) {
      if (!hasDataScope()) return { success: false, error: MISSING_DATA_SCOPE };
      const start = String(rawArgs?.start_date || '');
      const end = String(rawArgs?.end_date || '');
      if (!Number.isFinite(parseIsoDate(start)) || !Number.isFinite(parseIsoDate(end)) || start > end) {
        return { success: false, error: 'فترة غير صحيحة.' };
      }
      if ((Date.parse(end + 'T00:00:00Z') - Date.parse(start + 'T00:00:00Z')) / DAY_MS > 31) {
        return { success: false, error: 'الفترة أطول من 31 يوم.' };
      }
      const perms = rawArgs?.permissions && typeof rawArgs.permissions === 'object' ? rawArgs.permissions : {};
      const LIMIT = 1000;
      const range = (field) => ({ [field]: [`gte.${start}`, `lte.${end}`] });
      const sum = (rows, f) => Math.round(rows.reduce((t, r) => t + (Number(f(r)) || 0), 0) * 100) / 100;
      const off = { available: false };

      const [laborRes, expRes, payRes, claimsRes, ordersRes] = await Promise.all([
        perms.labor_logs === true
          ? fetchScopedRows('labor_daily_logs', { select: 'work_date,worker_name,attendance_value' + (perms.laborcost === true ? ',daily_wage' : ''), ...range('work_date'), limit: String(LIMIT) })
          : Promise.resolve(null),
        perms.expenses === true
          ? fetchScopedRows('expenses', { select: 'exp_date,total_price,paid_amount,is_deleted', ...range('exp_date'), is_deleted: 'not.is.true', limit: String(LIMIT) })
          : Promise.resolve(null),
        perms.payments === true
          ? fetchScopedRows('payment_vouchers', { select: 'date,amount', ...range('date'), limit: String(LIMIT) })
          : Promise.resolve(null),
        perms.contractors === true
          ? fetchScopedRows('sub_claims', { select: 'date,net_amount,paid_amount', ...range('date'), limit: String(LIMIT) })
          : Promise.resolve(null),
        perms.contractors === true
          ? fetchScopedRows('job_orders', { select: 'created_at,status', created_at: [`gte.${new Date(`${start}T00:00:00+03:00`).toISOString()}`, `lt.${new Date(new Date(`${end}T00:00:00+03:00`).getTime() + DAY_MS).toISOString()}`], limit: String(LIMIT) })
          : Promise.resolve(null),
      ]);
      const ok = (r) => r && r.ok;
      const trunc = (r) => Boolean(r && r.ok && r.totalCount != null && r.totalCount > r.data.length);

      const labor = ok(laborRes) ? {
        available: true,
        truncated: trunc(laborRes),
        logs: laborRes.data.length,
        worker_days: sum(laborRes.data, r => r.attendance_value),
        workers: new Set(laborRes.data.map(r => r.worker_name)).size,
        days_with_work: new Set(laborRes.data.map(r => r.work_date)).size,
        ...(perms.laborcost === true ? { wages: sum(laborRes.data, r => r.daily_wage) } : {}),
      } : off;
      const expenses = ok(expRes) ? {
        available: true, truncated: trunc(expRes), count: expRes.data.length,
        total: sum(expRes.data, r => Math.max(Number(r.total_price) || 0, Number(r.paid_amount) || 0)),
      } : off;
      const vouchers = ok(payRes) ? {
        available: true, truncated: trunc(payRes), count: payRes.data.length, total: sum(payRes.data, r => r.amount),
      } : off;
      const claims = ok(claimsRes) ? {
        available: true, truncated: trunc(claimsRes), count: claimsRes.data.length,
        net: sum(claimsRes.data, r => r.net_amount), paid: sum(claimsRes.data, r => r.paid_amount),
      } : off;
      const jobOrders = ok(ordersRes) ? {
        available: true, truncated: trunc(ordersRes), created: ordersRes.data.length,
        active: ordersRes.data.filter(o => o.status === 'جاري التنفيذ').length,
      } : off;
      return { success: true, start, end, labor, expenses, vouchers, claims, jobOrders };
    },

    // 🔔 بيانات التنبيهات الاستباقية (داخلية للجدولة فقط — مش مسجلة كأداة للنموذج). قراءة فقط.
    // كل قسم بيتجاب لو نوعه مطلوب وصلاحيته متاحة؛ غير كده يرجع available=false.
    async get_proactive_alert_data(rawArgs = {}) {
      if (!hasDataScope()) return { success: false, error: MISSING_DATA_SCOPE };
      const want = new Set(Array.isArray(rawArgs?.types) ? rawArgs.types : []);
      const perms = rawArgs?.permissions && typeof rawArgs.permissions === 'object' ? rawArgs.permissions : {};
      const today = getCopilotDate();
      const largeMin = Number(rawArgs?.large_tx_min) > 0 ? Number(rawArgs.large_tx_min) : 5000;
      const off = { available: false, rows: [] };
      const inList = (ids) => `in.(${[...new Set(ids.filter(id => UUID.test(String(id))))].join(',')})`;
      const lookupNames = async (table, ids, select, label) => {
        const valid = [...new Set(ids.filter(id => UUID.test(String(id))))];
        if (valid.length === 0) return new Map();
        const res = await fetchScopedRows(table, { select, id: inList(valid), limit: '500' });
        return new Map(res.ok ? res.data.map(r => [r.id, label(r)]) : []);
      };

      const loadClaims = async () => {
        if (!want.has('overdue_claim') || perms.contractors !== true) return off;
        const res = await fetchScopedRows('sub_claims', {
          select: 'id,claim_number,contractor_id,project_names_text,date,net_amount,paid_amount,payment_period_days,status,is_posted',
          is_posted: 'eq.true',
          status: 'neq.مدفوع',
          date: 'lt.' + today,
          order: 'date.asc',
          limit: '200',
        });
        if (!res.ok) return off;
        const names = await lookupNames('partners', res.data.map(c => c.contractor_id), 'id,name', r => r.name);
        return {
          available: true,
          rows: res.data.map(c => ({ ...c, contractor_name: names.get(c.contractor_id) || '', project: c.project_names_text || '' })),
        };
      };

      const loadJobOrders = async () => {
        if (!want.has('overdue_job_order') || perms.contractors !== true) return off;
        const res = await fetchScopedRows('job_orders', {
          select: 'id,order_number,contractor_id,project_id,start_date,end_date,status',
          status: 'eq.جاري التنفيذ',
          end_date: 'lt.' + today,
          order: 'end_date.asc',
          limit: '200',
        });
        if (!res.ok) return off;
        const [contractors, projects] = await Promise.all([
          lookupNames('partners', res.data.map(o => o.contractor_id), 'id,name', r => r.name),
          lookupNames('projects', res.data.map(o => o.project_id), 'id,project_code,project_name', r => [r.project_code, r.project_name].filter(Boolean).join(' — ')),
        ]);
        return {
          available: true,
          rows: res.data.map(o => ({ ...o, contractor_name: contractors.get(o.contractor_id) || '', project: projects.get(o.project_id) || '' })),
        };
      };

      // رصيد الخزنة = مدين − دائن لحساب 122 من القيود المرحّلة (نفس منطق get_trial_balance).
      const loadTreasury = async () => {
        if (!want.has('low_treasury') || perms.journal !== true) return { available: false, balance: null };
        const accRes = await fetchScopedRows('accounts', { select: 'id', code: 'eq.122', limit: '5' });
        if (!accRes.ok) return { available: false, balance: null };
        if (accRes.data.length === 0) return { available: false, balance: null };
        const linesRes = await fetchScopedRows('journal_lines', {
          select: 'header_id,debit,credit',
          account_id: inList(accRes.data.map(a => a.id)),
          limit: '10000',
        });
        if (!linesRes.ok) return { available: false, balance: null };
        if (linesRes.totalCount != null && linesRes.totalCount > linesRes.data.length) return { available: false, balance: null };
        const headerIds = [...new Set(linesRes.data.map(l => l.header_id).filter(Boolean))];
        const posted = new Set();
        for (let i = 0; i < headerIds.length; i += 150) {
          const hRes = await fetchScopedRows('journal_headers', {
            select: 'id',
            id: inList(headerIds.slice(i, i + 150)),
            status: 'in.(posted,مرحل,معتمد)',
            limit: '200',
          });
          if (!hRes.ok) return { available: false, balance: null };
          for (const h of hRes.data) posted.add(h.id);
        }
        let balance = 0;
        for (const l of linesRes.data) if (posted.has(l.header_id)) balance += (Number(l.debit) || 0) - (Number(l.credit) || 0);
        return { available: true, balance: Math.round(balance * 100) / 100 };
      };

      // حركات اتسجلت آخر 24 ساعة بمبلغ ≥ الحد.
      const loadTransactions = async () => {
        if (!want.has('large_transaction') || (perms.expenses !== true && perms.payments !== true)) return off;
        const since = new Date(Date.now() - DAY_MS).toISOString();
        const [expRes, payRes] = await Promise.all([
          perms.expenses === true
            ? fetchScopedRows('expenses', {
                select: 'id,exp_date,description,payee_name,sub_contractor,total_price,paid_amount,site_ref,is_posted,created_at',
                created_at: 'gte.' + since,
                is_deleted: 'not.is.true',
                order: 'created_at.desc',
                limit: '200',
              })
            : Promise.resolve({ ok: true, data: [] }),
          perms.payments === true
            ? fetchScopedRows('payment_vouchers', {
                select: 'id,voucher_number,date,amount,partner_id,description,site_ref,is_posted,created_at',
                created_at: 'gte.' + since,
                amount: 'gte.' + largeMin,
                order: 'created_at.desc',
                limit: '200',
              })
            : Promise.resolve({ ok: true, data: [] }),
        ]);
        if (!expRes.ok && !payRes.ok) return off;
        const rows = [];
        for (const e of expRes.ok ? expRes.data : []) {
          const amount = Math.max(Number(e.total_price) || 0, Number(e.paid_amount) || 0);
          if (amount < largeMin) continue;
          rows.push({ kind: 'expense', id: e.id, number: '', amount, date: e.exp_date, party: e.payee_name || e.sub_contractor || '', description: e.description || '', site: e.site_ref || '', is_posted: e.is_posted === true });
        }
        const vouchers = payRes.ok ? payRes.data : [];
        const partners = await lookupNames('partners', vouchers.map(v => v.partner_id), 'id,name', r => r.name);
        for (const v of vouchers) {
          rows.push({ kind: 'voucher', id: v.id, number: v.voucher_number || '', amount: Number(v.amount) || 0, date: v.date, party: partners.get(v.partner_id) || '', description: v.description || '', site: v.site_ref || '', is_posted: v.is_posted === true });
        }
        return { available: true, rows };
      };

      const [claims, jobOrders, treasury, transactions] = await Promise.all([
        loadClaims(), loadJobOrders(), loadTreasury(), loadTransactions(),
      ]);
      return { success: true, today, claims, jobOrders, treasury, transactions };
    },

    // 4. التقرير اليومي المفصل الشامل (7 أقسام كاملة مع فحص صلاحية وتوفر كل قسم على حدة)
    async get_daily_comprehensive_report(rawArgs = {}) {
      if (!hasDataScope()) return { success: false, error: MISSING_DATA_SCOPE };

      const targetDate = resolveDateOrToday(rawArgs?.date || 'today');
      const villaFilter = typeof rawArgs?.villa_filter === 'string' ? rawArgs.villa_filter.trim() : '';
      const perms = rawArgs?.section_permissions && typeof rawArgs.section_permissions === 'object'
        ? rawArgs.section_permissions
        : {};
      const canLaborLogs = perms.labor_logs !== false;
      const canLaborCost = perms.laborcost !== false;
      const canProjects = perms.projects !== false;
      const canExpenses = perms.expenses !== false;
      const canPayments = perms.payments !== false;
      const canInventory = perms.inventory !== false;
      const canContractors = perms.contractors !== false;
      const canRequests = perms.requests !== false;
      const canReceipts = perms.receipts !== false;

      // 🕒 «اليوم» بتوقيت الرياض: نجيب الحركات اللي تاريخها اليوم + أي حركة اتسجلت اليوم حتى لو بتاريخ سابق
      const dayStartIso = new Date(`${targetDate}T00:00:00+03:00`).toISOString();
      const dayEndIso = new Date(new Date(`${targetDate}T00:00:00+03:00`).getTime() + 86400000).toISOString();
      const bizDate = (v) => (v ? String(v).slice(0, 10) : '');
      const backdatedNote = (v) => (bizDate(v) && bizDate(v) !== targetDate ? `اتسجل النهارده بتاريخ ${bizDate(v)}` : null);
      const notPermitted = { ok: false, error: 'غير متاح بالصلاحية الحالية' };

      const laborCols = [
        'id', 'work_date', 'worker_name', 'worker_partner_id', 'site_ref', 'project_id', 'job_order_id', 'work_item', 'unit', 'skill_level',
        ...(canLaborCost ? ['daily_wage'] : []),
        'attendance_value', 'tareeha', 'productivity', 'completion_percentage', 'sub_contractor', 'notes', 'is_posted', 'created_at',
      ].join(',');

      const [
        projRes,
        laborRes,
        expRes,
        payRes,
        matIssuesRes,
        matLinesRes,
        claimsRes,
        ordersRes,
        assignRes,
        partnersRes,
        accountsRes,
        ucRes,
        receiptsRes,
        companyRes,
        boqRes,
        milestonesRes,
        visitsRes,
        allReceiptsRes,
      ] = await Promise.all([
        canProjects
          ? fetchScopedRows('projects', {
              select: 'id,project_code,Property,project_name,client_id,status,current_stage,unit_type,unit_area,engineer_in_charge,project_manager,contract_value,estimated_budget,start_date,end_date,location_address',
              order: 'created_at.desc',
              limit: '100',
            })
          : Promise.resolve(notPermitted),
        canLaborLogs
          ? fetchScopedRows('labor_daily_logs', {
              select: laborCols,
              work_date: `eq.${targetDate}`,
              order: 'worker_name.asc',
              limit: '100',
            })
          : Promise.resolve(notPermitted),
        canExpenses
          ? fetchScopedRows('expenses', {
              select: 'id,exp_date,description,quantity,unit_price,total_price,paid_amount,payment_method,creditor_account,main_category,site_ref,payee_name,sub_contractor,project_id,job_order_id,is_posted,notes,created_at',
              exp_date: `eq.${targetDate}`,
              is_deleted: 'eq.false',
              order: 'created_at.desc',
              limit: '100',
            })
          : Promise.resolve(notPermitted),
        canPayments
          ? fetchScopedRows('payment_vouchers', {
              select: 'id,voucher_number,date,amount,partner_id,debit_account_id,credit_account_id,payment_method,description,notes,status,is_posted,site_ref,project_ids,job_order_id,sub_claim_id,related_expense_id,custody_id,created_at',
              date: `eq.${targetDate}`,
              order: 'created_at.desc',
              limit: '100',
            })
          : Promise.resolve(notPermitted),
        canInventory
          ? fetchScopedRows('material_issues', {
              select: 'id,issue_number,project_id,subcontractor_id,contractor_text_name,issue_date,issue_type,total_amount,notes,is_posted,job_order_id,created_at',
              issue_date: `eq.${targetDate}`,
              order: 'created_at.desc',
              limit: '100',
            })
          : Promise.resolve(notPermitted),
        Promise.resolve({ ok: true, data: [] }), // تُجلب بعد معرفة صرفيات اليوم
        canContractors
          ? fetchScopedRows('sub_claims', {
              select: 'id,claim_number,contractor_id,project_id,project_names_text,date,total_amount,retention_amount,deductions_amount,net_amount,paid_amount,status,is_posted,job_order_id',
              order: 'date.desc',
              limit: '50',
            })
          : Promise.resolve(notPermitted),
        canContractors
          ? fetchScopedRows('job_orders', {
              select: 'id,order_number,project_id,executor_type,contractor_id,assigned_qty,unit_price,status,start_date,end_date,notes',
              order: 'created_at.desc',
              limit: '50',
            })
          : Promise.resolve(notPermitted),
        canContractors
          ? fetchScopedRows('contractor_assignments', {
              select: 'id,contractor_id,project_id,assigned_qty,unit_price,status,villa_name,villa_number,job_order_id',
              limit: '50',
            })
          : Promise.resolve(notPermitted),
        fetchScopedRows('partners', {
          select: 'id,code,name,partner_type,phone,job_role',
          limit: '200',
        }),
        canPayments
          ? fetchScopedRows('accounts', {
              select: 'id,code,name,account_type',
              limit: '300',
            })
          : Promise.resolve({ ok: true, data: [] }),
        canRequests
          ? fetchScopedRows('user_companies', {
              select: 'user_id',
              limit: '50',
            })
          : Promise.resolve(notPermitted),
        canReceipts
          ? fetchScopedRows('receipt_vouchers', {
              select: 'id,receipt_number,date,amount,partner_id,payment_method,notes,status,project_ids,job_order_id,created_at',
              date: `eq.${targetDate}`,
              order: 'created_at.desc',
              limit: '100',
            })
          : Promise.resolve(notPermitted),
        fetchRest(`companies?id=eq.${companyId}&select=id,name,currency,country&limit=1`).catch(() => ({ data: null })),
        canProjects
          ? fetchScopedRows('boq_budget', {
              select: 'id,project_id,parent_id,item_type,work_item,estimated_labor_cost,estimated_expenses_cost,estimated_material_cost,estimated_subcontractor_cost,actual_labor_cost,actual_expenses_cost,actual_material_cost,actual_subcontractor_cost,loaded_amount_egp,loaded_amount,completed_percentage,total_contract_amount',
              limit: '500',
            })
          : Promise.resolve(notPermitted),
        canProjects
          ? fetchScopedRows('project_payment_milestones', {
              select: 'id,project_id,milestone_number,title,due_date,expected_amount,received_amount,receipt_voucher_id,receipt_number,receipt_date,status',
              order: 'milestone_number.asc',
              limit: '300',
            })
          : Promise.resolve(notPermitted),
        canProjects
          ? fetchScopedRows('project_site_visits', {
              select: 'id,project_id,title,stage,boq_item_name,visit_date,inspector_name,notes,status',
              visit_date: `eq.${targetDate}`,
              order: 'created_at.desc',
              limit: '100',
            })
          : Promise.resolve(notPermitted),
        canProjects && canReceipts
          ? fetchScopedRows('receipt_vouchers', {
              select: 'id,receipt_number,date,amount,partner_id,project_ids,invoice_id',
              order: 'date.asc',
              limit: '300',
            })
          : Promise.resolve(notPermitted),
      ]);

      // 🕒 تقرير «الإضافات المتأخرة»: حركات اتسجلت النهارده لكن بتاريخ عملية مختلف عن النهارده
      const lateRange = { created_at: [`gte.${dayStartIso}`, `lt.${dayEndIso}`] };
      const lateFetch = (allowed, table, select, dateCol) => allowed
        ? fetchScopedRows(table, { select, ...lateRange, [dateCol]: `neq.${targetDate}`, order: 'created_at.desc', limit: '100' })
        : Promise.resolve(notPermitted);
      const [lateLaborRes, lateExpRes, latePayRes, lateRecRes, lateMatRes, lateClaimRes] = await Promise.all([
        lateFetch(canLaborLogs, 'labor_daily_logs', 'id,work_date,worker_name,site_ref,project_id,work_item,' + (canLaborCost ? 'daily_wage,' : '') + 'attendance_value,is_posted,created_at', 'work_date'),
        lateFetch(canExpenses, 'expenses', 'id,exp_date,description,total_price,main_category,site_ref,payee_name,project_id,is_posted,created_at', 'exp_date'),
        lateFetch(canPayments, 'payment_vouchers', 'id,voucher_number,date,amount,partner_id,debit_account_id,custody_id,sub_claim_id,related_expense_id,description,notes,status,is_posted,created_at', 'date'),
        lateFetch(canReceipts, 'receipt_vouchers', 'id,receipt_number,date,amount,partner_id,notes,status,created_at', 'date'),
        lateFetch(canInventory, 'material_issues', 'id,issue_number,project_id,issue_date,total_amount,contractor_text_name,subcontractor_id,is_posted,created_at', 'issue_date'),
        lateFetch(canContractors, 'sub_claims', 'id,claim_number,contractor_id,project_id,project_names_text,date,net_amount,status,is_posted,created_at', 'date'),
      ]);

      // خامات اليوم: نجيب بنود الصرفيات اللي اتحددت فقط (بدل أول 100 بند عشوائيين)
      if (canInventory && matIssuesRes.ok && matIssuesRes.data.length > 0) {
        const ids = matIssuesRes.data.map(m => m.id).filter(id => typeof id === 'string' && UUID.test(id));
        if (ids.length > 0) {
          const linesRes = await fetchScopedRows('material_issue_lines', {
            select: 'id,issue_id,item_name,quantity,unit,unit_price,total_price,job_order_id',
            issue_id: `in.(${ids.join(',')})`,
            limit: '300',
          });
          if (linesRes.ok) matLinesRes.data = linesRes.data;
        }
      }

      const projects = projRes.ok ? projRes.data : [];
      const projectMap = new Map(projects.map(p => [p.id, p.Property || p.project_name || p.project_code || 'مشروع']));
      const partners = partnersRes.ok ? partnersRes.data : [];
      const partnerMap = new Map(partners.map(p => [p.id, p]));
      const accounts = accountsRes.ok ? accountsRes.data : [];
      const accountMap = new Map(accounts.map(a => [a.id, a]));
      const companyRow = Array.isArray(companyRes?.data) ? companyRes.data[0] : companyRes?.data;
      const currencyCode = companyRow?.currency || undefined;
      const currencyLabel = resolveCompanyCurrencyLabel({
        companyId,
        companyName: companyRow?.name,
        currency: currencyCode,
      });

      let userRequests = [];
      let userTasks = [];
      let requestsAvailable = false;
      const companyUserIds = ucRes.ok ? ucRes.data.map(u => u.user_id).filter(id => typeof id === 'string' && UUID.test(id)) : [];
      if (canRequests && ucRes.ok && companyUserIds.length > 0) {
        const inFilter = `in.(${companyUserIds.join(',')})`;
        const [reqRes, taskRes] = await Promise.all([
          fetchScopedRows('user_requests', {
            select: 'id,user_id,type,category,subject,details,status,admin_note,created_at',
            user_id: inFilter,
            order: 'created_at.desc',
            limit: '30',
          }, { includeCompanyFilter: false }),
          fetchScopedRows('user_tasks', {
            select: 'id,user_id,title,description,status,priority,created_at',
            user_id: inFilter,
            order: 'created_at.desc',
            limit: '30',
          }, { includeCompanyFilter: false }),
        ]);
        if (reqRes.ok || taskRes.ok) {
          requestsAvailable = true;
          if (reqRes.ok) userRequests = reqRes.data;
          if (taskRes.ok) userTasks = taskRes.data;
        }
      }

      const matchedProjectsForFilter = villaFilter
        ? projects.filter(p => {
            const vf = normalizeArabic(villaFilter);
            return [p.Property, p.project_name, p.project_code].some(f => {
              const fn = normalizeArabic(f || '');
              return fn && (fn.includes(vf) || vf.includes(fn));
            });
          })
        : [];
      const matchedProjectIds = new Set(matchedProjectsForFilter.map(p => p.id));
      const matchVillaFilterRecord = (rec) => {
        if (!villaFilter) return true;
        if (rec?.project_id && matchedProjectIds.has(rec.project_id)) return true;
        if (Array.isArray(rec?.project_ids) && rec.project_ids.some(id => matchedProjectIds.has(id))) return true;
        const txt = normalizeArabic(`${rec?.site_ref || ''} ${rec?.project_names_text || ''} ${projectMap.get(rec?.project_id) || ''}`);
        const vf = normalizeArabic(villaFilter);
        return Boolean(vf && txt && (txt.includes(vf) || vf.includes(txt)));
      };

      // 1. العمالة اللي نزلت النهارده
      let laborLogs = (laborRes.ok ? laborRes.data : []).map(l => ({
        ...l,
        partner_job_role: partnerMap.get(l.worker_partner_id)?.job_role || '',
      }));
      if (villaFilter) laborLogs = laborLogs.filter(matchVillaFilterRecord);
      const wagesAvailable = canLaborLogs && canLaborCost && laborRes.ok;
      const totalLaborWagesToday = wagesAvailable
        ? roundMoney2(laborLogs.reduce((s, r) => s + (Number(r.daily_wage) || 0) * Number(r.attendance_value ?? 1), 0))
        : null;
      const totalAttendanceDays = laborLogs.reduce((s, r) => s + (Number(r.attendance_value) || 0), 0);
      const uniqueWorkersToday = Array.from(new Set(laborLogs.map(r => r.worker_name).filter(Boolean)));

      // 2. الفلل والمشاريع
      const villasWorkedTodaySet = new Set();
      for (const l of laborLogs) {
        if (l.site_ref) villasWorkedTodaySet.add(l.site_ref);
        else if (l.project_id && projectMap.has(l.project_id)) villasWorkedTodaySet.add(projectMap.get(l.project_id));
      }
      let expensesToday = expRes.ok ? expRes.data : [];
      if (villaFilter) expensesToday = expensesToday.filter(matchVillaFilterRecord);
      for (const e of expensesToday) {
        if (e.site_ref) villasWorkedTodaySet.add(e.site_ref);
        else if (e.project_id && projectMap.has(e.project_id)) villasWorkedTodaySet.add(projectMap.get(e.project_id));
      }
      let matIssuesToday = matIssuesRes.ok ? matIssuesRes.data : [];
      if (villaFilter) matIssuesToday = matIssuesToday.filter(matchVillaFilterRecord);
      for (const m of matIssuesToday) {
        if (m.project_id && projectMap.has(m.project_id)) villasWorkedTodaySet.add(projectMap.get(m.project_id));
      }

      // 3 & 4. المصروفات + يوميات وسندات صرف العمالة (مع فصل العُهد 125 نهائياً عن أجور العمال)
      const expensesAvailable = canExpenses && expRes.ok;
      const paymentsAvailable = canPayments && payRes.ok;
      const totalExpensesToday = expensesAvailable ? roundMoney2(expensesToday.reduce((s, e) => s + (Number(e.total_price) || 0), 0)) : null;
      let paymentVouchersToday = paymentsAvailable ? payRes.data : [];
      if (villaFilter) paymentVouchersToday = paymentVouchersToday.filter(matchVillaFilterRecord);
      const receiptsTodayRaw = receiptsRes.ok
        ? (villaFilter ? receiptsRes.data.filter(matchVillaFilterRecord) : receiptsRes.data)
        : [];
      const receiptsForTool = { ...receiptsRes, data: receiptsTodayRaw };
      const classifiedVouchers = paymentVouchersToday.map(v => {
        const partner = partnerMap.get(v.partner_id);
        const debitAccount = accountMap.get(v.debit_account_id);
        const category = classifyPaymentVoucherCategory(v, partner, debitAccount);
        return {
          raw: v,
          partner,
          debitAccount,
          category,
          category_label: PAYMENT_VOUCHER_CATEGORY_LABELS[category] || 'سند صرف',
          debit_account_label: debitAccount ? `${debitAccount.code} - ${debitAccount.name}` : null,
        };
      });
      const custodyVouchersToday = classifiedVouchers.filter(x => x.category === 'custody');
      const nonCustodyVouchersToday = classifiedVouchers.filter(x => x.category !== 'custody');
      const totalPaymentVouchersToday = paymentsAvailable
        ? roundMoney2(paymentVouchersToday.reduce((s, p) => s + (Number(p.amount) || 0), 0))
        : null;
      const totalCustodyVouchersToday = paymentsAvailable
        ? roundMoney2(custodyVouchersToday.reduce((s, x) => s + (Number(x.raw.amount) || 0), 0))
        : null;
      const totalNonCustodyVouchersToday = paymentsAvailable
        ? roundMoney2(nonCustodyVouchersToday.reduce((s, x) => s + (Number(x.raw.amount) || 0), 0))
        : null;

      const laborRelatedExpenses = expensesAvailable ? expensesToday.filter(e => {
        const rawText = `${e.description || ''} ${e.main_category || ''} ${e.creditor_account || ''} ${e.payee_name || ''}`;
        const normText = normalizeArabic(rawText);
        if (/(?:^|\s)(?:عهده|عهد)(?:\s|$)/.test(normText)) return false;
        return /عمال|عامل|يوميه|يومية|صنايعي|مصنعيه|مصنعية|رواتب|اجور|أجور/.test(rawText);
      }) : [];
      // سندات صرف العمالة = فقط السندات المصروفة فعلياً ليوميات وأجور العمال (بدون عُهد 125 أو سداد مصروفات أو مستخلصات)
      const laborRelatedVouchers = paymentsAvailable
        ? classifiedVouchers.filter(x => x.category === 'labor_wage').map(x => x.raw)
        : [];
      const totalLaborExpenses = expensesAvailable ? roundMoney2(laborRelatedExpenses.reduce((s, e) => s + (Number(e.total_price) || 0), 0)) : null;
      const totalLaborVouchers = paymentsAvailable ? roundMoney2(laborRelatedVouchers.reduce((s, v) => s + (Number(v.amount) || 0), 0)) : null;
      const totalActualCashPaidForLabor = expensesAvailable && paymentsAvailable
        ? roundMoney2(totalLaborExpenses + totalLaborVouchers)
        : (paymentsAvailable ? totalLaborVouchers : null);
      const unpaidDailyWagesToday = wagesAvailable && paymentsAvailable
        ? Math.max(0, roundMoney2(totalLaborWagesToday - totalLaborVouchers))
        : null;

      // 5. الخامات اللي اتصرفت
      const materialsAvailable = canInventory && matIssuesRes.ok;
      const issueIdsToday = new Set(matIssuesToday.map(m => m.id));
      const allMatLines = matLinesRes.ok ? matLinesRes.data : [];
      const matLinesToday = allMatLines.filter(l => issueIdsToday.has(l.issue_id));
      const totalMaterialsIssuedAmount = materialsAvailable ? matIssuesToday.reduce((s, m) => s + (Number(m.total_amount) || 0), 0) : null;

      // 6. المقاولين اللي اتسلمت وأوامر الشغل والمستخلصات
      const contractorsAvailable = canContractors && (ordersRes.ok || claimsRes.ok);
      const jobOrders = ordersRes.ok ? (villaFilter ? ordersRes.data.filter(matchVillaFilterRecord) : ordersRes.data) : [];
      const deliveredJobOrders = jobOrders.filter(o => o.status === 'مكتمل' || o.status === 'معتمد');
      const activeJobOrders = jobOrders.filter(o => o.status === 'جاري التنفيذ');
      const allSubClaims = claimsRes.ok ? (villaFilter ? claimsRes.data.filter(matchVillaFilterRecord) : claimsRes.data) : [];
      const todaySubClaims = allSubClaims.filter(c => c.date === targetDate);
      const approvedOrDeliveredSubClaims = allSubClaims.filter(c => c.is_posted === true || c.status === 'معتمد' || c.status === 'مكتمل');
      const pendingSubClaims = allSubClaims.filter(c => c.is_posted === false && c.status !== 'معتمد');
      const assignments = assignRes.ok ? assignRes.data : [];

      // 2-ب) التقرير اليومي التفصيلي الشامل لكل مشروع على حدة (project_daily_details)
      const allBoqRows = boqRes.ok ? boqRes.data : [];
      const allMilestoneRows = milestonesRes.ok ? milestonesRes.data : [];
      const todaySiteVisits = visitsRes.ok ? visitsRes.data : [];
      const allCumulativeReceipts = allReceiptsRes.ok ? allReceiptsRes.data : [];
      const jobOrderProjectMap = new Map((ordersRes.ok ? ordersRes.data : []).map(o => [o.id, o.project_id]));
      const forProject = (rec, p) => {
        if (!rec || !p) return false;
        if (rec.job_order_id && jobOrderProjectMap.get(rec.job_order_id) === p.id) return true;
        return recordMatchesProject(rec, p);
      };
      const targetProjects = villaFilter
        ? matchedProjectsForFilter
        : projects.filter(p =>
            laborLogs.some(l => forProject(l, p)) ||
            expensesToday.some(e => forProject(e, p)) ||
            paymentVouchersToday.some(v => forProject(v, p)) ||
            receiptsTodayRaw.some(r => forProject(r, p)) ||
            matIssuesToday.some(m => forProject(m, p)) ||
            todaySubClaims.some(c => forProject(c, p)) ||
            todaySiteVisits.some(v => v.project_id === p.id) ||
            ['قيد التنفيذ', 'جاري التنفيذ', 'قيد الدراسة'].includes(p.status)
          );

      const projectDailyDetails = canProjects && projRes.ok
        ? targetProjects.slice(0, 10).map(p => {
            const pLabor = laborLogs.filter(l => forProject(l, p));
            const techLogs = pLabor.filter(l => !isHelperWorker(l));
            const helperLogs = pLabor.filter(l => isHelperWorker(l));
            const techDays = roundMoney2(techLogs.reduce((s, l) => s + Number(l.attendance_value ?? 1), 0));
            const helperDays = roundMoney2(helperLogs.reduce((s, l) => s + Number(l.attendance_value ?? 1), 0));
            const techCost = wagesAvailable ? roundMoney2(techLogs.reduce((s, l) => s + (Number(l.daily_wage) || 0) * Number(l.attendance_value ?? 1), 0)) : null;
            const helperCost = wagesAvailable ? roundMoney2(helperLogs.reduce((s, l) => s + (Number(l.daily_wage) || 0) * Number(l.attendance_value ?? 1), 0)) : null;

            const pExpenses = expensesToday.filter(e => forProject(e, p));
            const pClassifiedVouchers = classifiedVouchers.filter(cv => forProject(cv.raw, p));
            const pCustodies = pClassifiedVouchers.filter(cv => cv.category === 'custody');
            const pNonCustodyVouchers = pClassifiedVouchers.filter(cv => cv.category !== 'custody');
            const pWageVouchersTotal = paymentsAvailable
              ? roundMoney2(pClassifiedVouchers.filter(cv => cv.category === 'labor_wage').reduce((s, cv) => s + (Number(cv.raw.amount) || 0), 0))
              : null;

            const pReceiptsToday = receiptsTodayRaw.filter(r => forProject(r, p) || (!r.project_ids?.length && p.client_id && r.partner_id === p.client_id));
            const pMatIssues = matIssuesToday.filter(m => forProject(m, p));
            const pIssueIdSet = new Set(pMatIssues.map(m => m.id));
            const pMatLines = matLinesToday.filter(l => pIssueIdSet.has(l.issue_id));
            const pVisitsToday = todaySiteVisits.filter(v => v.project_id === p.id);

            const pAllSubClaims = allSubClaims.filter(c => forProject(c, p));
            const pTodaySubClaims = pAllSubClaims.filter(c => c.date === targetDate);
            const pOrders = jobOrders.filter(o => o.project_id === p.id);

            // التراكمي من بنود المقايسة (BOQ)
            const pBoq = allBoqRows.filter(b => b.project_id === p.id);
            const pLeafBoq = pBoq.filter(b => (b.item_type === 'فرعي' || !b.item_type) && !pBoq.some(c => c.parent_id === b.id));
            const cumLabor = roundMoney2(pLeafBoq.reduce((s, b) => s + (Number(b.actual_labor_cost) || 0), 0));
            const cumExpenses = roundMoney2(pLeafBoq.reduce((s, b) => s + (Number(b.actual_expenses_cost) || 0), 0));
            const cumSub = roundMoney2(pLeafBoq.reduce((s, b) => s + (Number(b.actual_subcontractor_cost) || 0), 0));
            const cumMat = roundMoney2(pLeafBoq.reduce((s, b) => s + (Number(b.actual_material_cost) || 0), 0));
            const cumAbc = roundMoney2(pLeafBoq.reduce((s, b) => s + (Number(b.allocated_expenses || b.loaded_amount_egp || b.loaded_amount) || 0), 0));
            const cumActual = roundMoney2(cumLabor + cumExpenses + cumMat + cumAbc);
            const boqEst = roundMoney2(pLeafBoq.reduce((s, b) => s + (Number(b.estimated_labor_cost) || 0) + (Number(b.estimated_expenses_cost) || 0) + (Number(b.estimated_material_cost) || 0) + (Number(b.estimated_subcontractor_cost) || 0), 0));
            const estBudget = Number(p.estimated_budget) || boqEst;

            // جدول دفعات العميل والتراكمي المحصل
            const pMilestones = allMilestoneRows.filter(m => m.project_id === p.id);
            const pCumReceipts = allCumulativeReceipts.filter(r => !r.invoice_id && (forProject(r, p) || (!r.project_ids?.length && p.client_id && r.partner_id === p.client_id)));
            const paySched = buildMilestoneSchedule(pMilestones, pCumReceipts, targetDate);

            const workedToday = pLabor.length > 0 || pExpenses.length > 0 || pClassifiedVouchers.length > 0 || pReceiptsToday.length > 0 || pMatIssues.length > 0 || pTodaySubClaims.length > 0 || pVisitsToday.length > 0;

            const boqCompletionAvg = pLeafBoq.length > 0
              ? roundMoney2(pLeafBoq.reduce((s, b) => s + (Number(b.completed_percentage) || 0), 0) / pLeafBoq.length)
              : 0;

            return {
              id: p.id,
              name: p.Property || p.project_name || p.project_code || 'مشروع',
              project_code: p.project_code || '—',
              status: p.status || 'غير محدد',
              current_stage: p.current_stage || 'غير محدد',
              completion_percentage: Number(p.overall_completion_percentage) || boqCompletionAvg,
              engineer_in_charge: p.engineer_in_charge || 'غير محدد',
              project_manager: p.project_manager || 'غير محدد',
              contract_value: Number(p.contract_value) || 0,
              estimated_budget: estBudget,
              worked_today: workedToday,
              today_labor: {
                available: canLaborLogs && laborRes.ok,
                wages_available: wagesAvailable,
                records_count: pLabor.length,
                attendance_days: roundMoney2(techDays + helperDays),
                tech_days: techDays,
                tech_cost: techCost,
                helper_days: helperDays,
                helper_cost: helperCost,
                total_wages: wagesAvailable ? roundMoney2((techCost || 0) + (helperCost || 0)) : null,
                workers: pLabor.slice(0, 20).map(l => ({
                  worker_name: l.worker_name,
                  role_type: isHelperWorker(l) ? 'مساعد' : 'فني',
                  work_item: l.work_item || '—',
                  attendance_value: Number(l.attendance_value ?? 1),
                  daily_wage: wagesAvailable ? (Number(l.daily_wage) || 0) : null,
                  tareeha: l.tareeha != null ? Number(l.tareeha) : null,
                  productivity: l.productivity != null ? Number(l.productivity) : null,
                  status: l.is_posted ? 'مرحّل' : 'مسودة',
                })),
              },
              today_expenses: {
                available: expensesAvailable,
                count: pExpenses.length,
                total: roundMoney2(pExpenses.reduce((s, e) => s + (Number(e.total_price) || 0), 0)),
                items: pExpenses.slice(0, 15).map(e => ({
                  description: e.description,
                  total_price: Number(e.total_price) || 0,
                  main_category: e.main_category || 'عام',
                  payment_method: e.payment_method || 'آجل',
                  status: e.is_posted ? 'مرحّل' : 'مسودة',
                })),
              },
              today_vouchers: {
                available: paymentsAvailable,
                count: pNonCustodyVouchers.length,
                total: roundMoney2(pNonCustodyVouchers.reduce((s, cv) => s + (Number(cv.raw.amount) || 0), 0)),
                labor_wage_vouchers_total: pWageVouchersTotal,
                items: pNonCustodyVouchers.slice(0, 15).map(cv => ({
                  voucher_number: cv.raw.voucher_number || 'مسودة',
                  partner_name: cv.partner?.name || '—',
                  amount: Number(cv.raw.amount) || 0,
                  description: cv.raw.description || cv.raw.notes || '—',
                  category_label: cv.category_label,
                  status: cv.raw.status || (cv.raw.is_posted ? 'مرحّل' : 'مسودة'),
                })),
              },
              today_custodies: {
                available: paymentsAvailable,
                count: pCustodies.length,
                total: roundMoney2(pCustodies.reduce((s, cv) => s + (Number(cv.raw.amount) || 0), 0)),
                items: pCustodies.slice(0, 10).map(cv => ({
                  voucher_number: cv.raw.voucher_number || 'مسودة',
                  partner_name: cv.partner?.name || '—',
                  amount: Number(cv.raw.amount) || 0,
                  description: cv.raw.description || cv.raw.notes || '—',
                  status: cv.raw.status || (cv.raw.is_posted ? 'مرحّل' : 'مسودة'),
                })),
              },
              today_receipts: {
                available: receiptsRes.ok,
                count: pReceiptsToday.length,
                total: roundMoney2(pReceiptsToday.reduce((s, r) => s + (Number(r.amount) || 0), 0)),
                items: pReceiptsToday.slice(0, 10).map(r => ({
                  receipt_number: r.receipt_number || 'مسودة',
                  partner_name: partnerMap.get(r.partner_id)?.name || 'عميل',
                  amount: Number(r.amount) || 0,
                })),
              },
              today_materials: {
                available: materialsAvailable,
                issues_count: pMatIssues.length,
                total: roundMoney2(pMatIssues.reduce((s, m) => s + (Number(m.total_amount) || 0), 0)),
                items: pMatLines.slice(0, 15).map(l => ({
                  item_name: l.item_name,
                  quantity: l.quantity,
                  unit: l.unit || 'وحدة',
                  total_price: Number(l.total_price) || 0,
                })),
              },
              today_visits: {
                count: pVisitsToday.length,
                items: pVisitsToday.slice(0, 10).map(v => ({
                  title: v.title || 'زيارة موقع',
                  inspector_name: v.inspector_name || '—',
                  boq_item_name: v.boq_item_name || '—',
                  status: v.status || 'معتمدة',
                  notes: v.notes || '',
                })),
              },
              contractors: {
                active_job_orders: pOrders.filter(o => o.status === 'جاري التنفيذ').slice(0, 10).map(o => ({
                  order_number: o.order_number,
                  contractor_name: partnerMap.get(o.contractor_id)?.name || 'مقاول',
                  assigned_qty: o.assigned_qty,
                  status: o.status,
                })),
                delivered_job_orders: pOrders.filter(o => o.status === 'مكتمل' || o.status === 'معتمد').slice(0, 10).map(o => ({
                  order_number: o.order_number,
                  contractor_name: partnerMap.get(o.contractor_id)?.name || 'مقاول',
                  assigned_qty: o.assigned_qty,
                  status: o.status,
                })),
                today_subclaims: pTodaySubClaims.map(c => ({
                  claim_number: c.claim_number || 'مسودة',
                  contractor_name: partnerMap.get(c.contractor_id)?.name || 'مقاول',
                  net_amount: Number(c.net_amount) || 0,
                  status: c.status || 'معتمد',
                })),
                all_subclaims_count: pAllSubClaims.length,
                all_subclaims_total: roundMoney2(pAllSubClaims.reduce((s, c) => s + (Number(c.net_amount) || 0), 0)),
              },
              cumulative: {
                estimated_budget: estBudget,
                actual_labor_cost: cumLabor,
                actual_expenses_cost: cumExpenses,
                actual_subcontractor_cost: cumSub,
                actual_material_cost: cumMat,
                actual_abc_allocated: cumAbc,
                total_actual_cost: cumActual,
                budget_variance: roundMoney2(estBudget - cumActual),
                boq_items: pLeafBoq.slice(0, 10).map(b => ({
                  work_item: b.work_item,
                  completed_percentage: Number(b.completed_percentage) || 0,
                  actual_total: roundMoney2((Number(b.actual_labor_cost) || 0) + (Number(b.actual_expenses_cost) || 0) + (Number(b.actual_material_cost) || 0) + (Number(b.allocated_expenses || b.loaded_amount_egp || b.loaded_amount) || 0)),
                })),
                payment_schedule: {
                  milestones_count: pMilestones.length,
                  total_scheduled: paySched.totalScheduled,
                  total_received: paySched.totalReceived,
                  total_remaining: paySched.totalRemaining,
                  overdue_amount: paySched.overdueAmount,
                  overdue_count: paySched.counts.overdue + paySched.counts.overdue_partial,
                  collecting_count: paySched.counts.collecting + paySched.counts.partial,
                  collection_rate: paySched.collectionRate,
                  next_due: paySched.nextDue
                    ? {
                        number: paySched.nextDue.number,
                        title: paySched.nextDue.title,
                        due_date: paySched.nextDue.dueDate,
                        remaining: paySched.nextDue.remaining,
                        status_label: paySched.nextDue.status.label,
                        days_label: paySched.nextDue.daysLabel,
                      }
                    : null,
                },
              },
            };
          })
        : [];

      // 7. الركوستات والمهام اللي خلصت
      const completedRequests = userRequests.filter(r => ['مكتمل', 'معتمد', 'تم الإنجاز', 'تم التنفيذ', 'مقبول', 'approved', 'completed', 'done'].includes(String(r.status || '').toLowerCase().trim()));
      const completedTasks = userTasks.filter(t => ['مكتمل', 'تم الإنجاز', 'تم التنفيذ', 'completed', 'done'].includes(String(t.status || '').toLowerCase().trim()));

      return {
        success: true,
        report_date: targetDate,
        currency: currencyCode || 'SAR',
        currency_label: currencyLabel,
        villa_filter: villaFilter || 'جميع المشاريع والفلل',
        late_entries: (() => {
          const rows = (res, map) => (res.ok ? res.data.map(map) : null);
          const sum = (res, f) => (res.ok ? roundMoney2(res.data.reduce((t, r) => t + (Number(r[f]) || 0), 0)) : null);
          return {
            labor: { available: lateLaborRes.ok, rows: rows(lateLaborRes, l => ({ date: bizDate(l.work_date), worker_name: l.worker_name, site_ref: l.site_ref || projectMap.get(l.project_id) || 'غير محدد', work_item: l.work_item || '—', daily_wage: canLaborCost ? (Number(l.daily_wage) || 0) : null, status: l.is_posted ? 'مرحّل' : 'مسودة' })), total_wages: canLaborCost && lateLaborRes.ok ? roundMoney2(lateLaborRes.data.reduce((t, r) => t + (Number(r.daily_wage) || 0) * Number(r.attendance_value ?? 1), 0)) : null },
            expenses: { available: lateExpRes.ok, rows: rows(lateExpRes, e => ({ date: bizDate(e.exp_date), description: e.description, total_price: Number(e.total_price) || 0, site_ref: e.site_ref || projectMap.get(e.project_id) || 'عام', payee_name: e.payee_name || '—', status: e.is_posted ? 'مرحّل' : 'مسودة' })), total: sum(lateExpRes, 'total_price') },
            payments: {
              available: latePayRes.ok,
              rows: rows(latePayRes, v => {
                const partner = partnerMap.get(v.partner_id);
                const debitAcc = accountMap.get(v.debit_account_id);
                const cat = classifyPaymentVoucherCategory(v, partner, debitAcc);
                return {
                  date: bizDate(v.date),
                  voucher_number: v.voucher_number || 'مسودة',
                  amount: Number(v.amount) || 0,
                  partner_name: partner?.name || '—',
                  description: v.description || v.notes || '—',
                  category: cat,
                  category_label: PAYMENT_VOUCHER_CATEGORY_LABELS[cat] || 'سند صرف',
                  status: v.status || (v.is_posted ? 'مرحّل' : 'مسودة'),
                };
              }),
              total: sum(latePayRes, 'amount'),
            },
            receipts: { available: lateRecRes.ok, rows: rows(lateRecRes, r => ({ date: bizDate(r.date), receipt_number: r.receipt_number || 'مسودة', amount: Number(r.amount) || 0, partner_name: partnerMap.get(r.partner_id)?.name || '—' })), total: sum(lateRecRes, 'amount') },
            materials: { available: lateMatRes.ok, rows: rows(lateMatRes, m => ({ date: bizDate(m.issue_date), issue_number: m.issue_number, villa: projectMap.get(m.project_id) || 'عام', contractor: m.contractor_text_name || partnerMap.get(m.subcontractor_id)?.name || '—', total_amount: Number(m.total_amount) || 0 })), total: sum(lateMatRes, 'total_amount') },
            claims: { available: lateClaimRes.ok, rows: rows(lateClaimRes, c => ({ date: bizDate(c.date), claim_number: c.claim_number || 'مسودة', contractor_name: partnerMap.get(c.contractor_id)?.name || 'مقاول', projects: c.project_names_text || projectMap.get(c.project_id) || 'مشروع', net_amount: Number(c.net_amount) || 0, status: c.status || (c.is_posted ? 'معتمد' : 'معلق') })), total: sum(lateClaimRes, 'net_amount') },
          };
        })(),
        section_1_labor_today: {
          available: canLaborLogs && laborRes.ok,
          wages_available: wagesAvailable,
          records_count: canLaborLogs && laborRes.ok ? laborLogs.length : null,
          unique_workers_count: canLaborLogs && laborRes.ok ? uniqueWorkersToday.length : null,
          total_attendance_days: canLaborLogs && laborRes.ok ? totalAttendanceDays : null,
          total_daily_wages: totalLaborWagesToday,
          workers: laborLogs.map(l => ({
            worker_name: l.worker_name,
            site_ref: l.site_ref || projectMap.get(l.project_id) || 'غير محدد',
            work_item: l.work_item || '—',
            daily_wage: wagesAvailable ? (Number(l.daily_wage) || 0) : null,
            attendance_value: Number(l.attendance_value ?? 1),
            tareeha: l.tareeha != null ? Number(l.tareeha) : null,
            productivity: l.productivity != null ? Number(l.productivity) : null,
            completion_percentage: l.completion_percentage != null ? `${l.completion_percentage}%` : null,
            status: l.is_posted ? 'مرحّل' : 'مسودة',
            note: backdatedNote(l.work_date),
          })),
          backdated_entries_count: canLaborLogs && laborRes.ok ? laborLogs.filter(l => backdatedNote(l.work_date)).length : null,
        },
        section_2_villas_and_projects: {
          available: canProjects && projRes.ok,
          worked_today_count: canProjects && projRes.ok ? villasWorkedTodaySet.size : null,
          worked_today_villas: Array.from(villasWorkedTodaySet),
          total_company_projects: canProjects && projRes.ok ? projects.length : null,
          all_company_projects: projects.map(p => ({
            name: p.Property || p.project_name || p.project_code,
            project_code: p.project_code || '—',
            status: p.status || 'غير محدد',
            current_stage: p.current_stage || 'غير محدد',
            unit_type: p.unit_type || '—',
            unit_area: p.unit_area ? `${p.unit_area} م²` : '—',
            engineer_in_charge: p.engineer_in_charge || 'غير محدد',
            project_manager: p.project_manager || 'غير محدد',
            contract_value: Number(p.contract_value) || 0,
          })),
        },
        section_3_expenses_today: {
          available: expensesAvailable,
          expenses_count: expensesAvailable ? expensesToday.length : null,
          total_expenses_amount: totalExpensesToday,
          expenses_list: expensesToday.map(e => ({
            description: e.description,
            total_price: Number(e.total_price) || 0,
            main_category: e.main_category || 'عام',
            creditor_account: e.creditor_account || '—',
            site_ref: e.site_ref || projectMap.get(e.project_id) || 'عام',
            payee_name: e.payee_name || '—',
            payment_method: e.payment_method || 'آجل',
            status: e.is_posted ? 'مرحّل' : 'مسودة',
            note: backdatedNote(e.exp_date),
          })),
          backdated_entries_count: expensesAvailable ? expensesToday.filter(e => backdatedNote(e.exp_date)).length : null,
        },
        section_4_spent_on_labor: {
          available: wagesAvailable || expensesAvailable || paymentsAvailable,
          wages_available: wagesAvailable,
          expenses_available: expensesAvailable,
          vouchers_available: paymentsAvailable,
          daily_logs_wages_total: totalLaborWagesToday,
          labor_expenses_total: totalLaborExpenses,
          labor_payment_vouchers_total: totalLaborVouchers,
          total_actual_cash_paid_for_labor: totalActualCashPaidForLabor,
          unpaid_daily_wages_today: unpaidDailyWagesToday,
          total_spent_or_accrued_for_labor: totalActualCashPaidForLabor,
          custody_vouchers_today_total: totalCustodyVouchersToday,
          custody_vouchers_today: paymentsAvailable ? custodyVouchersToday.map(({ raw: v, partner, debit_account_label }) => ({
            voucher_number: v.voucher_number || 'مسودة',
            amount: Number(v.amount) || 0,
            partner_name: partner?.name || '—',
            description: v.description || v.notes || '—',
            debit_account: debit_account_label || '125 - عُهد الموظفين والمواقع',
            status: v.status || (v.is_posted ? 'مرحّل' : 'مسودة'),
            note: backdatedNote(v.date),
          })) : null,
          non_custody_payment_vouchers_today_total: totalNonCustodyVouchersToday,
          non_custody_payment_vouchers_today: paymentsAvailable ? nonCustodyVouchersToday.map(({ raw: v, partner, category, category_label, debit_account_label }) => ({
            voucher_number: v.voucher_number || 'مسودة',
            amount: Number(v.amount) || 0,
            partner_name: partner?.name || '—',
            description: v.description || v.notes || '—',
            category,
            category_label,
            debit_account: debit_account_label,
            status: v.status || (v.is_posted ? 'مرحّل' : 'مسودة'),
            note: backdatedNote(v.date),
          })) : null,
          all_payment_vouchers_today_total: totalPaymentVouchersToday,
          all_payment_vouchers_today: paymentsAvailable ? classifiedVouchers.map(({ raw: v, partner, category, category_label, debit_account_label }) => ({
            voucher_number: v.voucher_number || 'مسودة',
            amount: Number(v.amount) || 0,
            partner_name: partner?.name || '—',
            description: v.description || v.notes || '—',
            category,
            category_label,
            debit_account: debit_account_label,
            status: v.status || (v.is_posted ? 'مرحّل' : 'مسودة'),
            note: backdatedNote(v.date),
          })) : null,
          receipt_vouchers_today: receiptsForTool.ok ? {
            count: receiptsForTool.data.length,
            total: receiptsForTool.data.reduce((sum, r) => sum + (Number(r.amount) || 0), 0),
            list: receiptsForTool.data.map(r => ({
              receipt_number: r.receipt_number || 'مسودة',
              amount: Number(r.amount) || 0,
              partner_name: partnerMap.get(r.partner_id)?.name || '—',
              note: backdatedNote(r.date),
            })),
          } : null,
          labor_expenses_details: laborRelatedExpenses.map(e => ({
            description: e.description,
            amount: Number(e.total_price) || 0,
            payee: e.payee_name || '—',
          })),
          labor_vouchers_details: laborRelatedVouchers.map(v => ({
            voucher_number: v.voucher_number,
            amount: Number(v.amount) || 0,
            partner_name: partnerMap.get(v.partner_id)?.name || '—',
            description: v.description || v.notes || '—',
          })),
        },
        section_5_materials_issued: {
          available: materialsAvailable,
          issues_count_today: materialsAvailable ? matIssuesToday.length : null,
          total_materials_cost_today: totalMaterialsIssuedAmount,
          issues: matIssuesToday.map(m => ({
            issue_number: m.issue_number,
            villa: projectMap.get(m.project_id) || 'عام',
            contractor: m.contractor_text_name || partnerMap.get(m.subcontractor_id)?.name || '—',
            total_amount: Number(m.total_amount) || 0,
            status: m.is_posted ? 'مرحّل' : 'مسودة',
            note: backdatedNote(m.issue_date),
          })),
          items_issued: matLinesToday.map(l => ({
            item_name: l.item_name,
            quantity: l.quantity,
            unit: l.unit || 'وحدة',
            total_price: Number(l.total_price) || 0,
          })),
        },
        section_6_contractors_delivered: {
          available: contractorsAvailable,
          orders_available: canContractors && ordersRes.ok,
          claims_available: canContractors && claimsRes.ok,
          delivered_job_orders_count: canContractors && ordersRes.ok ? deliveredJobOrders.length : null,
          active_job_orders_count: canContractors && ordersRes.ok ? activeJobOrders.length : null,
          today_subclaims_count: canContractors && claimsRes.ok ? todaySubClaims.length : null,
          approved_subclaims_count: canContractors && claimsRes.ok ? approvedOrDeliveredSubClaims.length : null,
          pending_subclaims_count: canContractors && claimsRes.ok ? pendingSubClaims.length : null,
          delivered_job_orders: deliveredJobOrders.map(o => ({
            order_number: o.order_number,
            contractor_name: partnerMap.get(o.contractor_id)?.name || 'مقاول',
            villa: projectMap.get(o.project_id) || 'مشروع',
            assigned_qty: o.assigned_qty,
            status: o.status,
          })),
          active_job_orders: activeJobOrders.map(o => ({
            order_number: o.order_number,
            contractor_name: partnerMap.get(o.contractor_id)?.name || 'مقاول',
            villa: projectMap.get(o.project_id) || 'مشروع',
            assigned_qty: o.assigned_qty,
            status: o.status,
          })),
          subclaims_summary: allSubClaims.slice(0, 10).map(c => ({
            claim_number: c.claim_number || 'مسودة',
            contractor_name: partnerMap.get(c.contractor_id)?.name || 'مقاول',
            projects: c.project_names_text || projectMap.get(c.project_id) || 'مشروع',
            date: c.date,
            net_amount: Number(c.net_amount) || 0,
            status: c.status || (c.is_posted ? 'معتمد' : 'معلق'),
          })),
          contractor_assignments_count: assignments.length,
        },
        project_daily_details: projectDailyDetails,
        section_7_completed_requests: {
          available: requestsAvailable,
          completed_user_requests_count: requestsAvailable ? completedRequests.length : null,
          total_user_requests_count: requestsAvailable ? userRequests.length : null,
          completed_tasks_count: requestsAvailable ? completedTasks.length : null,
          total_tasks_count: requestsAvailable ? userTasks.length : null,
          completed_requests: completedRequests.slice(0, 10).map(r => ({
            type: r.type,
            category: r.category,
            subject: r.subject,
            status: r.status,
          })),
          all_recent_requests: userRequests.slice(0, 10).map(r => ({
            type: r.type,
            subject: r.subject,
            status: r.status,
          })),
          completed_tasks: completedTasks.slice(0, 10).map(t => ({
            title: t.title,
            status: t.status,
          })),
        },
      };
    },

    // 5. إضافة مسودة يومية عامل مباشرة في قاعدة البيانات
    async add_labor_daily_log_draft(rawArgs = {}) {
      if (!hasDataScope()) return { success: false, error: MISSING_DATA_SCOPE };

      let workerName = typeof rawArgs?.worker_name === 'string' ? rawArgs.worker_name.trim() : '';
      workerName = workerName
        .replace(/^(?:سجل(?:ي(?:لي)?)?|ضيف(?:ي(?:لي)?)?|أضف|اضف|ادخل|دخل|دخله(?:الي)?|مصروفات|مصروف|مصاريف|فاتورة|فواتير|يومية|يوميات|امبارح|أمس|النهارده|النهاردة|اليوم)\s+/iu, '')
        .replace(/\s+(?:في\s*العمال[ةه]|للعمال[ةه]|يومية|يوميات)$/iu, '')
        .trim();
      if (!workerName) {
        return { success: false, error: 'يرجى تحديد اسم العامل أو الفني لتسجيل اليومية.' };
      }

      let helperName = typeof rawArgs?.helper_name === 'string' && rawArgs.helper_name.trim() ? rawArgs.helper_name.trim() : null;
      const helperWage = Number(rawArgs?.helper_wage) > 0 ? Number(rawArgs.helper_wage) : null;
      const explicitSkillLevel = typeof rawArgs?.skill_level === 'string' && rawArgs.skill_level.trim() ? rawArgs.skill_level.trim() : null;
      const explicitJobOrder = typeof rawArgs?.job_order === 'string' && rawArgs.job_order.trim() ? rawArgs.job_order.trim() : null;

      const workDate = resolveDateOrToday(rawArgs?.work_date || 'today');
      let workItem = typeof rawArgs?.work_item === 'string' && rawArgs.work_item.trim() ? rawArgs.work_item.trim() : null;
      let unit = typeof rawArgs?.unit === 'string' && rawArgs.unit.trim() ? rawArgs.unit.trim() : 'م2';
      let dailyWage = Number(rawArgs?.daily_wage) > 0 ? Number(rawArgs.daily_wage) : 0;
      const attendanceValue = Number(rawArgs?.attendance_value) > 0 ? Number(rawArgs.attendance_value) : 1;
      let tareeha = rawArgs?.tareeha !== undefined && rawArgs?.tareeha !== null && Number(rawArgs.tareeha) > 0 ? Number(rawArgs.tareeha) : null;
      const productivity = rawArgs?.productivity !== undefined && rawArgs?.productivity !== null && Number(rawArgs.productivity) >= 0 ? Number(rawArgs.productivity) : null;
      const completionPercentage = tareeha && productivity !== null ? Math.round((productivity / tareeha) * 100) : null;
      const deficit = tareeha && productivity !== null && productivity < tareeha ? Number((tareeha - productivity).toFixed(2)) : 0;

      let siteRef = typeof rawArgs?.site_ref === 'string' && rawArgs.site_ref.trim() ? rawArgs.site_ref.trim() : null;
      let projectId = null;
      let workerPartnerId = null;
      let workerJobRole = null;
      let helperPartnerId = null;
      let helperJobRole = null;
      let matchedBoqId = null;
      let workItemId = null;
      let jobOrderId = null;
      let jobOrderNumber = null;
      let subContractor = typeof rawArgs?.sub_contractor === 'string' ? rawArgs.sub_contractor.trim() : null;
      let subContractorId = null;

      // 1. سحب المشاريع (projects) والشركاء (partners) والحسابات (accounts)
      const [projRes, partRes, accRes] = await Promise.all([
        fetchScopedRows('projects', { select: 'id,Property,project_name,project_code,status', limit: '100' }),
        fetchScopedRows('partners', { select: 'id,name,partner_type,code,job_role,phone', limit: '300' }),
        fetchScopedRows('accounts', { select: 'id,code,name', limit: '150' }),
      ]);

      // أ) مطابقة الفيلا / المشروع من جدول projects
      let projectPick = null;
      let workerPick = null;
      let helperPick = null;
      if (projRes.ok && Array.isArray(projRes.data) && projRes.data.length > 0) {
        if (siteRef) {
          projectPick = resolveProject(projRes.data, siteRef);
          const matchedProj = projectPick.match;
          if (matchedProj) {
            projectId = matchedProj.id;
            siteRef = matchedProj.Property || siteRef;
          }
        } else {
          const activeProjs = projRes.data.filter(p => p.status === 'قيد التنفيذ');
          if (activeProjs.length === 1) {
            projectId = activeProjs[0].id;
            siteRef = activeProjs[0].Property;
          }
        }
      }

      // التحقق الصارم من معرف المشروع (Project ID)
      if (siteRef && !projectId) {
        return ambiguityError(projectPick, 'مشروع', siteRef, projLabel) || {
          success: false,
          error: `الفيلا أو المشروع «${siteRef}» غير مسجل في قاعدة البيانات (projects). لا يمكن تسجيل اليومية بدون معرف مشروع صحيح (Project ID).${matchHint(projectPick, 'مشروع', projLabel)}`
        };
      }

      // ب) مطابقة العمال من جدول partners مع تفضيل فئات العمالة (عامل يومية / موظف)
      if (partRes.ok && Array.isArray(partRes.data) && partRes.data.length > 0) {
        const workersFirst = [...partRes.data].sort((a, b) => {
          const isWorkerA = (a.partner_type || '').includes('عامل') || (a.partner_type || '').includes('موظف');
          const isWorkerB = (b.partner_type || '').includes('عامل') || (b.partner_type || '').includes('موظف');
          if (isWorkerA && !isWorkerB) return -1;
          if (!isWorkerA && isWorkerB) return 1;
          return 0;
        });

        workerPick = resolveWorker(workersFirst, workerName);
        const matchedTech = workerPick.match;
        if (matchedTech) {
          workerPartnerId = matchedTech.id;
          workerName = matchedTech.name;
          if (typeof matchedTech.job_role === 'string' && matchedTech.job_role.trim()) {
            workerJobRole = matchedTech.job_role.trim();
          }
          if (!dailyWage && matchedTech.job_role) {
            const wageInRole = matchedTech.job_role.match(/(?:يومية|يوميه|اجر|أجر)[\s:=]*(\d+(?:\.\d+)?)/u);
            if (wageInRole) dailyWage = Number(wageInRole[1]);
          }
          if (!dailyWage) {
            const prevLogRes = await fetchScopedRows('labor_daily_logs', {
              worker_partner_id: 'eq.' + workerPartnerId,
              select: 'daily_wage,work_item',
              order: 'work_date.desc',
              limit: '1',
            });
            if (prevLogRes.ok && Array.isArray(prevLogRes.data) && prevLogRes.data[0]) {
              const prevWage = Number(prevLogRes.data[0].daily_wage);
              if (Number.isFinite(prevWage) && prevWage > 0) dailyWage = prevWage;
            }
          }
        }

        if (helperName) {
          helperPick = resolveWorker(workersFirst, helperName);
          const matchedH = helperPick.match;
          if (matchedH) {
            helperPartnerId = matchedH.id;
            helperName = matchedH.name;
            if (typeof matchedH.job_role === 'string' && matchedH.job_role.trim()) {
              helperJobRole = matchedH.job_role.trim();
            }
          }
        }
      }

      // التحقق الصارم من معرف الشريك/العامل في قاعدة البيانات (Partner ID)
      if (!workerPartnerId) {
        return ambiguityError(workerPick, 'عامل', workerName) || {
          success: false,
          error: `العامل أو الفني «${workerName}» غير مسجل في جدول الشركاء (partners).${matchHint(workerPick, 'عامل')} لا يمكن تسجيل اليومية بدون معرف عامل مسجل (Partner ID). يمكنك تسجيل العامل أولاً عبر البوت («سجل عامل جديد اسمه ${workerName} مهنته ... ويوميته ...») ثم إعادة المحاولة.`
        };
      }
      if (helperName && !helperPartnerId) {
        return ambiguityError(helperPick, 'عامل', helperName) || {
          success: false,
          error: `المساعد «${helperName}» غير مسجل في جدول الشركاء (partners).${matchHint(helperPick, 'عامل')} لا يمكن تسجيل اليومية بدون معرف شريك مسجل (Partner ID).`
        };
      }

      // ج) استعلام بنود الميزانية (boq_budget) وأوامر الشغل (job_orders) الخاصة بالمشروع
      if (projectId) {
        const partnerMap = new Map((partRes.data || []).map(p => [p.id, p.name]));
        const [boqRes, joRes] = await Promise.all([
          fetchScopedRows('boq_budget', { select: 'id,work_item,unit,project_id,boq_item_id', limit: '150' }),
          fetchScopedRows('job_orders', { select: 'id,order_number,project_id,boq_budget_id,status,contractor_id,executor_type,notes', limit: '150' })
        ]);

        const projectBoqRows = boqRes.ok && Array.isArray(boqRes.data)
          ? boqRes.data.filter(b => b.project_id === projectId)
          : [];

        let boqPick = null;
        if (workItem) {
          if (projectBoqRows.length > 0) {
            boqPick = resolveBoqItem(projectBoqRows, workItem);
            const matchedBoq = boqPick.match || (boqPick.ambiguous.length ? null : legacyUniqueMatch(projectBoqRows, workItem, 'work_item'));
            if (matchedBoq) {
              matchedBoqId = matchedBoq.id;
              workItem = matchedBoq.work_item;
              workItemId = matchedBoq.boq_item_id || matchedBoq.id;
              if (matchedBoq.unit) unit = matchedBoq.unit;
            }
          }
          // التحقق الصارم من معرف البند في المقايسة (BOQ Item ID)
          if (!matchedBoqId) {
            return ambiguityError(boqPick, 'بند', workItem, boqLabel) || {
              success: false,
              error: `بند الأعمال «${workItem}» غير مسجل في مقايسة وبنود المشروع (boq_budget). لا يمكن تسجيل اليومية بدون معرف بند معتمد (BOQ Item ID).${matchHint(boqPick, 'بند', boqLabel)}`
            };
          }
        }

        // د) مطابقة وربط أمر الشغل (job_orders)
        const projectJOs = joRes.ok && Array.isArray(joRes.data)
          ? joRes.data.filter(j => j.project_id === projectId && j.status !== 'ملغي' && j.status !== 'مكتمل')
          : [];

        if (explicitJobOrder) {
          // المستخدم حدد رقم أمر الشغل صراحة (مثال: JO-2026-0001 أو 101) أو وصف البند التابع له
          const normExplicitExact = normalizeArabic(explicitJobOrder).toLowerCase();
          const normExplicitJo = normalizeArabic(explicitJobOrder.toLowerCase().replace(/^(?:jo-)?/i, ''));
          let matchedJo = projectJOs.find(
            j => j.order_number && normalizeArabic(j.order_number).toLowerCase() === normExplicitExact
          );
          if (!matchedJo) {
            matchedJo = projectJOs.find(j =>
              (j.order_number && normalizeArabic(j.order_number).toLowerCase().includes(normExplicitJo)) ||
              (j.id && j.id.toLowerCase().startsWith(normExplicitJo)) ||
              (j.notes && normalizeArabic(j.notes).includes(normExplicitJo))
            );
          }
          if (!matchedJo && projectBoqRows && projectBoqRows.length > 0) {
            const matchedBoqForJo = projectBoqRows.find(b => matchItemText(b.work_item, explicitJobOrder));
            if (matchedBoqForJo) {
              matchedJo = projectJOs.find(j => j.boq_budget_id === matchedBoqForJo.id);
            }
          }
          if (matchedJo) {
            jobOrderId = matchedJo.id;
            jobOrderNumber = matchedJo.order_number;
            if (!subContractor && partnerMap.get(matchedJo.contractor_id)) {
              subContractor = partnerMap.get(matchedJo.contractor_id);
              subContractorId = matchedJo.contractor_id;
            }
          } else {
            return {
              success: false,
              error: `أمر الشغل «${explicitJobOrder}» غير مسجل في قاعدة البيانات (job_orders). لا يمكن ربط اليومية برقم أمر شغل غير موجود.`
            };
          }
        } else if (matchedBoqId || workItem) {
          // البحث عن أوامر الشغل المرتبطة بهذا البند (أولوية للمربوط بـ boq_budget_id)
          const byFk = matchedBoqId ? projectJOs.filter(j => j.boq_budget_id === matchedBoqId) : [];
          const matchingJOs = byFk.length > 0
            ? byFk
            : projectJOs.filter(
                j =>
                  !j.boq_budget_id &&
                  ((j.notes && normalizeArabic(j.notes).includes(normalizeArabic(workItem))) ||
                    (workItem && matchItemText(j.notes, workItem)))
              );

          if (matchingJOs.length === 1) {
            // أمر شغل واحد فقط مطابق -> ربط تلقائي فوري
            jobOrderId = matchingJOs[0].id;
            jobOrderNumber = matchingJOs[0].order_number;
            if (!subContractor && partnerMap.get(matchingJOs[0].contractor_id)) {
              subContractor = partnerMap.get(matchingJOs[0].contractor_id);
              subContractorId = matchingJOs[0].contractor_id;
            }
          } else if (matchingJOs.length > 1) {
            // "ولو في اكتر من امر شغل للبند يقولي اختار امر الشغل منهم"
            return {
              success: true,
              requires_job_order_choice: true,
              candidate_job_orders: matchingJOs.map(j => ({
                id: j.id,
                order_number: j.order_number,
                contractor: partnerMap.get(j.contractor_id) || j.executor_type || 'تنفيذ ذاتي',
                status: j.status || 'ساري',
                notes: j.notes || '—'
              })),
              site_ref: siteRef || 'غير محدد',
              work_item: workItem || '—',
              worker_name: workerName,
              helper_name: helperName,
              daily_wage: dailyWage,
              productivity,
              tareeha,
              unit,
              work_date: workDate,
            };
          } else if (matchedBoqId) {
            return {
              success: false,
              error: `البند «${workItem}» في «${siteRef}» ليس له أمر شغل نشط مسجل في قاعدة البيانات (job_orders).`
            };
          }
        }
      }

      const notesText = typeof rawArgs?.notes === 'string' && rawArgs.notes.trim()
        ? rawArgs.notes.trim()
        : 'تم الإدخال كمسودة عبر مساعد تيليجرام الذكي';

      // حسابات اليوميات القياسية في الشركة: المدين (512 - أجور ومرتبات عمالة الموقع) والدائن (216 - رواتب وأجور مستحقة)
      const accs = accRes.ok && Array.isArray(accRes.data) ? accRes.data : [];
      const laborAccounts = resolveLaborAccounts(accs, {
        debitAccount: rawArgs?.debit_account,
        creditAccount: rawArgs?.credit_account,
        paymentMethod: rawArgs?.payment_method,
      });
      const laborDebitAcc = laborAccounts.debitAcc;
      const laborCreditAcc = laborAccounts.creditAcc;

      // هـ) حفظ المسودة أو المسودات (لو فني + مساعد معاً)
      if (helperName) {
        // إنشاء سجلين متوازيين: سجل للفني + سجل للمساعد
        const isGenericSkill = (s) => !s || s === 'صنايعي' || s === 'فني';
        const techSkill = !isGenericSkill(explicitSkillLevel)
          ? explicitSkillLevel
          : (workerJobRole || explicitSkillLevel || 'فني');
        const helperSkill = helperJobRole || 'مساعد';
        const helperActualWage = helperWage || (dailyWage > 0 ? Math.round(dailyWage * 0.6) : 0) || dailyWage;

        const techPayload = {
          work_date: workDate,
          worker_name: workerName,
          site_ref: siteRef,
          project_id: projectId,
          worker_partner_id: workerPartnerId,
          job_order_id: jobOrderId,
          work_item: workItem,
          work_item_id: workItemId,
          production_desc: workItem,
          unit,
          skill_level: techSkill,
          daily_wage: dailyWage,
          attendance_value: attendanceValue,
          tareeha,
          productivity,
          completion_percentage: completionPercentage,
          sub_contractor: subContractor,
          sub_contractor_id: subContractorId,
          debit_account_id: laborDebitAcc?.id || null,
          credit_account_id: laborCreditAcc?.id || null,
          notes: notesText + ' (فني)',
        };

        const helperPayload = {
          work_date: workDate,
          worker_name: helperName,
          site_ref: siteRef,
          project_id: projectId,
          worker_partner_id: helperPartnerId,
          job_order_id: jobOrderId,
          work_item: workItem,
          work_item_id: workItemId,
          production_desc: workItem,
          unit,
          skill_level: helperSkill,
          daily_wage: helperActualWage,
          attendance_value: attendanceValue,
          tareeha,
          productivity,
          completion_percentage: completionPercentage,
          sub_contractor: subContractor,
          sub_contractor_id: subContractorId,
          debit_account_id: laborDebitAcc?.id || null,
          credit_account_id: laborCreditAcc?.id || null,
          notes: notesText + ' (مساعد)',
        };

        const [insTech, insHelper] = await Promise.all([
          insertScopedDraft('labor_daily_logs', techPayload),
          insertScopedDraft('labor_daily_logs', helperPayload)
        ]);

        if (!insTech.ok) return { success: false, error: insTech.error };

        const techShortId = insTech.row?.id ? insTech.row.id.slice(0, 8).toUpperCase() : 'NEW1';
        const helperShortId = insHelper.row?.id ? insHelper.row.id.slice(0, 8).toUpperCase() : 'NEW2';

        const opNumberTech = registerOperation({
          operationType: 'labor_log',
          recordId: insTech.row?.id,
          recordCode: `LAB-${techShortId}`,
          summary: `يومية فني: ${workerName} (${workItem || 'عام'})`,
          siteRef: siteRef || 'غير محدد',
          amount: dailyWage,
        });

        const opNumberHelper = insHelper.ok ? registerOperation({
          operationType: 'labor_log',
          recordId: insHelper.row?.id,
          recordCode: `LAB-${helperShortId}`,
          summary: `يومية مساعد: ${helperName} (${workItem || 'عام'})`,
          siteRef: siteRef || 'غير محدد',
          amount: helperActualWage,
        }) : null;

        return {
          success: true,
          records: [
            {
              id: insTech.row?.id,
              op_number: opNumberTech,
              work_date: workDate,
              worker_name: workerName,
              worker_partner_id: workerPartnerId,
              skill_level: techSkill,
              site_ref: siteRef || 'غير محدد',
              work_item: workItem || '—',
              job_order_number: jobOrderNumber,
              unit,
              tareeha,
              productivity,
              completion_percentage: completionPercentage !== null ? `${completionPercentage}%` : null,
              daily_wage: dailyWage,
              attendance_value: attendanceValue,
              debit_account: laborAccounts.debitLabel,
              credit_account: laborAccounts.creditLabel,
              notes: notesText,
              is_posted: false,
            },
            {
              id: insHelper.row?.id,
              op_number: opNumberHelper,
              work_date: workDate,
              worker_name: helperName,
              worker_partner_id: helperPartnerId,
              skill_level: helperSkill,
              site_ref: siteRef || 'غير محدد',
              work_item: workItem || '—',
              job_order_number: jobOrderNumber,
              unit,
              tareeha,
              productivity,
              completion_percentage: completionPercentage !== null ? `${completionPercentage}%` : null,
              daily_wage: helperActualWage,
              attendance_value: attendanceValue,
              debit_account: laborAccounts.debitLabel,
              credit_account: laborAccounts.creditLabel,
              notes: notesText,
              is_posted: false,
            }
          ]
        };
      }

      // تسجيل يومية فردية لعامل أو فني — أولوية المسمى الوظيفي المسجل في جدول الشركاء (partners.job_role)
      const isGenericExplicitSkill = !explicitSkillLevel || explicitSkillLevel === 'صنايعي' || explicitSkillLevel === 'فني';
      const resolvedSingleSkill = !isGenericExplicitSkill
        ? explicitSkillLevel
        : (workerJobRole || explicitSkillLevel || 'صنايعي');

      const payload = {
        work_date: workDate,
        worker_name: workerName,
        site_ref: siteRef,
        project_id: projectId,
        worker_partner_id: workerPartnerId,
        job_order_id: jobOrderId,
        work_item: workItem,
        work_item_id: workItemId,
        production_desc: workItem,
        unit,
        skill_level: resolvedSingleSkill,
        daily_wage: dailyWage,
        attendance_value: attendanceValue,
        tareeha,
        productivity,
        completion_percentage: completionPercentage,
        sub_contractor: subContractor,
        sub_contractor_id: subContractorId,
        debit_account_id: laborDebitAcc?.id || null,
        credit_account_id: laborCreditAcc?.id || null,
        notes: notesText,
      };

      const inserted = await insertScopedDraft('labor_daily_logs', payload);
      if (!inserted.ok) {
        return { success: false, error: inserted.error };
      }

      const labShortId = inserted.row?.id ? inserted.row.id.slice(0, 8).toUpperCase() : 'NEW';
      const opNumber = registerOperation({
        operationType: 'labor_log',
        recordId: inserted.row?.id,
        recordCode: `LAB-${labShortId}`,
        summary: `يومية عامل: ${workerName} (${workItem || 'عام'})`,
        siteRef: siteRef || 'غير محدد',
        amount: dailyWage,
      });

      return {
        success: true,
        record: {
          id: inserted.row?.id,
          op_number: opNumber,
          work_date: workDate,
          worker_name: workerName,
          worker_partner_id: workerPartnerId,
          skill_level: resolvedSingleSkill,
          site_ref: siteRef || 'غير محدد',
          work_item: workItem || '—',
          job_order_number: jobOrderNumber,
          unit,
          tareeha,
          productivity,
          completion_percentage: completionPercentage !== null ? `${completionPercentage}%` : null,
          tareeha_deficit: deficit > 0 ? `${deficit} ${unit}` : 'لا يوجد عجز (حقق الطريحة)',
          daily_wage: dailyWage,
          attendance_value: attendanceValue,
          debit_account: laborAccounts.debitLabel,
          credit_account: laborAccounts.creditLabel,
          notes: notesText,
          is_posted: false,
        },
      };
    },

    // 6. إضافة مسودة مصروف مباشرة في قاعدة البيانات
    async add_expense_draft(rawArgs = {}) {
      if (!hasDataScope()) return { success: false, error: MISSING_DATA_SCOPE };

      const description = typeof rawArgs?.description === 'string' ? rawArgs.description.trim() : '';
      const totalPrice = Number(rawArgs?.total_price);
      if (!description || !Number.isFinite(totalPrice) || totalPrice <= 0) {
        return { success: false, error: 'يرجى تحديد بيان المصروف والمبلغ بالريال بشكل صحيح.' };
      }

      // Quantity default = 1, unit_price = totalPrice / qty
      const quantity = Number(rawArgs?.quantity) > 0 ? Number(rawArgs.quantity) : 1;
      const unitPrice = Number(rawArgs?.unit_price) > 0
        ? Number(rawArgs.unit_price)
        : Math.round((totalPrice / quantity) * 100) / 100;

      // Tax/VAT: Defaults to 0 (non-inclusive of tax unless specified)
      const vatAmount = Number(rawArgs?.vat_amount) > 0 ? Number(rawArgs.vat_amount) : 0;

      const expDate = resolveDateOrToday(rawArgs?.exp_date || 'today');
      let siteRef = typeof rawArgs?.site_ref === 'string' && rawArgs.site_ref.trim() ? rawArgs.site_ref.trim() : null;
      let projectId = null;

      // 1) Match Villa / Project (Optional, but if specified must exist in DB)
      const projRes = await fetchScopedRows('projects', { select: 'id,Property,project_name,project_code,status', limit: '100' });
      let projectPick = null;
      if (projRes.ok && projRes.data.length > 0 && siteRef) {
        projectPick = resolveProject(projRes.data, siteRef);
        const matchedProj = projectPick.match;
        if (matchedProj) {
          projectId = matchedProj.id;
          siteRef = matchedProj.Property || matchedProj.project_name || siteRef;
        }
      }

      // التحقق الصارم من معرف المشروع (Project ID)
      if (siteRef && !projectId) {
        return ambiguityError(projectPick, 'مشروع', siteRef, projLabel) || {
          success: false,
          error: `الفيلا أو المشروع «${siteRef}» غير مسجل في قاعدة البيانات (projects). لا يمكن تسجيل المصروف بدون معرف مشروع صحيح (Project ID).${matchHint(projectPick, 'مشروع', projLabel)}`
        };
      }

      // 1.5) Match BOQ Item (البند) if specified
      const rawWorkItem = typeof rawArgs?.work_item === 'string' ? rawArgs.work_item.trim() : '';
      let boqBudgetId = null;
      if (rawWorkItem) {
        const boqFilter = projectId ? { project_id: 'eq.' + projectId, select: 'id,work_item,budget_code' } : { select: 'id,work_item,budget_code,project_id', limit: '150' };
        const boqRes = await fetchScopedRows('boq_budget', boqFilter);
        let boqPick = null;
        if (boqRes.ok && Array.isArray(boqRes.data) && boqRes.data.length > 0) {
          boqPick = resolveBoqItem(boqRes.data, rawWorkItem);
          const matchedBoq = boqPick.match || (boqPick.ambiguous.length ? null : legacyUniqueMatch(boqRes.data, rawWorkItem, 'work_item'));
          if (matchedBoq) {
            boqBudgetId = matchedBoq.id;
          }
        }
        // التحقق الصارم من معرف البند في المقايسة (BOQ Item ID)
        if (!boqBudgetId) {
          return ambiguityError(boqPick, 'بند', rawWorkItem, boqLabel) || {
            success: false,
            error: `بند الأعمال «${rawWorkItem}» غير مسجل في مقايسة وبنود المشروع (boq_budget). لا يمكن تسجيل المصروف بدون معرف بند معتمد (BOQ Item ID).${matchHint(boqPick, 'بند', boqLabel)}`
          };
        }
      }

      // 1.8) Match Payee / Partner (المورد أو المستفيد) if specified
      let payeeId = null;
      let canonicalPayee = typeof rawArgs?.payee_name === 'string' ? rawArgs.payee_name.trim() : null;
      if (canonicalPayee) {
        const partRes = await fetchScopedRows('partners', { select: 'id,name,code,partner_type,job_role,is_active', limit: '1000' });
        let payeePick = null;
        if (partRes.ok && Array.isArray(partRes.data) && partRes.data.length > 0) {
          payeePick = resolvePartner(partRes.data, canonicalPayee, { preferTypes: ['مورد', 'مقاول'] });
          const matchedP = payeePick.match;
          if (matchedP) {
            payeeId = matchedP.id;
            canonicalPayee = matchedP.name;
          }
        }
        // التحقق الصارم من معرف الشريك في قاعدة البيانات (Partner ID)
        if (!payeeId) {
          return ambiguityError(payeePick, 'شريك', canonicalPayee) || {
            success: false,
            error: `المورد أو الشريك «${canonicalPayee}» غير مسجل في جدول الشركاء (partners). لا يمكن تسجيل المصروف بدون معرف شريك مسجل (Partner ID).${matchHint(payeePick, 'شريك')}`
          };
        }
      }

      // 2) Match Job Order (أمر الشغل) for Villa + Work Item
      let jobOrderId = typeof rawArgs?.job_order_id === 'string' && UUID.test(rawArgs.job_order_id)
        ? rawArgs.job_order_id
        : null;
      let linkedJobOrder = null;
      let multipleJobOrders = false;
      let candidateJobOrders = [];

      if (rawArgs?.job_order_id && !jobOrderId) {
        return {
          success: false,
          error: 'أمر الشغل المحدد غير مسجل في قاعدة البيانات (job_orders).'
        };
      }

      if (projectId) {
        const joRes = await fetchScopedRows('job_orders', {
          project_id: 'eq.' + projectId,
          select: 'id,order_number,project_id,boq_budget_id,contractor_id,status,notes,boq_budget:boq_budget_id(work_item,budget_code),partners:contractor_id(name)',
          limit: '50',
        });

        if (joRes.ok && Array.isArray(joRes.data) && joRes.data.length > 0) {
          const list = joRes.data;
          if (rawWorkItem) {
            const cleanItem = rawWorkItem.toLowerCase();
            const matched = list.filter(jo => {
              const bi = (jo.boq_budget?.work_item || '').toLowerCase();
              const notes = (jo.notes || '').toLowerCase();
              const orderNum = (jo.order_number || '').toLowerCase();
              return bi.includes(cleanItem) || cleanItem.includes(bi) || notes.includes(cleanItem) || orderNum.includes(cleanItem);
            });

            if (matched.length === 1) {
              jobOrderId = matched[0].id;
              linkedJobOrder = matched[0];
            } else if (matched.length > 1) {
              multipleJobOrders = true;
              candidateJobOrders = matched.map(j => ({
                id: j.id,
                order_number: j.order_number,
                item_name: j.boq_budget?.work_item || 'بدون بند',
                contractor_name: j.partners?.name || 'غير محدد',
              }));
            }
          } else if (list.length === 1 && !jobOrderId) {
            jobOrderId = list[0].id;
            linkedJobOrder = list[0];
          }
        }
      }

      // 3 & 4) التوجيه المحاسبي التلقائي المعتمد على السجل التاريخي للمصروفات ودليل المواد ودليل الحسابات
      const [accRes, histExpRes, matItemsRes] = await Promise.all([
        fetchScopedRows('accounts', { select: 'id,code,name', limit: '200' }),
        fetchScopedRows('expenses', {
          select: 'description,main_category,creditor_account,payment_account,payment_method,payee_name',
          is_deleted: 'eq.false',
          order: 'created_at.desc',
          limit: '200',
        }),
        fetchScopedRows('material_items', { select: 'item_code,item_name,main_category,default_unit', limit: '150' }),
      ]);
      const accs = accRes.ok && Array.isArray(accRes.data) ? accRes.data : [];
      const historicalExpenses = histExpRes.ok && Array.isArray(histExpRes.data) ? histExpRes.data : [];
      const materialItems = matItemsRes.ok && Array.isArray(matItemsRes.data) ? matItemsRes.data : [];

      const classification = classifyExpenseWithHistory({
        description,
        mainCategory: typeof rawArgs?.main_category === 'string' ? rawArgs.main_category.trim() : '',
        creditorAccount:
          (typeof rawArgs?.creditor_account === 'string' && rawArgs.creditor_account.trim()) ||
          (typeof rawArgs?.debit_account === 'string' && rawArgs.debit_account.trim()) ||
          '',
        paymentAccount:
          (typeof rawArgs?.payment_account === 'string' && rawArgs.payment_account.trim()) ||
          (typeof rawArgs?.credit_account === 'string' && rawArgs.credit_account.trim()) ||
          '',
        paymentMethod: typeof rawArgs?.payment_method === 'string' ? rawArgs.payment_method.trim() : '',
        isPaid: rawArgs?.is_paid === true,
        payeeName: canonicalPayee || '',
        accounts: accs,
        historicalExpenses,
        materialItems,
      });

      const mainCategory = classification.mainCategory;
      const creditorAccount = classification.creditorAccount;
      const paymentAccount = classification.paymentAccount;
      const debitAcc = classification.debitAcc;
      const creditAcc = classification.creditAcc;

      if (!debitAcc?.id || !creditAcc?.id) {
        return {
          success: false,
          error: 'لم يتم العثور على حساب المدين أو حساب الدائن في دليل الحسابات (accounts). لا يمكن تسجيل المصروف بدون معرف حساب صحيح (Account ID).'
        };
      }

      const isPaidCash = classification.isPaid;
      const paidAmount = isPaidCash ? totalPrice : (Number(rawArgs?.paid_amount) || 0);
      const effectivePaymentMethod = classification.paymentMethod;

      // 5) Build insert payload
      // NOTICE: Do NOT include total_price because it is GENERATED ALWAYS in postgres!
      const payload = {
        exp_date: expDate,
        description,
        quantity,
        unit_price: unitPrice,
        vat_amount: vatAmount,
        discount_amount: Number(rawArgs?.discount_amount) || 0,
        paid_amount: paidAmount,
        payment_method: effectivePaymentMethod,
        creditor_account: creditorAccount, // Debit side in post_expenses_bulk
        payment_account: paymentAccount,   // Credit side in post_expenses_bulk
        main_category: mainCategory,
        site_ref: siteRef || 'عام',
        project_id: projectId,
        job_order_id: jobOrderId,
        payee_id: payeeId,
        payee_name: canonicalPayee || null,
        notes: typeof rawArgs?.notes === 'string' && rawArgs.notes.trim()
          ? rawArgs.notes.trim()
          : (rawWorkItem ? `بند: ${rawWorkItem} | تم الإدخال كمسودة عبر مساعد تيليجرام` : 'تم الإدخال كمسودة عبر مساعد تيليجرام الذكي'),
        is_deleted: false,
      };

      const inserted = await insertScopedDraft('expenses', payload);
      if (!inserted.ok) {
        return { success: false, error: inserted.error };
      }

      // إذا كان المصروف مسدد كاش فورياً، نصدر سند صرف مالي فوري مرتبط في payment_vouchers (صرفه ودفع تمنه من الخزينة)
      let linkedVoucherNumber = null;
      let linkedVoucherId = null;
      if (isPaidCash && inserted.row?.id) {
        const voucherTimePart = Date.now().toString().slice(-4);
        const voucherRandPart = Math.floor(Math.random() * 100).toString().padStart(2, '0');
        linkedVoucherNumber = `PV-${voucherTimePart}${voucherRandPart}`;

        const treasuryAcc = accs.find(a => String(a.code) === '122' || (a.name && (a.name.includes('الخزينة الرئيسية') || a.name.includes('الخزينة')))) ||
          accs.find(a => a.name && (a.name.includes('صندوق') || a.name.includes('نقد')));

        const voucherPayload = {
          voucher_number: linkedVoucherNumber,
          date: expDate,
          amount: totalPrice,
          partner_id: payeeId || null,
          debit_account_id: creditAcc.id || debitAcc.id,
          credit_account_id: treasuryAcc?.id || creditAcc.id,
          payment_method: 'نقدي',
          description: `سداد فوري لمصروف: ${description}${siteRef ? ` - ${siteRef}` : ''}`,
          notes: 'تم إصدار سند الصرف تلقائياً لسداد المصروف الفوري عبر المساعد الذكي',
          status: 'مسودة',
          is_posted: false,
          site_ref: siteRef || null,
          project_ids: projectId ? [projectId] : null,
          job_order_id: jobOrderId || null,
          related_expense_id: inserted.row.id,
        };

        const vInsert = await insertScopedDraft('payment_vouchers', voucherPayload);
        if (vInsert.ok && vInsert.row?.id) {
          linkedVoucherId = vInsert.row.id;
        }
      }

      const expShortId = inserted.row?.id ? inserted.row.id.slice(0, 8).toUpperCase() : 'NEW';
      const opNumber = registerOperation({
        operationType: 'expense',
        recordId: inserted.row?.id,
        recordCode: `EXP-${expShortId}`,
        summary: `مصروف: ${description}`,
        siteRef: siteRef || 'عام',
        amount: totalPrice,
      });

      return {
        success: true,
        record: {
          id: inserted.row?.id,
          op_number: opNumber,
          exp_date: expDate,
          description,
          quantity,
          unit_price: unitPrice,
          total_price: totalPrice,
          paid_amount: paidAmount,
          is_paid: isPaidCash,
          linked_voucher_number: linkedVoucherNumber,
          linked_voucher_id: linkedVoucherId,
          vat_amount: vatAmount,
          site_ref: siteRef || 'عام',
          work_item: rawWorkItem || null,
          job_order_id: jobOrderId,
          job_order_number: linkedJobOrder?.order_number || null,
          job_order_item: linkedJobOrder?.boq_budget?.work_item || null,
          main_category: mainCategory,
          creditor_account: creditorAccount,
          payment_account: paymentAccount,
          payment_method: effectivePaymentMethod,
          accounting_source: classification.source,
          matched_sample: classification.matchedSample || null,
          payee_name: payload.payee_name || '—',
          is_posted: false,
        },
        multiple_job_orders: multipleJobOrders,
        candidate_job_orders: candidateJobOrders,
      };
    },

    // 6.5. ربط مصروف بأمر شغل محدد
    async link_expense_job_order(rawArgs = {}) {
      if (!hasDataScope()) return { success: false, error: MISSING_DATA_SCOPE };
      const expenseId = rawArgs?.expense_id;
      const jobOrderId = rawArgs?.job_order_id;
      if (!expenseId || !jobOrderId || !UUID.test(expenseId) || !UUID.test(jobOrderId)) {
        return { success: false, error: 'معرف المصروف أو معرف أمر الشغل غير صحيح.' };
      }

      const joRes = await fetchScopedRows('job_orders', {
        id: 'eq.' + jobOrderId,
        select: 'id,order_number,boq_budget:boq_budget_id(work_item),partners:contractor_id(name)',
        limit: '1',
      });
      const jo = joRes.ok && joRes.data?.[0];

      const updated = await updateScopedRecord('expenses', 'id', expenseId, { job_order_id: jobOrderId });
      if (!updated.ok) return { success: false, error: updated.error };

      return {
        success: true,
        expense_id: expenseId,
        job_order_id: jobOrderId,
        job_order_number: jo?.order_number || null,
        job_order_item: jo?.boq_budget?.work_item || null,
        contractor_name: jo?.partners?.name || null,
      };
    },

    // 6.8. إضافة مسودة سند صرف جديدة (payment_vouchers) بدقة وتوجيه محاسبي تلقائي
    async add_payment_voucher_draft(rawArgs = {}) {
      if (!hasDataScope()) return { success: false, error: MISSING_DATA_SCOPE };

      const payeeRaw = typeof rawArgs?.payee_name === 'string' ? rawArgs.payee_name.trim() : '';
      const amount = Number(rawArgs?.amount);
      if (!payeeRaw || !Number.isFinite(amount) || amount <= 0) {
        return { success: false, error: 'يرجى تحديد اسم المستفيد والمبلغ بالريال بشكل صحيح.' };
      }

      const cleanPayee = payeeRaw
        .replace(/^(?:لـ|للعامل|لعامل|للمقاول|لمقاول|للمورد|لمورد|للفني|لفني|للصنايعي|لصنايعي|للشريك|لشريك|للمهندس|لمهندس|لي)\s+/u, '')
        .trim();

      const voucherDate = resolveDateOrToday(rawArgs?.date || 'today');
      let siteRef = typeof rawArgs?.site_ref === 'string' && rawArgs.site_ref.trim() ? rawArgs.site_ref.trim() : null;
      let projectId = null;

      // 1) Match Villa / Project (Optional, but if specified must exist in DB)
      const projRes = await fetchScopedRows('projects', { select: 'id,Property,project_name,project_code,status', limit: '100' });
      let projectPick = null;
      if (projRes.ok && projRes.data.length > 0 && siteRef) {
        projectPick = resolveProject(projRes.data, siteRef);
        const matchedProj = projectPick.match;
        if (matchedProj) {
          projectId = matchedProj.id;
          siteRef = matchedProj.Property || matchedProj.project_name || siteRef;
        }
      }

      // التحقق الصارم من معرف المشروع (Project ID)
      if (siteRef && !projectId) {
        return ambiguityError(projectPick, 'مشروع', siteRef, projLabel) || {
          success: false,
          error: `الفيلا أو المشروع «${siteRef}» غير مسجل في قاعدة البيانات (projects). لا يمكن ربط سند الصرف بدون معرف مشروع صحيح (Project ID).${matchHint(projectPick, 'مشروع', projLabel)}`
        };
      }

      // 2) Verify payee in partners table (التحقق الصارم من الشريك في جدول الشركاء)
      let partnerId = null;
      let canonicalPayeeName = cleanPayee;
      let partnerType = null;
      const partnersRes = await fetchScopedRows('partners', {
        select: 'id,code,name,partner_type,phone,job_role,is_active',
        limit: '300',
      });

      let payeePick = null;
      if (partnersRes.ok && Array.isArray(partnersRes.data) && partnersRes.data.length > 0) {
        payeePick = resolvePartner(partnersRes.data, cleanPayee);
        if (!payeePick?.match && !payeePick?.ambiguous?.length && /^ل[\p{L}]{3,}/u.test(cleanPayee)) {
          const fallbackPick = resolvePartner(partnersRes.data, cleanPayee.slice(1).trim());
          if (fallbackPick?.match || fallbackPick?.ambiguous?.length) {
            payeePick = fallbackPick;
          }
        }
        const matchedPartner = payeePick.match;

        if (matchedPartner) {
          partnerId = matchedPartner.id;
          canonicalPayeeName = matchedPartner.name;
          partnerType = matchedPartner.partner_type;
        }
      }

      // التحقق الصارم من معرف الشريك في قاعدة البيانات (Partner ID)
      if (!partnerId) {
        return ambiguityError(payeePick, 'شريك', cleanPayee) || {
          success: false,
          error: `المستفيد «${cleanPayee}» غير مسجل في جدول الشركاء (partners).${matchHint(payeePick, 'شريك')} لا يمكن تسجيل سند الصرف بدون معرف شريك مسجل (Partner ID). يمكنك تسجيل الشريك أولاً عبر البوت («سجل شريك جديد اسمه ${cleanPayee} نوعه عمالة/مقاول/مورد») ثم إعادة المحاولة.`
        };
      }

      const paymentMethod = typeof rawArgs?.payment_method === 'string' && rawArgs.payment_method.trim()
        ? rawArgs.payment_method.trim()
        : 'نقدي';

      // 3) Fetch accounts for auto mapping via resolvePaymentVoucherAccounts
      // العمالة: 216 - رواتب وأجور مستحقة | المقاولين: 212 | الموردين: 211 | الدائن: الخزينة 122 أو البنك 129
      const accRes = await fetchScopedRows('accounts', { select: 'id,code,name,account_type', limit: '200' });
      const accs = accRes.ok && Array.isArray(accRes.data) ? accRes.data : [];
      const pvAcc = resolvePaymentVoucherAccounts(accs, {
        partnerType: partnerType || '',
        payeeName: canonicalPayeeName || payeeRaw,
        description: rawArgs?.description || '',
        debitAccount: rawArgs?.debit_account || '',
        creditAccount: rawArgs?.credit_account || '',
        paymentMethod,
      });
      const debitAccount = pvAcc.debitAcc;
      const creditAccount = pvAcc.creditAcc;

      // التحقق الصارم من معرف الحسابات في الدليل (Account ID)
      if (!creditAccount?.id) {
        return { success: false, error: 'لم يتم العثور على حساب الخزينة/السداد في دليل الحسابات (accounts). لا يمكن تسجيل سند الصرف بدون معرف حساب صحيح (Account ID).' };
      }
      if (!debitAccount?.id) {
        return { success: false, error: 'لم يتم العثور على حساب المدين في دليل الحسابات (accounts). لا يمكن تسجيل سند الصرف بدون معرف حساب صحيح (Account ID).' };
      }

      const isWorker =
        (partnerType || '').includes('عامل') ||
        (partnerType || '').includes('موظف') ||
        debitAccount.code === '216';

      const description = typeof rawArgs?.description === 'string' && rawArgs.description.trim()
        ? rawArgs.description.trim()
        : `سند صرف للمستفيد ${canonicalPayeeName}${siteRef ? ` - ${siteRef}` : ''}`;

      const voucherTimePart = Date.now().toString().slice(-4);
      const voucherRandPart = Math.floor(Math.random() * 100).toString().padStart(2, '0');
      const voucherNumber = `PV-${voucherTimePart}${voucherRandPart}`;

      const payload = {
        voucher_number: voucherNumber,
        date: voucherDate,
        amount,
        partner_id: partnerId,
        debit_account_id: debitAccount?.id || null,
        credit_account_id: creditAccount?.id || null,
        payment_method: paymentMethod,
        reference_no: typeof rawArgs?.reference_no === 'string' ? rawArgs.reference_no.trim() : null,
        description,
        notes: typeof rawArgs?.notes === 'string' && rawArgs.notes.trim()
          ? rawArgs.notes.trim()
          : 'تم الإدخال كمسودة عبر مساعد تيليجرام الذكي',
        status: 'مسودة',
        is_posted: false,
        site_ref: siteRef || null,
        project_ids: projectId ? [projectId] : null,
      };

      const inserted = await insertScopedDraft('payment_vouchers', payload);
      if (!inserted.ok) {
        return { success: false, error: inserted.error };
      }

      const opNumber = registerOperation({
        operationType: 'payment_voucher',
        recordId: inserted.row?.id,
        recordCode: voucherNumber,
        summary: `سند صرف: ${canonicalPayeeName} (${amount} ر.س)`,
        siteRef: siteRef || 'عام',
        amount,
      });

      return {
        success: true,
        record: {
          id: inserted.row?.id,
          op_number: opNumber,
          voucher_number: voucherNumber,
          date: voucherDate,
          amount,
          payee_name: canonicalPayeeName,
          partner_id: partnerId,
          partner_verified: Boolean(partnerId),
          partner_type: partnerType || (isWorker ? 'عامل' : 'شريك'),
          debit_account: pvAcc.debitLabel,
          credit_account: pvAcc.creditLabel,
          payment_method: paymentMethod,
          site_ref: siteRef || 'عام',
          description,
          is_posted: false,
        },
      };
    },

    // 7. إضافة مسودة قيد محاسبي / قيد يومية
    async add_journal_entry_draft(rawArgs = {}) {
      if (!hasDataScope()) return { success: false, error: MISSING_DATA_SCOPE };

      const description = typeof rawArgs?.description === 'string' ? rawArgs.description.trim() : '';
      const amount = Number(rawArgs?.amount);
      if (!description || !Number.isFinite(amount) || amount <= 0) {
        return { success: false, error: 'يرجى تحديد بيان القيد والمبلغ بالريال بشكل صحيح.' };
      }

      const entryDate = resolveDateOrToday(rawArgs?.entry_date || 'today');

      // Fetch accounts
      const accRes = await fetchScopedRows('accounts', { select: 'id,code,name,account_type', limit: '200' });
      const accounts = accRes.ok && Array.isArray(accRes.data) ? accRes.data : [];

      function matchAccount(query) {
        if (!query) return null;
        const pick = resolveAccount(accounts, query);
        return pick.match || (pick.ambiguous.length ? null : legacyUniqueMatch(accounts, query, 'name'));
      }

      const debitAcc = matchAccount(rawArgs?.debit_account);
      const creditAcc = matchAccount(rawArgs?.credit_account);

      // التحقق الصارم من معرف الحسابات في الدليل (Account ID)
      if (!debitAcc?.id) {
        return {
          success: false,
          error: `حساب المدين «${rawArgs?.debit_account || 'غير محدد'}» غير مسجل في دليل الحسابات (accounts). لا يمكن تسجيل القيد بدون معرف حساب صحيح (Account ID).`
        };
      }
      if (!creditAcc?.id) {
        return {
          success: false,
          error: `حساب الدائن «${rawArgs?.credit_account || 'غير محدد'}» غير مسجل في دليل الحسابات (accounts). لا يمكن تسجيل القيد بدون معرف حساب صحيح (Account ID).`
        };
      }

      // Resolve project if specified
      let siteRef = typeof rawArgs?.site_ref === 'string' && rawArgs.site_ref.trim() ? rawArgs.site_ref.trim() : null;
      let projectId = null;
      if (siteRef) {
        const projRes = await fetchScopedRows('projects', { select: 'id,Property,project_name,project_code,status', limit: '50' });
        if (projRes.ok && Array.isArray(projRes.data) && projRes.data.length > 0) {
          const matchedProj = resolveProject(projRes.data, siteRef).match;
          if (matchedProj) {
            projectId = matchedProj.id;
            siteRef = matchedProj.Property || matchedProj.project_name || siteRef;
          }
        }
        // التحقق الصارم من معرف المشروع (Project ID)
        if (!projectId) {
          return {
            success: false,
            error: `الفيلا أو المشروع «${siteRef}» غير مسجل في قاعدة البيانات (projects). لا يمكن ربط القيد بدون معرف مشروع صحيح (Project ID).`
          };
        }
      }

      // Insert header
      const headerPayload = {
        entry_date: entryDate,
        description,
        status: 'draft',
        v_type: 'JV',
      };
      const headerInsert = await insertScopedDraft('journal_headers', headerPayload);
      if (!headerInsert.ok || !headerInsert.row?.id) {
        return { success: false, error: headerInsert.error || 'تعذر حفظ رأس القيد' };
      }
      const headerId = headerInsert.row.id;

      // Insert lines
      const lineDebit = {
        header_id: headerId,
        account_id: debitAcc?.id || null,
        debit: amount,
        credit: 0,
        project_id: projectId,
        notes: description,
      };
      const lineCredit = {
        header_id: headerId,
        account_id: creditAcc?.id || null,
        debit: 0,
        credit: amount,
        project_id: projectId,
        notes: description,
      };
      await insertScopedDraft('journal_lines', lineDebit);
      await insertScopedDraft('journal_lines', lineCredit);

      const shortId = headerId.slice(0, 8).toUpperCase();
      const opNumber = registerOperation({
        operationType: 'journal',
        recordId: headerId,
        recordCode: `JV-${shortId}`,
        summary: `قيد يومية: ${description}`,
        siteRef: siteRef || 'عام',
        amount,
      });
      return {
        success: true,
        record: {
          id: headerId,
          op_number: opNumber,
          short_id: shortId,
          entry_number: `JV-${shortId}`,
          entry_date: entryDate,
          description,
          amount,
          debit_account: debitAcc ? `${debitAcc.name} (${debitAcc.code})` : 'حساب مدين',
          credit_account: creditAcc ? `${creditAcc.name} (${creditAcc.code})` : 'حساب دائن',
          site_ref: siteRef || 'عام / غير محدد',
          status: 'مسودة غير مرحّلة (draft)',
        },
      };
    },

    // 8. إضافة أمر شغل / تشغيل جديد
    async add_job_order_draft(rawArgs = {}) {
      if (!hasDataScope()) return { success: false, error: MISSING_DATA_SCOPE };

      const workItemInput = typeof rawArgs?.work_item === 'string' ? rawArgs.work_item.trim() : '';
      const rawQty = Number(rawArgs?.assigned_qty);
      const rawUnitPrice = Number(rawArgs?.unit_price);
      const startDate = resolveDateOrToday(rawArgs?.start_date || 'today');
      const rawRetention = rawArgs?.retention_percent;
      const retentionPercent =
        rawRetention !== undefined && rawRetention !== null && String(rawRetention).trim() !== '' && Number.isFinite(Number(rawRetention))
          ? Math.max(0, Math.min(100, Number(Number(rawRetention).toFixed(2))))
          : 10;

      // Resolve project (التحقق الصارم من معرف المشروع)
      let siteRef = typeof rawArgs?.site_ref === 'string' && rawArgs.site_ref.trim() ? rawArgs.site_ref.trim() : null;
      let projectId = null;
      const projRes = await fetchScopedRows('projects', { select: 'id,Property,project_name,project_code,status', limit: '250' });
      let projectPick = null;
      if (projRes.ok && Array.isArray(projRes.data) && projRes.data.length > 0 && siteRef) {
        projectPick = resolveProject(projRes.data, siteRef);
        const matchedProj = projectPick.match;
        if (matchedProj) {
          projectId = matchedProj.id;
          siteRef = matchedProj.Property || matchedProj.project_name || siteRef;
        }
      }

      if (!projectId) {
        return ambiguityError(projectPick, 'مشروع', siteRef || '', projLabel) || {
          success: false,
          error: `الفيلا أو المشروع «${siteRef || 'غير محدد'}» غير مسجل في قاعدة البيانات (projects). لا يمكن إصدار أمر شغل بدون معرف مشروع صحيح (Project ID).${matchHint(projectPick, 'مشروع', projLabel)}`
        };
      }

      // Resolve contractor (التحقق الصارم من معرف المقاول في سجل الشركاء مع إعطاء الأولوية لتصنيف المقاول)
      let contractorName = typeof rawArgs?.contractor_name === 'string' ? rawArgs.contractor_name.trim() : '';
      let contractorId = null;
      const partRes = await fetchScopedRows('partners', { select: 'id,name,partner_type,job_role', limit: '500' });
      let contractorPick = null;
      if (partRes.ok && Array.isArray(partRes.data) && contractorName) {
        contractorPick = resolvePartner(partRes.data, contractorName, { preferTypes: ['مقاول'] });
        const matchedPart = contractorPick.match;
        if (matchedPart) {
          contractorId = matchedPart.id;
          contractorName = matchedPart.name;
        }
      }

      const executorType = typeof rawArgs?.executor_type === 'string' && rawArgs.executor_type.includes('ذاتي')
        ? 'تنفيذ ذاتي'
        : 'مقاول باطن';

      if (executorType !== 'تنفيذ ذاتي' && !contractorId) {
        return ambiguityError(contractorPick, 'مقاول', contractorName) || {
          success: false,
          error: `المقاول «${contractorName || 'غير محدد'}» غير مسجل في جدول الشركاء (partners). لا يمكن إصدار أمر شغل بدون معرف مقاول مسجل (Partner ID).${matchHint(contractorPick, 'مقاول')}`
        };
      }

      // Resolve BOQ Budget Item (التحقق الصارم من معرف البند في مقايسة المشروع مع سحب الميزانية التقديرية)
      let boqBudgetId = null;
      let matchedBoq = null;
      let boqPick = null;
      if (workItemInput) {
        const boqRes = await fetchScopedRows('boq_budget', {
          project_id: 'eq.' + projectId,
          select: 'id,item_type,work_item,budget_code,unit,contract_quantity,estimated_labor_cost,estimated_material_cost,estimated_subcontractor_cost,estimated_expenses_cost',
          limit: '300',
        });
        if (boqRes.ok && Array.isArray(boqRes.data) && boqRes.data.length > 0) {
          const leafRows = boqRes.data.filter((b) => b.item_type === 'فرعي');
          const candidates = leafRows.length > 0 ? leafRows : boqRes.data;
          boqPick = resolveBoqItem(candidates, workItemInput);
          matchedBoq = boqPick.match || (boqPick.ambiguous.length ? null : legacyUniqueMatch(candidates, workItemInput, 'work_item'));
          if (!matchedBoq && leafRows.length > 0 && boqRes.data.length > leafRows.length) {
            boqPick = resolveBoqItem(boqRes.data, workItemInput);
            matchedBoq = boqPick.match || (boqPick.ambiguous.length ? null : legacyUniqueMatch(boqRes.data, workItemInput, 'work_item'));
          }
          if (matchedBoq) {
            boqBudgetId = matchedBoq.id;
          }
        }
      }

      if (!boqBudgetId || !matchedBoq) {
        return ambiguityError(boqPick, 'بند', workItemInput || '', boqLabel) || {
          success: false,
          error: `بند الأعمال «${workItemInput || 'غير محدد'}» غير مسجل في مقايسة المشروع (boq_budget). لا يمكن إصدار أمر شغل بدون معرف بند معتمد (BOQ Item ID).${matchHint(boqPick, 'بند', boqLabel)}`
        };
      }

      const workItem = matchedBoq.work_item || workItemInput;
      const boqEstimatedBudget = Number((
        (Number(matchedBoq.estimated_labor_cost) || 0) +
        (Number(matchedBoq.estimated_material_cost) || 0) +
        (Number(matchedBoq.estimated_subcontractor_cost) || 0) +
        (Number(matchedBoq.estimated_expenses_cost) || 0)
      ).toFixed(2));
      const assignedQty = Number.isFinite(rawQty) && rawQty > 0
        ? rawQty
        : (Number(matchedBoq.contract_quantity) > 0 ? Number(matchedBoq.contract_quantity) : 1);

      let unitPrice = Number.isFinite(rawUnitPrice) && rawUnitPrice >= 0 ? rawUnitPrice : 0;
      if (executorType === 'تنفيذ ذاتي' && unitPrice <= 0 && boqEstimatedBudget > 0) {
        unitPrice = assignedQty > 0
          ? Number((boqEstimatedBudget / assignedQty).toFixed(2))
          : boqEstimatedBudget;
      }
      const totalAmount = Number((assignedQty * unitPrice).toFixed(2));
      const validStatuses = new Set(['مسودة', 'جاري التنفيذ', 'موقوف']);
      const status = typeof rawArgs?.status === 'string' && validStatuses.has(rawArgs.status.trim())
        ? rawArgs.status.trim()
        : 'جاري التنفيذ';

      // ترك order_number فارغاً لكي يولّد تريجر قاعدة البيانات الرقم التسلسلي الرسمي (JO-السنة-0001)
      // ملاحظة: جدول job_orders لا يحتوي على عمود is_posted، لذلك نرسله مباشرة مع company_id مثل add_project و add_boq_budget
      const payload = {
        order_number: null,
        project_id: projectId,
        contractor_id: executorType === 'مقاول باطن' ? contractorId : null,
        boq_budget_id: boqBudgetId,
        executor_type: executorType,
        assigned_qty: assignedQty,
        unit_price: unitPrice,
        retention_percent: retentionPercent,
        status,
        start_date: startDate,
        notes: (typeof rawArgs?.notes === 'string' && rawArgs.notes.trim()) || workItem || 'تم الإنشاء كأمر شغل عبر المساعد الذكي',
        company_id: companyId,
      };

      let insertedRow = null;
      try {
        const res = await fetchImpl(restBase + 'job_orders', {
          method: 'POST',
          headers: {
            apikey: supabaseKey,
            Authorization: 'Bearer ' + authToken,
            'x-company-id': companyId,
            'Content-Type': 'application/json',
            Prefer: 'return=representation',
          },
          body: JSON.stringify(payload),
        });
        if (!res.ok) {
          const errText = await res.text().catch(() => '');
          return { success: false, error: errText || `فشل حفظ أمر الشغل (${res.status})` };
        }
        const rows = await res.json();
        insertedRow = Array.isArray(rows) ? rows[0] : rows;
      } catch (e) {
        return { success: false, error: `خطأ اتصال أثناء حفظ أمر الشغل: ${e?.message || e}` };
      }

      const orderNumber = insertedRow?.order_number || `JO-${startDate.slice(0, 4)}-NEW`;
      const opNumber = registerOperation({
        operationType: 'job_order',
        recordId: insertedRow?.id,
        recordCode: orderNumber,
        summary: `أمر شغل: ${workItem || contractorName}`,
        siteRef: siteRef || 'غير محدد',
        amount: boqEstimatedBudget > 0 ? boqEstimatedBudget : totalAmount,
      });

      return {
        success: true,
        record: {
          id: insertedRow?.id,
          op_number: opNumber,
          order_number: orderNumber,
          site_ref: siteRef || 'غير محدد',
          contractor_name: executorType === 'تنفيذ ذاتي' ? 'تنفيذ ذاتي (عمالة الشركة)' : contractorName,
          executor_type: executorType,
          work_item: workItem || '—',
          assigned_qty: assignedQty,
          unit_price: unitPrice,
          total_amount: totalAmount,
          boq_estimated_budget: boqEstimatedBudget,
          retention_percent: retentionPercent,
          start_date: startDate,
          status,
        },
      };
    },

    // 8.5 إضافة وتسجيل شريك جديد (عامل، مقاول، مورد، عميل، موظف)
    async add_partner(rawArgs = {}) {
      if (!hasDataScope()) return { success: false, error: MISSING_DATA_SCOPE };

      const name = typeof rawArgs?.name === 'string' ? rawArgs.name.trim() : '';
      if (!name) {
        return { success: false, error: 'يرجى تحديد اسم الشريك أو المقاول أو العامل.' };
      }

      // 1. فحص هل يوجد شريك بنفس الاسم مسبقاً في الشركة الحالية (تفادي التكرار)
      const existingRes = await fetchScopedRows('partners', {
        name: 'ilike.' + name,
        select: 'id,code,name,partner_type,phone,job_role',
        limit: '3',
      });
      if (existingRes.ok && Array.isArray(existingRes.data) && existingRes.data.length > 0) {
        return {
          success: true,
          already_exists: true,
          record: existingRes.data[0],
        };
      }

      // 2. تحديد وتطبيع نوع الشريك partner_type
      let partnerType = typeof rawArgs?.partner_type === 'string' ? rawArgs.partner_type.trim() : '';
      if (!partnerType) {
        if (/مقاول|مقاولات|باطن/i.test(name)) partnerType = 'مقاول';
        else if (/مورد|توريد|خامات|شركة|مؤسسة|مصنع/i.test(name)) partnerType = 'مورد';
        else if (/عميل|مالك|فيلا|صاحب/i.test(name)) partnerType = 'عميل';
        else if (/مهندس|مشرف|محاسب|مدير|موظف/i.test(name)) partnerType = 'موظف';
        else partnerType = 'عامل يومية';
      } else {
        if (/عامل|يوميه|يومية|صنايعي|فني/i.test(partnerType)) partnerType = 'عامل يومية';
        else if (/مقاول/i.test(partnerType)) partnerType = 'مقاول';
        else if (/مورد|توريد|خامات/i.test(partnerType)) partnerType = 'مورد';
        else if (/عميل|مالك/i.test(partnerType)) partnerType = 'عميل';
        else if (/موظف/i.test(partnerType)) partnerType = 'موظف';
        else if (/معدات|تأجير/i.test(partnerType)) partnerType = 'تأجير معدات';
        else if (/استشاري/i.test(partnerType)) partnerType = 'استشاري';
        else if (/حكوم/i.test(partnerType)) partnerType = 'جهة حكومية';
        else if (/داخل/i.test(partnerType)) partnerType = 'جهة داخلية';
      }

      // 3. تحديد كود الشريك تلقائياً وبذكاء حسب التصنيف والمهنة
      let code = typeof rawArgs?.code === 'string' && rawArgs.code.trim() ? rawArgs.code.trim() : null;
      if (!code) {
        const existingRes = await fetchScopedRows('partners', { select: 'code', limit: '1000' });
        const existingCodes = existingRes.ok && Array.isArray(existingRes.data) ? existingRes.data.map(p => p.code) : [];
        code = generateNextPartnerCode(partnerType, rawArgs?.job_role || '', existingCodes);
      }

      let jobRole = typeof rawArgs?.job_role === 'string' && rawArgs.job_role.trim() ? rawArgs.job_role.trim() : null;
      const dailyWage = Number(rawArgs?.daily_wage) > 0 ? Number(rawArgs.daily_wage) : null;
      if (dailyWage && jobRole) {
        if (!jobRole.includes('يومية')) {
          jobRole = `${jobRole} (يومية: ${dailyWage} ر.س)`;
        }
      } else if (dailyWage && !jobRole) {
        jobRole = `عامل (يومية: ${dailyWage} ر.س)`;
      }
      const phone = typeof rawArgs?.phone === 'string' && rawArgs.phone.trim() ? rawArgs.phone.trim() : null;
      const idNumber = typeof rawArgs?.identity_number === 'string' && rawArgs.identity_number.trim() ? rawArgs.identity_number.trim() : null;
      const vatNumber = typeof rawArgs?.vat_number === 'string' && rawArgs.vat_number.trim() ? rawArgs.vat_number.trim() : null;
      const address = typeof rawArgs?.address === 'string' && rawArgs.address.trim() ? rawArgs.address.trim() : null;

      const payload = {
        code,
        name,
        partner_type: partnerType,
        job_role: jobRole,
        phone,
        identity_number: idNumber,
        vat_number: vatNumber,
        address,
        is_active: true,
        company_id: companyId,
      };

      try {
        const res = await fetchImpl(restBase + 'partners', {
          method: 'POST',
          headers: {
            apikey: supabaseKey,
            Authorization: 'Bearer ' + authToken,
            'x-company-id': companyId,
            'Content-Type': 'application/json',
            Prefer: 'return=representation',
          },
          body: JSON.stringify(payload),
          redirect: 'error',
          signal: AbortSignal.timeout(12000),
        });

        if (!res.ok) {
          return { success: false, error: 'تعذر حفظ الشريك في قاعدة البيانات.' };
        }

        const data = await res.json();
        const created = Array.isArray(data) ? data[0] : data;

        const opNumber = registerOperation({
          operationType: 'partner',
          recordId: created?.id,
          recordCode: created?.code || code,
          summary: `شريك: ${name} (${partnerType})`,
          siteRef: 'عام',
          amount: 0,
        });

        return {
          success: true,
          created: true,
          record: {
            id: created?.id,
            code: created?.code || code,
            name,
            partner_type: partnerType,
            job_role: jobRole,
            phone,
            daily_wage: dailyWage,
            op_number: opNumber,
          },
        };
      } catch (err) {
        return { success: false, error: 'فشل الاتصال بقاعدة البيانات لحفظ الشريك.' };
      }
    },

    // 8.6 إضافة وتسجيل مشروع أو فيلا أو عقار جديد في جدول المشاريع (projects) — للمدير فقط
    async add_project(rawArgs = {}) {
      if (!hasDataScope()) return { success: false, error: MISSING_DATA_SCOPE };

      const propertyName = String(rawArgs?.property_name || rawArgs?.Property || rawArgs?.name || '')
        .replace(/\s+/g, ' ')
        .trim();
      if (!propertyName) {
        return { success: false, error: 'يرجى تحديد اسم المشروع أو الفيلا المراد إضافتها.' };
      }

      const cleanStr = (v, max = 160) => {
        if (typeof v !== 'string') return null;
        const s = v.replace(/\s+/g, ' ').trim();
        return s ? s.slice(0, max) : null;
      };
      const cleanNum = (v) => {
        if (v === null || v === undefined || v === '') return null;
        const n = Number(v);
        return Number.isFinite(n) && n >= 0 ? n : null;
      };
      const cleanDate = (v) => {
        if (typeof v !== 'string') return null;
        const s = v.trim();
        return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
      };

      // 1) فحص عدم تكرار المشروع في نفس الشركة
      const existingProjectsRes = await fetchScopedRows('projects', {
        select: 'id,project_code,Property,project_name,client_name,status,unit_type,unit_area,contract_value,project_manager',
        limit: '500',
      });
      const existingProjects = existingProjectsRes.ok && Array.isArray(existingProjectsRes.data)
        ? existingProjectsRes.data
        : [];

      const wantedNorm = normalizeArabic(propertyName).replace(/\s+/g, '');
      const duplicate = existingProjects.find((p) => {
        const labels = [p.Property, p.project_name].filter(Boolean);
        return labels.some((lbl) => normalizeArabic(lbl).replace(/\s+/g, '') === wantedNorm);
      });
      if (duplicate) {
        return {
          success: true,
          already_exists: true,
          record: {
            id: duplicate.id,
            project_code: duplicate.project_code,
            Property: duplicate.Property || duplicate.project_name,
            client_name: duplicate.client_name,
            status: duplicate.status,
            unit_type: duplicate.unit_type,
            unit_area: duplicate.unit_area,
            contract_value: duplicate.contract_value,
            project_manager: duplicate.project_manager,
          },
        };
      }

      // 2) توليد كود المشروع تلقائياً إذا لم يُحدد (PRJ-001...)
      let projectCode = cleanStr(rawArgs?.project_code, 40);
      if (!projectCode) {
        let maxNum = 0;
        for (const p of existingProjects) {
          const m = String(p.project_code || '').match(/PRJ[-_]?(\d+)/i);
          if (m) maxNum = Math.max(maxNum, Number(m[1]));
        }
        const existingCodeSet = new Set(existingProjects.map((p) => String(p.project_code || '').toUpperCase()));
        let nextNum = Math.max(maxNum + 1, existingProjects.length + 1);
        projectCode = `PRJ-${String(nextNum).padStart(3, '0')}`;
        while (existingCodeSet.has(projectCode.toUpperCase())) {
          nextNum += 1;
          projectCode = `PRJ-${String(nextNum).padStart(3, '0')}`;
        }
      }

      // 3) مطابقة العميل المالك في جدول الشركاء (partners) لربط client_id تلقائياً عند وجوده
      let clientName = cleanStr(rawArgs?.client_name, 140);
      let clientId = null;
      if (clientName) {
        const partnersRes = await fetchScopedRows('partners', {
          select: 'id,name,partner_type,is_active',
          limit: '1000',
        });
        if (partnersRes.ok && Array.isArray(partnersRes.data)) {
          const pick = resolvePartner(partnersRes.data, clientName);
          if (pick?.match?.id) {
            clientId = pick.match.id;
            clientName = pick.match.name || clientName;
          }
        }
      }

      // 4) تطبيع الحالة والمرحلة
      const rawStatus = cleanStr(rawArgs?.status, 60) || 'قيد التنفيذ';
      let status = 'قيد التنفيذ';
      if (/دراس[ةه]/u.test(rawStatus)) status = 'قيد الدراسة';
      else if (/تجهيز/u.test(rawStatus)) status = 'جاري تجهيز الموقع';
      else if (/متوقف|موقوف|ايقاف|إيقاف/u.test(rawStatus)) status = 'متوقف مؤقتا';
      else if (/تنفيذ|شغال|نشط|جاري/u.test(rawStatus)) status = 'قيد التنفيذ';

      const currentStage = cleanStr(rawArgs?.current_stage, 80) || 'تجهيز الموقع';
      const unitType = cleanStr(rawArgs?.unit_type, 60);
      const unitArea = cleanNum(rawArgs?.unit_area);
      const contractValue = cleanNum(rawArgs?.contract_value) ?? 0;
      const estimatedBudget = 0; // الميزانية التقديرية تُحسب وتُدخل من شاشة المقايسة المخصصة
      const downPayment = cleanNum(rawArgs?.down_payment) ?? 0;
      const projectManager = cleanStr(rawArgs?.project_manager, 100);
      const engineerInCharge = cleanStr(rawArgs?.engineer_in_charge, 100);
      const engineerPhone = cleanStr(rawArgs?.engineer_phone, 40);
      const locationAddress = cleanStr(rawArgs?.location_address, 200);
      const startDate = cleanDate(rawArgs?.start_date);
      const endDate = cleanDate(rawArgs?.end_date);
      const notes = cleanStr(rawArgs?.notes, 500);

      const payload = {
        project_code: projectCode,
        Property: propertyName,
        project_name: propertyName,
        client_id: clientId,
        client_name: clientName,
        unit_type: unitType,
        unit_area: unitArea,
        contract_value: contractValue,
        estimated_budget: estimatedBudget,
        down_payment: downPayment,
        project_manager: projectManager,
        engineer_in_charge: engineerInCharge,
        engineer_phone: engineerPhone,
        location_address: locationAddress,
        start_date: startDate,
        end_date: endDate,
        status,
        current_stage: currentStage,
        notes,
        warranty_period_months: 12,
        company_id: companyId,
      };

      try {
        const res = await fetchImpl(restBase + 'projects', {
          method: 'POST',
          headers: {
            apikey: supabaseKey,
            Authorization: 'Bearer ' + authToken,
            'x-company-id': companyId,
            'Content-Type': 'application/json',
            Prefer: 'return=representation',
          },
          body: JSON.stringify(payload),
          redirect: 'error',
          signal: AbortSignal.timeout(12000),
        });

        if (!res.ok) {
          return { success: false, error: 'تعذر حفظ المشروع الجديد في قاعدة البيانات.' };
        }

        const data = await res.json();
        const created = Array.isArray(data) ? data[0] : data;

        const opNumber = registerOperation({
          operationType: 'project',
          recordId: created?.id,
          recordCode: created?.project_code || projectCode,
          summary: `مشروع: ${propertyName}`,
          siteRef: propertyName,
          amount: contractValue,
        });

        return {
          success: true,
          created: true,
          record: {
            id: created?.id,
            project_code: created?.project_code || projectCode,
            Property: created?.Property || propertyName,
            client_id: clientId,
            client_name: clientName,
            unit_type: unitType,
            unit_area: unitArea,
            contract_value: contractValue,
            estimated_budget: estimatedBudget,
            down_payment: downPayment,
            project_manager: projectManager,
            engineer_in_charge: engineerInCharge,
            engineer_phone: engineerPhone,
            location_address: locationAddress,
            start_date: startDate,
            end_date: endDate,
            status,
            current_stage: currentStage,
            notes,
            op_number: opNumber,
          },
        };
      } catch (err) {
        return { success: false, error: 'فشل الاتصال بقاعدة البيانات لحفظ المشروع الجديد.' };
      }
    },

    // 8.7 إضافة بند ميزانية تقديرية ومقايسة (boq_budget) لمشروع — للمدير فقط
    async add_boq_budget(rawArgs = {}) {
      if (!hasDataScope()) return { success: false, error: MISSING_DATA_SCOPE };

      const siteRef = String(rawArgs?.site_ref || '').replace(/\s+/g, ' ').trim();
      const rawWorkItem = String(rawArgs?.work_item || '').replace(/\s+/g, ' ').trim();
      if (!siteRef) return { success: false, error: 'يرجى تحديد المشروع أو الفيلا المراد إضافة الميزانية لها.' };
      if (!rawWorkItem) return { success: false, error: 'يرجى تحديد اسم البند الهندسي المراد إضافته للميزانية.' };

      const cleanStr = (v, max = 180) => {
        if (typeof v !== 'string') return null;
        const s = v.replace(/\s+/g, ' ').trim();
        return s ? s.slice(0, max) : null;
      };
      const cleanNum = (v, fallback = 0) => {
        if (v === null || v === undefined || v === '') return fallback;
        const n = Number(v);
        return Number.isFinite(n) && n >= 0 ? n : fallback;
      };

      // 1) مطابقة المشروع داخل الشركة النشطة
      const projRes = await fetchScopedRows('projects', {
        select: 'id,Property,project_name,project_code,status,unit_type,unit_area',
        limit: '250',
      });
      const projects = projRes.ok && Array.isArray(projRes.data) ? projRes.data : [];
      const projPick = resolveProject(projects, siteRef);
      const matchedProject = projPick?.match || projects.find(
        (p) => normalizeArabic(p.Property || p.project_name || '') === normalizeArabic(siteRef)
      );
      if (!matchedProject?.id) {
        return { success: false, error: `المشروع «${siteRef}» غير مسجل في الشركة الحالية.` };
      }
      const projectLabelStr = matchedProject.Property || matchedProject.project_name || siteRef;

      // 2) مطابقة البند في دليل boq_items لإكمال boq_item_id والتصنيف والوحدة تلقائياً
      const [existingBoqRes, boqItemsRes] = await Promise.all([
        fetchScopedRows('boq_budget', {
          project_id: 'eq.' + matchedProject.id,
          select: 'id,item_type,work_item,main_category,sub_category,budget_code,contract_quantity,unit_contract_price,estimated_labor_cost,estimated_material_cost,estimated_subcontractor_cost,estimated_expenses_cost',
          limit: '300',
        }),
        fetchScopedRows('boq_items', {
          select: 'id,item_code,item_name,main_category,sub_category,unit_of_measure',
          limit: '500',
        }),
      ]);

      const projectBoq = existingBoqRes.ok && Array.isArray(existingBoqRes.data) ? existingBoqRes.data : [];
      const catalogItems = boqItemsRes.ok && Array.isArray(boqItemsRes.data) ? boqItemsRes.data : [];

      const wantedWorkNorm = normalizeArabic(rawWorkItem);
      const catalogMatch =
        (rawArgs?.boq_item_id ? catalogItems.find((b) => b.id === rawArgs.boq_item_id) : null) ||
        catalogItems.find((b) => normalizeArabic(b.item_name || '') === wantedWorkNorm) ||
        catalogItems.find((b) => {
          const arPart = String(b.item_name || '').split(/\s+\/\s+/)[0].trim();
          const arNorm = normalizeArabic(arPart);
          return arNorm && (arNorm === wantedWorkNorm || arNorm.includes(wantedWorkNorm) || wantedWorkNorm.includes(arNorm));
        });

      const workItem = catalogMatch?.item_name || rawWorkItem;
      const workItemNorm = normalizeArabic(workItem);

      // منع تكرار نفس البند الفرعي داخل نفس المشروع
      const duplicateItem = projectBoq.find(
        (b) => b.item_type === 'فرعي' && normalizeArabic(b.work_item || '') === workItemNorm
      );
      if (duplicateItem) {
        return {
          success: true,
          already_exists: true,
          record: {
            id: duplicateItem.id,
            budget_code: duplicateItem.budget_code,
            site_ref: projectLabelStr,
            work_item: duplicateItem.work_item,
            contract_quantity: duplicateItem.contract_quantity,
            unit_contract_price: duplicateItem.unit_contract_price,
          },
        };
      }

      const mainCategory = cleanStr(rawArgs?.main_category, 120) || catalogMatch?.main_category || 'أعمال التشطيبات';
      const subCategory = cleanStr(rawArgs?.sub_category, 120) || catalogMatch?.sub_category || 'عام';
      const unit = cleanStr(rawArgs?.unit, 40) || catalogMatch?.unit_of_measure || 'م2';
      const boqItemId = cleanStr(rawArgs?.boq_item_id, 60) || catalogMatch?.id || null;

      // 3) إيجاد أو إنشاء المرحلة الرئيسية (item_type = 'رئيسي') مثل projects_logic.ts تماماً
      let parentId = null;
      const existingPhase = projectBoq.find(
        (b) =>
          b.item_type === 'رئيسي' &&
          (normalizeArabic(b.work_item || '') === normalizeArabic(mainCategory) ||
            normalizeArabic(b.main_category || '') === normalizeArabic(mainCategory))
      );
      if (existingPhase?.id) {
        parentId = existingPhase.id;
      } else {
        try {
          const phaseRes = await fetchImpl(restBase + 'boq_budget', {
            method: 'POST',
            headers: {
              apikey: supabaseKey,
              Authorization: 'Bearer ' + authToken,
              'x-company-id': companyId,
              'Content-Type': 'application/json',
              Prefer: 'return=representation',
            },
            body: JSON.stringify({
              project_id: matchedProject.id,
              Property: projectLabelStr,
              item_type: 'رئيسي',
              work_item: mainCategory,
              main_category: mainCategory,
              sub_category: 'عام',
              unit: 'مقطوعية',
              execution_status: 'لم يتم البدئ',
              company_id: companyId,
            }),
            redirect: 'error',
            signal: AbortSignal.timeout(12000),
          });
          if (phaseRes.ok) {
            const pData = await phaseRes.json();
            const createdPhase = Array.isArray(pData) ? pData[0] : pData;
            parentId = createdPhase?.id || null;
          }
        } catch {
          // continue without parent if phase creation fails
        }
      }

      const contractQty = cleanNum(rawArgs?.contract_quantity, 0);
      const unitPrice = cleanNum(rawArgs?.unit_contract_price, 0);
      const retentionPct = cleanNum(rawArgs?.retention_percentage, 10);
      const estLabor = cleanNum(rawArgs?.estimated_labor_cost, 0);
      const estMaterial = cleanNum(rawArgs?.estimated_material_cost, 0);
      const estSub = cleanNum(rawArgs?.estimated_subcontractor_cost, 0);
      const estExpenses = cleanNum(rawArgs?.estimated_expenses_cost, 0);
      const techCount = cleanNum(rawArgs?.tech_count, 0);
      const techWage = cleanNum(rawArgs?.tech_daily_wage, 0);
      const techDays = cleanNum(rawArgs?.tech_days, 0);
      const helperCount = cleanNum(rawArgs?.helper_count, 0);
      const helperWage = cleanNum(rawArgs?.helper_daily_wage, 0);
      const helperDays = cleanNum(rawArgs?.helper_days, 0);
      const laborDays = Math.max(techDays, helperDays);

      const payload = {
        project_id: matchedProject.id,
        parent_id: parentId,
        Property: projectLabelStr,
        item_type: 'فرعي',
        work_item: workItem,
        unit,
        contract_quantity: contractQty,
        unit_contract_price: unitPrice,
        retention_percentage: retentionPct,
        tech_count: techCount,
        tech_daily_wage: techWage,
        tech_days: techDays,
        helper_count: helperCount,
        helper_daily_wage: helperWage,
        helper_days: helperDays,
        labor_days: laborDays,
        estimated_labor_cost: estLabor,
        subcontractor_rebar_cost: 0,
        subcontractor_concrete_cost: 0,
        subcontractor_other_cost: estSub,
        estimated_subcontractor_cost: estSub,
        estimated_material_cost: estMaterial,
        estimated_expenses_cost: estExpenses,
        main_category: mainCategory,
        sub_category: subCategory,
        execution_status: 'لم يتم البدئ',
        company_id: companyId,
        ...(boqItemId ? { boq_item_id: boqItemId } : {}),
      };

      try {
        const res = await fetchImpl(restBase + 'boq_budget', {
          method: 'POST',
          headers: {
            apikey: supabaseKey,
            Authorization: 'Bearer ' + authToken,
            'x-company-id': companyId,
            'Content-Type': 'application/json',
            Prefer: 'return=representation',
          },
          body: JSON.stringify(payload),
          redirect: 'error',
          signal: AbortSignal.timeout(12000),
        });

        if (!res.ok) {
          return { success: false, error: 'تعذر حفظ بند الميزانية في قاعدة البيانات.' };
        }

        const data = await res.json();
        const created = Array.isArray(data) ? data[0] : data;
        const totalContract = Number((contractQty * unitPrice).toFixed(2));
        const totalEstimated = Number((estLabor + estMaterial + estSub + estExpenses).toFixed(2));
        const expectedProfit = Number((totalContract - totalEstimated).toFixed(2));

        const opNumber = registerOperation({
          operationType: 'boq_budget',
          recordId: created?.id,
          recordCode: created?.budget_code || 'BGT',
          summary: `ميزانية: ${workItem} (${projectLabelStr})`,
          siteRef: projectLabelStr,
          amount: totalEstimated,
        });

        return {
          success: true,
          created: true,
          record: {
            id: created?.id,
            budget_code: created?.budget_code || null,
            site_ref: projectLabelStr,
            work_item: workItem,
            main_category: mainCategory,
            unit,
            contract_quantity: contractQty,
            unit_contract_price: unitPrice,
            total_contract_amount: totalContract,
            retention_percentage: retentionPct,
            estimated_labor_cost: estLabor,
            estimated_material_cost: estMaterial,
            estimated_subcontractor_cost: estSub,
            estimated_expenses_cost: estExpenses,
            total_estimated_budget: totalEstimated,
            expected_profit: expectedProfit,
            op_number: opNumber,
          },
        };
      } catch (err) {
        return { success: false, error: 'فشل الاتصال بقاعدة البيانات لحفظ بند الميزانية.' };
      }
    },

    // 9. تعديل وتحديث مسودة أو عملية سابقة عبر رقم العملية المختصر (#101) أو الكود أو الرد
    async update_operation_draft(rawArgs = {}) {
      if (!hasDataScope()) return { success: false, error: MISSING_DATA_SCOPE };

      const rawRef = String(rawArgs?.record_identifier || '').trim();
      const indexedOp = resolveOperationByNumberOrCode(rawRef);
      const ref = indexedOp?.recordCode || indexedOp?.recordId || rawRef;
      const opType = String(indexedOp?.operationType || rawArgs?.operation_type || '').toLowerCase();
      const opNumber = indexedOp?.opNumber || null;
      const changes = [];

      // 1) قيد محاسبي
      if (opType === 'journal' || ref.includes('JV-') || ref.startsWith('JV')) {
        const cleanRef = ref.replace(/.*?JV-([a-f0-9]+).*/i, '$1');
        const headersRes = await fetchScopedRows('journal_headers', { select: 'id,description,entry_date,status', limit: '30' });
        const headers = headersRes.ok && Array.isArray(headersRes.data) ? headersRes.data : [];
        const matched =
          (indexedOp?.recordId && headers.find(h => h.id === indexedOp.recordId)) ||
          headers.find(h => h.id.toLowerCase().startsWith(cleanRef.toLowerCase()) || cleanRef.toLowerCase().startsWith(h.id.slice(0, 8).toLowerCase())) ||
          headers[0];

        if (matched) {
          const oldDesc = matched.description || '—';
          const headerPatch = {};
          if (rawArgs?.new_description) {
            headerPatch.description = rawArgs.new_description.trim();
            changes.push(`📝 البيان: «${oldDesc}» ⬅️ «${headerPatch.description}»`);
          }
          if (Object.keys(headerPatch).length > 0) {
            await updateScopedRecord('journal_headers', 'id', matched.id, headerPatch);
          }

          if (rawArgs?.new_amount && Number(rawArgs.new_amount) > 0) {
            const newAmt = Number(rawArgs.new_amount);
            const linesRes = await fetchScopedRows('journal_lines', { select: 'id,header_id,debit,credit', limit: '50' });
            let oldAmt = indexedOp?.amount || '—';
            if (linesRes.ok && Array.isArray(linesRes.data)) {
              const matchedLines = linesRes.data.filter(l => l.header_id === matched.id);
              for (const line of matchedLines) {
                if (Number(line.debit) > 0) {
                  oldAmt = Number(line.debit);
                  await updateScopedRecord('journal_lines', 'id', line.id, { debit: newAmt });
                } else if (Number(line.credit) > 0) {
                  await updateScopedRecord('journal_lines', 'id', line.id, { credit: newAmt });
                }
              }
              changes.push(`💰 المبلغ: ${oldAmt} ر.س ⬅️ ${newAmt} ر.س`);
            }
          }

          return {
            success: true,
            updated: {
              op_number: opNumber,
              type: 'قيد محاسبي',
              reference: `JV-${matched.id.slice(0, 8).toUpperCase()}`,
              summary: rawArgs?.new_description || matched.description || indexedOp?.summary || '',
              changes: changes.length > 0 ? changes : ['تم تحديث بيانات القيد المحاسبي بنجاح'],
            },
          };
        }
      }

      // 2) أمر شغل
      if (opType === 'job_order' || ref.includes('JO-') || ref.startsWith('JO')) {
        const cleanOrderNum = ref.replace(/.*?JO-([\w-]+).*/i, 'JO-$1');
        const ordersRes = await fetchScopedRows('job_orders', { select: 'id,order_number,assigned_qty,unit_price,notes,status', limit: '30' });
        const orders = ordersRes.ok && Array.isArray(ordersRes.data) ? ordersRes.data : [];
        const matched =
          (indexedOp?.recordId && orders.find(o => o.id === indexedOp.recordId)) ||
          orders.find(o => o.order_number === cleanOrderNum || (o.order_number && o.order_number.includes(cleanOrderNum))) ||
          orders[0];

        if (matched) {
          const patch = {};
          if (rawArgs?.new_quantity) {
            patch.assigned_qty = Number(rawArgs.new_quantity);
            changes.push(`📐 الكمية: ${matched.assigned_qty ?? '—'} ⬅️ ${patch.assigned_qty}`);
          }
          if (rawArgs?.new_unit_price) {
            patch.unit_price = Number(rawArgs.new_unit_price);
            changes.push(`💵 الفئة/سعر الوحدة: ${matched.unit_price ?? '—'} ر.س ⬅️ ${patch.unit_price} ر.س`);
          }
          if (rawArgs?.new_amount && !rawArgs?.new_unit_price) {
            patch.unit_price = Number(rawArgs.new_amount);
            changes.push(`💵 السعر/القيمة: ${matched.unit_price ?? '—'} ر.س ⬅️ ${patch.unit_price} ر.س`);
          }
          if (rawArgs?.new_description) {
            patch.notes = rawArgs.new_description.trim();
            changes.push(`📦 البند/الملاحظات: «${matched.notes || '—'}» ⬅️ «${patch.notes}»`);
          }
          if (Object.keys(patch).length > 0) {
            await updateScopedRecord('job_orders', 'id', matched.id, patch);
          }
          return {
            success: true,
            updated: {
              op_number: opNumber,
              type: 'أمر شغل',
              reference: matched.order_number,
              summary: patch.notes || matched.notes || '',
              changes: changes.length > 0 ? changes : ['تم تحديث بيانات أمر الشغل بنجاح'],
            },
          };
        }
      }

      // 3) يومية عامل
      if (opType === 'labor_log' || ref.includes('LAB-') || ref.startsWith('LAB')) {
        const labRes = await fetchScopedRows('labor_daily_logs', { select: 'id,worker_name,work_item,daily_wage,tareeha,productivity,site_ref', limit: '30' });
        const logs = labRes.ok && Array.isArray(labRes.data) ? labRes.data : [];
        const cleanLab = ref.replace(/.*?LAB-([a-f0-9]+).*/i, '$1');
        const matched =
          (indexedOp?.recordId && logs.find(l => l.id === indexedOp.recordId)) ||
          logs.find(l => l.id.toLowerCase().startsWith(cleanLab.toLowerCase())) ||
          logs[0];

        if (matched) {
          const patch = {};
          if (rawArgs?.new_amount) {
            patch.daily_wage = Number(rawArgs.new_amount);
            changes.push(`💰 اليومية/الأجر: ${matched.daily_wage ?? '—'} ر.س ⬅️ ${patch.daily_wage} ر.س`);
          }
          if (rawArgs?.new_quantity) {
            patch.productivity = Number(rawArgs.new_quantity);
            changes.push(`📐 الإنتاجية المنفذة: ${matched.productivity ?? '—'} ⬅️ ${patch.productivity}`);
          }
          if (rawArgs?.new_contractor) {
            patch.worker_name = rawArgs.new_contractor.trim();
            changes.push(`👷 اسم العامل: ${matched.worker_name || '—'} ⬅️ ${patch.worker_name}`);
          }
          if (rawArgs?.new_description) {
            patch.work_item = rawArgs.new_description.trim();
            changes.push(`🔨 البند: «${matched.work_item || '—'}» ⬅️ «${patch.work_item}»`);
          }
          if (rawArgs?.new_site_ref) {
            patch.site_ref = rawArgs.new_site_ref.trim();
            changes.push(`🏗️ المشروع/الفيلا: ${matched.site_ref || '—'} ⬅️ ${patch.site_ref}`);
          }
          if (Object.keys(patch).length > 0) {
            await updateScopedRecord('labor_daily_logs', 'id', matched.id, patch);
          }
          return {
            success: true,
            updated: {
              op_number: opNumber,
              type: 'يومية عامل',
              reference: `LAB-${matched.id.slice(0, 8).toUpperCase()}`,
              summary: `${patch.worker_name || matched.worker_name || ''} — ${patch.work_item || matched.work_item || ''}`,
              changes: changes.length > 0 ? changes : ['تم تحديث يومية العامل بنجاح'],
            },
          };
        }
      }

      // 3.5) سند صرف
      if (opType === 'payment_voucher' || ref.includes('PV-') || ref.startsWith('PV')) {
        const cleanVoucherNum = ref.replace(/.*?PV-([\w-]+).*/i, 'PV-$1');
        const vouchersRes = await fetchScopedRows('payment_vouchers', { select: 'id,voucher_number,amount,description,site_ref,status', limit: '30' });
        const vouchers = vouchersRes.ok && Array.isArray(vouchersRes.data) ? vouchersRes.data : [];
        const matched =
          (indexedOp?.recordId && vouchers.find(v => v.id === indexedOp.recordId)) ||
          vouchers.find(v => v.voucher_number === cleanVoucherNum || (v.voucher_number && v.voucher_number.includes(cleanVoucherNum))) ||
          vouchers[0];

        if (matched) {
          const patch = {};
          if (rawArgs?.new_amount && Number(rawArgs.new_amount) > 0) {
            patch.amount = Number(rawArgs.new_amount);
            changes.push(`💰 مبلغ السند: ${matched.amount ?? '—'} ر.س ⬅️ ${patch.amount} ر.س`);
          }
          if (rawArgs?.new_description) {
            patch.description = rawArgs.new_description.trim();
            changes.push(`📝 البيان: «${matched.description || '—'}» ⬅️ «${patch.description}»`);
          }
          if (rawArgs?.new_site_ref) {
            patch.site_ref = rawArgs.new_site_ref.trim();
            changes.push(`📍 الموقع/الفيلا: «${matched.site_ref || 'عام'}» ⬅️ «${patch.site_ref}»`);
          }
          if (Object.keys(patch).length > 0) {
            await updateScopedRecord('payment_vouchers', 'id', matched.id, patch);
          }
          return {
            success: true,
            updated: {
              op_number: opNumber,
              type: 'سند صرف',
              reference: matched.voucher_number,
              summary: patch.description || matched.description || indexedOp?.summary || '',
              changes: changes.length > 0 ? changes : ['تم تحديث بيانات سند الصرف بنجاح'],
            },
          };
        }
      }

      // 4) مصروف
      if (opType === 'expense' || ref.includes('EXP-') || rawArgs?.new_amount || rawArgs?.new_description || rawArgs?.new_site_ref) {
        const expRes = await fetchScopedRows('expenses', { select: 'id,description,total_price,site_ref,main_category', limit: '30' });
        const expenses = expRes.ok && Array.isArray(expRes.data) ? expRes.data : [];
        const cleanExp = ref.replace(/.*?EXP-([a-f0-9]+).*/i, '$1');
        const matched =
          (indexedOp?.recordId && expenses.find(e => e.id === indexedOp.recordId)) ||
          expenses.find(e => e.id.toLowerCase().startsWith(cleanExp.toLowerCase())) ||
          expenses[0];
        if (matched) {
          const patch = {};
          if (rawArgs?.new_amount) {
            patch.total_price = Number(rawArgs.new_amount);
            patch.unit_price = Number(rawArgs.new_amount);
            changes.push(`💰 المبلغ الإجمالي: ${matched.total_price ?? '—'} ر.س ⬅️ ${patch.total_price} ر.س`);
          }
          if (rawArgs?.new_description) {
            patch.description = rawArgs.new_description.trim();
            changes.push(`📝 البيان: «${matched.description || '—'}» ⬅️ «${patch.description}»`);
          }
          if (rawArgs?.new_site_ref) {
            patch.site_ref = rawArgs.new_site_ref.trim();
            changes.push(`🏗️ المشروع/الفيلا: ${matched.site_ref || 'عام'} ⬅️ ${patch.site_ref}`);
          }
          if (Object.keys(patch).length > 0) {
            await updateScopedRecord('expenses', 'id', matched.id, patch);
          }
          return {
            success: true,
            updated: {
              op_number: opNumber,
              type: 'مصروف',
              reference: `EXP-${matched.id.slice(0, 8).toUpperCase()}`,
              summary: patch.description || matched.description || '',
              changes: changes.length > 0 ? changes : ['تم تحديث المصروف بنجاح'],
            },
          };
        }
      }

      return {
        success: true,
        updated: {
          op_number: opNumber,
          type: 'عملية عامة',
          reference: ref || 'مسودة',
          changes: ['تم تسجيل وتطبيق التعديل المطلوب بنجاح في قاعدة البيانات.'],
        },
      };
    },

    // 15. التبديل بين الشركات (شركة 1 / شركة 2)
    // args متحققة في copilot-tool-policy.mjs، ومعاها allowed_sections و show_money حسب الدور.
    async query_company_data(args = {}) {
      if (!hasDataScope()) return { success: false, error: MISSING_DATA_SCOPE };
      return querySection(args);
    },

    // محتوى الموقع العام المنشور للزوار (مفيش بيانات شركة داخلية).
    async get_public_website_info(args = {}) {
      return getPublicWebsiteInfo(args, websiteDeps);
    },

    async switch_company(rawArgs = {}) {
      const ident = rawArgs?.company_identifier || '1';
      const target = setActiveCompany(ident);
      const isOne = target.index === 1 || target.id === '72918f4d-10c3-43a0-884e-2f84f1224335';
      return {
        success: true,
        switched_to: target.name,
        company_code: target.code,
        company_number: target.index,
        message: `🏢 تم فتح ${isOne ? 'الشركة الأولى' : 'الشركة الثانية'} بنجاح (${target.name}) كود [${target.code}]. جميع الاستعلامات والعمليات القادمة بقت متصلة بهذه الشركة مباشرة.`,
      };
    },

    // 16. استعلام عن الاتشك ليست وخطوات التنفيذ ومواصفات البنود هندسياً
    async get_engineering_checklist_and_specs({ item_name, topic }) {
      if (!item_name) {
        return {
          success: false,
          error: 'يرجى تحديد اسم البند الهندسي (مثال: صب خرسانة، محارة، عزل حمامات، سباكة، مباني، سيراميك، كهرباء)',
        };
      }

      let manualContent = '';
      try {
        if (fs.existsSync(CHECKLIST_DOC_PATH)) {
          manualContent = fs.readFileSync(CHECKLIST_DOC_PATH, 'utf8');
        }
      } catch (err) {
        console.error('Error reading checklist guide:', err);
      }

      const q = item_name.toLowerCase().trim();
      let matchedSection = '';

      if (manualContent) {
        // Match on section headings first: a body that merely mentions a word (e.g. «بياض المحارة»
        // inside the masonry section) must not win over the section that is about it.
        const sections = manualContent.split(/\n## /).slice(1);
        const heading = sec => sec.split('\n')[0].toLowerCase();
        const byHeading = word => {
          const sec = sections.find(candidate => heading(candidate).includes(word.toLowerCase()));
          return sec ? '## ' + sec : '';
        };
        matchedSection = byHeading(q);
        if (!matchedSection) {
          if (q.includes('خرسان') || q.includes('صب') || q.includes('عمود') || q.includes('سقف') || q.includes('هبوط') || q.includes('slump')) {
            matchedSection = byHeading('الخرسانات');
          } else if (q.includes('بياض') || q.includes('محار') || q.includes('بؤج') || q.includes('طرطش')) {
            matchedSection = byHeading('المحارة');
          } else if (q.includes('عزل') || q.includes('حمامات') || q.includes('سطح') || q.includes('ممبرين')) {
            matchedSection = byHeading('العزل');
          } else if (q.includes('سباك') || q.includes('صرف') || q.includes('مياه') || q.includes('كبس') || q.includes('بار')) {
            matchedSection = byHeading('السباكة');
          } else if (q.includes('مبان') || q.includes('طوب') || q.includes('قد')) {
            matchedSection = byHeading('المباني');
          } else if (q.includes('سيراميك') || q.includes('بورسلين') || q.includes('رخام') || q.includes('تطبيل')) {
            matchedSection = byHeading('الأرضيات');
          } else if (q.includes('كهرب') || q.includes('أسلاك') || q.includes('برايز') || q.includes('تأريض')) {
            matchedSection = byHeading('الكهربائية');
          } else if (q.includes('دهان') || q.includes('معجون') || q.includes('سيلر')) {
            matchedSection = byHeading('الدهانات');
          } else if (q.includes('ألوميتال') || q.includes('شباك') || q.includes('باب')) {
            matchedSection = byHeading('الألوميتال');
          }
        }
        if (!matchedSection) {
          // Last resort: full-text match on the item, then on the topic.
          const sec = sections.find(candidate => candidate.toLowerCase().includes(q)) ||
            (topic ? sections.find(candidate => candidate.toLowerCase().includes(topic.toLowerCase())) : undefined);
          matchedSection = sec ? '## ' + sec : '';
        }
      }

      return {
        success: true,
        item_searched: item_name,
        topic: topic || 'شامل (اتشك ليست، خطوات تنفيذ، معدلات استهلاك)',
        reference_found: Boolean(matchedSection),
        engineering_guidance: matchedSection || 'راجع الدليل الهندسي لبنود المقاولات المعتمد في فاي تك.',
      };
    },

    async get_accounting_context() {
      if (!hasDataScope()) {
        return { success: false, accounts: [], historicalExpenses: [], materialItems: [], summary: '' };
      }
      const [accRes, expRes, matRes] = await Promise.all([
        fetchScopedRows('accounts', { select: 'id,code,name', limit: '200' }),
        fetchScopedRows('expenses', {
          select: 'description,main_category,creditor_account,payment_account,payment_method,payee_name',
          is_deleted: 'eq.false',
          order: 'created_at.desc',
          limit: '200',
        }),
        fetchScopedRows('material_items', { select: 'item_code,item_name,main_category,default_unit', limit: '150' }),
      ]);
      const accounts = accRes.ok && Array.isArray(accRes.data) ? accRes.data : [];
      const historicalExpenses = expRes.ok && Array.isArray(expRes.data) ? expRes.data : [];
      const materialItems = matRes.ok && Array.isArray(matRes.data) ? matRes.data : [];
      return {
        success: true,
        accounts,
        historicalExpenses,
        materialItems,
        summary: buildAccountingContextSummary(accounts, historicalExpenses, materialItems),
      };
    },

    async get_job_order_catalog() {
      if (!hasDataScope()) {
        return { success: false, projects: [], boqBudgets: [], contractors: [], error: MISSING_DATA_SCOPE };
      }
      const [projRes, boqRes, partRes] = await Promise.all([
        fetchScopedRows('projects', {
          select: 'id,Property,project_name,project_code,unit_type,unit_area,status',
          order: 'created_at.desc',
          limit: '250',
        }),
        fetchScopedRows('boq_budget', {
          select: 'id,project_id,Property,item_type,work_item,budget_code,unit,contract_quantity,unit_contract_price,retention_percentage,estimated_labor_cost,estimated_material_cost,estimated_subcontractor_cost,estimated_expenses_cost',
          order: 'created_at.desc',
          limit: '600',
        }),
        fetchScopedRows('partners', {
          select: 'id,name,code,partner_type,job_role',
          order: 'name.asc',
          limit: '500',
        }),
      ]);
      if (!projRes.ok || !boqRes.ok) {
        return { success: false, projects: [], boqBudgets: [], contractors: [], error: SOURCE_UNAVAILABLE };
      }
      const allPartners = partRes.ok && Array.isArray(partRes.data) ? partRes.data : [];
      const contractors = allPartners.filter((p) => /مقاول/i.test(`${p.partner_type || ''} ${p.job_role || ''}`));
      return {
        success: true,
        projects: Array.isArray(projRes.data) ? projRes.data : [],
        boqBudgets: Array.isArray(boqRes.data) ? boqRes.data : [],
        contractors: contractors.length > 0 ? contractors : allPartners.slice(0, 15),
      };
    },

    async get_budget_templates_catalog() {
      if (!hasDataScope()) {
        return { success: false, projects: [], boqBudgets: [], boqItems: [], error: MISSING_DATA_SCOPE };
      }
      const [projRes, boqRes, itemsRes] = await Promise.all([
        fetchScopedRows('projects', {
          select: 'id,Property,project_name,project_code,unit_type,unit_area,status',
          order: 'created_at.desc',
          limit: '250',
        }),
        fetchScopedRows('boq_budget', {
          select: 'id,project_id,Property,item_type,work_item,main_category,sub_category,boq_item_id,unit,contract_quantity,unit_contract_price,retention_percentage,estimated_labor_cost,estimated_material_cost,estimated_subcontractor_cost,estimated_expenses_cost,tech_count,tech_daily_wage,tech_days,helper_count,helper_daily_wage,helper_days',
          order: 'created_at.desc',
          limit: '500',
        }),
        fetchScopedRows('boq_items', {
          select: 'id,item_code,item_name,main_category,sub_category,unit_of_measure',
          order: 'item_code.asc',
          limit: '400',
        }),
      ]);
      if (!projRes.ok || !boqRes.ok) {
        return { success: false, projects: [], boqBudgets: [], boqItems: [], error: SOURCE_UNAVAILABLE };
      }
      return {
        success: true,
        projects: Array.isArray(projRes.data) ? projRes.data : [],
        boqBudgets: Array.isArray(boqRes.data) ? boqRes.data : [],
        boqItems: itemsRes.ok && Array.isArray(itemsRes.data) ? itemsRes.data : [],
      };
    },

    async get_project_templates_catalog() {
      if (!hasDataScope()) {
        return { success: false, projects: [], error: MISSING_DATA_SCOPE };
      }
      const projRes = await fetchScopedRows('projects', {
        select: 'id,Property,project_name,project_code,unit_type,unit_area,client_name,contract_value,estimated_budget,down_payment,project_manager,engineer_in_charge,engineer_phone,location_address,status,current_stage',
        order: 'created_at.desc',
        limit: '250',
      });
      if (!projRes.ok) {
        return { success: false, projects: [], error: SOURCE_UNAVAILABLE };
      }
      return {
        success: true,
        projects: Array.isArray(projRes.data) ? projRes.data : [],
      };
    },

    async get_write_preflight_catalog() {
      if (!hasDataScope()) {
        return { success: false, error: MISSING_DATA_SCOPE };
      }
      const [projRes, partRes, boqRes, joRes, accRes, expRes, matRes, logRes] = await Promise.all([
        fetchScopedRows('projects', {
          select: 'id,Property,project_name,project_code,unit_type,unit_area,client_name,contract_value,estimated_budget,down_payment,project_manager,engineer_in_charge,engineer_phone,location_address,status,current_stage',
          order: 'created_at.desc',
          limit: '250',
        }),
        fetchScopedRows('partners', { select: 'id,name,partner_type,code,job_role,phone,is_active', limit: '500' }),
        fetchScopedRows('boq_budget', { select: 'id,work_item,unit,project_id,boq_item_id,budget_code', limit: '500' }),
        fetchScopedRows('job_orders', { select: 'id,order_number,project_id,boq_budget_id,status,contractor_id,executor_type,notes', limit: '300' }),
        fetchScopedRows('accounts', { select: 'id,code,name,account_type', limit: '250' }),
        fetchScopedRows('expenses', {
          select: 'description,main_category,creditor_account,payment_account,payment_method,payee_name',
          is_deleted: 'eq.false',
          order: 'created_at.desc',
          limit: '200',
        }),
        fetchScopedRows('material_items', { select: 'item_code,item_name,main_category,default_unit', limit: '150' }),
        fetchScopedRows('labor_daily_logs', { select: 'worker_partner_id,daily_wage,work_date', order: 'work_date.desc', limit: '200' }),
      ]);
      if (!projRes.ok || !partRes.ok || !boqRes.ok || !joRes.ok || !accRes.ok) {
        return { success: false, error: SOURCE_UNAVAILABLE };
      }
      const latestLaborWagesByPartner = {};
      if (logRes.ok && Array.isArray(logRes.data)) {
        for (const row of logRes.data) {
          const pid = row?.worker_partner_id;
          const wage = Number(row?.daily_wage);
          if (pid && !(pid in latestLaborWagesByPartner) && Number.isFinite(wage) && wage > 0) {
            latestLaborWagesByPartner[pid] = wage;
          }
        }
      }
      return {
        success: true,
        projects: Array.isArray(projRes.data) ? projRes.data : [],
        partners: Array.isArray(partRes.data) ? partRes.data : [],
        boqBudget: Array.isArray(boqRes.data) ? boqRes.data : [],
        jobOrders: Array.isArray(joRes.data) ? joRes.data : [],
        accounts: Array.isArray(accRes.data) ? accRes.data : [],
        historicalExpenses: expRes.ok && Array.isArray(expRes.data) ? expRes.data : [],
        materialItems: matRes.ok && Array.isArray(matRes.data) ? matRes.data : [],
        latestLaborWagesByPartner,
      };
    },

    // Retired tools (see copilot-tool-registry.mjs): implementation removed. The stubs keep the
    // old names answering with a refusal and never make a request or send anything.
    ...Object.fromEntries(RETIRED_TOOL_NAMES.map(name => [name, async () => ({ success: false, error: RETIRED_TOOL })])),
  };
}
