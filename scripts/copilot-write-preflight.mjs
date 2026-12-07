/**
 * scripts/copilot-write-preflight.mjs
 * التحقق المسبق الصارم من معرفات الكيانات (Entity & ID Integrity) قبل عرض التأكيد،
 * وتدفق اختيار البند للمياومات مع الربط التلقائي بأمر الشغل النشط (job_orders).
 */
import { randomBytes } from 'crypto';
import {
  classifyExpenseWithHistory,
  resolveAccountFromChart,
  resolveLaborAccounts,
  resolvePaymentVoucherAccounts,
} from './copilot-accounting-classifier.mjs';
import { matchItemText, normalizeArabic } from './copilot-tools.mjs';
import {
  stripInvisibleAndTatweel,
  toWesternDigits,
  compactArabicKey,
  scoreArabicMatch,
} from './copilot-arabic-match.mjs';

export const DEFAULT_SELECTION_TTL_MS = 10 * 60 * 1000;
const MAX_PENDING_SELECTIONS = 200;
const UUID_RE = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export const SELECTION_STATUS_MESSAGES = Object.freeze({
  done: 'الاختيار ده اتكمّل قبل كده.',
  cancelled: 'الطلب ده اتلغى.',
  superseded: 'الطلب ده اتستبدل بطلب أحدث — استخدم آخر رسالة.',
  expired: 'انتهت صلاحية الاختيار. ابعت اليوميات تاني.',
  not_found: 'الطلب ده مش موجود (ممكن البوت اتعمله إعادة تشغيل). ابعت اليوميات تاني.',
  wrong_user: 'الاختيار ده لصاحب الطلب بس.',
  company_changed: 'الشركة النشطة اتغيّرت بعد الطلب. ابعت العملية تاني على الشركة الحالية.',
  invalid_option: 'خيار غير صالح. استخدم الأزرار المتاحة أو ابعت الطلب تاني.',
  no_job_order: '⛔ لا يوجد أمر شغل نشط لهذا البند في هذا المشروع.',
});

export function isActiveJobOrder(jo) {
  if (!jo?.id) return false;
  const st = normalizeArabic(jo.status || '');
  return st !== 'ملغي' && st !== 'مكتمل' && st !== 'cancelled' && st !== 'completed';
}

export function shortBoqLabel(workItem, maxLen = 36) {
  const raw = String(workItem || '').trim();
  if (!raw) return 'بند بدون اسم';
  const arabicOnly = raw.split(/\s+\/\s+/)[0].trim() || raw;
  if (arabicOnly.length <= maxLen) return arabicOnly;
  return `${arabicOnly.slice(0, Math.max(10, maxLen - 1)).trim()}…`;
}

