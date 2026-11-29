/**
 * scripts/copilot-accounting-classifier.mjs
 * محرك التصنيف المحاسبي التلقائي للبوت الداخلي:
 * - يتعلم من سجل المصروفات التاريخي للشركة (expenses) ودليل المواد (material_items) ودليل الحسابات (accounts).
 * - يحدد التصنيف، حساب المدين، وحساب الدائن الفعلي قبل عرض ملخص التأكيد وقبل التسجيل في قاعدة البيانات.
 */

import { toWesternDigits as _toWesternDigits, arabicEditDistance, scoreArabicMatch } from './copilot-arabic-match.mjs';

export function toWesternDigits(text) {
  return _toWesternDigits(text);
}

export function normalizeAccountingText(text) {
  return toWesternDigits(text)
    .toLowerCase()
    .replace(/[أإآٱء]/g, 'ا')
    .replace(/ئ/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/گ/g, 'ك')
    .replace(/پ/g, 'ب')
    .replace(/چ/g, 'ج')
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[+/\\\-_،,.():"']/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const STOPWORDS = new Set([
  'في', 'من', 'علي', 'على', 'الي', 'إلى', 'عن', 'مع', 'و', 'او', 'ال', 'ب', 'ل',
  'فيلا', 'مشروع', 'برج', 'عماره', 'عمارة', 'موقع', 'للموقع', 'عام', 'شركه', 'شركة',
  'عمال', 'العمال', 'للعمال', 'عامل', 'للعامل', 'فني',
  'ريال', 'جنيه', 'درهم', 'رس', 'جم', 'سعودي', 'مصري', 'مصروف', 'مصاريف',
  'فاتوره', 'فاتورة', 'بند', 'اعمال', 'شراء', 'توريد', 'عدد', 'كميه', 'بمبلغ', 'بسعر',
]);

function extractMeaningfulTokens(text) {
  const norm = normalizeAccountingText(text);
  if (!norm) return [];
  const raw = norm.split(' ').filter(Boolean);
  const out = [];
  for (const tok of raw) {
    if (/^\d+(?:\.\d+)?$/.test(tok)) continue;
    if (STOPWORDS.has(tok)) continue;
    const bare = tok.length > 3 && tok.startsWith('ال') ? tok.slice(2) : tok;
    if (bare.length < 2 || STOPWORDS.has(bare)) continue;
    out.push(bare);
  }
  return [...new Set(out)];
}

function tokenMatches(a, b) {
  if (a === b) return true;
  const aNoWaw = a.length >= 4 && a.startsWith('و') ? a.slice(1) : a;
  const bNoWaw = b.length >= 4 && b.startsWith('و') ? b.slice(1) : b;
  if (aNoWaw === bNoWaw || aNoWaw === b || a === bNoWaw) return true;
  // حروف متشابهة (نضافه/نظافه، صقاله/سقاله، شترطون/شطرطون)
  if (aNoWaw.length >= 4 && bNoWaw.length >= 4 && arabicEditDistance(aNoWaw, bNoWaw) <= 0.5) return true;
  return false;
}

function makeAccountResult(acc) {
  if (!acc) return null;
  const code = String(acc.code ?? '').trim();
  const name = String(acc.name ?? '').trim();
  return {
    id: acc.id ?? null,
    code,
    name,
    label: code ? `${code} - ${name}` : name,
  };
}

