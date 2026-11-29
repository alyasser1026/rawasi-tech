/**
 * scripts/copilot-entity-match.mjs
 * اختيار الكيان (عامل/شريك، فيلا/مشروع، بند مقايسة، حساب) من كلام المستخدم بنفس محرك
 * copilot-arabic-match.mjs، بقواعد موحّدة لكل أدوات البوت:
 *  1) تطابق تام أو شبه تام (همزات، تاء مربوطة، مسافات، رموز، حروف متشابهة) → يتاخد على طول.
 *  2) أكتر من اسم قريب بنفس الدرجة («محمد» ← «محمد جمعه» و«محمد بهلول») → ما نخمنش، نرجّع الاختيارات.
 *  3) مفيش تطابق واثق بس فيه أسماء قريبة → نرجّع اقتراحات «تقصد …؟».
 *  4) الأرقام صارمة: «12» عمرها ما تطابق «فيلا 120».
 * الملف ده ما بيستوردش copilot-tools.mjs (عشان مفيش import دائري).
 */
import {
  compactArabicKey,
  normalizeArabicSmart,
  scoreArabicMatch,
  stripInvisibleAndTatweel,
  toWesternDigits,
} from './copilot-arabic-match.mjs';

const TITLE_RE = /^(?:الحاج|الحج|حاج|حج|الشيخ|شيخ|الاستاذ|الأستاذ|استاذ|أستاذ|المهندس|مهندس|الباشمهندس|باشمهندس|بشمهندس|م\s*\/|م\.|المعلم|معلم|الاسطى|الأسطى|اسطى|أسطى|اسطا|الريس|ريس|عم|العم|السيد|سيد)\s+/u;
const SITE_PREFIX_RE = /^(?:الفيلا|فيلا|فيلة|ڤيلا|المشروع|مشروع|العماره|عماره|العمارة|عمارة|الموقع|موقع|رقم|نمرة|نمره)\s*/u;

/** «الحاج ابراهيم شداد» → «ابراهيم شداد». */
export function cleanPersonQuery(raw) {
  let s = stripInvisibleAndTatweel(String(raw || '')).trim();
  for (let i = 0; i < 3; i++) {
    const next = s.replace(TITLE_RE, '').trim();
    if (next === s) break;
    s = next;
  }
  return s.replace(/^[-_/:.،,\s]+|[-_/:.،,\s]+$/g, '').trim();
}

