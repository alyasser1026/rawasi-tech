/**
 * scripts/copilot-arabic-match.mjs
 * محرك مطابقة عربية ذكي وموحّد للبوت الداخلي:
 * - يتحمل علامات الاتجاه الخفية، التطويل، التشكيل، اختلاف الهمزات/التاء المربوطة/الياء، الأرقام العربية/الهندية.
 * - يوحد المسافات والأسماء المركبة (عبد الله / عبدالله، أبو عبده / ابوعبده، و كمر / وكمر) والرموز وعلامات الترقيم.
 * - يدعم تقارب الحروف العربية المتشابهة صوتياً أو كتابياً (ذ/ز/ظ، ض/ظ، ث/س، ث/ت، س/ص، ت/ط، ق/ك، د/ذ، ح/خ، ع/غ) والأخطاء الإملائية البسيطة.
 * - يتعرف على الاسم لما يتكتب معاه لقب أو مهنة («الحاج ابراهيم شداد» / «ابراهيم شداد النجار»).
 * - يحافظ على صرامة الأرقام (لا يخلط أبداً بين 65 و 657 أو JO-0008 و JO-0009) ويمنع خلط الأسماء القصيرة المتقاربة مثل حسن/حسين أو خالد/حامد.
 */

const INVISIBLE_AND_TATWEEL_RE = /[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF\u0640]/g;
const DIACRITICS_RE = /[\u064B-\u065F\u0670]/g;
const PUNCT_TO_SPACE_RE = /[-–—_/\\.,،؛:;()[\]{}"'`+*~#@!?؟|]+/g;

const CONFUSABLE_GROUPS_HIGH = [
  new Set(['ذ', 'ز', 'ظ']),
  new Set(['ض', 'ظ']),
  new Set(['ث', 'س']),
  new Set(['ث', 'ت']),
  new Set(['س', 'ص']),
  new Set(['ت', 'ط']),
  new Set(['ت', 'ه']),
  new Set(['د', 'ذ']),
  new Set(['ق', 'ك']),
];

const CONFUSABLE_GROUPS_MID = [
  new Set(['ض', 'د']),
  new Set(['ح', 'خ']),
  new Set(['ع', 'غ']),
  new Set(['ق', 'غ']),
  new Set(['ج', 'غ']),
  new Set(['ف', 'ق']),
  new Set(['ش', 'س']),
];

export function stripInvisibleAndTatweel(text) {
  return String(text ?? '').replace(INVISIBLE_AND_TATWEEL_RE, '');
}

export function toWesternDigits(text) {
  return stripInvisibleAndTatweel(text)
    .replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x660))
    .replace(/[۰-۹]/g, d => String(d.charCodeAt(0) - 0x6f0));
}