export function resolveAccountFromChart(query, accounts = []) {
  if (!query || !Array.isArray(accounts) || accounts.length === 0) return null;
  const raw = toWesternDigits(String(query)).trim();
  if (!raw) return null;

  // Prefer leaf accounts (code >= 3 chars) over group headers (1, 2, 5, 12, 21, 51)
  const leafFirst = [...accounts].sort((a, b) => {
    const lenA = String(a?.code || '').trim().length;
    const lenB = String(b?.code || '').trim().length;
    return lenB - lenA;
  });

  // 1) Leading numeric code: "516 - إعاشة وطعام عمالة" or "516"
  const leadingCode = raw.match(/^\s*(\d{2,5})(?:\s*-|\s|$)/);
  if (leadingCode) {
    const codeStr = leadingCode[1];
    const byCode = leafFirst.find(a => String(a?.code ?? '').trim() === codeStr);
    if (byCode) return makeAccountResult(byCode);
  }

  const normQuery = normalizeAccountingText(raw);
  if (!normQuery) return null;

  // 2) Exact normalized "code name" or exact normalized account name
  const exactFull = leafFirst.find(a => {
    const full = normalizeAccountingText(`${a?.code || ''} ${a?.name || ''}`);
    const nameOnly = normalizeAccountingText(a?.name || '');
    return full === normQuery || nameOnly === normQuery;
  });
  if (exactFull) return makeAccountResult(exactFull);

  // 3) Query starts with any code present anywhere in the string
  const anyCode = raw.match(/\b(\d{3,5})\b/);
  if (anyCode) {
    const byAnyCode = leafFirst.find(a => String(a?.code ?? '').trim() === anyCode[1]);
    if (byAnyCode) return makeAccountResult(byAnyCode);
  }

  // 4) Substring normalized match (minimum 3 characters, preferring leaf accounts)
  if (normQuery.length >= 3) {
    const partial = leafFirst.find(a => {
      const aName = normalizeAccountingText(a?.name || '');
      return aName.length >= 3 && (aName.includes(normQuery) || normQuery.includes(aName));
    });
    if (partial) return makeAccountResult(partial);
  }

  // 5) مطابقة ذكية بالحروف المتشابهة والأخطاء البسيطة (مثال: الخزينه / الخذينه، اعاشه / إعاشة)
  if (normQuery.length >= 4) {
    let best = null;
    for (const a of leafFirst) {
      const s = scoreArabicMatch(raw, a?.name || '');
      if (s && s.tier <= 4 && (!best || s.tier < best.s.tier || (s.tier === best.s.tier && s.distance < best.s.distance))) {
        best = { a, s };
      }
    }
    if (best) return makeAccountResult(best.a);
  }

  return null;
}

function findAccountByCodes(accounts = [], ...codes) {
  for (const code of codes) {
    if (!code) continue;
    const hit = resolveAccountFromChart(String(code), accounts);
    if (hit) return hit;
  }
  return null;
}

function scoreDescriptionSimilarity(inputDesc, histDesc) {
  const normIn = normalizeAccountingText(inputDesc);
  const normHist = normalizeAccountingText(histDesc);
  if (!normIn || !normHist) return 0;
  if (normIn === normHist) return 1.0;

  if (normIn.length >= 3 && normHist.length >= 3) {
    if (normHist.includes(normIn) || normIn.includes(normHist)) {
      return 0.78;
    }
  }

  const inTokens = extractMeaningfulTokens(inputDesc);
  const histTokens = extractMeaningfulTokens(histDesc);
  if (!inTokens.length || !histTokens.length) return 0;

  let matches = 0;
  for (const tok of inTokens) {
    if (histTokens.some(ht => tokenMatches(tok, ht))) {
      matches += 1;
    } else if (tok.length >= 4 && histTokens.some(ht => ht.length >= 4 && (ht.startsWith(tok) || tok.startsWith(ht)))) {
      matches += 0.75;
    }
  }
  if (matches === 0) return 0;

  const recall = matches / inTokens.length;
  const dice = (2 * matches) / (inTokens.length + histTokens.length);
  return 0.6 * recall + 0.4 * dice;
}

function isHistoricalFixtureNoise(row) {
  const d = String(row?.description || '').trim();
  return !d || /^TEST[-_\s]/i.test(d);
}