export function cleanSiteQuery(raw) {
  let s = toWesternDigits(stripInvisibleAndTatweel(String(raw || ''))).trim();
  for (let i = 0; i < 2; i++) {
    const next = s.replace(SITE_PREFIX_RE, '').trim();
    if (next === s) break;
    s = next;
  }
  return s.replace(/^[-_/:.#\s]+|[-_/:.#\s]+$/g, '').trim();
}

const better = (a, b) => !b || a.tier < b.tier || (a.tier === b.tier && a.distance < b.distance);

/** يرتب العناصر حسب أقرب تطابق مع أي استعلام وأي حقل. */
export function rankArabic(queries, items, fieldsOf) {
  const qs = [...new Set((Array.isArray(queries) ? queries : [queries]).map(q => String(q || '').trim()).filter(Boolean))];
  const out = [];
  for (const item of items || []) {
    if (!item) continue;
    let best = null;
    for (const f of fieldsOf(item) || []) {
      if (!f) continue;
      for (const q of qs) {
        const s = scoreArabicMatch(q, f);
        if (s && better(s, best)) best = s;
      }
    }
    if (best) out.push({ item, s: best });
  }
  return out.sort((a, b) => a.s.tier - b.s.tier || a.s.distance - b.s.distance);
}

/**
 * يختار عنصر واحد بثقة، أو يرجّع الاختيارات المتساوية، أو اقتراحات.
 * prefer: دالة بتضيّق الاختيارات المتساوية (مثلاً نفضّل «عامل يومية» على «مقاول»).
 * keyOf: مفتاح التكرار (نفس الشخص متسجل مرتين بنفس الاسم = اختيار واحد).
 */
export function pickArabic(queries, items, { fields, prefer = null, keyOf = null } = {}) {
  const empty = { match: null, ambiguous: [], suggestions: [] };
  const ranked = rankArabic(queries, items, fields);
  if (!ranked.length) return empty;

  const confident = ranked.filter(r => r.s.tier <= 4);
  if (!confident.length) {
    return { ...empty, suggestions: dedupe(ranked.filter(r => r.s.tier === 5), keyOf).slice(0, 3).map(r => r.item) };
  }

  const bestTier = confident[0].s.tier;
  const minDist = confident[0].s.distance;
  let group = confident.filter(r => r.s.tier === bestTier);
  // الاختيار لازم يكون متميز: في التقريب (4) بفرق واضح، وفي باقي الدرجات نفس المسافة بالظبط
  group = bestTier === 4 ? group.filter(r => r.s.distance - minDist < 0.45) : group.filter(r => r.s.distance === minDist);

  let distinct = dedupe(group, keyOf);
  if (distinct.length > 1 && typeof prefer === 'function') {
    const narrowed = distinct.filter(r => prefer(r.item));
    if (narrowed.length) distinct = narrowed;
  }
  if (distinct.length === 1) return { match: distinct[0].item, ambiguous: [], suggestions: [], tier: bestTier };
  return { match: null, ambiguous: distinct.slice(0, 6).map(r => r.item), suggestions: [] };
}

function dedupe(list, keyOf) {
  if (typeof keyOf !== 'function') return list;
  const seen = new Map();
  for (const r of list) {
    const k = keyOf(r.item);
    if (!seen.has(k)) seen.set(k, r);
  }
  return [...seen.values()];
}

/* ───────── الكيانات ───────── */

const WORKER_TYPES = ['عامل', 'موظف'];

/** عامل/شريك. preferTypes مثلاً ['عامل','موظف'] لليوميات أو ['مقاول'] لأوامر الشغل. */
export function resolvePartner(partners, rawName, { preferTypes = null } = {}) {
  const raw = stripInvisibleAndTatweel(String(rawName || '')).trim();
  if (!raw || !Array.isArray(partners) || !partners.length) return { match: null, ambiguous: [], suggestions: [] };
  const cleaned = cleanPersonQuery(raw);
  const active = partners.filter(p => p?.id && p?.name && p.is_active !== false);
  const pool = active.length ? active : partners.filter(p => p?.id && p?.name);
  const prefer = Array.isArray(preferTypes) && preferTypes.length
    ? (p) => preferTypes.some(t => `${p.partner_type || ''} ${p.job_role || ''}`.includes(t))
    : null;
  return pickArabic([raw, cleaned], pool, {
    fields: p => [p.name, p.code],
    prefer,
    keyOf: p => `${compactArabicKey(p.name)}|${p.partner_type || ''}`,
  });
}
export const resolveWorker = (partners, name) => resolvePartner(partners, name, { preferTypes: WORKER_TYPES });

/** يطلع الرقم الصريح من كلام المستخدم: «فيلا 657» / «657» / «ف٦٥٧». */
function explicitNumber(raw) {
  const cleaned = cleanSiteQuery(raw);
  if (/^\d+$/.test(cleaned)) return cleaned;
  const m = toWesternDigits(String(raw || '')).match(/^\s*(?:ف|ڤ|v)\s*(\d+)\s*$/iu);
  return m ? m[1] : null;
}

function hasNumberToken(text, digits) {
  if (!text) return false;
  return new RegExp(`(?:^|[^0-9])${digits}(?:$|[^0-9])`).test(toWesternDigits(String(text)));
}

export function resolveProject(projects, siteRef) {
  const raw = stripInvisibleAndTatweel(String(siteRef || '')).trim();
  const list = (projects || []).filter(p => p?.id);
  if (!raw || !list.length) return { match: null, ambiguous: [], suggestions: [] };

  const num = explicitNumber(raw);
  if (num) {
    const hits = list.filter(p => hasNumberToken(p.Property, num) || hasNumberToken(p.project_code, num) || hasNumberToken(p.project_name, num));
    if (hits.length === 1) return { match: hits[0], ambiguous: [], suggestions: [] };
    if (hits.length > 1) {
      const running = hits.filter(p => p.status === 'قيد التنفيذ');
      if (running.length === 1) return { match: running[0], ambiguous: [], suggestions: [] };
      return { match: null, ambiguous: hits.slice(0, 6), suggestions: [] };
    }
    return { match: null, ambiguous: [], suggestions: [] };
  }

  return pickArabic([raw, cleanSiteQuery(raw)], list, {
    // + كل كلمة لوحدها (4 حروف فأكتر) عشان «كابتال» تقرب من «برج كابيتال»
    fields: p => [p.Property, p.project_name, p.project_code, cleanSiteQuery(p.Property || ''), cleanSiteQuery(p.project_name || ''),
      ...String(p.Property || '').split(/\s+/).filter(w => w.length >= 4)],
    prefer: p => p.status === 'قيد التنفيذ',
    keyOf: p => p.id,
  });
}

/** «كمرة الاستراوس / Strauss Pile …» → بنقارن بالجزء العربي كمان. */
function boqVariants(workItem) {
  const raw = String(workItem || '').trim();
  const out = [raw];
  const arabicPart = raw.split(/\s+[/\-–]\s+/)[0]?.trim();
  if (arabicPart && arabicPart !== raw) out.push(arabicPart);
  return out;
}

export function resolveBoqItem(rows, rawWorkItem) {
  const q = stripInvisibleAndTatweel(toWesternDigits(String(rawWorkItem || ''))).trim();
  const list = (rows || []).filter(b => b?.id && b?.work_item);
  if (!q || !list.length) return { match: null, ambiguous: [], suggestions: [] };
  return pickArabic([q], list, {
    fields: b => [...boqVariants(b.work_item), b.budget_code],
    keyOf: b => b.id,
  });
}

export function resolveAccount(accounts, rawQuery) {
  const q = toWesternDigits(String(rawQuery || '')).trim();
  const list = (accounts || []).filter(a => a?.id);
  if (!q || !list.length) return { match: null, ambiguous: [], suggestions: [] };
  const byCode = list.find(a => String(a.code || '').trim() === q);
  if (byCode) return { match: byCode, ambiguous: [], suggestions: [] };
  const codeInText = q.match(/^(\d{2,6})\b/);
  if (codeInText) {
    const c = list.find(a => String(a.code || '').trim() === codeInText[1]);
    if (c) return { match: c, ambiguous: [], suggestions: [] };
  }
  return pickArabic([q], list, { fields: a => [a.name], keyOf: a => a.id });
}

/* ───────── رسائل للمستخدم ───────── */

export function listNames(items, labelOf = x => x?.name, max = 5) {
  return (items || []).slice(0, max).map(x => `«${String(labelOf(x) || '').trim()}»`).join(' أو ');
}

/**
 * تكملة لرسالة «مش لاقي»: لو فيه أسماء متساوية بنسأل، ولو فيه قريب بنقترح.
 * kind مثال: 'عامل' / 'مشروع' / 'بند' / 'حساب'.
 */
export function matchHint(res, kind, labelOf = x => x?.name) {
  if (res?.ambiguous?.length) return ` فيه أكتر من ${kind} قريب من اللي كتبته: ${listNames(res.ambiguous, labelOf)} — حدد أنهي واحد بالاسم الكامل.`;
  if (res?.suggestions?.length) return ` تقصد ${listNames(res.suggestions, labelOf)}؟`;
  return '';
}

/** نمط بحث ilike أوسع: الحروف اللي ليها أشكال كتير بتبقى _ والمسافات/الرموز بتبقى *. */
export function looseIlikePattern(text) {
  const norm = normalizeArabicSmart(text);
  if (!norm) return null;
  const words = norm.split(' ').filter(Boolean).slice(0, 5)
    .map(w => w.replace(/[^\p{L}\p{N}]/gu, '').replace(/[اه]/g, '_').replace(/ي/g, '_'))
    .filter(Boolean);
  return words.length ? `*${words.join('*')}*` : null;
}
