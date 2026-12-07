/**
 * scripts/copilot-natural-entries.mjs
 * محلل الرسائل العربية الطبيعية للبوت الداخلي:
 * - يفهم رسائل إضافة العمال، يوميات العمالة (فيلا أو عدة فلل، بتواريخ مرنة، بأجر أو بدون أجر)،
 *   والمصروفات (فردية أو مجمعة بالكمية وطريقة الدفع)، والرسائل المختلطة بين العمالة والمصروفات.
 */

import { toWesternDigits } from './copilot-accounting-classifier.mjs';
import { stripInvisibleAndTatweel } from './copilot-arabic-match.mjs';

const DAY_MS = 86_400_000;

function normalizeKeyboardVariants(s) {
  return String(s || '')
    .replace(/ڤ/g, 'ف')
    .replace(/گ/g, 'ك')
    .replace(/پ/g, 'ب')
    .replace(/چ/g, 'ج')
    .replace(/ژ/g, 'ز');
}

function getRiyadhDate(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone: 'Asia/Riyadh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const p = (type) => parts.find(x => x.type === type)?.value;
  return `${p('year')}-${p('month')}-${p('day')}`;
}

function buildValidIsoDate(year, month, day) {
  const y = Number(year);
  const m = Number(month);
  const d = Number(day);
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return null;
  if (y < 2020 || y > 2099 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const iso = `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const ts = Date.parse(`${iso}T00:00:00Z`);
  if (!Number.isFinite(ts)) return null;
  return new Date(ts).toISOString().startsWith(iso) ? iso : null;
}

export function normalizeFlexibleDateToken(value, now = new Date()) {
  if (typeof value !== 'string') return null;
  const raw = toWesternDigits(value).trim();
  if (!raw) return null;
  const lower = raw.toLowerCase();

  if (['today', 'اليوم', 'النهارده', 'النهاردة'].includes(lower) || ['اليوم', 'النهارده', 'النهاردة'].includes(raw)) {
    return getRiyadhDate(now);
  }
  if (['yesterday', 'امبارح', 'إمبارح', 'أمس', 'امس'].includes(lower) || ['امبارح', 'إمبارح', 'أمس', 'امس'].includes(raw)) {
    return getRiyadhDate(new Date(now.getTime() - DAY_MS));
  }
  if (/^(?:اول\s*امبارح|أول\s*امبارح|اول\s*امس|أول\s*أمس)$/u.test(raw)) {
    return getRiyadhDate(new Date(now.getTime() - 2 * DAY_MS));
  }

  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(raw);
  if (m) return buildValidIsoDate(m[1], m[2], m[3]);

  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(raw);
  if (m) return buildValidIsoDate(m[3], m[2], m[1]);

  m = /^(\d{1,2})[-/.](\d{1,2})$/.exec(raw);
  if (m) {
    const curYear = Number(getRiyadhDate(now).slice(0, 4));
    return buildValidIsoDate(curYear, m[2], m[1]);
  }
  return null;
}

export function extractArabicDate(text, now = new Date()) {
  const w = toWesternDigits(String(text || ''));
  if (!w.trim()) return null;
  const KW = '(?:بتاريخ|تاريخ|يوم|في)\\s*[:\\-]?\\s*';

  // 1) YYYY-MM-DD or YYYY/MM/DD
  let m = w.match(new RegExp(`(?:^|\\s)(?:${KW})?(\\d{4}[-/.]\\d{1,2}[-/.]\\d{1,2})(?=\\s|$|[،,:])`, 'u'));
  if (m) {
    const date = normalizeFlexibleDateToken(m[1], now);
    if (date) return { date, matchedText: m[0].trim() };
  }

  // 2) DD/MM/YYYY or DD-MM-YYYY
  m = w.match(new RegExp(`(?:^|\\s)(?:${KW})?(\\d{1,2}[-/.]\\d{1,2}[-/.]\\d{4})(?=\\s|$|[،,:])`, 'u'));
  if (m) {
    const date = normalizeFlexibleDateToken(m[1], now);
    if (date) return { date, matchedText: m[0].trim() };
  }

  // 3) DD/MM or DD-MM when prefixed by date keyword or at line start
  m = w.match(new RegExp(`(?:${KW})(\\d{1,2}[-/.]\\d{1,2})(?=\\s|$|[،,:])`, 'u')) ||
    w.match(/(?:^\s*)(\d{1,2}[-/]\d{1,2})(?=\s|$|[،,:])/mu);
  if (m) {
    const date = normalizeFlexibleDateToken(m[1], now);
    if (date) return { date, matchedText: m[0].trim() };
  }

  // 4) Relative Arabic words
  m = w.match(/(?:^|\s)(اول\s*امبارح|أول\s*امبارح|اول\s*امس|أول\s*أمس|امبارح|إمبارح|أمس|امس|النهارده|النهاردة|اليوم)(?=\s|$|[،,:])/u);
  if (m) {
    const date = normalizeFlexibleDateToken(m[1], now);
    if (date) return { date, matchedText: m[1] };
  }

  return null;
}

function cleanSiteToken(rawSite) {
  return String(rawSite || '')
    .replace(/[:،,]+$/, '')
    .replace(/\s+(?:بند|امر|أمر|اشتغل|العمال|عمال|يوميات|يومية|مصروفات|مصاريف).*$/iu, '')
    .trim();
}

function extractInlineContext(line, now) {
  let remaining = toWesternDigits(line).trim();
  let date = null;
  let siteRef = null;
  let workItem = null;
  let jobOrder = null;

  const dt = extractArabicDate(remaining, now);
  if (dt) {
    date = dt.date;
    remaining = remaining.replace(dt.matchedText, ' ').replace(/\s+/g, ' ').trim();
  }

  const joMatch = remaining.match(/(?:على\s+)?(?:وامر\s*شغل|وأمر\s*شغل|امر\s*شغل|أمر\s*شغل)\s*[:\-]?\s*(?:رقم\s*)?#?([A-Za-z0-9_-]+|[\p{L}\p{N}_\s-]{2,35}?)(?=\s+(?:وبند|بند|وفيلا|فيلا|ومشروع|مشروع|وبرج|برج|اشتغل|العمال|مصروف|$)|[،,:]|\r?\n|$)/iu);
  if (joMatch) {
    jobOrder = joMatch[1].replace(/^(?:على|في|رقم)\s+/u, '').trim();
    remaining = remaining.replace(joMatch[0], ' ').replace(/\s+/g, ' ').trim();
  }

  const itemMatch = remaining.match(/(?:^|\s)(?:وبند|بند)\s*[:\-]?\s*([\p{L}\p{N}_-]+(?:\s+[\p{L}\p{N}_-]+){0,3})(?=\s+(?:وفيلا|فيلا|ومشروع|مشروع|وبرج|برج|وامر|وأمر|امر|أمر|اشتغل|العمال|مصروف|بتاريخ|تاريخ|يوم|ودفع|دفعنا|صرفنا|كاش|نقد|عهد|\d)|[،,:]|$)/iu);
  if (itemMatch) {
    workItem = itemMatch[1].trim();
    remaining = remaining.replace(itemMatch[0], ' ').replace(/\s+/g, ' ').trim();
  }

  const siteMatch = remaining.match(/(?:^|\s)(?:في\s+|لـ?\s*)?((?:فيلا|فيله|فيلة|فلة|فله|فلا)\s*[-_/:.]?\s*\d+|(?:فيلا|فيله)\s+[\p{L}\p{N}_-]+|برج\s*[-_/:.]?\s*[\p{L}\p{N}_-]+|مشروع\s+[\p{L}\p{N}_-]+(?:\s+[\p{L}\p{N}_-]+)?|عماره\s+[\p{L}\p{N}_-]+|عمارة\s+[\p{L}\p{N}_-]+|موقع\s+[\p{L}\p{N}_-]+)/iu);
  if (siteMatch) {
    siteRef = cleanSiteToken(siteMatch[1]);
    remaining = remaining.replace(siteMatch[0], ' ').replace(/\s+/g, ' ').trim();
  }

  return { date, siteRef, workItem, jobOrder, remaining };
}

function stripConjunctionWaw(name) {
  const trimmed = String(name || '').trim();
  if (/^\s*و(?:ائل|ليد|حيد|س[اإ]م|سيم|جدي|هدان|افي|هب[هة]|جيه|ردي|نيس|ضاح)/u.test(trimmed)) return trimmed;
  return trimmed.replace(/^و(?=(?:\s|[\p{L}]))/u, '').trim();
}

function cleanNaturalName(name) {
  return stripConjunctionWaw(name)
    .replace(/^(?:و\s+|وال|للعمال[ةه]?\s*|للعامل\s*|العمال\s*|عمال\s*|المعلم\s*|الاسطى\s*|الأسطى\s*|اسطى\s*|اشتغل\s*(?:فيها|فيها\s*العمال|فيها\s*اليوم|النهارده|امبارح)?\s*|نزل\s*(?:فيها)?\s*|اضاف[ةه]\s*|إضاف[ةه]\s*|تسجيل\s*|ادخال\s*|إدخال\s*|ضيف\s*|اضف\s*|أضف\s*|سجل\s*|سجّل\s*|يوميات\s*|يومية\s*|يوميه\s*)/giu, '')
    .replace(/\s*(?:يومية|يوميه|أجر|اجر|نص\s*يوم|نصف\s*يوم|كاش|نقدا|نقداً)\s*$/giu, '')
    .replace(/^[-–—:،,.\s]+|[-–—:،,.\s]+$/g, '')
    .trim();
}

const KNOWN_ROLES = [
  'نجار مسلح', 'حداد مسلح', 'مبيض محارة', 'مهندس موقع', 'مشرف موقع', 'عامل يومية', 'عامل عادي',
  'نجار', 'حداد', 'محار', 'مليس', 'سباك', 'كهربائي', 'نقاش', 'دهان', 'مبلط', 'بناء',
  'مساعد', 'صنايعي', 'فني', 'حارس', 'عامل',
];

function parseWorkerAddLine(line) {
  let s = toWesternDigits(line)
    .replace(/^(?:اضافة|إضافة|ضيف|أضف|اضف|سجل|سجّل|اعمل|انشئ|أنشئ)\s*(?:لي)?\s*(?:عامل|بارتنر|شريك|فني|صنايعي|موظف)\s*(?:جديد\s*)?(?:اسمه|اسم)?\s*/iu, '')
    .replace(/^[-–•*\d.)\s]+/, '')
    .trim();
  if (!s) return null;

  let phone = null;
  const phoneMatch = s.match(/(?:و?(?:تليفون|تلفون|موبايل|جوال|رقم|رقمه)\s*[:=]?\s*)?(\+?\d{10,14}|\b0[15]\d{8,9}\b)/i);
  if (phoneMatch) {
    phone = phoneMatch[1].replace(/\s+/g, '');
    s = s.replace(phoneMatch[0], ' ').replace(/\s+/g, ' ').trim();
  }

  let dailyWage = null;
  const wageMatch = s.match(/(?:و?(?:يوميه|يومية|يوميته|اجر|أجر|اجره|أجره|بـ|بسعر)\s*[:=]?\s*)?(\d{2,4}(?:\.\d+)?)\s*(?:ريال|ر\.س|جنيه|ج\.م)?(?=\s|$|[،,])/iu);
  if (wageMatch) {
    dailyWage = Number(wageMatch[1]);
    s = s.replace(wageMatch[0], ' ').replace(/\s+/g, ' ').trim();
  }

  let jobRole = null;
  const explicitRole = s.match(/(?:و?(?:مهنته|وظيفته|تخصصه|شغال)\s+)([\p{L}\s]{2,25})/u);
  if (explicitRole) {
    jobRole = explicitRole[1].trim();
    s = s.replace(explicitRole[0], ' ').replace(/\s+/g, ' ').trim();
  } else {
    for (const r of KNOWN_ROLES) {
      const idx = s.indexOf(r);
      if (idx > 1) {
        jobRole = r;
        s = (s.slice(0, idx) + ' ' + s.slice(idx + r.length)).replace(/\s+/g, ' ').trim();
        break;
      }
    }
  }

  const name = cleanNaturalName(s.replace(/(?:و?اسمه|و?نوعه|عامل جديد)/giu, ''));
  if (!name || name.length < 2 || /\d/.test(name)) return null;

  return {
    name: 'add_partner',
    args: {
      name,
      partner_type: /مهندس|مشرف/.test(jobRole || '') ? 'موظف' : 'عامل يومية',
      ...(jobRole ? { job_role: jobRole } : {}),
      ...(phone ? { phone } : {}),
      ...(dailyWage && dailyWage > 0 ? { daily_wage: dailyWage } : {}),
    },
  };
}

const PROJECT_FIELD_STOP =
  '(?=\\s+(?:و?(?:العميل|عميل|المالك|مالك|نموذج|النموذج|نوع|مساحة|مساحه|المساحة|المساحه|قيمة|قيمه|تعاقد|التعاقد|عقد|ميزانية|ميزانيه|الميزانية|الميزانيه|دفعة|دفعه|مقدم|مدير|المهندس|مهندس|جوال|رقم|تليفون|تلفون|عنوان|العنوان|موقع|الموقع|كود|الكود|حالة|حاله|الحالة|الحاله|مرحلة|مرحله|المرحلة|المرحله|بداية|بدء|تاريخ|ملاحظات|ملاحظة|ملاحظه))|$|[،,;؛\\n])';

function parseProjectAttributes(segment, now) {
  let s = toWesternDigits(String(segment || '')).trim();
  const attrs = {};

  const takePattern = (re, transform = (m) => m[1]?.trim()) => {
    const m = s.match(re);
    if (!m) return null;
    const val = transform(m);
    s = s.replace(m[0], ' ').replace(/\s+/g, ' ').trim();
    return val;
  };

  const code = takePattern(/(?:و?(?:كود\s*المشروع|الكود|كود)\s*[:=]?\s*)([A-Za-z0-9_-]{2,30})/iu);
  if (code) attrs.project_code = code;

  const client = takePattern(new RegExp(`(?:و?(?:العميل\\s*المالك|العميل|عميل|المالك|مالك)\\s*[:=]?\\s*)([^،,;؛\\n]{2,90}?)${PROJECT_FIELD_STOP}`, 'iu'));
  if (client) attrs.client_name = client;

  const manager = takePattern(new RegExp(`(?:و?(?:مدير\\s*المشروع|المدير|مدير)\\s*[:=]?\\s*)([^،,;؛\\n]{2,70}?)${PROJECT_FIELD_STOP}`, 'iu'));
  if (manager) attrs.project_manager = manager;

  const engPhone = takePattern(/(?:و?(?:جوال\s*المهندس|تليفون\s*المهندس|تلفون\s*المهندس|رقم\s*المهندس|جوال|تليفون|تلفون)\s*[:=]?\s*)(\+?\d{8,14})/iu);
  if (engPhone) attrs.engineer_phone = engPhone;

  const eng = takePattern(new RegExp(`(?:و?(?:المهندس\\s*المسئول|المهندس\\s*المسؤول|المهندس|مهندس)\\s*[:=]?\\s*)([^،,;؛\\n]{2,70}?)${PROJECT_FIELD_STOP}`, 'iu'));
  if (eng) attrs.engineer_in_charge = eng;

  const unitType = takePattern(new RegExp(`(?:و?(?:نوع\\s*النموذج|النموذج|نموذج|تايب|type)\\s*[:=]?\\s*)([^،,;؛\\n]{1,40}?)${PROJECT_FIELD_STOP}`, 'iu'));
  if (unitType) attrs.unit_type = unitType;

  const area = takePattern(/(?:و?(?:المساحة|المساحه|مساحة|مساحه)\s*[:=]?\s*)(\d+(?:\.\d+)?)\s*(?:متر|م2|م²)?/iu, (m) => Number(m[1]));
  if (Number.isFinite(area) && area > 0) attrs.unit_area = area;

  const contract = takePattern(/(?:و?(?:قيمة\s*التعاقد|قيمه\s*التعاقد|قيمة\s*العقد|قيمه\s*العقد|التعاقد|تعاقد|العقد)\s*[:=]?\s*)(\d[\d,]*(?:\.\d+)?)\s*(?:ريال|ر\.س|جنيه|ج\.م)?/iu, (m) => Number(m[1].replace(/,/g, '')));
  if (Number.isFinite(contract) && contract > 0) attrs.contract_value = contract;

  const budget = takePattern(/(?:و?(?:الميزانية\s*التقديرية|الميزانيه\s*التقديريه|الميزانية|الميزانيه|ميزانية|ميزانيه)\s*[:=]?\s*)(\d[\d,]*(?:\.\d+)?)\s*(?:ريال|ر\.س|جنيه|ج\.م)?/iu, (m) => Number(m[1].replace(/,/g, '')));
  if (Number.isFinite(budget) && budget > 0) attrs.estimated_budget = budget;

  const down = takePattern(/(?:و?(?:الدفعة\s*المقدمة|الدفعه\s*المقدمه|دفعة\s*مقدمة|دفعه\s*مقدمه|مقدم)\s*[:=]?\s*)(\d[\d,]*(?:\.\d+)?)\s*(?:ريال|ر\.س|جنيه|ج\.م)?/iu, (m) => Number(m[1].replace(/,/g, '')));
  if (Number.isFinite(down) && down > 0) attrs.down_payment = down;

  const status = takePattern(/(?:و?(?:الحالة|الحاله|حالة|حاله)\s*[:=]?\s*)(قيد\s*الدراس[ةه]|جاري\s*تجهيز\s*الموقع|قيد\s*التنفيذ|متوقف\s*مؤقت[ااً]?)/iu);
  if (status) attrs.status = status;

  const stage = takePattern(new RegExp(`(?:و?(?:المرحلة\\s*الحالية|المرحله\\s*الحاليه|المرحلة|المرحله|مرحلة|مرحله)\\s*[:=]?\\s*)([^،,;؛\\n]{2,60}?)${PROJECT_FIELD_STOP}`, 'iu'));
  if (stage) attrs.current_stage = stage;

  const addr = takePattern(new RegExp(`(?:و?(?:عنوان\\s*الموقع|العنوان|عنوان|الموقع|موقع)\\s*[:=]?\\s*)([^،,;؛\\n]{2,120}?)${PROJECT_FIELD_STOP}`, 'iu'));
  if (addr) attrs.location_address = addr;

  const notes = takePattern(/(?:و?(?:ملاحظات|ملاحظة|ملاحظه)\s*[:=]?\s*)(.+)$/iu);
  if (notes) attrs.notes = notes;

  const dt = extractArabicDate(s, now);
  if (dt?.date && /(?:تاريخ|بدء|بداية|بدايه)/iu.test(s)) {
    attrs.start_date = dt.date;
    s = dt.rest;
  }

  return { attrs, remaining: s };
}

function cleanProjectNameCandidate(raw) {
  return String(raw || '')
    .replace(/^[-–—•*\d.)\s]+(?=(?:فيلا|فيله|فيلة|فلة|فله|فلا|مشروع|برج|عمارة|عماره|مجمع|شقة|شقه|موقع|[\p{L}]))/u, '')
    .replace(/^(?:عاوز|عايز|محتاج|ابغى|أبغى|اريد|أريد)\s+/iu, '')
    .replace(/^(?:اضاف[ةه]|إضاف[ةه]|تسجيل|ادخال|إدخال|انشاء|إنشاء|فتح|اضف|أضف|ضيف|سجل|سجّل|ادخل|دخل|اعمل|انشئ|أنشئ)\s*(?:لي|لنا)?\s*/iu, '')
    .replace(/^(?:ال)?(?:مشروعات|مشاريع|المشروعات|المشاريع|مشروع|المشروع|عقار|العقار)\s*(?:جديد[ةه]?|جدد|جديدة|دي|دول|التالية|التاليه)?\s*[:،,-]?\s*/iu, '')
    .replace(/^(?:اسمه|اسمها|اسم|باسم)\s*[:=]?\s*/iu, '')
    .replace(/^و(?=\s*(?:فيلا|فيله|فيلة|برج|عمارة|عماره|مشروع|شقة|شقه))/iu, '')
    .replace(/^[-–—:،,.\s]+|[-–—:،,.\s]+$/g, '')
    .trim();
}

export function tryParseProjectAddMessage(text, { now = new Date(), targetCompany = null } = {}) {
  if (!text) return null;
  // لا تتدخل في المصروفات أو اليوميات أو أوامر الشغل أو القيود أو السندات أو الاستعلامات
  if (/(?:يومي[ةه]|يوميات|عمالة|عماله|عامل|مصروف|مصاريف|فاتور[ةه]|سند\s*(?:صرف|قبض)|أمر\s*شغل|امر\s*شغل|قيد|تقرير|كام\s*مشروع|كلها|عندنا|ازاي|كيف)/iu.test(text)) {
    return null;
  }

  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length === 0) return null;

  const firstClean = lines[0]
    .replace(/^(?:في\s*)?(?:شرك[ةه]\s*(?:رقم\s*)?(?:1|2|واحد|اتنين|الاولى|الأولى|التانيه|الثانيه|الثانية|مصر|السعوديه|السعودية)|phi-tech-egy|awa|phi)\s*[:،,-]?\s*/iu, '')
    .trim();

  const headerMatch = firstClean.match(
    /^(?:(?:عاوز|عايز|محتاج|ابغى|أبغى)\s+)?(?:اضاف[ةه]|إضاف[ةه]|تسجيل|ادخال|إدخال|انشاء|إنشاء|فتح|اضف|أضف|ضيف|سجل|سجّل|ادخل|دخل|اعمل|انشئ|أنشئ)\s*(?:لي|لنا)?\s*(?:ال)?(?:مشروع(?:ات)?|مشاريع|فيلا|فيله|فيلة|فلل|عقار(?:ات)?)(?:\s+(?:جديد[ةه]?|جدد|جديدة|دي|دول|التالية|التاليه))?(?=\s|$|[:،,-])/iu
  );
  if (!headerMatch) return null;

  // لو المستخدم كتب بس «ضيف مشروع» أو «اضف مشروع جديد» من غير اسم -> نسيبه للمعالج أو الرد الإرشادي
  const afterVerbRaw = firstClean.slice(headerMatch[0].length).replace(/^[:،,\-\s]+/, '').trim();
  const isVillaKeyword = /^(?:فيلا|فيله|فيلة|فلل)/iu.test(headerMatch[0].split(/\s+/).find((w) => /^(?:مشروع|مشاريع|فيلا|فيله|فيلة|فلل|عقار)/iu.test(w)) || '');
  const firstPayload = isVillaKeyword && afterVerbRaw && !/^(?:فيلا|فيله|فيلة|برج|عمارة|عماره|مشروع)/iu.test(afterVerbRaw)
    ? `فيلا ${afterVerbRaw}`
    : afterVerbRaw;

  const calls = [];
  if (lines.length === 1) {
    if (!firstPayload) return null;
    const { attrs: sharedAttrs, remaining } = parseProjectAttributes(firstPayload, now);
    const segments = remaining.split(/[،;؛]+|,(?!\d)/).map(cleanProjectNameCandidate).filter(Boolean);
    for (const segName of segments) {
      if (segName.length < 2) continue;
      calls.push({
        name: 'add_project',
        args: { property_name: segName, ...sharedAttrs },
      });
    }
  } else {
    // رسالة متعددة الأسطر: السطر الأول ممكن يحتوي خصائص مشتركة (العميل / المدير / الحالة) + ربما مشروع أول
    const { attrs: sharedAttrs, remaining: headerRem } = parseProjectAttributes(firstPayload, now);
    const headerName = cleanProjectNameCandidate(headerRem);
    if (headerName && headerName.length >= 2) {
      calls.push({
        name: 'add_project',
        args: { property_name: headerName, ...sharedAttrs },
      });
    }
    for (const ln of lines.slice(1)) {
      const { attrs: lineAttrs, remaining: lineRem } = parseProjectAttributes(ln, now);
      const segments = lineRem.split(/[،;؛]+|,(?!\d)/).map(cleanProjectNameCandidate).filter(Boolean);
      for (const segName of segments) {
        if (segName.length < 2) continue;
        calls.push({
          name: 'add_project',
          args: { property_name: segName, ...sharedAttrs, ...lineAttrs },
        });
      }
    }
  }

  if (calls.length === 0) return null;
  if (calls.length === 1) {
    return {
      ...calls[0],
      ...(targetCompany ? { targetCompany } : {}),
    };
  }
  return {
    type: 'multi_tools',
    ...(targetCompany ? { targetCompany } : {}),
    calls,
  };
}

function parseLaborSegment(segment, ctx) {
  let s = toWesternDigits(segment).trim();
  if (!s) return [];
  s = s.replace(/^[-–•*\u2022]+\s*/, '').replace(/^\d{1,2}\s*[).]\s+|^\d{1,2}\s*-\s+(?=[\p{L}])/u, '').trim();
  if (!s) return [];

  // Check half-day attendance
  let attendance = 1;
  if (/(?:نص\s*يوم|نصف\s*يوم|0\.5)/u.test(s)) {
    attendance = 0.5;
    s = s.replace(/(?:نص\s*يوم|نصف\s*يوم)/gu, ' ').replace(/\s+/g, ' ').trim();
  }

  // Extract leading/trailing wage: "محمد عادل 170" or "170 محمد عادل" or "محمد عادل يومية 170"
  let dailyWage = null;
  let namePart = s;
  const mEnd = s.match(/^(.+?)\s*(?:يومية|يوميه|أجر|اجر|بـ|[:\-=–—/])?\s*(\d{2,5}(?:\.\d+)?)\s*(?:ريال|ر\.س|جنيه|ج\.م)?$/u);
  const mStart = s.match(/^(\d{2,5}(?:\.\d+)?)\s*(?:ريال|ر\.س|جنيه|ج\.م)?\s+(.+)$/u);

  if (mEnd && /[\p{L}]{2,}/u.test(mEnd[1])) {
    namePart = mEnd[1];
    dailyWage = Number(mEnd[2]);
  } else if (mStart && /[\p{L}]{2,}/u.test(mStart[2])) {
    dailyWage = Number(mStart[1]);
    namePart = mStart[2];
  }

  // Allow multiple workers separated by "و" on the same segment when repeated "اسم رقم و اسم رقم"
  const multiInline = [...s.matchAll(/([\p{L}\s]{2,35}?)\s*(?:يومية|يوميه|بـ|[:=–—/])?\s*(\d{2,5})\s*(?:ريال|ر\.س|جنيه|ج\.م)?(?=\s*(?:[-–—+/]\s*|و\s+|و(?=[\p{L}]))|\s*[,،]|$)/gu)];
  if (multiInline.length >= 2) {
    const out = [];
    for (const item of multiInline) {
      const wName = cleanNaturalName(item[1]);
      const wWage = Number(item[2]);
      if (wName && wName.length >= 2 && wWage > 0) {
        out.push({
          name: 'add_labor_daily_log_draft',
          args: {
            worker_name: wName,
            daily_wage: wWage,
            ...(attendance !== 1 ? { attendance_value: attendance } : {}),
            ...(ctx.siteRef ? { site_ref: ctx.siteRef } : {}),
            ...(ctx.workItem ? { work_item: ctx.workItem } : {}),
            ...(ctx.jobOrder ? { job_order: ctx.jobOrder } : {}),
            work_date: ctx.workDate || getRiyadhDate(ctx.now),
          },
        });
      }
    }
    if (out.length >= 2) return out;
  }

  // Single worker or comma/"و"-separated names without wage: "اشتغل فيها محمد عادل وأحمد رضا ومحمد ابراهيم"
  if (dailyWage === null && /\s+(?:و|،|,|[-–—+/])\s+|(?:^|\s)و(?=[\p{L}]{2,})/u.test(namePart)) {
    const splitNames = namePart
      .replace(/^(?:اشتغل(?:وا)?\s*(?:فيها|النهارده|امبارح)?|نزل(?:وا)?\s*(?:فيها)?|العمال\s*:?)\s*/iu, '')
      .split(/\s*(?:،|,|\s[-–—+/]\s)\s*|\s+و\s+|\s+و(?=[\p{L}]{3,})/u)
      .map(cleanNaturalName)
      .filter(n => n.length >= 2 && !/\d/.test(n) && !/^(?:فيلا|مشروع|بند|يوم|بتاريخ)$/i.test(n));

    if (splitNames.length >= 2) {
      return splitNames.map(workerName => ({
        name: 'add_labor_daily_log_draft',
        args: {
          worker_name: workerName,
          ...(attendance !== 1 ? { attendance_value: attendance } : {}),
          ...(ctx.siteRef ? { site_ref: ctx.siteRef } : {}),
          ...(ctx.workItem ? { work_item: ctx.workItem } : {}),
          ...(ctx.jobOrder ? { job_order: ctx.jobOrder } : {}),
          work_date: ctx.workDate || getRiyadhDate(ctx.now),
        },
      }));
    }
  }

  const singleName = cleanNaturalName(namePart);
  if (!singleName || singleName.length < 2 || /\d/.test(singleName)) return [];
  if (/^(?:فيلا|ڤيلا|فيله|فيلة|فلة|فله|فلا|مشروع|برج|عماره|عمارة|موقع|الموقع|ميدان|الميدان|بند|مصروف|مصروفات|مصاريف|يوميات|يومية|يوميه|عمالة|عماله|عمال|عامل|اضافه|اضافة|إضافة|تسجيل|ادخال|إدخال|قيد)(?:\s+(?:فيلا|مشروع|موقع|الموقع|ميدان|الميدان|يوميات|يومية|يوميه|عمالة|عماله|عمال|عامل|قيد))*$/iu.test(singleName)) {
    return [];
  }

  return [{
    name: 'add_labor_daily_log_draft',
    args: {
      worker_name: singleName,
      ...(dailyWage && dailyWage > 0 ? { daily_wage: dailyWage } : {}),
      ...(attendance !== 1 ? { attendance_value: attendance } : {}),
      ...(ctx.siteRef ? { site_ref: ctx.siteRef } : {}),
      ...(ctx.workItem ? { work_item: ctx.workItem } : {}),
      ...(ctx.jobOrder ? { job_order: ctx.jobOrder } : {}),
      work_date: ctx.workDate || getRiyadhDate(ctx.now),
    },
  }];
}

function parseExpenseSegment(segment, ctx) {
  let s = toWesternDigits(segment)
    .replace(/^[-–•*\u2022]+\s*/, '')
    .replace(/^\d{1,2}\s*[).]\s+|^\d{1,2}\s*-\s+(?=[\p{L}])/u, '')
    .replace(/^(?:ال)?(?:مصروفات|مصاريف|مصروف|فواتير|فاتوره|فاتورة|سجل(?:ي(?:لي)?)?|ضيف(?:ي(?:لي)?)?|أضف|اضف|دخل(?:ي(?:لي)?)?)\s*[:\-]?\s*/iu, '')
    .trim();
  if (!s) return null;

  const isPaid = /(?:كاش|نقدا|نقداً|دفعنا\s*تمنه[ا]?|صرفنا\s*تمنه[ا]?)/iu.test(s);
  const hasCustody = /(?:^|\s)(?:عهد[ةه]|من\s*العهد[ةه])(?:\s|$)/iu.test(s);
  const hasBank = /(?:تحويل\s*بنكي|بنكي|الراجحي|الرياض)/iu.test(s);
  const paymentMethod = hasCustody ? 'عهدة' : hasBank ? 'تحويل بنكي' : isPaid ? 'كاش' : 'آجل';

  let vatAmount = 0;
  const vatMatch = s.match(/(?:ضريبة|ضريبه|vat)\s*(\d+(?:\.\d+)?)/iu);
  if (vatMatch) {
    vatAmount = Number(vatMatch[1]);
    s = s.replace(vatMatch[0], ' ');
  }

  let quantity = 1;
  const qtyUnitMatch = s.match(/(?:^|\s)(\d+(?:\.\d+)?)\s*(?=طن|شكارة|شكاير|شيكارة|شوال|نقلة|نقلات|رد|ردود|متر|أمتار|حبة|حبات|كرتونة|كراتين|لتر|لترات|برميل|براميل|لوح|ألواح|بستلة|بستله|بستلات)/iu);
  if (qtyUnitMatch) {
    quantity = Number(qtyUnitMatch[1]);
  }

  // Extract price (prefer explicit price or last number not equal to site number/quantity)
  let totalPrice = null;
  const explicitPrice =
    s.match(/(?:بمبلغ|بسعر|سعر|بقيمة|بـ)\s*(\d+(?:\.\d+)?)/iu) ||
    s.match(/(\d+(?:\.\d+)?)\s*(?:ريال|ر\.س|رس|جنيه|جنية|ج\.م|جم|درهم)/iu);
  if (explicitPrice) {
    totalPrice = Number(explicitPrice[1]);
    s = s.replace(explicitPrice[0], ' ');
  } else {
    const endNum = s.match(/(?:\s|[:\-=–—/])\s*(\d+(?:\.\d+)?)\s*(?:كاش|نقدا|نقداً|عهد[ةه]|آجل)?\s*$/iu);
    if (endNum) {
      totalPrice = Number(endNum[1]);
      s = s.slice(0, endNum.index).trim();
    } else {
      const gluedEndNum = s.match(/^([\p{L}\s]{2,}?)\s*(\d+(?:\.\d+)?)\s*(?:كاش|نقدا|نقداً|عهد[ةه]|آجل)?\s*$/iu);
      if (gluedEndNum) {
        totalPrice = Number(gluedEndNum[2]);
        s = gluedEndNum[1].trim();
      } else {
        const startNum = s.match(/^(\d+(?:\.\d+)?)\s+(.+)$/);
        if (startNum) {
          totalPrice = Number(startNum[1]);
          s = startNum[2].trim();
        }
      }
    }
  }

  if (!totalPrice || !Number.isFinite(totalPrice) || totalPrice <= 0) return null;

  const desc = s
    .replace(/(?:^|\s)(?:و?(?:دفعنا|صرفنا)\s*تمنه[ا]?|كاش|نقدا|نقداً|عهد[ةه]|من\s*العهد[ةه]|آجل|اجل|ريال|ر\.س|رس|جنيه|جنية|ج\.م|جم|درهم|بمبلغ|بسعر|سعر|بقيمة|غير\s*شامل\s*ضريبة)(?=\s|$)/giu, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[-–:,،.\s]+|[-–:,،.\s]+$/g, '')
    .trim();

  if (!desc || desc.length < 2) return null;

  return {
    name: 'add_expense_draft',
    args: {
      description: desc.slice(0, 140),
      total_price: totalPrice,
      quantity,
      vat_amount: vatAmount,
      payment_method: paymentMethod,
      ...(isPaid && !hasCustody && !hasBank ? { is_paid: true } : {}),
      ...(ctx.siteRef ? { site_ref: ctx.siteRef } : {}),
      ...(ctx.workItem ? { work_item: ctx.workItem } : {}),
      exp_date: ctx.workDate || getRiyadhDate(ctx.now),
    },
  };
}

function parsePaymentVoucherSegment(segment, ctx) {
  let s = toWesternDigits(segment)
    .replace(/^[-–•*\u2022]+\s*/, '')
    .replace(/^\d{1,2}\s*[).]\s+|^\d{1,2}\s*-\s+(?=[\p{L}])/u, '')
    .replace(/^(?:اعمل|أنشئ|انشئ|سجل(?:ي(?:لي)?)?|ضيف(?:ي(?:لي)?)?|أضف|اضف)\s*(?:لي)?\s*/iu, '')
    .replace(/^(?:ال)?(?:سند(?:ات)?\s*(?:صرف|سداد|دفع)|إيصال\s*صرف|ايصال\s*صرف|صرفنا|دفعنا|سددنا|اصرف(?:لي)?|إصرف(?:لي)?|ادفع(?:لي)?|إدفع(?:لي)?|حاسبنا|حاسب(?:لي)?)\s*[:\-]?\s*/iu, '')
    .trim();
  if (!s) return null;

  // طريقة الدفع
  let paymentMethod = ctx.paymentMethod || 'نقدي';
  if (/(?:من\s*العهد[ةه]|(?<=^|\s)عهد[ةه](?=\s|$))/iu.test(s) && /(?:من\s*العهد)/iu.test(s)) {
    paymentMethod = 'عهدة';
  } else if (/(?:تحويل\s*بنكي|بنكي|عبر\s*البنك|من\s*البنك|الراجحي|الرياض)/iu.test(s)) {
    paymentMethod = 'تحويل بنكي';
  } else if (/(?:شيك|شيكات)/iu.test(s)) {
    paymentMethod = 'شيك';
  } else if (/(?:شبكة|شبكه|مدى|بطاقة|فيزا)/iu.test(s)) {
    paymentMethod = 'شبكة';
  }

  // استخراج وصف خاص (عهدة / سلفة / دفعة تحت الحساب / مستخلص / عن ...)
  let description = null;
  if (/(?:^|\s)عهد[ةه](?:\s|$)/iu.test(s) && !/(?:من\s*العهد[ةه])/iu.test(s)) {
    description = 'عهدة نقدية';
  } else if (/(?:^|\s)سلف[ةه](?:\s|$)/iu.test(s)) {
    description = 'سلفة عامل';
  } else if (/دفعة\s*تحت\s*الحساب/iu.test(s)) {
    description = 'دفعة تحت الحساب';
  } else if (/مستخلص/iu.test(s)) {
    description = 'سداد مستخلص';
  } else {
    const descMatch = s.match(/(?:عن|نظير|مقابل|بخصوص)\s+([\p{L}\p{N}\s]{2,50}?)(?=\s+(?:\d|ريال|ر\.س|رس|جنيه)|$)/iu);
    if (descMatch) {
      description = descMatch[0].trim();
      s = s.replace(descMatch[0], ' ');
    }
  }

  // استخراج المبلغ
  let amount = null;
  const explicitPrice =
    s.match(/(\d+(?:\.\d+)?)\s*(?:ريال|ر\.س|رس|جنيه|جنية|ج\.م|جم|درهم)/iu) ||
    s.match(/(?:بمبلغ|مبلغ|بقيمة|قيمة|قيمه|قدره|وقدره|بـ)\s*(\d+(?:\.\d+)?)/iu);
  if (explicitPrice) {
    amount = Number(explicitPrice[1]);
    s = s.replace(explicitPrice[0], ' ');
  } else {
    const endNum = s.match(/(?:\s|[:\-=–—/])\s*(\d+(?:\.\d+)?)\s*(?:نقدي|نقدا|نقداً|كاش|تحويل(?:\s*بنكي)?|شيك|شبكة|عهد[ةه])?\s*$/iu);
    const prefixBeforeEnd = endNum ? s.slice(0, endNum.index) : '';
    if (endNum && !/(?:^|\s)(?:يوم|تاريخ|بتاريخ|شهر)\s*$/iu.test(prefixBeforeEnd)) {
      amount = Number(endNum[1]);
      s = prefixBeforeEnd.trim();
    } else {
      const gluedEndNum = s.match(/^([\p{L}\s]{2,}?)\s*(\d+(?:\.\d+)?)\s*(?:نقدي|كاش|شيك)?\s*$/iu);
      if (gluedEndNum) {
        amount = Number(gluedEndNum[2]);
        s = gluedEndNum[1].trim();
      } else {
        const startNum = s.match(/^(\d+(?:\.\d+)?)\s+(.+)$/);
        if (startNum) {
          amount = Number(startNum[1]);
          s = startNum[2].trim();
        }
      }
    }
  }

  if (!amount || !Number.isFinite(amount) || amount <= 0) return null;

  let payeeName = s
    .replace(/(?:^|\s)(?:نقدي|نقدا|نقداً|كاش|تحويل\s*بنكي|تحويل|بنكي|عبر\s*البنك|من\s*البنك|الراجحي|الرياض|شيك|شبكة|شبكه|مدى|ريال|ر\.س|رس|جنيه|جنية|ج\.م|جم|درهم|مبلغ|بمبلغ|بقيمة|عهد[ةه]|سلف[ةه]|دفعة\s*تحت\s*الحساب|مستخلص|من\s*الخزنة|من\s*الخزينه)(?=\s|$)/giu, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[-–:,،.\s]+|[-–:,،.\s]+$/g, '')
    .trim();

  for (let i = 0; i < 3; i++) {
    const next = payeeName
      .replace(/^(?:و\s+|لصالح|باسم|بإسم|للمستفيد|المستفيد|المدفوع\s*له|لأجور|لاجور|للعامل|لعامل|للمقاول|لمقاول|للمورد|لمورد|للفني|لفني|للصنايعي|لصنايعي|للشريك|لشريك|للمهندس|لمهندس|للأستاذ|للأسطى|لـ|لي|العامل|عامل|المقاول|مقاول|المورد|مورد|الفني|فني|المهندس|مهندس)\s+/iu, '')
      .trim();
    if (next === payeeName) break;
    payeeName = next;
  }

  if (!payeeName || payeeName.length < 2) return null;

  return {
    name: 'add_payment_voucher_draft',
    args: {
      payee_name: payeeName.slice(0, 100),
      amount,
      payment_method: paymentMethod,
      date: ctx.workDate || getRiyadhDate(ctx.now),
      ...(ctx.siteRef ? { site_ref: ctx.siteRef } : {}),
      ...(description ? { description } : {}),
    },
  };
}

// يقسم السطر الواحد اللي فيه أكتر من فيلا (فيلا 657 ... وفيلا 658 ...) بحيث كل فيلا تاخد سياقها
function splitMultiVillaLine(line) {
  const re = /(?:^|\s)(?:و\s*)?(?:فيلا|فيله|فيلة|فلة|فله|فلا)\s*[-_/:.]?\s*\d+/gu;
  const starts = [];
  let m;
  while ((m = re.exec(line)) !== null) {
    starts.push(m.index + (m[0].startsWith(' ') ? 1 : 0));
  }
  if (starts.length < 2) return [line];
  const parts = [];
  let prev = 0;
  for (const s of starts.slice(1)) {
    parts.push(line.slice(prev, s));
    prev = s;
  }
  parts.push(line.slice(prev));
  return parts
    .map(x => x.trim().replace(/^و\s*(?=(?:فيلا|فيله|فيلة|فلة|فله|فلا))/u, '').replace(/\s+و$/u, '').trim())
    .filter(Boolean);
}

export function parseNaturalSiteEntries(userPrompt, now = new Date()) {
  const raw = String(userPrompt || '').trim();
  if (!raw) return null;
  const text = normalizeKeyboardVariants(stripInvisibleAndTatweel(toWesternDigits(raw))).replace(/[ \t]+/g, ' ').trim();

  // Negative guardrails: never intercept questions, edits, job orders, journals, or pasted partner blocks
  if (/[؟?]/.test(text)) return null;
  if (/^(?:كام|كم|ايه|إيه|ما\s*هو|هل|مين|وريني|ورّيني|هات(?:لي|يلي)?|اديني|إديني|اعطيني|أعطيني|ابعت(?:لي|يلي)?|طلع(?:لي|يلي)?|جيب(?:لي|يلي)?|شوف(?:لي|يلي)?|اعرض(?:لي|يلي)?|عرض|كشف|تقرير|ازاي|إزاي|كيف|استعلام|ملخص|قائم[ةه]|قايم[ةه]|احسب(?:لي|يلي)?|مجموع|إجمالي|اجمالي|رصيد|أرصدة|ارصد[ةه]|فين|امتى|إمتى|متى|(?:عاوز|عايز|محتاج)\s*(?:اشوف|أشوف|اعرف|أعرف|كشف|تقرير|قائم[ةه]|ملخص))(?=\s|$)/iu.test(text)) return null;
  if (
    !text.includes('\n') &&
    /(?:^|\s)(?:من\s+يوم|من\s+تاريخ|خلال\s+(?:الشهر|الأسبوع|الاسبوع|الفترة|الفتره)|من\s+\d{1,2}\s*(?:الى|إلى|لـ|لحد|حتى))(?=\s|$)/iu.test(text) &&
    !/^(?:سجل|سجّل|ضيف|أضف|اضف|اعمل|أنشئ|انشئ|صرفنا|دفعنا|سددنا)/iu.test(text)
  ) return null;
  if (/^(?:عدل|عدّل|عدلي|تعديل|غير|غيّر|حدث|حدّث)\s/iu.test(text)) return null;
  if (/^(?:اعمل|انشئ|أنشئ|سجل|سجّل|ضيف|أضف|اضف)\s*(?:لي)?\s*(?:أمر|امر)\s*(?:شغل|تشغيل)/iu.test(text)) return null;
  if (/^(?:اضاف[ةه]|إضاف[ةه]|اضف|أضف|ضيف|سجل|سجّل|اعمل|انشئ|أنشئ|تسجيل)\s*(?:لي)?\s*قيد/iu.test(text)) return null;
  if (/^قيد\s+(?:يومي[ةه]|محاسبي)/iu.test(text)) return null;
  if (/WRK-\d+/i.test(text) && /غير\s+مربوط/i.test(text)) return null;

  // Let the dedicated technician+helper or tareeha/productivity single-line parser handle its own syntax
  if (
    !text.includes('\n') &&
    (/(?:للفني|فني)\s+.*(?:و?العامل|و?عامل|و?المساعد|و?مساعد)/iu.test(text) ||
      /(?:طريحة|طريحه|إنتاجية|انتاجية|إنتاجيته|انتاجيته)/iu.test(text))
  ) {
    return null;
  }

  // Detect optional target company
  let targetCompany = null;
  if (/(?:شرك[ةه]\s*(?:رقم\s*)?(?:2|اتنين|تنين|التانيه|الثانيه|الثانية|مصر)|phi-tech-egy|awa)/iu.test(text)) {
    targetCompany = 2;
  } else if (/(?:شرك[ةه]\s*(?:رقم\s*)?(?:1|واحد|الاولى|الأولى|السعوديه|السعودية)|phi)/iu.test(text)) {
    targetCompany = 1;
  }

  // إضافة مشروع أو عدة مشاريع جديدة (تُفحص قبل اليوميات والمصروفات حتى لا يلتبس «فيلا 912» بيومية عامل)
  const projectAddResult = tryParseProjectAddMessage(text, { now, targetCompany });
  if (projectAddResult) return projectAddResult;

  const lines = text
    .split(/\r?\n/)
    .flatMap(splitMultiVillaLine)
    .filter(Boolean);
  const ctx = {
    now,
    workDate: getRiyadhDate(now),
    siteRef: null,
    workItem: null,
    jobOrder: null,
    mode: null, // 'worker_add' | 'labor' | 'expense'
  };

  // Detect initial global intent if stated at the start
  const isVoucherTriggerLine = (ln) =>
    !/(?:فاتور[ةه]|فواتير|اشترينا|شراء|خامات|مواد\s*بناء|اسمنت|أسمنت|رمل|حديد|دفعنا\s*تمنه|صرفنا\s*تمنه|يوميات|يومية|يوميه|في\s*العمال[ةه])/iu.test(ln) &&
    (/(?:^|\s)(?:ال)?(?:سند(?:ات)?\s*(?:صرف|سداد|دفع)|إيصال\s*صرف|ايصال\s*صرف|سند\s*قبض\s*وصرف)(?=\s|$|[:،,\-])/iu.test(ln) ||
      /(?:^|\s)(?:صرفنا|دفعنا|سددنا|اصرف(?:لي)?|إصرف(?:لي)?|ادفع(?:لي)?|إدفع(?:لي)?|حاسبنا|حاسب(?:لي)?)(?=\s|$|[:،,\-])/iu.test(ln) ||
      /(?:دفعة\s*تحت\s*الحساب|(?:^|\s)سلف[ةه](?:\s|$))/iu.test(ln));

  if (/^(?:(?:في\s*شركة[^\n]*?)?)(?:اضافة|إضافة|ضيف|أضف|اضف|سجل|سجّل)\s*(?:عمال\s*جدد|العمال\s*دول|عمال\s*:|عامل\s+جديد|عامل\s+)/iu.test(lines[0])) {
    ctx.mode = 'worker_add';
  } else if (isVoucherTriggerLine(lines[0])) {
    ctx.mode = 'payment_voucher';
  } else if (
    /(?:^|\s)(?:ال)?(?:مصروفات|مصاريف|مصروف|فواتير|فاتورة|فاتوره|اشترينا)(?=\s|$|[:،,\-])/iu.test(lines[0]) &&
    !/(?:يوميات|في\s*العمال[ةه]|للعمال[ةه])/iu.test(lines[0])
  ) {
    ctx.mode = 'expense';
  } else if (/(?:^|\s)(?:ال)?(?:يوميات|يومية|يوميه|عمالة|عماله)(?=\s|$|[:،,\-])|(?:اشتغل(?:وا)?|نزل(?:وا)?)/iu.test(text)) {
    ctx.mode = 'labor';
  }

  const calls = [];

  // فيلا واحدة مذكورة في آخر الرسالة (بعد قائمة العمال): نطبقها على كل السطور
  const villaMentions = [...text.matchAll(/(?:فيلا|فيله|فيلة|فلة|فله|فلا)\s*[-_/:.]?\s*\d+/gu)].map(m => m[0]);
  if (villaMentions.length === 1 && lines.length > 1 && ctx.mode !== 'expense' && ctx.mode !== 'worker_add' && ctx.mode !== 'payment_voucher') {
    ctx.siteRef = villaMentions[0].trim();
    if (!ctx.mode) ctx.mode = 'labor';
  }

  for (const rawLine of lines) {
    let line = rawLine
      .replace(/^(?:في\s*)?(?:شرك[ةه]\s*(?:رقم\s*)?(?:1|2|واحد|اتنين|الاولى|الأولى|التانيه|الثانية)|phi-tech-egy|awa|phi)\s*[:،,-]?\s*/iu, '')
      .trim();
    if (!line) continue;

    // Mode switch headers on their own line or prefix
    if (/^(?:ال)?(?:سند(?:ات)?\s*(?:صرف|سداد|دفع)|إيصال\s*صرف|ايصال\s*صرف)\s*(?:النهارده|امبارح|أمس|اليوم)?\s*:?$/iu.test(line)) {
      if (ctx.mode !== 'payment_voucher') ctx.siteRef = null;
      ctx.mode = 'payment_voucher';
      const dtOnly = extractArabicDate(line, now);
      if (dtOnly) ctx.workDate = dtOnly.date;
      continue;
    }
    if (/^(?:ال)?(?:مصروفات|مصاريف|مصروف|فواتير)\s*(?:النهارده|امبارح|أمس|اليوم)?\s*:?$/iu.test(line)) {
      ctx.mode = 'expense';
      const dtOnly = extractArabicDate(line, now);
      if (dtOnly) ctx.workDate = dtOnly.date;
      continue;
    }
    if (/^(?:(?:اضاف[ةه]|إضاف[ةه]|تسجيل|ادخال|إدخال|اضف|أضف|ضيف|سجل|سجّل|دخل)\s*(?:لي)?\s*)?(?:ال)?(?:يوميات|يومية|يوميه|عمالة|عماله|عمال)(?:\s+(?:ال)?(?:يوميات|يومية|يوميه|عمالة|عماله|عمال|ميدان|موقع))?\s*:?$/iu.test(line)) {
      ctx.mode = 'labor';
      continue;
    }
    if (/^(?:اضافة|إضافة|ضيف|أضف|اضف|سجل|سجّل)\s*(?:عمال\s*جدد|عمال|العمال)\s*:?$/iu.test(line)) {
      ctx.mode = 'worker_add';
      continue;
    }

    // Inline section transitions: e.g., "26-11 سند صرف" or "المصاريف يوم 25/11"
    if (isVoucherTriggerLine(line)) {
      if (ctx.mode !== 'payment_voucher') ctx.siteRef = null;
      ctx.mode = 'payment_voucher';
    } else if (
      /^(?:(?:سجل(?:ي(?:لي)?)?|ضيف(?:ي(?:لي)?)?|أضف|اضف|دخل|ادخل)\s*(?:لي)?\s*)?(?:ال)?(?:مصروفات|مصاريف|مصروف|فواتير|فاتورة|فاتوره|اشترينا)(?=\s|$|[:،,\-])/iu.test(line) &&
      !/(?:يوميات|في\s*العمال[ةه]|للعمال[ةه])/iu.test(line)
    ) {
      ctx.mode = 'expense';
    } else if (/^(?:(?:اضاف[ةه]|إضاف[ةه]|تسجيل|ادخال|إدخال|اضف|أضف|ضيف|سجل|سجّل|دخل)\s*(?:لي)?\s*)?(?:ال)?(?:يوميات|يومية|يوميه|عمالة|عماله|عمال)(?=\s|$|[:،,\-])/iu.test(line)) {
      ctx.mode = 'labor';
    } else if (
      /^(?:اضافة|إضافة|ضيف|أضف|اضف|سجل|سجّل)\s*(?:عامل|بارتنر|صنايعي|فني)(?=\s|$|[:،,\-])/iu.test(line) &&
      !/(?:فيلا|مشروع|برج|بند|يوميات|يومية)/iu.test(line)
    ) {
      const added = parseWorkerAddLine(line);
      if (added) {
        calls.push(added);
        continue;
      }
    }

    if (ctx.mode === 'worker_add') {
      const added = parseWorkerAddLine(line);
      if (added) {
        calls.push(added);
        continue;
      }
    }

    // Extract inline date, villa/project, work item, job order
    const extracted = extractInlineContext(line, now);
    if (extracted.date) ctx.workDate = extracted.date;
    if (extracted.siteRef) {
      ctx.siteRef = extracted.siteRef;
      if (!ctx.mode) ctx.mode = 'labor';
    }
    if (extracted.workItem) ctx.workItem = extracted.workItem;
    if (extracted.jobOrder) ctx.jobOrder = extracted.jobOrder;

    // Strip header lead-in verbs/words
    let body = extracted.remaining
      .replace(/^(?:عاوز|عايز|محتاج|اضاف[ةه]|إضاف[ةه]|تسجيل|ادخال|إدخال|سجل(?:ي(?:لي)?)?|ضيف(?:ي(?:لي)?)?|اضف|أضف|دخل(?:ي(?:لي)?)?|اعمل)\s*(?:لي)?\s*(?:(?:ال)?(?:سند(?:ات)?\s*(?:صرف|سداد|دفع)|إيصال\s*صرف|ايصال\s*صرف|يوميات|يومية|يوميه|عمالة|عماله|عمال|مصروفات|مصاريف|مصروف|فواتير|فاتورة|فاتوره)(?:\s+(?:ال)?(?:يوميات|يومية|يوميه|عمالة|عماله|عمال|ميدان|موقع))?)?\s*[:،-]?\s*/iu, '')
      .replace(/^(?:ال)?(?:سند(?:ات)?\s*(?:صرف|سداد|دفع)|إيصال\s*صرف|ايصال\s*صرف|مصروفات|مصاريف|مصروف|فواتير|فاتورة|فاتوره|يوميات|يومية|يوميه|عمالة|عماله|عمال)(?:\s+(?:ال)?(?:يوميات|يومية|يوميه|عمالة|عماله|عمال|ميدان|موقع))?(?=\s|$|[:،,])\s*[:،-]?\s*/iu, '')
      .trim();

    if (!body) continue;

    // Split multi-item lines on comma / semicolon / newline-equivalent
    const segments = body.split(/[،;؛]+|,(?!\d)/).map(x => x.trim()).filter(Boolean);

    for (const seg of segments) {
      if (ctx.mode === 'payment_voucher') {
        const inlinePvParts = seg
          .replace(/(\d(?:\s*(?:ريال|ر\.س|رس|جنيه|جنية|ج\.م|جم|درهم|نقدي|نقدا|نقداً|كاش|تحويل(?:\s*بنكي)?|شيك|عهد[ةه]))*)\s+و\s*(?=[\p{L}\d][^\n]*\d)/giu, '$1\n')
          .split('\n')
          .map(x => x.trim())
          .filter(Boolean);
        const itemsToTry = inlinePvParts.length > 1 ? inlinePvParts : [seg];
        for (const piece of itemsToTry) {
          const pvCall = parsePaymentVoucherSegment(piece, ctx);
          if (pvCall) calls.push(pvCall);
        }
        continue;
      }
      if (ctx.mode === 'expense') {
        // Also support inline "فطار 12ريال وغدا 45ريال" ONLY when a price precedes "و" AND another price follows
        const inlineExpParts = seg
          .replace(/(\d(?:\s*(?:ريال|ر\.س|رس|جنيه|جنية|ج\.م|جم|درهم|كاش|نقدا|نقداً|عهد[ةه]))*)\s+و\s*(?=[\p{L}\d][^\n]*\d)/giu, '$1\n')
          .split('\n')
          .map(x => x.trim())
          .filter(Boolean);
        const itemsToTry = inlineExpParts.length > 1 ? inlineExpParts : [seg];
        for (const piece of itemsToTry) {
          const expCall = parseExpenseSegment(piece, ctx);
          if (expCall) calls.push(expCall);
        }
        continue;
      }

      // If not explicitly in expense mode, check if segment is labor or expense
      if (ctx.mode === 'labor' || ctx.siteRef) {
        const laborCalls = parseLaborSegment(seg, ctx);
        if (laborCalls.length > 0) {
          calls.push(...laborCalls);
          continue;
        }
      }

      // Single-line natural expense without a prior header (e.g. "مصروفات فطار 45")
      if (/^(?:ال)?(?:مصروف|مصاريف|مصروفات|فواتير|فاتورة|فاتوره|اشترينا)(?=\s|$|[:،,\-])/iu.test(text) || /\d/.test(seg)) {
        const expCall = parseExpenseSegment(seg, ctx);
        if (expCall && (/^(?:ال)?(?:مصروف|مصاريف|مصروفات|فواتير|فاتورة|فاتوره|اشترينا)(?=\s|$|[:،,\-])/iu.test(text) || ctx.mode === 'expense')) {
          calls.push(expCall);
        }
      }
    }
  }

  if (calls.length === 0) return null;
  if (calls.length === 1) {
    return {
      ...calls[0],
      ...(targetCompany ? { targetCompany } : {}),
    };
  }
  return {
    type: 'multi_tools',
    ...(targetCompany ? { targetCompany } : {}),
    calls,
  };
}