function applyDomainRule(description = '') {
  const text = normalizeAccountingText(description);

  // 1. عمولات وبقشيش وإكراميات
  if (/(?:^|\s)(?:بقشيش|اكراميه|اكراميات|شاي عمال|شايات|حلوان|اتعاب|عموله|عمولات)(?:\s|$)/.test(text)) {
    return { mainCategory: 'عمولات وبقشيش', debitCode: '518', creditCode: '219' };
  }

  // 2. إعاشة وتغذية
  if (/(?:^|\s)(?:فطار|افطار|غداء|غدا|عشاء|عشا|اكل|طعام|وجبه|وجبات|شاي|سكر|قهوه|مياه|ماء|مايه|كاسات|كاتل|بوفيه|تموين|تغذيه|اعاشه)(?:\s|$)/.test(text)) {
    return { mainCategory: 'إعاشة وتغذية', debitCode: '516', creditCode: '219' };
  }

  // 3. انتقالات ومشالات
  if (/(?:^|\s)(?:مواصلات|مشال|مشالات|نقل|نولون|توصيل|شحن|كارته|تاكسي|اوبر|كريم|باص|تذكره|تذاكر)(?:\s|$)/.test(text)) {
    return { mainCategory: 'محروقات وانتقالات', debitCode: '517', creditCode: '219' };
  }

  // 4. إيجار معدات ووقود وزيوت
  if (/(?:^|\s)(?:بنزين|سولار|ديزل|محروقات|وقود|زيوت|زيت|ايجار معده|ايجار خلاطه|ايجار هيلتي|ايجار هلتي|ايجار ميكسر|ايجار سقاله|تاجير معده)(?:\s|$)/.test(text)) {
    const isFuel = /(?:بنزين|سولار|ديزل|محروقات|وقود|زيوت|زيت)/.test(text);
    return { mainCategory: isFuel ? 'محروقات وانتقالات' : 'عدد ومعدات', debitCode: '514', creditCode: '219' };
  }

  // 5. تكاليف السكن والإنترنت للموقع
  if (/(?:^|\s)(?:سكن عمال|ايجار سكن|نت السكن|انترنت سكن|سكن|شقه)(?:\s|$)/.test(text)) {
    return { mainCategory: 'سكن وأثاث', debitCode: '519', creditCode: '218', fallbackCreditCode: '219' };
  }

  // 6. صيانة وإصلاحات
  if (/(?:^|\s)(?:صيانه|تصليح|اصلاح|قطع غيار|كاوتش|بطاريه|سيرفيس)(?:\s|$)/.test(text)) {
    return { mainCategory: 'صيانة وإصلاحات', debitCode: '520', creditCode: '219' };
  }

  // 7. مستهلكات وأدوات ومهمات صغيرة
  if (/(?:^|\s)(?:مستهلكات|مرتبه|فست|قفل|جنزير|اسبريه|سلك رباط|مسامير|تيب|شطرطون|شريط لحام|غراء|سيليكون|فوم|جوانتي|جوانتيات|قفازات|خوذ|خوذه|خوز|سفتي|سيفتي|قطر|قطرين|رول|رولتين|فرشه|صنفره|فيشه|بلج|مهمات صغيره)(?:\s|$)/.test(text)) {
    return { mainCategory: 'مستهلكات ومواد تشغيل', debitCode: '518', creditCode: '219' };
  }

  // 8. عدد وآلات ومعدات
  if (/(?:^|\s)(?:شاكوش|مطرقه|صاروخ|هيلتي|هلتي|دريل|شنيور|متر|ميزان|سقاله|سقالات|سلم|كماشه|بنسه|مفك|منشار|مقص|ميكسر|سطل|سكاكين|مسطرين|عدد|عده|ادوات|ماكينه|معده)(?:\s|$)/.test(text)) {
    return { mainCategory: 'عدد ومعدات', debitCode: '111', creditCode: '219', fallbackDebitCode: '518' };
  }

  // 9. إيجار مقر الشركة أو يومي
  if (/(?:^|\s)(?:ايجار مقر|ايجار مكتب|ايجار يومي)(?:\s|$)/.test(text)) {
    return { mainCategory: 'مصاريف إدارية', debitCode: '522', creditCode: '219' };
  }

  // 10. تصاريح ورسوم حكومية
  if (/(?:^|\s)(?:تصاريح|تصريح|رسوم حكوميه|رخصه|بلديه)(?:\s|$)/.test(text)) {
    return { mainCategory: 'مصاريف إدارية', debitCode: '515', creditCode: '219' };
  }

  // 11. ضيافة وبوفيه وقرطاسية
  if (/(?:^|\s)(?:ضيافه|قرطاسيه|ورق|طباعه|اقلام|تصوير|دفاتر|اختام|بريد|انترنت اداري)(?:\s|$)/.test(text)) {
    return { mainCategory: 'مصاريف إدارية', debitCode: '525', creditCode: '219' };
  }

  // 12. تسويق ومناقصات
  if (/(?:^|\s)(?:تسويق|اعلان|اعلانات|مناقصه|مناقصات)(?:\s|$)/.test(text)) {
    return { mainCategory: 'مصاريف إدارية', debitCode: '526', creditCode: '219' };
  }

  // 13. مصاريف بنكية وعمولات تحويل
  if (/(?:^|\s)(?:عموله تحويل|مصاريف بنكيه|رسوم بنكيه)(?:\s|$)/.test(text)) {
    return { mainCategory: 'مصاريف إدارية', debitCode: '523', creditCode: '129', fallbackCreditCode: '219' };
  }

  // 14. مواد بناء وخامات
  if (/(?:^|\s)(?:اسمنت|رمل|سن|بحص|حديد|طوب|بلوك|بلك|جبس|معجون|دهان|دهانات|بستله|سيراميك|بورسلين|رخام|عزل|عازل|مواسير|سباكه|كابلات|خشب|خرسانه|خامات|مواد بناء)(?:\s|$)/.test(text)) {
    return { mainCategory: 'مواد إنشائية', debitCode: '511', creditCode: '211' };
  }

  // 15. الافتراضي
  return { mainCategory: 'مصاريف تشغيل عامة', debitCode: '518', creditCode: '219', fallbackDebitCode: '511', fallbackCreditCode: '211' };
}