export function normalizeArabicSmart(text) {
  return toWesternDigits(text)
    .toLowerCase()
    .replace(DIACRITICS_RE, '')
    .replace(/[أإآٱء]/g, 'ا')
    .replace(/ئ/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/گ/g, 'ك')
    .replace(/پ/g, 'ب')
    .replace(/چ/g, 'ج')
    .replace(/ژ/g, 'ز')
    .replace(/ڤ/g, 'ف')
    .replace(PUNCT_TO_SPACE_RE, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeArabicCompound(text) {
  return normalizeArabicSmart(text)
    .replace(/(^|\s)عبد\s+ال/g, '$1عبدال')
    .replace(/(^|\s)ابو\s+ال/g, '$1ابوال')
    .replace(/(^|\s)ابو\s+(?=[\p{L}]{2,})/gu, '$1ابو')
    .replace(/(^|\s)ام\s+(?=[\p{L}]{3,})/gu, '$1ام')
    .replace(/(^|\s)و\s+(?=[\p{L}]{2,})/gu, '$1و')
    .replace(/\s+/g, ' ')
    .trim();
}

export function stripDefiniteAl(token) {
  const t = String(token || '');
  if (t.length >= 4 && t.startsWith('ال') && !t.startsWith('الل')) {
    return t.slice(2);
  }
  return t;
}

export function compactArabicKey(text) {
  return normalizeArabicCompound(text).replace(/\s+/g, '');
}

export function alFreeCompactKey(text) {
  const tokens = normalizeArabicCompound(text).split(' ').filter(Boolean);
  return tokens.map(stripDefiniteAl).join('');
}

export function extractDigitTokens(text) {
  const w = toWesternDigits(text);
  return w.match(/\d+/g) || [];
}

function isDigitChar(ch) {
  return ch >= '0' && ch <= '9';
}

export function arabicPairCost(a, b) {
  if (a === b) return 0;
  if (isDigitChar(a) || isDigitChar(b)) return Infinity;
  for (const g of CONFUSABLE_GROUPS_HIGH) {
    if (g.has(a) && g.has(b)) return 0.25;
  }
  for (const g of CONFUSABLE_GROUPS_MID) {
    if (g.has(a) && g.has(b)) return 0.4;
  }
  return 1.0;
}

export function arabicEditDistance(rawA, rawB) {
  const a = String(rawA || '');
  const b = String(rawB || '');
  if (a === b) return 0;
  if (extractDigitTokens(a).join(',') !== extractDigitTokens(b).join(',')) {
    return Infinity;
  }

  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  const dp = Array.from({ length: m + 1 }, () => new Float64Array(n + 1).fill(Infinity));
  dp[0][0] = 0;

  for (let i = 1; i <= m; i++) {
    const ch = a[i - 1];
    const delCost = isDigitChar(ch) ? Infinity : (i >= 2 && a[i - 2] === ch ? 0.45 : 1.0);
    dp[i][0] = dp[i - 1][0] + delCost;
  }
  for (let j = 1; j <= n; j++) {
    const ch = b[j - 1];
    const insCost = isDigitChar(ch) ? Infinity : (j >= 2 && b[j - 2] === ch ? 0.45 : 1.0);
    dp[0][j] = dp[0][j - 1] + insCost;
  }

  for (let i = 1; i <= m; i++) {
    const ca = a[i - 1];
    const delCost = isDigitChar(ca) ? Infinity : (i >= 2 && a[i - 2] === ca ? 0.45 : 1.0);
    for (let j = 1; j <= n; j++) {
      const cb = b[j - 1];
      const insCost = isDigitChar(cb) ? Infinity : (j >= 2 && b[j - 2] === cb ? 0.45 : 1.0);
      const subCost = arabicPairCost(ca, cb);

      let best = Math.min(
        dp[i - 1][j] + delCost,
        dp[i][j - 1] + insCost,
        dp[i - 1][j - 1] + subCost
      );

      if (
        i > 1 &&
        j > 1 &&
        ca === b[j - 2] &&
        a[i - 2] === cb &&
        ca !== cb &&
        !isDigitChar(ca) &&
        !isDigitChar(cb)
      ) {
        best = Math.min(best, dp[i - 2][j - 2] + 0.65);
      }

      dp[i][j] = best;
    }
  }

  return Number(dp[m][n].toFixed(4));
}

function tokenizeNormalized(text, { stripAl = false } = {}) {
  const norm = normalizeArabicCompound(text);
  if (!norm) return [];
  const raw = norm.split(' ').filter(Boolean);
  return stripAl ? raw.map(stripDefiniteAl) : raw;
}

function sameDigitSet(digitsQ, digitsC) {
  if (digitsQ.length === 0) return digitsC.length === 0;
  if (digitsQ.length !== digitsC.length) return false;
  return digitsQ.every((d, idx) => d === digitsC[idx]);
}

function digitSubsetOk(digitsQ, digitsC) {
  if (digitsQ.length === 0) return true;
  return digitsQ.every(d => digitsC.includes(d));
}

function singleTokenLimit(qt, ct) {
  const maxLen = Math.max(qt.length, ct.length);
  return maxLen <= 5 ? 0.75 : 1.05;
}

function alignTokensFuzzy(qTokens, cTokens) {
  if (!qTokens.length || !cTokens.length || cTokens.length < qTokens.length) return null;

  const pairs = [];
  for (let qi = 0; qi < qTokens.length; qi++) {
    for (let ci = 0; ci < cTokens.length; ci++) {
      const d = arabicEditDistance(qTokens[qi], cTokens[ci]);
      if (Number.isFinite(d)) {
        pairs.push({ qi, ci, d });
      }
    }
  }
  pairs.sort((a, b) => a.d - b.d);

  const usedQ = new Set();
  const usedC = new Set();
  let sumDist = 0;
  let maxTokRatioFail = false;

  for (const p of pairs) {
    if (usedQ.has(p.qi) || usedC.has(p.ci)) continue;
    usedQ.add(p.qi);
    usedC.add(p.ci);
    if (p.d > singleTokenLimit(qTokens[p.qi], cTokens[p.ci])) {
      maxTokRatioFail = true;
    }
    sumDist += p.d;
    if (usedQ.size === qTokens.length) break;
  }

  if (usedQ.size < qTokens.length) return null;
  const extraTokens = cTokens.length - usedC.size;
  const scoreDist = Number((sumDist + extraTokens * 0.5).toFixed(4));
  return {
    rawSum: Number(sumDist.toFixed(4)),
    scoreDist,
    withinTokenLimits: !maxTokRatioFail,
  };
}

/**
 * تقييم ذكي للمطابقة بين استعلام المستخدم ونص مسجل في قاعدة البيانات:
 * Tier 1 (exact) | Tier 2 (compact_exact) | Tier 3 (token_exact) |
 * Tier 4 (fuzzy_confident) | Tier 5 (suggestion) | null
 */
export function scoreArabicMatch(query, candidate) {
  const smartQ = normalizeArabicSmart(query);
  const smartC = normalizeArabicSmart(candidate);
  if (!smartQ || !smartC) return null;

  if (smartQ === smartC) {
    return { tier: 1, kind: 'exact', distance: 0, similarity: 1 };
  }

  const compactQ = compactArabicKey(query);
  const compactC = compactArabicKey(candidate);
  const alCompactQ = alFreeCompactKey(query);
  const alCompactC = alFreeCompactKey(candidate);

  if (
    (compactQ && compactQ === compactC) ||
    (alCompactQ && alCompactQ === alCompactC)
  ) {
    return { tier: 2, kind: 'compact_exact', distance: 0.05, similarity: 0.99 };
  }

  const digitsQ = extractDigitTokens(query);
  const digitsC = extractDigitTokens(candidate);
  if (!digitSubsetOk(digitsQ, digitsC)) return null;

  const qTokens = tokenizeNormalized(query, { stripAl: true }).filter(t => t.length >= 2);
  const cTokens = tokenizeNormalized(candidate, { stripAl: true }).filter(t => t.length >= 2);
  const qRawTokens = tokenizeNormalized(query, { stripAl: false }).filter(t => t.length >= 2);
  const cRawTokens = tokenizeNormalized(candidate, { stripAl: false }).filter(t => t.length >= 2);

  if (qTokens.length >= 2 && cTokens.length >= qTokens.length) {
    const usedC = new Set();
    const allMatched = qTokens.every(qt => {
      const idx = cTokens.findIndex(
        (ct, i) => !usedC.has(i) && (ct === qt || (qt.length >= 3 && ct.startsWith(qt)))
      );
      if (idx === -1) return false;
      usedC.add(idx);
      return true;
    });
    if (allMatched) {
      const extraPenalty = (cTokens.length - usedC.size) * 0.05;
      return {
        tier: 3,
        kind: 'token_exact',
        distance: Number((0.15 + extraPenalty).toFixed(4)),
        similarity: 0.95,
      };
    }
  }

  // الاستعلام فيه الاسم كامل + كلمة أو اتنين زيادة (لقب أو مهنة): «ابراهيم شداد النجار» / «الحاج ابراهيم شداد»
  // بشرط إن الاسم المسجل كلمتين على الأقل، عشان «خالد» لوحدها ما تطابقش أي جملة فيها خالد.
  if (cTokens.length >= 2 && qTokens.length > cTokens.length && qTokens.length - cTokens.length <= 2) {
    const usedQ = new Set();
    const allIn = cTokens.every(ct => {
      const idx = qTokens.findIndex((qt, i) => !usedQ.has(i) && qt === ct);
      if (idx === -1) return false;
      usedQ.add(idx);
      return true;
    });
    if (allIn) {
      return {
        tier: 3,
        kind: 'token_contained',
        distance: Number((0.3 + (qTokens.length - cTokens.length) * 0.05).toFixed(4)),
        similarity: 0.9,
      };
    }
  }

  if (qTokens.length === 1 && qTokens[0].length >= 3) {
    if (cTokens.includes(qTokens[0]) || (digitsQ.length === digitsC.length && compactC.includes(compactQ))) {
      const extraPenalty = Math.max(0, cTokens.length - 1) * 0.05;
      return {
        tier: 3,
        kind: 'token_exact',
        distance: Number((0.15 + extraPenalty).toFixed(4)),
        similarity: 0.94,
      };
    }
  } else if (compactQ.length >= 4 && compactC.includes(compactQ) && sameDigitSet(digitsQ, digitsC)) {
    return { tier: 3, kind: 'token_exact', distance: 0.2, similarity: 0.93 };
  }

  // الفئات 4 و 5 (التقريب الذكي): ممنوعة على النصوص القصيرة جداً أو عند وجود أرقام غير متطابقة
  if (compactQ.length < 4) {
    return null;
  }
  if (digitsQ.length > 0 && !sameDigitSet(digitsQ, digitsC)) {
    return null;
  }
  if (digitsQ.length === 0 && digitsC.length > 0 && qTokens.length < 2) {
    return null;
  }

  const effectiveCTokens = digitsC.length > 0 && digitsQ.length === 0
    ? cTokens.filter(t => !/^\d+$/.test(t))
    : cTokens;
  const effectiveCRawTokens = digitsC.length > 0 && digitsQ.length === 0
    ? cRawTokens.filter(t => !/^\d+$/.test(t))
    : cRawTokens;
  const effectiveCompactC = digitsC.length > 0 && digitsQ.length === 0
    ? effectiveCRawTokens.join('')
    : compactC;
  const effectiveAlCompactC = digitsC.length > 0 && digitsQ.length === 0
    ? effectiveCTokens.join('')
    : alCompactC;

  const fullDist = Math.min(
    arabicEditDistance(compactQ, effectiveCompactC),
    arabicEditDistance(alCompactQ, effectiveAlCompactC)
  );

  let alignedAl = null;
  let alignedRaw = null;
  if (qTokens.length >= 2) {
    alignedAl = alignTokensFuzzy(qTokens, effectiveCTokens);
    alignedRaw = alignTokensFuzzy(qRawTokens, effectiveCRawTokens);
  } else if (qTokens.length === 1 && effectiveCTokens.length === 1) {
    alignedAl = alignTokensFuzzy(qTokens, effectiveCTokens);
    alignedRaw = alignTokensFuzzy(qRawTokens, effectiveCRawTokens);
  }

  const alignedCandidates = [alignedAl, alignedRaw].filter(Boolean);
  const bestAligned = alignedCandidates.sort((a, b) => a.scoreDist - b.scoreDist)[0] || null;

  let bestDist = fullDist;
  let withinPerTokenLimits = true;

  if (qTokens.length === 1) {
    withinPerTokenLimits = fullDist <= singleTokenLimit(alCompactQ, alCompactC);
  } else if (bestAligned) {
    if (bestAligned.scoreDist < bestDist) {
      bestDist = bestAligned.scoreDist;
    }
    withinPerTokenLimits = bestAligned.withinTokenLimits;
  } else {
    // حالة حذف مسافة بين كلمتين (مثل: عبدالعاتي أو محودعاطف)
    withinPerTokenLimits = fullDist <= (compactQ.length <= 6 ? 0.75 : 1.05);
  }

  if (!Number.isFinite(bestDist)) return null;

  const refLen = Math.max(compactQ.length, 1);
  const similarity = Math.max(0, Number((1 - bestDist / refLen).toFixed(4)));
  const maxTier4Dist = qTokens.length <= 1
    ? (compactQ.length <= 6 ? 0.75 : (compactQ.length <= 10 ? 1.05 : 1.35))
    : 1.35;

  if (withinPerTokenLimits && bestDist <= maxTier4Dist && similarity >= 0.75) {
    return { tier: 4, kind: 'fuzzy_confident', distance: bestDist, similarity };
  }

  const maxSuggestDist = Math.max(2.1, refLen * 0.28);
  if (bestDist <= maxSuggestDist && similarity >= 0.62) {
    return { tier: 5, kind: 'suggestion', distance: bestDist, similarity };
  }

  return null;
}