function escapeRegExp(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const SITE_PREFIX_RE = /^(?:الفيلا|فيلا|الفيلة|فيلة|فيله|الفلة|فلة|فله|فلا|المشروع|مشروع|العمارة|عمارة|العماره|عماره|الموقع|موقع|البرج|برج)\s*[-_/:.]?\s*/u;

function cleanSiteQuery(siteRef) {
  return toWesternDigits(String(siteRef || ''))
    .replace(/ڤ/g, 'ف')
    .trim()
    .replace(SITE_PREFIX_RE, '')
    .replace(/^[-_/:.\s]+|[-_/:.\s]+$/g, '')
    .trim();
}

function containsExactNumberToken(haystack, digits) {
  if (!haystack || !digits) return false;
  const norm = toWesternDigits(String(haystack));
  const re = new RegExp(`(?:^|[^0-9])${escapeRegExp(digits)}(?:$|[^0-9])`);
  return re.test(norm);
}

function bestScoreAcross(query, fields) {
  let best = null;
  for (const f of fields) {
    if (!f) continue;
    const s = scoreArabicMatch(query, f);
    if (s && (!best || s.tier < best.tier || (s.tier === best.tier && s.distance < best.distance))) best = s;
  }
  return best;
}

function rankProjects(projects, siteRef) {
  const cleaned = cleanSiteQuery(siteRef);
  const raw = toWesternDigits(String(siteRef || '')).trim();
  const out = [];
  for (const p of projects) {
    const fields = [p.Property, p.project_name, p.project_code];
    const cleanedFields = fields.map(f => (f ? cleanSiteQuery(f) : f));
    const s = bestScoreAcross(raw, fields) || (cleaned ? bestScoreAcross(cleaned, cleanedFields) : null);
    if (s) out.push({ p, s });
  }
  out.sort((a, b) => a.s.tier - b.s.tier || a.s.distance - b.s.distance);
  return out;
}

export function findMatchingProject(projects = [], siteRef = '') {
  if (!siteRef || !Array.isArray(projects) || projects.length === 0) return null;
  const valid = projects.filter(p => p?.id);
  const cleaned = cleanSiteQuery(siteRef);
  if (!cleaned) return null;

  // 1) رقم صريح (657 / فيلا657 / فيلا-657): مطابقة رقم كامل فقط — 65 لا تطابق 657 أبداً
  if (/^\d+$/.test(cleaned)) {
    const numMatches = valid.filter(
      p =>
        containsExactNumberToken(p.Property, cleaned) ||
        containsExactNumberToken(p.project_code, cleaned) ||
        containsExactNumberToken(p.project_name, cleaned)
    );
    if (numMatches.length === 0) return null;
    return numMatches.find(p => p.status === 'قيد التنفيذ') || numMatches[0];
  }

  // 2) مطابقة ذكية بالحروف المتشابهة والمسافات والرموز
  const ranked = rankProjects(valid, siteRef).filter(r => r.s.tier <= 4);
  if (ranked.length === 0) return null;
  const top = ranked[0];
  if (top.s.tier <= 3) {
    const sameTier = ranked.filter(r => r.s.tier === top.s.tier && r.s.distance === top.s.distance);
    if (sameTier.length === 1) return top.p;
    return sameTier.find(r => r.p.status === 'قيد التنفيذ')?.p || null;
  }
  // Tier 4: لازم يكون واضح ومتفرد
  const second = ranked[1];
  if (!second || second.s.tier > 4 || second.s.distance - top.s.distance >= 0.5) return top.p;
  return null;
}

export function suggestProjects(projects = [], siteRef = '') {
  const ranked = rankProjects((projects || []).filter(p => p?.id), siteRef).filter(r => r.s.tier >= 4);
  return ranked.slice(0, 3).map(r => r.p);
}

export function cleanPartnerQueryName(rawName) {
  let s = stripInvisibleAndTatweel(String(rawName || '')).trim();
  const prefixRe = /^(?:سجل(?:ي(?:لي)?)?|ضيف(?:ي(?:لي)?)?|أضف|اضف|ادخل|دخل|دخله(?:الي)?|مصروفات|مصروف|مصاريف|فاتورة|فواتير|يومية|يوميات|امبارح|أمس|النهارده|النهاردة|اليوم|العامل|عامل|الفني|فني|الصنايعي|صنايعي|المساعد|مساعد|المقاول|مقاول|المورد|مورد|الأستاذ|الاستاذ|استاذ|أستاذ|الاسطى|الأسطى|اسطى|المعلم|لـ|للعامل|لعامل|للمقاول|لمقاول|للمورد|لمورد|للفني|لفني|للصنايعي|لصنايعي|للشريك|لشريك|للمهندس|لمهندس)\s+/iu;
  for (let i = 0; i < 4; i++) {
    const next = s.replace(prefixRe, '').trim();
    if (next === s) break;
    s = next;
  }
  return s
    .replace(/\s+(?:في\s*العمال[ةه]|للعمال[ةه]|يومية|يوميات)$/iu, '')
    .replace(/^[-_/:.،,\s]+|[-_/:.،,\s]+$/g, '')
    .trim();
}

function partnerMatchesPreferredRole(partner, preferRoles = []) {
  if (!Array.isArray(preferRoles) || preferRoles.length === 0) return false;
  const hay = normalizeArabic(`${partner?.partner_type || ''} ${partner?.job_role || ''}`);
  return preferRoles.some(r => hay.includes(normalizeArabic(r)));
}

function narrowPartnerPool(list, preferRoles) {
  let pool = list.filter(r => r.p.is_active !== false);
  if (pool.length === 0) pool = list;
  if (pool.length > 1 && preferRoles.length > 0) {
    const byRole = pool.filter(r => partnerMatchesPreferredRole(r.p, preferRoles));
    if (byRole.length > 0) pool = byRole;
  }
  return pool;
}

function distinctByName(list) {
  const seen = new Map();
  for (const r of list) {
    const key = compactArabicKey(r.p.name);
    if (!seen.has(key)) seen.set(key, r);
    else {
      // صفوف مكررة لنفس الشخص: نفضل النشط وله مهنة مسجلة
      const cur = seen.get(key);
      const better =
        (cur.p.is_active === false && r.p.is_active !== false) ||
        (!cur.p.job_role && r.p.job_role);
      if (better) seen.set(key, r);
    }
  }
  return [...seen.values()];
}

export function findMatchingPartner(partners = [], rawName = '', { preferRoles = [] } = {}) {
  const rawTrimmed = stripInvisibleAndTatweel(String(rawName || '')).trim();
  const cleaned = cleanPartnerQueryName(rawTrimmed);
  const display = cleaned || rawTrimmed;
  const empty = { match: null, ambiguous: [], suggestions: [], cleanedName: display };
  if (!rawTrimmed || !Array.isArray(partners) || partners.length === 0) return empty;

  const queries = [...new Set([rawTrimmed, cleaned].filter(Boolean))];
  const runQueries = (qs) => {
    const out = [];
    for (const p of partners) {
      if (!p?.id || !p?.name) continue;
      let best = null;
      for (const q of qs) {
        const s = scoreArabicMatch(q, p.name);
        if (s && (!best || s.tier < best.tier || (s.tier === best.tier && s.distance < best.distance))) best = s;
      }
      if (best) out.push({ p, s: best });
    }
    return out;
  };

  let scored = runQueries(queries);
  const bestDirectTier = scored.length ? Math.min(...scored.map(r => r.s.tier)) : 99;
  if (bestDirectTier > 3 && /^ل[\p{L}]{3,}/u.test(cleaned || rawTrimmed)) {
    const noAttachedLam = (cleaned || rawTrimmed).slice(1).trim();
    const lamScored = runQueries([noAttachedLam]);
    const lamTier = lamScored.length ? Math.min(...lamScored.map(r => r.s.tier)) : 99;
    if (lamTier <= 3 && lamTier < bestDirectTier) {
      scored = lamScored;
    }
  }
  if (scored.length === 0) return empty;
  scored.sort((a, b) => a.s.tier - b.s.tier || a.s.distance - b.s.distance);

  const confident = scored.filter(r => r.s.tier <= 4);
  if (confident.length === 0) {
    const suggestions = distinctByName(scored.filter(r => r.s.tier === 5)).slice(0, 3).map(r => r.p);
    return { ...empty, suggestions };
  }

  const bestTier = confident[0].s.tier;
  let tierGroup = confident.filter(r => r.s.tier === bestTier);

  if (bestTier === 4) {
    // التقريب: نختار الأقرب فقط لو متميز بفارق واضح
    const minDist = tierGroup[0].s.distance;
    tierGroup = tierGroup.filter(r => r.s.distance - minDist < 0.45);
  } else if (bestTier === 3) {
    const minDist = tierGroup[0].s.distance;
    tierGroup = tierGroup.filter(r => r.s.distance === minDist);
  }

  let distinct = distinctByName(tierGroup);
  if (distinct.length > 1) {
    distinct = distinctByName(narrowPartnerPool(distinct, preferRoles));
  }
  if (distinct.length === 1) {
    return { match: distinct[0].p, ambiguous: [], suggestions: [], cleanedName: display };
  }
  return { match: null, ambiguous: distinct.slice(0, 6).map(r => r.p), suggestions: [], cleanedName: display };
}

function boqLabelVariants(workItem) {
  const raw = String(workItem || '').trim();
  const variants = [raw];
  const arabicPart = raw.split(/\s+[/\-–]\s+/)[0]?.trim();
  if (arabicPart && arabicPart !== raw) variants.push(arabicPart);
  const baseSource = arabicPart || raw;
  const withoutParens = baseSource.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
  if (withoutParens && !variants.includes(withoutParens)) variants.push(withoutParens);
  return variants;
}

export function findMatchingBoqItem(projectBoqRows = [], rawWorkItem = '') {
  const query = stripInvisibleAndTatweel(toWesternDigits(String(rawWorkItem || ''))).trim();
  if (!query || !Array.isArray(projectBoqRows) || projectBoqRows.length === 0) return null;

  const scored = [];
  for (const b of projectBoqRows) {
    if (!b?.id || !b?.work_item) continue;
    const s = bestScoreAcross(query, [...boqLabelVariants(b.work_item), b.budget_code]);
    if (s && s.tier <= 4) scored.push({ b, s });
  }
  if (scored.length === 0) {
    // توافق مع المطابقة القديمة بالكلمات
    return projectBoqRows.find(b => b?.id && b?.work_item && matchItemText(b.work_item, query)) || null;
  }
  scored.sort((a, b) => a.s.tier - b.s.tier || a.s.distance - b.s.distance);
  const top = scored[0];
  if (top.s.tier === 4) {
    const second = scored[1];
    if (second && second.s.distance - top.s.distance < 0.45) return null;
  }
  return top.b;
}

export function findActiveJobOrdersForBoq(projectJobOrders = [], boqRow = null) {
  if (!boqRow?.id || !Array.isArray(projectJobOrders) || projectJobOrders.length === 0) return [];
  const active = projectJobOrders.filter(isActiveJobOrder);
  const byFk = active.filter(j => j.boq_budget_id && j.boq_budget_id === boqRow.id);
  if (byFk.length > 0) return byFk;

  // ربط ثانوي فقط عندما يكون boq_budget_id فارغاً في أمر الشغل
  return active.filter(j => {
    if (j.boq_budget_id) return false;
    return Boolean(j.notes && boqRow.work_item && matchItemText(j.notes, boqRow.work_item));
  });
}

export function findMatchingJobOrder(projectJobOrders = [], projectBoqRows = [], explicitQuery = '') {
  const raw = stripInvisibleAndTatweel(toWesternDigits(String(explicitQuery || ''))).trim();
  const normFull = normalizeArabic(raw).toLowerCase();
  const normNoPrefix = normFull.replace(/^jo[-_\s]*/, '');
  const alnum = (s) => toWesternDigits(String(s || '')).toLowerCase().replace(/[^a-z0-9]/g, '');
  const qAlnum = alnum(raw);
  const qAlnumNoPrefix = qAlnum.replace(/^jo/, '');
  if (!normFull || !Array.isArray(projectJobOrders) || projectJobOrders.length === 0) {
    return { match: null, inactiveMatch: null };
  }

  const locate = (list) => {
    // 1) رقم أمر الشغل أو المعرّف مطابق تماماً (يتجاهل الشرط والمسافات: JO20260009 = JO-2026-0009)
    let hit = list.find(j => {
      const ord = normalizeArabic(toWesternDigits(j.order_number || '')).toLowerCase();
      const ordAlnum = alnum(j.order_number);
      const jid = String(j.id || '').toLowerCase();
      return (
        (ord && (ord === normFull || ord === `jo-${normNoPrefix}`)) ||
        (ordAlnum && qAlnum.length >= 4 && (ordAlnum === qAlnum || ordAlnum === `jo${qAlnumNoPrefix}`)) ||
        (jid && jid === normFull)
      );
    });
    if (hit) return hit;

    // 2) لاحقة رقم أمر الشغل (0009 أو 2026-0009) أو بداية المعرّف أو الملاحظات
    hit = list.find(j => {
      const ordAlnum = alnum(j.order_number);
      const jid = String(j.id || '').toLowerCase();
      const notes = normalizeArabic(toWesternDigits(j.notes || ''));
      return (
        (ordAlnum && /^\d{2,}$/.test(qAlnumNoPrefix) && ordAlnum.endsWith(qAlnumNoPrefix)) ||
        (jid && normNoPrefix.length >= 4 && /^[0-9a-f-]+$/.test(normNoPrefix) && jid.startsWith(normNoPrefix)) ||
        (notes && normFull.length >= 3 && !/^\d+$/.test(normFull) && notes.includes(normFull))
      );
    });
    if (hit) return hit;

    // 3) عن طريق بند مرتبط في boq_budget
    if (Array.isArray(projectBoqRows) && projectBoqRows.length > 0) {
      const boq = findMatchingBoqItem(projectBoqRows, raw);
      if (boq) {
        return list.find(j => j.boq_budget_id === boq.id) || null;
      }
    }
    return null;
  };

  const activeList = projectJobOrders.filter(isActiveJobOrder);
  const activeHit = locate(activeList);
  if (activeHit) return { match: activeHit, inactiveMatch: null };

  const inactiveHit = locate(projectJobOrders.filter(j => !isActiveJobOrder(j)));
  return { match: null, inactiveMatch: inactiveHit };
}

export function inferWorkerWage(partner, latestLaborWagesByPartner = {}) {
  if (partner?.job_role) {
    const m = toWesternDigits(String(partner.job_role)).match(/(?:يومية|يوميه|اجر|أجر)[\s:=]*(\d+(?:\.\d+)?)/u);
    if (m && Number(m[1]) > 0) return Number(m[1]);
  }
  const prev = partner?.id ? Number(latestLaborWagesByPartner?.[partner.id]) : NaN;
  return Number.isFinite(prev) && prev > 0 ? prev : null;
}

function didYouMean(res) {
  const list = Array.isArray(res?.suggestions) ? res.suggestions : [];
  return list.length ? `\n   ← هل تقصد: ${list.map(p => p.name).join('، ')}؟` : '';
}

function villaHint(projects, siteRef, fallbackHint) {
  const sugg = suggestProjects(projects, siteRef);
  if (sugg.length) return `\n   ← هل تقصد: ${sugg.map(projectLabel).join('، ')}؟`;
  return fallbackHint ? `\n   ← المشاريع المسجلة: ${fallbackHint}` : '';
}

function projectLabel(p) {
  return p?.Property || p?.project_name || p?.project_code || 'مشروع بدون اسم';
}

function summarizeJobOrderOption(jo, partnerNameMap) {
  const contractor = (jo.contractor_id && partnerNameMap.get(jo.contractor_id)) || jo.executor_type || 'تنفيذ ذاتي';
  return {
    id: jo.id,
    order_number: jo.order_number || jo.id.slice(0, 8).toUpperCase(),
    boq_budget_id: jo.boq_budget_id || null,
    status: jo.status || 'نشط',
    contractor_name: contractor,
    executor_type: jo.executor_type || 'تنفيذ ذاتي',
    notes: jo.notes || '',
  };
}

function formatPreflightWarning(errors = []) {
  const lines = [
    '⚠️ تم إيقاف التسجيل — توجد عناصر غير مسجلة في النظام (بدون ID معتمد):',
    '────────────────────────────',
    ...errors.map((e, i) => `${i + 1}. ${e.message}`),
    '────────────────────────────',
    'لم يتم حفظ أي بيانات أو فتح شاشة التأكيد. راجع البيانات المسجلة أو سجّل العنصر الناقص أولاً ثم أعد المحاولة.',
  ];
  return lines.join('\n');
}

/**
 * يفحص كل استدعاءات الكتابة ضد جداول الشركة الحية في قاعدة البيانات،
 * ويكشف أي كيان بدون ID، ويجهّز مطالبات اختيار البند وأمر الشغل ليوميات العمالة.
 */
export function preflightValidateAndResolveWrites(calls = [], catalog = null) {
  if (!Array.isArray(calls) || calls.length === 0) {
    return { ok: false, status: 'blocked', errors: [{ key: 'empty', message: 'لا توجد عمليات للتسجيل.' }], warningText: '⚠️ لا توجد عمليات للتسجيل.' };
  }

  if (!catalog || catalog.success === false) {
    const msg = 'تعذّر التحقق من بيانات النظام المسجلة (الشركاء / المشاريع / المقايسة / أوامر الشغل / الحسابات). تأكد من الاتصال وأعد المحاولة.';
    return {
      ok: false,
      status: 'blocked',
      errors: [{ key: 'catalog_unavailable', message: msg }],
      warningText: formatPreflightWarning([{ message: msg }]),
    };
  }

  const projects = Array.isArray(catalog.projects) ? catalog.projects : [];
  const partners = Array.isArray(catalog.partners) ? catalog.partners : [];
  const boqBudget = Array.isArray(catalog.boqBudget) ? catalog.boqBudget : [];
  const jobOrders = Array.isArray(catalog.jobOrders) ? catalog.jobOrders : [];
  const accounts = Array.isArray(catalog.accounts) ? catalog.accounts : [];
  const historicalExpenses = Array.isArray(catalog.historicalExpenses) ? catalog.historicalExpenses : [];
  const materialItems = Array.isArray(catalog.materialItems) ? catalog.materialItems : [];
  const latestLaborWages = catalog.latestLaborWagesByPartner || {};

  const partnerNameMap = new Map(partners.filter(p => p?.id && p?.name).map(p => [p.id, p.name]));
  const availableVillasHint = projects.slice(0, 8).map(projectLabel).join('، ');

  const errorMap = new Map();
  const addError = (key, message) => {
    if (!errorMap.has(key)) errorMap.set(key, { key, message });
  };

  const resolvedCalls = calls.map(c => ({ name: c.name, args: structuredClone(c.args ?? {}) }));
  const boqPromptsMap = new Map();
  const joPromptsMap = new Map();

  for (let idx = 0; idx < resolvedCalls.length; idx++) {
    const call = resolvedCalls[idx];
    const args = call.args;

    if (call.name === 'add_labor_daily_log_draft') {
      // 1) العامل الأساسي (Partners ID)
      const rawWorker = String(args.worker_name || '').trim();
      if (!rawWorker) {
        addError('worker:missing', 'اسم العامل غير محدد لتسجيل اليومية.');
      } else {
        const wRes = findMatchingPartner(partners, rawWorker, { preferRoles: ['عامل', 'موظف'] });
        if (wRes.ambiguous.length > 0) {
          addError(
            `worker:amb:${normalizeArabic(wRes.cleanedName)}`,
            `اسم العامل «${wRes.cleanedName}» مطابق لأكثر من شخص مسجل في الشركاء (${wRes.ambiguous.map(p => p.name).join('، ')}). اكتب الاسم كاملاً لتحديد الـ Partner ID الصحيح.`
          );
        } else if (!wRes.match) {
          addError(
            `worker:404:${normalizeArabic(wRes.cleanedName)}`,
            `العامل «${wRes.cleanedName}» غير مسجل في جدول الشركاء (partners) وليس له Partner ID.${didYouMean(wRes)}\n   ← لتسجيله أرسل: «اضافة عامل ${wRes.cleanedName} مهنته ... ويوميته ...»`
          );
        } else {
          args.worker_name = wRes.match.name;
          if (!(Number(args.daily_wage) > 0)) {
            const inferredWage = inferWorkerWage(wRes.match, latestLaborWages);
            if (inferredWage) args.daily_wage = inferredWage;
          }
        }
      }

      // 2) المساعد إن وجد (Partners ID)
      if (args.helper_name) {
        const hRes = findMatchingPartner(partners, args.helper_name, { preferRoles: ['عامل', 'موظف'] });
        if (hRes.ambiguous.length > 0) {
          addError(
            `helper:amb:${normalizeArabic(hRes.cleanedName)}`,
            `اسم المساعد «${hRes.cleanedName}» مطابق لأكثر من شخص مسجل (${hRes.ambiguous.map(p => p.name).join('، ')}). اكتب الاسم كاملاً.`
          );
        } else if (!hRes.match) {
          addError(
            `helper:404:${normalizeArabic(hRes.cleanedName)}`,
            `المساعد «${hRes.cleanedName}» غير مسجل في جدول الشركاء (partners) وليس له Partner ID.${didYouMean(hRes)}`
          );
        } else {
          args.helper_name = hRes.match.name;
        }
      }

      // 3) مقاول الباطن إن وجد (Partners ID)
      if (args.sub_contractor) {
        const sRes = findMatchingPartner(partners, args.sub_contractor, { preferRoles: ['مقاول'] });
        if (sRes.ambiguous.length > 0) {
          addError(
            `sub:amb:${normalizeArabic(sRes.cleanedName)}`,
            `المقاول «${sRes.cleanedName}» مطابق لأكثر من سجل (${sRes.ambiguous.map(p => p.name).join('، ')}). اكتب الاسم كاملاً.`
          );
        } else if (!sRes.match) {
          addError(
            `sub:404:${normalizeArabic(sRes.cleanedName)}`,
            `مقاول الباطن «${sRes.cleanedName}» غير مسجل في جدول الشركاء (partners).${didYouMean(sRes)}`
          );
        } else {
          args.sub_contractor = sRes.match.name;
        }
      }

      // 4) الفيلا / المشروع (Projects ID)
      let matchedProj = null;
      if (args.site_ref) {
        matchedProj = findMatchingProject(projects, args.site_ref);
        if (!matchedProj) {
          addError(
            `proj:404:${normalizeArabic(cleanSiteQuery(args.site_ref))}`,
            `الفيلا أو المشروع «${args.site_ref}» غير مسجل في قاعدة البيانات (projects) وليس له Project ID.${villaHint(projects, args.site_ref, availableVillasHint)}`
          );
        } else {
          args.site_ref = projectLabel(matchedProj);
        }
      } else {
        const inProgress = projects.filter(p => p.status === 'قيد التنفيذ');
        if (inProgress.length === 1) {
          matchedProj = inProgress[0];
          args.site_ref = projectLabel(matchedProj);
        } else {
          addError(
            'proj:missing',
            `يجب تحديد الفيلا أو المشروع ليومية العمالة (لربطها بـ Project ID وبنود المقايسة).${availableVillasHint ? `\n   ← المشاريع المسجلة: ${availableVillasHint}` : ''}`
          );
        }
      }

      // 5) البند (BOQ ID) وأمر الشغل (Job Order ID)
      if (matchedProj) {
        const projectBoqRows = boqBudget.filter(b => b.project_id === matchedProj.id && b.work_item);
        const projectJOs = jobOrders.filter(j => j.project_id === matchedProj.id);

        if (args.work_item) {
          const matchedBoq = findMatchingBoqItem(projectBoqRows, args.work_item);
          if (!matchedBoq) {
            const sampleItems = projectBoqRows.slice(0, 6).map(b => shortBoqLabel(b.work_item, 32)).join('، ');
            addError(
              `boq:404:${matchedProj.id}:${normalizeArabic(args.work_item)}`,
              `بند الأعمال «${args.work_item}» غير مسجل في مقايسة «${args.site_ref}» (boq_budget).${sampleItems ? `\n   ← البنود المتاحة: ${sampleItems}` : ''}`
            );
          } else {
            args.work_item = matchedBoq.work_item;
            if (args.job_order) {
              const joLookup = findMatchingJobOrder(projectJOs, projectBoqRows, args.job_order);
              if (joLookup.match) {
                args.job_order = joLookup.match.order_number || joLookup.match.id;
              } else if (joLookup.inactiveMatch) {
                addError(
                  `jo:inactive:${joLookup.inactiveMatch.id}`,
                  `أمر الشغل «${joLookup.inactiveMatch.order_number || args.job_order}» في «${args.site_ref}» حالته «${joLookup.inactiveMatch.status}» وليس نشطاً.`
                );
              } else {
                addError(
                  `jo:404:${matchedProj.id}:${normalizeArabic(args.job_order)}`,
                  `أمر الشغل «${args.job_order}» غير مسجل لمشروع «${args.site_ref}» في جدول أوامر الشغل (job_orders).`
                );
              }
            } else {
              const matchingJOs = findActiveJobOrdersForBoq(projectJOs, matchedBoq);
              if (matchingJOs.length === 1) {
                args.job_order = matchingJOs[0].order_number || matchingJOs[0].id;
              } else if (matchingJOs.length > 1) {
                const key = `${matchedProj.id}:${matchedBoq.id}`;
                const existing = boqOrJoGroupInit(joPromptsMap, key, () => ({
                  projectId: matchedProj.id,
                  siteRef: args.site_ref,
                  boqId: matchedBoq.id,
                  workItem: matchedBoq.work_item,
                  callIndices: [],
                  workers: [],
                  options: matchingJOs.map(j => summarizeJobOrderOption(j, partnerNameMap)),
                }));
                existing.callIndices.push(idx);
                if (args.worker_name && !existing.workers.includes(args.worker_name)) existing.workers.push(args.worker_name);
              } else {
                addError(
                  `jo:none:${matchedProj.id}:${matchedBoq.id}`,
                  `البند «${shortBoqLabel(matchedBoq.work_item, 40)}» في «${args.site_ref}» ليس له أمر شغل نشط أو مسودة في جدول (job_orders). أنشئ له أمر شغل أولاً أو اختر بنداً آخر.`
                );
              }
            }
          }
        } else if (args.job_order) {
          // المستخدم كتب أمر الشغل ولم يكتب البند -> نتحقق من أمر الشغل ونستكمل البند المربوط به
          const joLookup = findMatchingJobOrder(projectJOs, projectBoqRows, args.job_order);
          if (joLookup.match) {
            args.job_order = joLookup.match.order_number || joLookup.match.id;
            const linkedBoq = joLookup.match.boq_budget_id
              ? projectBoqRows.find(b => b.id === joLookup.match.boq_budget_id)
              : null;
            if (linkedBoq?.work_item) {
              args.work_item = linkedBoq.work_item;
            }
          } else if (joLookup.inactiveMatch) {
            addError(
              `jo:inactive:${joLookup.inactiveMatch.id}`,
              `أمر الشغل «${joLookup.inactiveMatch.order_number || args.job_order}» في «${args.site_ref}» حالته «${joLookup.inactiveMatch.status}» وليس نشطاً.`
            );
          } else {
            addError(
              `jo:404:${matchedProj.id}:${normalizeArabic(args.job_order)}`,
              `أمر الشغل «${args.job_order}» غير مسجل لمشروع «${args.site_ref}» في جدول أوامر الشغل (job_orders).`
            );
          }
        } else {
          // لم يذكر البند -> نفحص مقايسة الفيلا لنعرض له أزرار البنود
          if (projectBoqRows.length === 0) {
            addError(
              `boq:empty:${matchedProj.id}`,
              `المشروع «${args.site_ref}» ليس له بنود أعمال مسجلة في مقايسة المشروع (boq_budget). أضف بنود المقايسة أولاً.`
            );
          } else {
            const promptEntry = boqOrJoGroupInit(boqPromptsMap, matchedProj.id, () => {
              const builtOptions = projectBoqRows.map(b => {
                const activeJos = findActiveJobOrdersForBoq(projectJOs, b).map(j => summarizeJobOrderOption(j, partnerNameMap));
                return {
                  boq_id: b.id,
                  work_item: b.work_item,
                  unit: b.unit || 'م2',
                  activeJobOrders: activeJos,
                };
              });
              // البنود المربوطة بأمر شغل نشط/مسودة تظهر أولاً في القائمة
              builtOptions.sort((a, b) => {
                const ha = a.activeJobOrders.length > 0 ? 0 : 1;
                const hb = b.activeJobOrders.length > 0 ? 0 : 1;
                return ha - hb;
              });
              return {
                projectId: matchedProj.id,
                siteRef: args.site_ref,
                callIndices: [],
                workers: [],
                workDates: [],
                options: builtOptions,
              };
            });
            promptEntry.callIndices.push(idx);
            if (args.worker_name && !promptEntry.workers.includes(args.worker_name)) promptEntry.workers.push(args.worker_name);
            if (args.work_date && !promptEntry.workDates.includes(args.work_date)) promptEntry.workDates.push(args.work_date);
          }
        }
      }

      // 6) حسابات اليوميات (Accounts ID)
      const laborAcc = resolveLaborAccounts(accounts, {
        debitAccount: args.debit_account,
        creditAccount: args.credit_account,
        paymentMethod: args.payment_method,
      });
      if (args.debit_account && !resolveAccountFromChart(args.debit_account, accounts)) {
        addError(`acc:labor_dr:${args.debit_account}`, `حساب المدين «${args.debit_account}» غير مسجل في دليل الحسابات (accounts).`);
      } else if (args.credit_account && !resolveAccountFromChart(args.credit_account, accounts)) {
        addError(`acc:labor_cr:${args.credit_account}`, `حساب الدائن «${args.credit_account}» غير مسجل في دليل الحسابات (accounts).`);
      } else if (!laborAcc.debitAcc?.id || !laborAcc.creditAcc?.id) {
        addError('acc:labor_missing', 'لم يتم العثور على حسابات الأجور (512 / 216) في دليل الحسابات (accounts).');
      } else {
        args.debit_account = laborAcc.debitLabel;
        args.credit_account = laborAcc.creditLabel;
      }
      continue;
    }

    if (call.name === 'add_expense_draft') {
      // 1) تصنيف وحسابات المصروف
      const explicitDr = args.creditor_account || args.debit_account;
      const explicitCr = args.payment_account || args.credit_account;
      if (explicitDr && !resolveAccountFromChart(explicitDr, accounts)?.id) {
        addError(`acc:exp_dr:${explicitDr}`, `حساب المدين للمصروف «${explicitDr}» غير مسجل في دليل الحسابات (accounts).`);
      }
      if (explicitCr && !resolveAccountFromChart(explicitCr, accounts)?.id) {
        addError(`acc:exp_cr:${explicitCr}`, `حساب الدائن للمصروف «${explicitCr}» غير مسجل في دليل الحسابات (accounts).`);
      }

      const classified = classifyExpenseWithHistory({
        description: args.description,
        mainCategory: args.main_category,
        creditorAccount: explicitDr,
        paymentAccount: explicitCr,
        paymentMethod: args.payment_method,
        isPaid: args.is_paid === true,
        payeeName: args.payee_name,
        accounts,
        historicalExpenses,
        materialItems,
      });
      if (!classified.debitAcc?.id || !classified.creditAcc?.id) {
        addError('acc:exp_chart_missing', 'تعذّر تحديد حسابات المدين/الدائن من دليل الحسابات (accounts) لهذا المصروف.');
      } else {
        args.main_category = classified.mainCategory;
        args.creditor_account = classified.creditorAccount;
        args.payment_account = classified.paymentAccount;
        args.payment_method = classified.paymentMethod;
        if (classified.isPaid) args.is_paid = true;
      }

      // 2) الفيلا / المشروع إن وجد
      let matchedProj = null;
      if (args.site_ref) {
        matchedProj = findMatchingProject(projects, args.site_ref);
        if (!matchedProj) {
          addError(
            `proj:404:${normalizeArabic(cleanSiteQuery(args.site_ref))}`,
            `الفيلا أو المشروع «${args.site_ref}» غير مسجل في قاعدة البيانات (projects).${villaHint(projects, args.site_ref, availableVillasHint)}`
          );
        } else {
          args.site_ref = projectLabel(matchedProj);
        }
      }

      // 3) البند إن وجد
      if (args.work_item) {
        const scopedBoq = matchedProj ? boqBudget.filter(b => b.project_id === matchedProj.id) : boqBudget;
        const matchedBoq = findMatchingBoqItem(scopedBoq, args.work_item);
        if (!matchedBoq) {
          addError(`boq:exp:404:${normalizeArabic(args.work_item)}`, `بند الأعمال «${args.work_item}» غير مسجل في مقايسة المشروع (boq_budget).`);
        } else {
          args.work_item = matchedBoq.work_item;
          if (!args.job_order_id && matchedProj) {
            const projectJOs = jobOrders.filter(j => j.project_id === matchedProj.id);
            const activeForBoq = findActiveJobOrdersForBoq(projectJOs, matchedBoq);
            if (activeForBoq.length === 1) args.job_order_id = activeForBoq[0].id;
          }
        }
      }

      // 4) أمر الشغل إن وجد (id أو order_number)
      if (args.job_order_id) {
        const q = String(args.job_order_id).trim();
        const foundJo = UUID_RE.test(q)
          ? jobOrders.find(j => j.id === q)
          : jobOrders.find(j => j.order_number && normalizeArabic(j.order_number).toLowerCase() === normalizeArabic(q).toLowerCase());
        if (!foundJo) {
          addError(`jo:exp:404:${q}`, `أمر الشغل «${q}» غير مسجل في قاعدة البيانات (job_orders).`);
        } else {
          args.job_order_id = foundJo.id;
        }
      }

      // 5) المورد / المستفيد إن وجد
      if (args.payee_name) {
        const pRes = findMatchingPartner(partners, args.payee_name, { preferRoles: ['مورد', 'مقاول'] });
        if (pRes.ambiguous.length > 0) {
          addError(
            `payee:amb:${normalizeArabic(pRes.cleanedName)}`,
            `المورد/المستفيد «${pRes.cleanedName}» مطابق لأكثر من سجل (${pRes.ambiguous.map(p => p.name).join('، ')}). اكتب الاسم كاملاً.`
          );
        } else if (!pRes.match) {
          addError(`payee:404:${normalizeArabic(pRes.cleanedName)}`, `المورد أو المستفيد «${pRes.cleanedName}» غير مسجل في جدول الشركاء (partners).${didYouMean(pRes)}`);
        } else {
          args.payee_name = pRes.match.name;
        }
      }
      continue;
    }

    if (call.name === 'add_payment_voucher_draft') {
      const pRes = findMatchingPartner(partners, args.payee_name);
      if (pRes.ambiguous.length > 0) {
        addError(
          `pv_payee:amb:${normalizeArabic(pRes.cleanedName)}`,
          `المستفيد «${pRes.cleanedName}» مطابق لأكثر من شريك (${pRes.ambiguous.map(p => p.name).join('، ')}). اكتب الاسم كاملاً.`
        );
      } else if (!pRes.match) {
        addError(
          `pv_payee:404:${normalizeArabic(pRes.cleanedName)}`,
          `المستفيد «${pRes.cleanedName}» غير مسجل في جدول الشركاء (partners) وليس له Partner ID.${didYouMean(pRes)}`
        );
      } else {
        args.payee_name = pRes.match.name;
      }

      if (args.site_ref) {
        const matchedProj = findMatchingProject(projects, args.site_ref);
        if (!matchedProj) {
          addError(`proj:404:${normalizeArabic(cleanSiteQuery(args.site_ref))}`, `الفيلا أو المشروع «${args.site_ref}» غير مسجل في قاعدة البيانات (projects).${villaHint(projects, args.site_ref, availableVillasHint)}`);
        } else {
          args.site_ref = projectLabel(matchedProj);
        }
      }

      if (args.debit_account && !resolveAccountFromChart(args.debit_account, accounts)?.id) {
        addError(`acc:pv_dr:${args.debit_account}`, `حساب المدين «${args.debit_account}» غير مسجل في دليل الحسابات (accounts).`);
      }
      if (args.credit_account && !resolveAccountFromChart(args.credit_account, accounts)?.id) {
        addError(`acc:pv_cr:${args.credit_account}`, `حساب الدائن «${args.credit_account}» غير مسجل في دليل الحسابات (accounts).`);
      }
      const pvAcc = resolvePaymentVoucherAccounts(accounts, {
        partnerType: pRes.match?.partner_type || '',
        payeeName: args.payee_name || '',
        description: args.description || '',
        debitAccount: args.debit_account || '',
        creditAccount: args.credit_account || '',
        paymentMethod: args.payment_method || '',
      });
      if (!pvAcc.creditAcc?.id) {
        addError('acc:pv_treasury', 'لم يتم العثور على حساب الخزينة/السداد في دليل الحسابات (accounts).');
      } else if (!pvAcc.debitAcc?.id) {
        addError('acc:pv_debit', 'لم يتم العثور على حساب المدين للسند في دليل الحسابات (accounts).');
      } else {
        args.debit_account = pvAcc.debitLabel;
        args.credit_account = pvAcc.creditLabel;
      }
      continue;
    }

    if (call.name === 'add_journal_entry_draft') {
      const dr = args.debit_account ? resolveAccountFromChart(args.debit_account, accounts) : null;
      const cr = args.credit_account ? resolveAccountFromChart(args.credit_account, accounts) : null;
      if (!dr?.id) {
        addError(`acc:jv_dr:${args.debit_account || 'missing'}`, `حساب المدين «${args.debit_account || 'غير محدد'}» غير مسجل في دليل الحسابات (accounts).`);
      } else {
        args.debit_account = dr.label;
      }
      if (!cr?.id) {
        addError(`acc:jv_cr:${args.credit_account || 'missing'}`, `حساب الدائن «${args.credit_account || 'غير محدد'}» غير مسجل في دليل الحسابات (accounts).`);
      } else {
        args.credit_account = cr.label;
      }
      if (args.site_ref) {
        const matchedProj = findMatchingProject(projects, args.site_ref);
        if (!matchedProj) {
          addError(`proj:404:${normalizeArabic(cleanSiteQuery(args.site_ref))}`, `الفيلا أو المشروع «${args.site_ref}» غير مسجل في قاعدة البيانات (projects).${villaHint(projects, args.site_ref, availableVillasHint)}`);
        } else {
          args.site_ref = projectLabel(matchedProj);
        }
      }
      continue;
    }

    if (call.name === 'add_job_order_draft') {
      const matchedProj = args.site_ref ? findMatchingProject(projects, args.site_ref) : null;
      if (!matchedProj) {
        addError(
          `proj:jo:${normalizeArabic(cleanSiteQuery(args.site_ref || 'missing'))}`,
          `الفيلا أو المشروع «${args.site_ref || 'غير محدد'}» غير مسجل في قاعدة البيانات (projects) لإصدار أمر الشغل.`
        );
      } else {
        args.site_ref = projectLabel(matchedProj);
        const scopedBoq = boqBudget.filter(b => b.project_id === matchedProj.id);
        const matchedBoq = args.work_item ? findMatchingBoqItem(scopedBoq, args.work_item) : null;
        if (!matchedBoq) {
          addError(
            `boq:jo:404:${matchedProj.id}:${normalizeArabic(args.work_item || 'missing')}`,
            `بند الأعمال «${args.work_item || 'غير محدد'}» غير مسجل في مقايسة «${args.site_ref}» (boq_budget).`
          );
        } else {
          args.work_item = matchedBoq.work_item;
        }
      }
      const isSelfExec = String(args.executor_type || '').includes('ذاتي');
      if (!isSelfExec) {
        const cRes = findMatchingPartner(partners, args.contractor_name, { preferRoles: ['مقاول'] });
        if (cRes.ambiguous.length > 0) {
          addError(`jo_contractor:amb:${normalizeArabic(cRes.cleanedName)}`, `المقاول «${cRes.cleanedName}» مطابق لأكثر من سجل (${cRes.ambiguous.map(p => p.name).join('، ')}).`);
        } else if (!cRes.match) {
          addError(`jo_contractor:404:${normalizeArabic(cRes.cleanedName || 'missing')}`, `المقاول «${cRes.cleanedName || args.contractor_name || 'غير محدد'}» غير مسجل في جدول الشركاء (partners).${didYouMean(cRes)}`);
        } else {
          args.contractor_name = cRes.match.name;
        }
      }
      continue;
    }

    if (call.name === 'update_operation_draft') {
      if (args.new_site_ref) {
        const matchedProj = findMatchingProject(projects, args.new_site_ref);
        if (!matchedProj) {
          addError(`proj:upd:${normalizeArabic(cleanSiteQuery(args.new_site_ref))}`, `الفيلا الجديدة «${args.new_site_ref}» غير مسجلة في قاعدة البيانات (projects).`);
        } else {
          args.new_site_ref = projectLabel(matchedProj);
        }
      }
      if (args.new_contractor) {
        const pRes = findMatchingPartner(partners, args.new_contractor);
        if (!pRes.match) {
          addError(`part:upd:${normalizeArabic(pRes.cleanedName)}`, `الشريك/المقاول الجديد «${pRes.cleanedName}» غير مسجل في جدول الشركاء (partners).`);
        } else {
          args.new_contractor = pRes.match.name;
        }
      }
        if (args.new_account) {
        const acc = resolveAccountFromChart(args.new_account, accounts);
        if (!acc?.id) {
          addError(`acc:upd:${args.new_account}`, `الحساب الجديد «${args.new_account}» غير مسجل في دليل الحسابات (accounts).`);
        } else {
          args.new_account = acc.label;
        }
      }
    }

    // ─────────────────────────────────────────────
    // 6. إضافة مشروع جديد (add_project): منع التكرار ومطابقة العميل المالك إن وجد
    // ─────────────────────────────────────────────
    if (call.name === 'add_project') {
      const propName = String(args.property_name || '').replace(/\s+/g, ' ').trim();
      if (!propName) {
        addError(`proj:add:empty:${idx}`, 'يرجى تحديد اسم المشروع أو الفيلا المراد إضافتها.');
        continue;
      }
      args.property_name = propName;

      const wantedNorm = normalizeArabic(propName).replace(/\s+/g, '');
      const existingMatch = projects.find((p) => {
        const labels = [p.Property, p.project_name].filter(Boolean);
        return labels.some((lbl) => normalizeArabic(lbl).replace(/\s+/g, '') === wantedNorm);
      });
      if (existingMatch) {
        addError(
          `proj:dup:${existingMatch.id}`,
          `المشروع «${projectLabel(existingMatch)}» مسجّل بالفعل في هذه الشركة (${existingMatch.status || 'نشط'}).`
        );
      }

      if (args.client_name) {
        const clientRes = findMatchingPartner(partners, args.client_name, { preferRoles: ['عميل'] });
        if (clientRes.match?.name) {
          args.client_name = clientRes.match.name;
        }
      }
    }

    // ─────────────────────────────────────────────
    // 7. إضافة بند ميزانية تقديرية (add_boq_budget): التحقق من المشروع وعدم تكرار البند
    // ─────────────────────────────────────────────
    if (call.name === 'add_boq_budget') {
      const siteRef = String(args.site_ref || '').replace(/\s+/g, ' ').trim();
      const workItem = String(args.work_item || '').replace(/\s+/g, ' ').trim();
      if (!siteRef) {
        addError(`bgt:proj:empty:${idx}`, 'يرجى تحديد المشروع أو الفيلا لإضافة الميزانية.');
        continue;
      }
      if (!workItem) {
        addError(`bgt:item:empty:${idx}`, 'يرجى تحديد اسم بند الميزانية.');
        continue;
      }
      const matchedProj = findMatchingProject(projects, siteRef);
      if (!matchedProj) {
        addError(
          `bgt:proj:404:${normalizeArabic(siteRef)}`,
          `المشروع «${siteRef}» غير مسجل في قاعدة البيانات (projects).${availableVillasHint ? `\n   ← المشاريع المسجلة: ${availableVillasHint}` : ''}`
        );
        continue;
      }
      args.site_ref = projectLabel(matchedProj);

      // فحص عدم تكرار البند داخل نفس المشروع
      const normWork = normalizeArabic(workItem);
      const dupBoq = boqBudget.find(
        (b) => b.project_id === matchedProj.id && normalizeArabic(b.work_item || '') === normWork
      );
      if (dupBoq) {
        addError(
          `bgt:dup:${matchedProj.id}:${normWork}`,
          `البند «${shortBoqLabel(dupBoq.work_item, 42)}» مسجّل بالفعل في ميزانية «${args.site_ref}».`
        );
      }
    }
  }

  if (errorMap.size > 0) {
    const errors = [...errorMap.values()];
    return {
      ok: false,
      status: 'blocked',
      errors,
      warningText: formatPreflightWarning(errors),
    };
  }

  const boqPrompts = [...boqPromptsMap.values()];
  const joPrompts = [...joPromptsMap.values()];

  if (boqPrompts.length > 0) {
    return {
      ok: true,
      status: 'needs_boq_pick',
      calls: resolvedCalls,
      boqPrompts,
      joPrompts,
    };
  }
  if (joPrompts.length > 0) {
    return {
      ok: true,
      status: 'needs_jo_pick',
      calls: resolvedCalls,
      boqPrompts: [],
      joPrompts,
    };
  }
  return {
    ok: true,
    status: 'ready',
    calls: resolvedCalls,
    boqPrompts: [],
    joPrompts: [],
  };
}

function boqOrJoGroupInit(map, key, createFn) {
  let item = map.get(key);
  if (!item) {
    item = createFn();
    map.set(key, item);
  }
  return item;
}

export function resolveLaborPickerCallback(data) {
  const s = String(data || '');
  let m = /^lboq:([0-9a-f]{16}):(\d{1,3})$/.exec(s);
  if (m) return { kind: 'boq', action: 'pick', id: m[1], index: Number(m[2]) };
  m = /^lboq:x:([0-9a-f]{16})$/.exec(s);
  if (m) return { kind: 'boq', action: 'cancel', id: m[1] };
  m = /^ljo:([0-9a-f]{16}):(\d{1,3})$/.exec(s);
  if (m) return { kind: 'jo', action: 'pick', id: m[1], index: Number(m[2]) };
  m = /^ljo:x:([0-9a-f]{16})$/.exec(s);
  if (m) return { kind: 'jo', action: 'cancel', id: m[1] };
  return null;
}

const actorKey = (chatId, userId) => `${chatId}:${userId}`;

export function createPendingLaborSelections({
  ttlMs = DEFAULT_SELECTION_TTL_MS,
  now = Date.now,
  newId = () => randomBytes(8).toString('hex'),
} = {}) {
  const sessions = new Map();
  const byActor = new Map();
  const settled = new Map();

  const remember = (id, status) => {
    settled.set(id, status);
    if (settled.size > MAX_PENDING_SELECTIONS) settled.delete(settled.keys().next().value);
  };
  const drop = (id, status) => {
    const s = sessions.get(id);
    if (!s) return;
    sessions.delete(id);
    if (byActor.get(actorKey(s.chatId, s.userId)) === id) byActor.delete(actorKey(s.chatId, s.userId));
    remember(id, status);
  };
  const purge = () => {
    const t = now();
    for (const [id, s] of sessions) if (t - s.createdAt >= ttlMs) drop(id, 'expired');
  };

  const currentStepOf = (s) => (s.boqIndex < s.boqPrompts.length ? 'boq' : 'jo');

  const snapshot = (s) => ({
    id: s.id,
    chatId: s.chatId,
    userId: s.userId,
    companyId: s.companyId,
    step: currentStepOf(s),
    boqIndex: s.boqIndex,
    boqTotal: s.boqPrompts.length,
    joIndex: s.joIndex,
    joTotal: s.joPrompts.length,
    currentBoqPrompt: s.boqIndex < s.boqPrompts.length ? s.boqPrompts[s.boqIndex] : null,
    currentJoPrompt: s.boqIndex >= s.boqPrompts.length && s.joIndex < s.joPrompts.length ? s.joPrompts[s.joIndex] : null,
    callsCount: s.calls.length,
  });

  function create({ chatId, userId, companyId, calls, boqPrompts = [], joPrompts = [] }) {
    if (!Number.isSafeInteger(chatId) || chatId === 0 || !Number.isSafeInteger(userId) || userId <= 0) {
      throw new TypeError('labor selection requires a chat and a real user');
    }
    if (typeof companyId !== 'string' || !companyId) throw new TypeError('labor selection requires a company');
    purge();
    const prev = byActor.get(actorKey(chatId, userId));
    if (prev) drop(prev, 'superseded');
    let id = newId();
    while (sessions.has(id) || settled.has(id)) id = newId();

    const s = {
      id,
      chatId,
      userId,
      companyId,
      calls: structuredClone(calls),
      boqPrompts: structuredClone(boqPrompts),
      joPrompts: structuredClone(joPrompts),
      boqIndex: 0,
      joIndex: 0,
      createdAt: now(),
    };
    sessions.set(id, s);
    byActor.set(actorKey(chatId, userId), id);
    if (sessions.size > MAX_PENDING_SELECTIONS) drop(sessions.keys().next().value, 'expired');
    return snapshot(s);
  }

  function validateSessionAccess({ id, chatId, userId, companyId }) {
    const s = sessions.get(id);
    if (!s) return { errorStatus: settled.get(id) || 'not_found' };
    if (s.chatId !== chatId || s.userId !== userId) return { errorStatus: 'wrong_user' };
    if (now() - s.createdAt >= ttlMs) {
      drop(id, 'expired');
      return { errorStatus: 'expired' };
    }
    if (companyId !== undefined && s.companyId !== companyId) {
      drop(id, 'cancelled');
      return { errorStatus: 'company_changed' };
    }
    return { s };
  }

  function applyBoqPick({ id, chatId, userId, companyId, optionIndex }) {
    const check = validateSessionAccess({ id, chatId, userId, companyId });
    if (check.errorStatus) return { status: check.errorStatus };
    const { s } = check;
    if (currentStepOf(s) !== 'boq') return { status: 'invalid_option' };
    const prompt = s.boqPrompts[s.boqIndex];
    if (!prompt || !Number.isInteger(optionIndex) || optionIndex < 0 || optionIndex >= prompt.options.length) {
      return { status: 'invalid_option' };
    }

    const chosen = prompt.options[optionIndex];
    for (const cIdx of prompt.callIndices) {
      if (s.calls[cIdx]?.args) {
        s.calls[cIdx].args.work_item = chosen.work_item;
      }
    }

    const activeJos = Array.isArray(chosen.activeJobOrders) ? chosen.activeJobOrders : [];
    if (activeJos.length === 0) {
      drop(id, 'no_job_order');
      const warningText = [
        `⛔ تم إيقاف التسجيل — البند المختار لا يملك أمر شغل نشط!`,
        `────────────────────────────`,
        `📍 الفيلا / المشروع: ${prompt.siteRef}`,
        `🔨 البند: ${chosen.work_item}`,
        `────────────────────────────`,
        `يجب إصدار/تفعيل أمر شغل (job_orders) لهذا البند أولاً، أو إعادة الإرسال واختيار بند آخر مرتبط بأمر شغل.`,
      ].join('\n');
      return { status: 'no_job_order', siteRef: prompt.siteRef, workItem: chosen.work_item, warningText };
    }

    let linkedJo = null;
    if (activeJos.length === 1) {
      linkedJo = activeJos[0];
      for (const cIdx of prompt.callIndices) {
        if (s.calls[cIdx]?.args) {
          s.calls[cIdx].args.job_order = linkedJo.order_number || linkedJo.id;
        }
      }
    } else {
      s.joPrompts.push({
        projectId: prompt.projectId,
        siteRef: prompt.siteRef,
        boqId: chosen.boq_id,
        workItem: chosen.work_item,
        callIndices: [...prompt.callIndices],
        workers: [...prompt.workers],
        options: activeJos,
      });
    }

    s.boqIndex += 1;
    if (s.boqIndex >= s.boqPrompts.length && s.joIndex >= s.joPrompts.length) {
      const finalCalls = structuredClone(s.calls);
      drop(id, 'done');
      return { status: 'ready', calls: finalCalls, linkedJo, chosenWorkItem: chosen.work_item };
    }
    return { status: 'next_prompt', session: snapshot(s), linkedJo, chosenWorkItem: chosen.work_item };
  }

  function applyJoPick({ id, chatId, userId, companyId, optionIndex }) {
    const check = validateSessionAccess({ id, chatId, userId, companyId });
    if (check.errorStatus) return { status: check.errorStatus };
    const { s } = check;
    if (currentStepOf(s) !== 'jo') return { status: 'invalid_option' };
    const prompt = s.joPrompts[s.joIndex];
    if (!prompt || !Number.isInteger(optionIndex) || optionIndex < 0 || optionIndex >= prompt.options.length) {
      return { status: 'invalid_option' };
    }

    const chosenJo = prompt.options[optionIndex];
    for (const cIdx of prompt.callIndices) {
      if (s.calls[cIdx]?.args) {
        s.calls[cIdx].args.job_order = chosenJo.order_number || chosenJo.id;
      }
    }

    s.joIndex += 1;
    if (s.boqIndex >= s.boqPrompts.length && s.joIndex >= s.joPrompts.length) {
      const finalCalls = structuredClone(s.calls);
      drop(id, 'done');
      return { status: 'ready', calls: finalCalls, linkedJo: chosenJo, chosenWorkItem: prompt.workItem };
    }
    return { status: 'next_prompt', session: snapshot(s), linkedJo: chosenJo, chosenWorkItem: prompt.workItem };
  }

  function cancel({ id, chatId, userId }) {
    const check = validateSessionAccess({ id, chatId, userId });
    if (check.errorStatus) return { status: check.errorStatus };
    drop(id, 'cancelled');
    return { status: 'ok' };
  }

  function clearForActor({ chatId, userId }) {
    const id = byActor.get(actorKey(chatId, userId));
    if (id) drop(id, 'cancelled');
  }

  function clearAll() {
    for (const id of [...sessions.keys()]) drop(id, 'cancelled');
  }

  return {
    create,
    applyBoqPick,
    applyJoPick,
    cancel,
    clearForActor,
    clearAll,
    size: () => (purge(), sessions.size),
  };
}

export function buildSelectionPromptView(session, { companyLabel = '' } = {}) {
  if (!session) return null;

  if (session.step === 'boq' && session.currentBoqPrompt) {
    const p = session.currentBoqPrompt;
    const progress = session.boqTotal > 1 ? ` (${session.boqIndex + 1} من ${session.boqTotal})` : '';
    const dateLine = p.workDates?.length ? `📅 التاريخ: ${p.workDates.join('، ')}` : '';
    const lines = [
      `🔨 اختار البند المنفّذ ليوميات «${p.siteRef}»${progress}${companyLabel ? ` — ${companyLabel}` : ''}`,
      '────────────────────────────',
      `👷 العمالة (${p.workers.length}): ${p.workers.join('، ')}`,
      ...(dateLine ? [dateLine] : []),
      '',
      'بمجرد اختيار البند هيتم ربط أمر الشغل المرتبط بيه تلقائياً وعرض ملخص التأكيد:',
    ];

    const shownOptions = p.options.slice(0, 12);
    const keyboard = shownOptions.map((opt, idx) => {
      const jos = opt.activeJobOrders || [];
      let label;
      if (jos.length === 1) {
        label = `🔨 ${shortBoqLabel(opt.work_item, 30)} [${jos[0].order_number}]`;
      } else if (jos.length > 1) {
        label = `🔨 ${shortBoqLabel(opt.work_item, 28)} (${jos.length} أوامر شغل)`;
      } else {
        label = `⚠️ ${shortBoqLabel(opt.work_item, 28)} (بدون أمر شغل)`;
      }
      return [{ text: label, callback_data: `lboq:${session.id}:${idx}` }];
    });
    keyboard.push([{ text: '✖️ إلغاء', callback_data: `lboq:x:${session.id}` }]);

    if (p.options.length > 12) {
      lines.push(`(معروض أول 12 بند من أصل ${p.options.length}، البنود اللي ليها أمر شغل في الأول)`);
    }

    return { text: lines.join('\n'), replyMarkup: { inline_keyboard: keyboard } };
  }

  if (session.step === 'jo' && session.currentJoPrompt) {
    const p = session.currentJoPrompt;
    const progress = session.joTotal > 1 ? ` (${session.joIndex + 1} من ${session.joTotal})` : '';
    const lines = [
      `📋 اختار أمر الشغل للبند في «${p.siteRef}»${progress}${companyLabel ? ` — ${companyLabel}` : ''}`,
      '────────────────────────────',
      `🔨 البند: ${p.workItem}`,
      `👷 العمالة (${p.workers.length}): ${p.workers.join('، ')}`,
      '',
      'البند ده ليه أكتر من أمر شغل نشط — اختار أمر الشغل المطلوب ربطه:',
    ];
    const keyboard = p.options.slice(0, 12).map((jo, idx) => [
      {
        text: `📋 ${jo.order_number} — ${jo.contractor_name} (${jo.status})`,
        callback_data: `ljo:${session.id}:${idx}`,
      },
    ]);
    keyboard.push([{ text: '✖️ إلغاء', callback_data: `ljo:x:${session.id}` }]);
    return { text: lines.join('\n'), replyMarkup: { inline_keyboard: keyboard } };
  }

  return null;
}