export function classifyExpenseWithHistory({
  description = '',
  mainCategory = '',
  creditorAccount = '',
  paymentAccount = '',
  paymentMethod = '',
  isPaid = false,
  payeeName = '',
  accounts = [],
  historicalExpenses = [],
  materialItems = [],
} = {}) {
  const desc = String(description || '').trim();
  const explicitMethodRaw = String(paymentMethod || '').trim();
  const normDescAndMethod = normalizeAccountingText(`${desc} ${explicitMethodRaw}`);

  const hasCustody = /(?:^|\s)(?:عهده|من العهده)(?:\s|$)/.test(normDescAndMethod);
  let explicitBankCode = null;
  if (/الراجحي|راجحي/.test(normDescAndMethod)) explicitBankCode = '1291';
  else if (/الرياض/.test(normDescAndMethod) && /بنك|حساب|تحويل/.test(normDescAndMethod)) explicitBankCode = '1292';
  else if (/تحويل بنكي|بنكي|عبر البنك|من البنك/.test(normDescAndMethod)) explicitBankCode = '129';

  const cashDetected =
    isPaid === true ||
    /^(?:كاش|نقدي|نقدا)$/.test(normalizeAccountingText(explicitMethodRaw)) ||
    /(?:دفعنا تمنه|صرفنا تمنه|دفعنا كاش|سددنا كاش|(?:^|\s)كاش(?:\s|$)|(?:^|\s)نقدا(?:\s|$))/.test(normDescAndMethod);

  const finalPaymentMethod = hasCustody
    ? 'عهدة'
    : explicitBankCode
      ? 'تحويل بنكي'
      : cashDetected
        ? 'كاش'
        : (explicitMethodRaw || 'آجل');
  const finalIsPaid = !hasCustody && !explicitBankCode && cashDetected;

  const explicitDebitAcc = creditorAccount ? resolveAccountFromChart(creditorAccount, accounts) : null;
  const explicitCreditAcc = paymentAccount ? resolveAccountFromChart(paymentAccount, accounts) : null;

  // Priority 1: Match against historical company expenses
  let historyWinner = null;
  if (Array.isArray(historicalExpenses) && historicalExpenses.length > 0 && desc) {
    const votes = new Map();
    for (const row of historicalExpenses) {
      if (isHistoricalFixtureNoise(row)) continue;
      const score = scoreDescriptionSimilarity(desc, row.description);
      if (score < 0.45) continue;

      const histDebit = resolveAccountFromChart(row.creditor_account, accounts);
      const histCredit = resolveAccountFromChart(row.payment_account, accounts);
      if (!histDebit && !histCredit) continue;

      const catKey = String(row.main_category || '').trim() || 'مصاريف تشغيل عامة';
      const drKey = histDebit?.code || histDebit?.label || '';
      const crKey = histCredit?.code || histCredit?.label || '';
      const voteKey = `${catKey}||${drKey}||${crKey}`;
      const existing = votes.get(voteKey) || {
        weight: 0,
        bestScore: 0,
        count: 0,
        mainCategory: catKey,
        debitAcc: histDebit,
        creditAcc: histCredit,
        sample: row.description,
      };
      existing.weight += score;
      existing.count += 1;
      if (score > existing.bestScore) {
        existing.bestScore = score;
        existing.sample = row.description;
      }
      votes.set(voteKey, existing);
    }

    if (votes.size > 0) {
      historyWinner = [...votes.values()].sort((a, b) => {
        if (Math.abs(b.weight - a.weight) > 0.05) return b.weight - a.weight;
        return b.bestScore - a.bestScore;
      })[0];
    }
  }

  // Priority 2: Match against material_items catalog
  let materialWinner = null;
  if (!historyWinner && Array.isArray(materialItems) && materialItems.length > 0 && desc) {
    let bestMat = null;
    let bestScore = 0;
    const normDesc = normalizeAccountingText(desc);
    for (const item of materialItems) {
      const code = toWesternDigits(String(item?.item_code || '')).toLowerCase();
      if (code && normDesc.includes(code)) {
        bestMat = item;
        bestScore = 1.0;
        break;
      }
      const score = scoreDescriptionSimilarity(desc, `${item?.item_name || ''} ${item?.main_category || ''}`);
      if (score >= 0.5 && score > bestScore) {
        bestScore = score;
        bestMat = item;
      }
    }
    if (bestMat) {
      materialWinner = {
        mainCategory: 'مواد إنشائية',
        debitAcc: findAccountByCodes(accounts, '511', '518'),
        creditAcc: findAccountByCodes(accounts, '211', '219'),
        sample: bestMat.item_name || bestMat.item_code,
      };
    }
  }

  // Priority 3: Domain rule mapped to real chart of accounts
  const domain = applyDomainRule(desc);
  const domainDebit = findAccountByCodes(accounts, domain.debitCode, domain.fallbackDebitCode, '511', '518');
  const domainCredit = findAccountByCodes(
    accounts,
    payeeName && domain.debitCode === '511' ? '211' : domain.creditCode,
    domain.fallbackCreditCode,
    '219',
    '211',
    '122'
  );

  let chosenCategory = String(mainCategory || '').trim();
  let debitAcc = explicitDebitAcc;
  let creditAcc = explicitCreditAcc;
  let source = explicitDebitAcc || explicitCreditAcc ? 'explicit' : 'domain_rule';
  let matchedSample = null;

  if (historyWinner) {
    if (!chosenCategory) chosenCategory = historyWinner.mainCategory;
    if (!debitAcc) debitAcc = historyWinner.debitAcc || domainDebit;
    if (!creditAcc) creditAcc = historyWinner.creditAcc || domainCredit;
    if (source !== 'explicit') {
      source = 'history';
      matchedSample = historyWinner.sample;
    }
  } else if (materialWinner) {
    if (!chosenCategory) chosenCategory = materialWinner.mainCategory;
    if (!debitAcc) debitAcc = materialWinner.debitAcc || domainDebit;
    if (!creditAcc) creditAcc = materialWinner.creditAcc || domainCredit;
    if (source !== 'explicit') {
      source = 'material_catalog';
      matchedSample = materialWinner.sample;
    }
  } else {
    if (!chosenCategory) chosenCategory = domain.mainCategory;
    if (!debitAcc) debitAcc = domainDebit;
    if (!creditAcc) creditAcc = domainCredit;
  }

  // Funding overrides (custody 125 or bank 129x) when caller did not lock paymentAccount explicitly
  if (!explicitCreditAcc) {
    if (hasCustody) {
      creditAcc = findAccountByCodes(accounts, '125', '219', '122') || creditAcc;
    } else if (explicitBankCode) {
      creditAcc = findAccountByCodes(accounts, explicitBankCode, '129', '122') || creditAcc;
    }
  }

  // Last-resort fallbacks so labels/IDs stay valid if company chart is sparse
  if (!debitAcc && Array.isArray(accounts) && accounts.length > 0) {
    debitAcc =
      findAccountByCodes(accounts, '511', '518', '512') ||
      makeAccountResult(accounts.find(a => String(a?.code || '').startsWith('5')) || accounts[0]);
  }
  if (!creditAcc && Array.isArray(accounts) && accounts.length > 0) {
    creditAcc =
      findAccountByCodes(accounts, '219', '211', '122') ||
      makeAccountResult(accounts.find(a => String(a?.code || '').startsWith('2')) || accounts[accounts.length - 1]);
  }

  const creditorLabel = debitAcc?.label || String(creditorAccount || '').trim() || '511 - تكلفة مواد وخامات مباشرة';
  const paymentLabel = creditAcc?.label || String(paymentAccount || '').trim() || '219 - التزامات اخرى';

  return {
    mainCategory: chosenCategory || 'مصاريف تشغيل عامة',
    creditorAccount: creditorLabel,
    paymentAccount: paymentLabel,
    debitAcc,
    creditAcc,
    paymentMethod: finalPaymentMethod,
    isPaid: finalIsPaid,
    source,
    matchedSample,
  };
}

export function resolveLaborAccounts(accounts = [], { debitAccount = '', creditAccount = '', paymentMethod = '' } = {}) {
  const explicitDr = debitAccount ? resolveAccountFromChart(debitAccount, accounts) : null;
  const explicitCr = creditAccount ? resolveAccountFromChart(creditAccount, accounts) : null;

  const wantsCash = /(?:كاش|نقدي|نقدا|خزينه|خزنه)/u.test(normalizeAccountingText(paymentMethod));
  const debitAcc = explicitDr || findAccountByCodes(accounts, '512', '521', '511');
  const creditAcc =
    explicitCr ||
    (wantsCash
      ? findAccountByCodes(accounts, '122', '216')
      : findAccountByCodes(accounts, '216', '122'));

  return {
    debitAcc,
    creditAcc,
    debitLabel: debitAcc?.label || '512 - أجور ومرتبات عمالة الموقع',
    creditLabel: creditAcc?.label || (wantsCash ? '122 - الخزينة الرئيسية' : '216 - رواتب وأجور مستحقة'),
  };
}

export function resolvePaymentVoucherAccounts(
  accounts = [],
  { partnerType = '', payeeName = '', description = '', debitAccount = '', creditAccount = '', paymentMethod = '' } = {}
) {
  const explicitDr = debitAccount ? resolveAccountFromChart(debitAccount, accounts) : null;
  const explicitCr = creditAccount ? resolveAccountFromChart(creditAccount, accounts) : null;

  const normMethod = normalizeAccountingText(paymentMethod);
  const normDesc = normalizeAccountingText(`${description || ''} ${payeeName || ''}`);

  // 1) الدائن (مصدر السداد): الخزينة 122 افتراضياً، أو بنك 129/1291/1292، أو عهدة 125
  let creditAcc = explicitCr;
  if (!creditAcc) {
    if (/الراجحي|راجحي/.test(`${normMethod} ${normDesc}`)) {
      creditAcc = findAccountByCodes(accounts, '1291', '129', '122');
    } else if (/الرياض/.test(normMethod) && /بنك|تحويل/.test(normMethod)) {
      creditAcc = findAccountByCodes(accounts, '1292', '129', '122');
    } else if (/تحويل بنكي|بنكي|شيك|شبكه|مدي/.test(normMethod) || /تحويل بنكي|من البنك|شيك/.test(normDesc)) {
      creditAcc = findAccountByCodes(accounts, '129', '1291', '122');
    } else if (/^عهده$/.test(normMethod) || /من العهده/.test(normDesc)) {
      creditAcc = findAccountByCodes(accounts, '125', '122');
    } else {
      creditAcc =
        findAccountByCodes(accounts, '122') ||
        accounts
          .filter(a => a?.id && a?.name && /خزين|صندوق|نقد/.test(a.name))
          .map(a => makeAccountResult(a))[0] ||
        null;
    }
  }

  // 2) المدين (حساب المستفيد/الالتزام): 216 للعمالة (مطابق لجدول payment_vouchers الفعلي)، 212 للمقاولين، 211 للموردين، 125 للعهدة
  const isPaidFromCustody = /^عهده$/.test(normMethod) || /من العهده/.test(normDesc);
  const isCustodyTarget = !isPaidFromCustody && /(?:^|\s)(?:عهده|عهد)(?:\s|$)/.test(normalizeAccountingText(description));
  const isAdvance = /(?:^|\s)(?:سلفه|سلف)(?:\s|$)/.test(normDesc);
  const normType = normalizeAccountingText(partnerType);
  const isWorker =
    normType.includes('عامل') ||
    normType.includes('موظف') ||
    /(?:عامل|عمال|عماله|فني|صنايعي|يوميه|اجور|رواتب)/.test(normDesc);
  const isContractor = normType.includes('مقاول') || /(?:مقاول|باطن|مستخلص)/.test(normDesc);
  const isSupplier = normType.includes('مورد') || /(?:مورد|خامات)/.test(normDesc);

  let debitAcc = explicitDr;
  if (!debitAcc) {
    if (isCustodyTarget) {
      debitAcc = findAccountByCodes(accounts, '125', '219', '216');
    } else if (isAdvance) {
      debitAcc = findAccountByCodes(accounts, '127', '128', '216', '512');
    } else if (isContractor) {
      debitAcc = findAccountByCodes(accounts, '212', '219', '512');
    } else if (isSupplier) {
      debitAcc = findAccountByCodes(accounts, '211', '219', '511');
    } else if (isWorker) {
      debitAcc = findAccountByCodes(accounts, '216', '512', '219');
    } else {
      debitAcc = findAccountByCodes(accounts, '219', '216', '512');
    }
  }

  return {
    debitAcc,
    creditAcc,
    debitLabel: debitAcc?.label || (isContractor ? '212 - التزام مقاولي الباطن' : isSupplier ? '211 - الموردين' : '216 - رواتب وأجور مستحقة'),
    creditLabel: creditAcc?.label || '122 - الخزينة الرئيسية',
  };
}

export function buildAccountingContextSummary(accounts = [], historicalExpenses = [], materialItems = []) {
  const lines = [];

  if (Array.isArray(accounts) && accounts.length > 0) {
    const relevant = accounts.filter(a => {
      const code = String(a?.code || '').trim();
      return code.length >= 3 && /^(?:111|122|125|126|127|128|129|211|212|216|218|219|51|52)/.test(code);
    });
    if (relevant.length > 0) {
      lines.push(
        '📊 دليل حسابات الشركة النشطة (استخدم الكود والاسم المطابق بالظبط):',
        relevant.slice(0, 35).map(a => `• ${String(a.code).trim()} - ${String(a.name).trim()}`).join('\n')
      );
    }
  }

  if (Array.isArray(historicalExpenses) && historicalExpenses.length > 0) {
    const grouped = new Map();
    for (const row of historicalExpenses) {
      if (isHistoricalFixtureNoise(row)) continue;
      const dr = resolveAccountFromChart(row.creditor_account, accounts)?.label || row.creditor_account;
      const cr = resolveAccountFromChart(row.payment_account, accounts)?.label || row.payment_account;
      if (!dr || !cr) continue;
      const key = `${row.main_category || 'عام'}|${dr}|${cr}`;
      const cur = grouped.get(key) || { count: 0, cat: row.main_category || 'عام', dr, cr, samples: [] };
      cur.count += 1;
      if (cur.samples.length < 2 && !cur.samples.includes(row.description)) {
        cur.samples.push(String(row.description).trim().slice(0, 40));
      }
      grouped.set(key, cur);
    }
    const topRules = [...grouped.values()].sort((a, b) => b.count - a.count).slice(0, 12);
    if (topRules.length > 0) {
      lines.push(
        '',
        '📚 منطق الأصناف والقيود التاريخي المعتمد في هذه الشركة (أمثلة → تصنيف | مدين / دائن):',
        ...topRules.map(r => `• «${r.samples.join('، ')}» ← [${r.cat}] مدين: ${r.dr} | دائن: ${r.cr}`)
      );
    }
  }

  if (Array.isArray(materialItems) && materialItems.length > 0) {
    const sampleItems = materialItems
      .filter(m => m?.item_name)
      .slice(0, 15)
      .map(m => `${m.item_code || 'MAT'}: ${m.item_name}`);
    if (sampleItems.length > 0) {
      lines.push('', `📦 نماذج أصناف الخامات المسجلة (تُوجّه غالباً إلى 511 / 211): ${sampleItems.join(' | ')}`);
    }
  }

  const text = lines.join('\n').trim();
  return text.length > 1800 ? text.slice(0, 1790) + '...' : text;
}
