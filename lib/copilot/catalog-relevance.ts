/** Pure catalog presentation rules shared by the server and chat UI. */
export const MAX_COMPOUND_PARTS = 4;
export const DISABLE_COPILOT_MULTI_ITEM_KEY = 'phi_disable_copilot_multi_item_search';
export const DISABLE_COPILOT_PRICE_EXTREMES_KEY = 'phi_disable_copilot_price_extremes_sort';

/** Kill-switch for instant rollback of Batch 7 Item 1 multi-item query splitting. */
export function isCopilotMultiItemSearchDisabled(
  storage?: Pick<Storage, 'getItem'> | null
): boolean {
  if (process.env.NEXT_PUBLIC_DISABLE_COPILOT_MULTI_ITEM_SEARCH === 'true') return true;
  const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
  if (!store) return false;
  try {
    return store.getItem(DISABLE_COPILOT_MULTI_ITEM_KEY) === 'true';
  } catch {
    return false;
  }
}

/** Kill-switch for instant rollback of Batch 7 Item 4 cheapest/most-expensive price sorting. */
export function isCopilotPriceExtremesDisabled(
  storage?: Pick<Storage, 'getItem'> | null
): boolean {
  if (process.env.NEXT_PUBLIC_DISABLE_COPILOT_PRICE_EXTREMES_SORT === 'true') return true;
  const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
  if (!store) return false;
  try {
    return store.getItem(DISABLE_COPILOT_PRICE_EXTREMES_KEY) === 'true';
  } catch {
    return false;
  }
}

/** Detects explicit cheapest/most-expensive price sorting intent from Arabic/English queries. */
export function detectPriceSortIntent(
  rawQuery: string,
  opts: { disabled?: boolean } = {}
): 'price_asc' | 'price_desc' | null {
  const disabled = opts.disabled ?? isCopilotPriceExtremesDisabled();
  if (disabled) return null;
  const text = normalize(rawQuery);
  if (!text) return null;
  if (/(?:^|\s)(?:ارخص|الارخص|اقل\s+سعر|ارخصهم|سعر\s+اقتصادي|cheapest|lowest\s+price)(?:\s|$)/.test(text)) {
    return 'price_asc';
  }
  if (/(?:^|\s)(?:اغلي|الاغلي|اعلي\s+سعر|اغلاهم|most\s+expensive|highest\s+price)(?:\s|$)/.test(text)) {
    return 'price_desc';
  }
  return null;
}

export interface CatalogProductLike {
  id?: string;
  code?: string;
  name?: string;
  category?: string;
  categoryTitle?: string;
  subCategory?: string;
  brand?: string;
  inStock?: boolean;
}

export interface CatalogIntent {
  kind: 'product' | 'policy' | 'contextual' | 'browse' | 'none';
  family: string | null;
  category: string | null;
}

export interface CatalogRelevanceOptions {
  /** A specific requested item's detail may be shown as unavailable, with its order actions disabled. */
  includeUnavailable?: boolean;
  activeProductId?: string;
  contextQuery?: string;
  /** Expanded tokens resolved from the unified store_search_synonyms dictionary on the server. */
  synonymTokens?: readonly string[];
}

const CATEGORY_LABELS: Record<string, string> = {
  electrical: 'الكهرباء والإنارة',
  plumbing: 'السباكة',
  paint: 'الدهانات',
  ceramics: 'السيراميك',
  marble: 'الرخام',
  decor: 'الديكورات',
  smart_home: 'المنزل الذكي',
  low_current: 'أنظمة التيار الخفيف',
  safety_sensors: 'الحساسات وأنظمة الأمان',
  hvac: 'التكييف والتهوية',
  building_materials: 'مواد البناء',
  doors_windows: 'الأبواب والشبابيك',
  appliances: 'الأجهزة المنزلية',
  tools_hardware: 'العدد والأدوات',
};

const normalize = (value: unknown) => String(value ?? '')
  .normalize('NFKC')
  .toLowerCase()
  .replace(/[٠-٩]/g, value => String('٠١٢٣٤٥٦٧٨٩'.indexOf(value)))
  .replace(/[ً-ٰٟـ]/g, '')
  .replace(/[أإآٱ]/g, 'ا')
  .replace(/ة/g, 'ه')
  .replace(/ى/g, 'ي')
  .replace(/[^\p{L}\p{N}]+/gu, ' ')
  .replace(/\s+/g, ' ')
  .trim();

const LOCK = /(?:كالون|كالونات|قفل|اقفال|\block\b|\blocks\b|doorlock)/;
const SMART = /(?:ذكي|ذكيه|سمارت|تاتش|بصمه|بصمات|\bsmart\b|fingerprint|touch|biometric)/;
const HEATER = /(?:سخان|سخانات|\bheater\b|\bheaters\b)/;
const GAS = /(?:غاز|\bgas\b)/;
const CAMERA = /(?:كاميرا|كاميرات|\bcamera\b|\bcameras\b|cctv|مراقب[هة].*(?:فيديو|اطفال)|فيديو.*مراقب[هة])/;
const SENSOR = /(?:حساس|حساسات|\bsensor\b|\bsensors\b|كاشف\s*(?:دخان|حراره|غاز|حركه))/;
export const INDUSTRIAL_SENSOR_PATTERN = /(?:تليميكانيك|telemecanique|سعوي|حثي|حثيه|كهروضوئ|التحليليه|بالموجات فوق الصوتيه|الاقتراب|الضغط الالكترونيه|\bm12\b|\bm18\b|\bm30\b|\bxt\d|\bxs\d|\bxu[mk\d]|\bxmlg|\bvdc\b)/i;
export const SECURITY_SENSOR_PATTERN = /(?:انذار السرقه|حركه|تواجد|كاشف\s*(?:حراره|دخان|غاز)|امان|هانيويل|كوكوم|كيو?ن|شنايدر|\babb\b|\bknx\b|burglar|k-024|cctr1p002|lksrs|hd-3240|cfas-408)/i;
const PLUMBING_SENSOR_PATTERN = /(?:موزع صابون|خلاط حوض|صنبور|rullo pak|mxroi)/i;
const ALARM = /(?:انذار|سرينه|سارينه|كاسر|\balarm\b|\bsiren\b)/;
const CABLE = /(?:كابل|كابلات|اسلاك|(?:^|\s)سلك(?:\s|$)|\bcable\b|\bcables\b|\bwire\b|\bwires\b)/;
const PAINT = /(?:دهان|دهانات|بويه|طلاء|سيلر|\bpaint\b|\bsealer\b)/;
const HVAC = /(?:تكييف|تكييفات|مكيف|تكيف|air condition|\bac\b)/;
const WEATHER_CONTEXT_ONLY = /^(?:الجو|الدنيا|الطقس|الغرفه|المكان)\s+(?:سخن|حر|حار|برد|بارد)(?:\s+(?:جدا|قوي|اوي))?$/;
const LAMP = /(?:لمبه|لمبات|اناره|اضاءه|كشاف|نجف|\blamp\b|\bbulb\b|\blighting\b)/;
const SOCKET = /(?:(?:^|\s)فيش(?:\s|$)|فيشه|بريزه|مقبس|مفاتيح|(?:^|\s)مفتاح(?:\s|$)|\bsocket\b|\bswitch\b)/;
const POLICY = /(?:توصيل|بتوصل|بتشحن|(?:^|\s)(?:شحن|الشحن|دفع|الدفع|كاش|فرع|فروع)(?:\s|$)|محافظات|استلام|ضمان|مرتجع|ارجاع|استبدال|خصم|تفاوض|سعر جمله|\bdelivery\b|\bshipping\b|\bpayment\b|\bcash\b|\bpickup\b|\bbranch\b|\bwarranty\b|\brefund\b|\breturn\b|\bdiscount\b|\bwholesale\b)/;

const STOP = new Set(normalize('عايز عاوز اريد ابغي ممكن لو سمحت عندكم عندك ايه هل في فيه من علي عن مع ولا او ده دا دي انا قولي وريني افضل احسن ارخص اغلي سعر اسعار بكام كام شراء اشتري منتج منتجات تفاصيل مواصفات جنيه جنيها ج ج م ريال لتر لترات قطعه عبوه متر سم ملي حصان حجم سعه عدد كميه of the for a an please show me want need price cheapest expensive best more how much').split(' '));

function meaningfulTokens(query: string): string[] {
  return normalize(query).split(' ').filter(token => token.length >= 2 && !STOP.has(token) && !/^\d+(?:[a-z]+)?$/i.test(token));
}

export function inferCatalogIntent(query: string): CatalogIntent {
  if (WEATHER_CONTEXT_ONLY.test(normalize(query))) return { kind: 'none', family: null, category: null };
  // Common missing-alef typo from the audited conversations, only in a heater-like position.
  const text = normalize(query).replace(/(^|\s)سخن(?=$|\s+(?:غاز|كهربي|كهربائي|كهربا|شمسي|\d))/g, '$1سخان');
  const result = (kind: CatalogIntent['kind'], family: string | null = null, category: string | null = null): CatalogIntent => ({ kind, family, category });
  // Policy questions are answered from approved policy, not by attaching arbitrary stock cards.
  if (POLICY.test(text)) return result('policy');
  if (HEATER.test(text)) return result('product', GAS.test(text) ? 'gas_heater' : 'water_heater', 'appliances');
  if (LOCK.test(text)) return result('product', SMART.test(text) ? 'smart_lock' : 'lock', SMART.test(text) ? 'smart_home' : 'doors_windows');
  if (CABLE.test(text)) return result('product', 'cable', 'electrical');
  if (PAINT.test(text)) return result('product', 'paint', 'paint');
  if (HVAC.test(text)) return result('product', 'air_conditioner', 'hvac');
  if (CAMERA.test(text)) return result('product', 'camera', 'low_current');
  if (SENSOR.test(text)) return result('product', 'sensor', 'safety_sensors');
  if (ALARM.test(text)) return result('product', 'alarm', 'safety_sensors');
  if (/(?:يو بي اس|\bups\b|uninterruptible)/.test(text)) return result('product', 'ups', 'low_current');
  if (/كهرباء/.test(text) && /اناره|اضاءه/.test(text)) return result('product', null, 'electrical');
  if (LAMP.test(text)) return result('product', 'lighting', 'electrical');
  if (SOCKET.test(text)) return result('product', 'socket', 'electrical');
  if (/(?:تامين|تامنلي|تامن لي|امنلي|امن لي|احمي).*(?:شقه|بيت|منزل)|home security/.test(text)) return result('product', 'home_security');

  const categoryTerms: Array<[string, RegExp]> = [
    ['smart_home', /سمارت هوم|البيت الذكي|منزل ذكي|smart home/],
    ['low_current', /تيار خفيف|low current/],
    ['safety_sensors', /انظمه امان|انظمه الامان/],
    ['plumbing', /سباكه|\bplumbing\b/],
    ['electrical', /كهرباء|\belectrical\b/],
    ['ceramics', /سيراميك|بورسلان|بورسلين/],
    ['marble', /رخام|جرانيت|\bmarble\b/],
    ['decor', /ديكور|ديكورات|\bdecor\b/],
    ['building_materials', /مواد بناء|اسمنت|حديد تسليح/],
    ['doors_windows', /ابواب|شبابيك|doors windows/],
    ['tools_hardware', /عدد وادوات|ادوات يدويه|\btools\b/],
  ];
  for (const [category, pattern] of categoryTerms) if (pattern.test(text)) return result('product', null, category);
  if (/^(?:ال)?(?:كتالوج|متجر|منتجات|بضايع|بضائع|catalog|products|browse)(?:\s|$)|عندكم ايه/.test(text)) return result('browse');
  if (!text || meaningfulTokens(text).length === 0 || /^(?:والتاني|والاول|التاني|الاول|دول|ده|دي|طب|طيب|كمان|نفسه|نفس|احسب|زود|خلي|قارن|what about|and the)/.test(text)) return result('contextual');
  return result('none');
}

function matchesFamily(product: CatalogProductLike, family: string): boolean {
  // Product descriptions can mention other recommended items: they are not product identity.
  const identity = normalize(`${product.name || ''} ${product.subCategory || ''}`);
  switch (family) {
    case 'gas_heater': return HEATER.test(identity) && GAS.test(identity);
    case 'water_heater': return HEATER.test(identity);
    case 'smart_lock': return LOCK.test(identity) && SMART.test(identity);
    case 'lock': return LOCK.test(identity);
    case 'cable': return CABLE.test(identity);
    case 'paint': return PAINT.test(identity);
    case 'air_conditioner': return HVAC.test(identity) && !/(?:^|\s)(?:مفتاح|قاطع|بريزه|فيشه)\s+(?:كهرباء\s+)?تكييف/.test(identity);
    case 'camera': return CAMERA.test(identity);
    case 'sensor': return SENSOR.test(identity);
    case 'alarm': return ALARM.test(identity);
    case 'lighting': return LAMP.test(identity);
    case 'socket': return SOCKET.test(identity);
    case 'ups': return /يو بي اس|\bups\b|uninterruptible/.test(identity);
    case 'home_security': return CAMERA.test(identity) || SENSOR.test(identity) || (LOCK.test(identity) && SMART.test(identity));
    default: return false;
  }
}

export function isProductOrderable(product: Pick<CatalogProductLike, 'inStock'>): boolean {
  return product.inStock === true;
}

function matchesUnifiedSynonymTokens(product: CatalogProductLike, synonymTokens?: readonly string[]): boolean {
  if (!Array.isArray(synonymTokens) || synonymTokens.length === 0) return false;
  const identity = normalize(`${product.name || ''} ${product.subCategory || ''} ${product.code || ''} ${product.brand || ''}`);
  if (!identity) return false;
  const words = new Set(identity.split(' ').filter(Boolean));
  return synonymTokens.some((rawTok) => {
    const clean = normalize(rawTok);
    if (!clean || clean.length < 2 || STOP.has(clean)) return false;
    if (clean.includes(' ')) return identity.includes(clean);
    return words.has(clean) || words.has(clean.replace(/^ال/, ''));
  });
}

const COMPOUND_FAMILY_PATTERNS: Array<{ id: string; query: string; rx: RegExp }> = [
  { id: 'gas_heater', query: 'سخان غاز', rx: /(?:سخان(?:ات)?\s+غاز)/ },
  { id: 'water_heater', query: 'سخان', rx: /(?:سخان(?:ات)?(?!\s+غاز))/ },
  { id: 'camera', query: 'كاميرات مراقبة', rx: /(?:كاميرا(?:ت)?\s+مراقب[هة])/ },
  { id: 'camera', query: 'كاميرات', rx: /(?:كاميرا(?:ت)?(?!\s+مراقب[هة]))/ },
  { id: 'sensor', query: 'حساسات أمان ذكية', rx: /(?:حساس(?:ات)?\s+(?:امان(?:\s+ذكيه)?|حركه|دخان|غاز|ذكيه|ذكي))/ },
  { id: 'sensor', query: 'حساسات', rx: /(?:حساس(?:ات)?(?!\s+(?:امان|حركه|دخان|غاز|ذكيه|ذكي)))/ },
  { id: 'smart_lock', query: 'قفل ذكي', rx: /(?:(?:اقفال|قفل|كالون|كالونات)\s*(?:ذكيه|ذكي|سمارت|تاتش|بصمه)|(?:دور\s*لوك|door\s*lock))/ },
  { id: 'alarm', query: 'إنذار', rx: /(?:(?:لوح[هة]|جهاز|وحد[هة])?\s*(?:انذار|سرينه|سارينه)|كاسر)/ },
  { id: 'lock', query: 'قفل', rx: /(?:(?:اقفال|قفل|كالون|كالونات)(?!\s*(?:ذكيه|ذكي|سمارت|تاتش|بصمه)))/ },
  { id: 'air_conditioner', query: 'تكييف', rx: /(?:تكييف(?:ات)?|مكيف(?:ات)?|تكيف)/ },
  { id: 'mixer', query: 'خلاط', rx: /(?:خلاط(?:ات)?)/ },
  { id: 'cable', query: 'سلك', rx: /(?:كابل(?:ات)?|اسلاك|(?:^|\s)سلك(?:\s|$))/ },
  { id: 'paint', query: 'دهان', rx: /(?:دهان(?:ات)?|بويه|سيلر)/ },
  { id: 'lighting', query: 'لمبات', rx: /(?:لمب[هة]|لمبات|اناره|اضاءه|كشاف(?:ات)?|سبوت(?:\s+ليد)?)/ },
  { id: 'socket', query: 'فيشة', rx: /(?:فيش(?:ه)?|بريز[هة]|مفاتيح|(?:^|\s)مفتاح(?:\s|$))/ },
  { id: 'ceramics', query: 'سيراميك', rx: /(?:سيراميك|بورسلان|بورسلين)/ },
  { id: 'drain', query: 'بلاعة', rx: /(?:بلاع[هة]|بالوع[هة]|بيب[هة])/ },
  { id: 'ups', query: 'يو بي اس', rx: /(?:يو\s+بي\s+اس|\bups\b)/ },
];

const COMPOUND_FRAMING_NOISE = /^(?:و\s+)?(?:عايز|عاوز|محتاج|اريد|ممكن|لو\s+سمحت|تامين|تامن|امن|اامن|شقه|الشقه|بيت|البيت|فيلا|الفيلا|منزل|المنزل|عندكم\s+ايه|عندكو\s+ايه|ايه\s+اللي\s+عندكم|في\s+المتجر)(?:\s+|$)/;

function cleanCompoundPart(raw: string): string {
  let s = String(raw || '')
    .replace(/[\u061B\u061F?!.;:"'`()[\]{}]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const stripPrefixB = (text: string) =>
    text.replace(/(?:^|\s)ب(?=(?:كاميرا|حساس|قفل|اقفال|كالون|سلك|لمب|خلاط|تكييف|سيراميك|دهان|مفتاح|انذار))/g, ' ').trim();
  s = stripPrefixB(s);
  // Strip framing words repeatedly from start/end without erasing core product terms.
  for (let i = 0; i < 4; i++) {
    const n = normalize(s);
    if (!n) break;
    const match = n.match(COMPOUND_FRAMING_NOISE);
    if (!match) break;
    const wordsToDrop = match[0].trim().split(' ').filter(Boolean).length;
    s = s.split(/\s+/).slice(wordsToDrop).join(' ').trim();
    s = stripPrefixB(s);
  }
  s = s.replace(/^(?:و(?=\S{2,}))\s*/u, '').trim();
  s = s.replace(/\s+(?:لو\s+سمحت|عندكم\s+إ?يه|عندكو\s+إ?يه|من\s+فضلك|ضروري|دلوقتي)$/u, '').trim();
  return s;
}

function extractFamiliesInOrder(normSegment: string): Array<{ id: string; query: string }> {
  const hits: Array<{ idx: number; id: string; query: string }> = [];
  for (const pat of COMPOUND_FAMILY_PATTERNS) {
    const m = pat.rx.exec(normSegment);
    if (m && !hits.some((h) => h.id === pat.id)) {
      hits.push({ idx: m.index, id: pat.id, query: pat.query });
    }
  }
  hits.sort((a, b) => a.idx - b.idx);
  return hits.map(({ id, query }) => ({ id, query }));
}

/**
 * Splits a multi-item product message into at most `MAX_COMPOUND_PARTS` focused queries.
 * Returns a single-item array when the message asks for one product, a policy, or the flag is disabled.
 */
export function splitCompoundProductQueries(
  query: string,
  opts: { disabled?: boolean } = {}
): { parts: string[]; truncatedCount: number } {
  const raw = String(query || '').trim();
  if (!raw) return { parts: [], truncatedCount: 0 };
  const isDisabled = opts.disabled ?? isCopilotMultiItemSearchDisabled();
  if (isDisabled) return { parts: [raw], truncatedCount: 0 };

  const normFull = normalize(raw);
  if (POLICY.test(normFull)) return { parts: [raw], truncatedCount: 0 };

  const rawChunks = raw
    .split(/[،,+/\n;؛]+/)
    .map(cleanCompoundPart)
    .filter((c) => meaningfulTokens(c).length > 0);

  const collected: Array<{ key: string; query: string }> = [];
  const pushPart = (q: string) => {
    const cleaned = cleanCompoundPart(q);
    if (!cleaned || WEATHER_CONTEXT_ONLY.test(normalize(cleaned)) || meaningfulTokens(cleaned).length === 0) return;
    const fams = extractFamiliesInOrder(normalize(cleaned));
    const key = fams.length === 1 ? `fam:${fams[0].id}` : `txt:${normalize(cleaned)}`;
    if (!collected.some((item) => item.key === key)) {
      collected.push({ key, query: cleaned });
    }
  };

  for (const chunk of rawChunks.length > 0 ? rawChunks : [cleanCompoundPart(raw)]) {
    const normChunk = normalize(chunk);
    const fams = extractFamiliesInOrder(normChunk);
    if (fams.length >= 2) {
      for (const fam of fams) {
        pushPart(fam.query);
      }
      continue;
    }
    const conjSplit = chunk
      .split(/\s+و(?=[\p{L}\p{N}]{2,})/u)
      .map(cleanCompoundPart)
      .filter((c) => meaningfulTokens(c).length > 0);
    if (conjSplit.length >= 2 && !/(?:بانيو|دش|كهرباء|اناره|عدد|ادوات|توريد|تركيب)/.test(normChunk)) {
      for (const sub of conjSplit) pushPart(sub);
    } else if (rawChunks.length >= 2) {
      pushPart(chunk);
    } else if (fams.length === 1) {
      pushPart(chunk);
    }
  }

  if (collected.length <= 1) {
    return { parts: [raw], truncatedCount: 0 };
  }

  const allParts = collected.map((c) => c.query);
  return {
    parts: allParts.slice(0, MAX_COMPOUND_PARTS),
    truncatedCount: Math.max(0, allParts.length - MAX_COMPOUND_PARTS),
  };
}

function isRelevantSingleQuery(
  product: CatalogProductLike,
  query: string,
  options: Pick<CatalogRelevanceOptions, 'synonymTokens'> = {}
): boolean {
  const intent = inferCatalogIntent(query);
  if (intent.kind === 'policy' || intent.kind === 'contextual') return false;
  if (intent.kind === 'browse') return true;
  if (intent.family) return matchesFamily(product, intent.family);
  if (intent.category) return product.category === intent.category;
  const code = normalize(product.code);
  const normalizedQuery = normalize(query);
  if (code && (code === normalizedQuery || normalizedQuery.split(' ').filter(Boolean).join('').includes(code.replace(/\s/g, '')))) return true;
  if (matchesUnifiedSynonymTokens(product, options.synonymTokens)) return true;
  const tokens = meaningfulTokens(query);
  if (tokens.length === 0) return false;
  const identity = normalize(`${product.name || ''} ${product.code || ''} ${product.brand || ''}`);
  const words = identity.split(' ');
  return tokens.some(token => words.includes(token) || words.includes(token.replace(/^ال/, '')));
}

export function isRelevantCatalogProduct(
  product: CatalogProductLike,
  query: string,
  options: Pick<CatalogRelevanceOptions, 'synonymTokens'> = {}
): boolean {
  const split = splitCompoundProductQueries(query);
  if (split.parts.length >= 2) {
    return split.parts.some(sub => isRelevantSingleQuery(product, sub, options));
  }
  return isRelevantSingleQuery(product, query, options);
}

export function scoreCatalogProduct(
  product: CatalogProductLike,
  query: string,
  options: Pick<CatalogRelevanceOptions, 'synonymTokens'> = {}
): number {
  if (!isRelevantCatalogProduct(product, query, options)) return 0;
  const identity = normalize(`${product.name || ''} ${product.subCategory || ''} ${product.code || ''} ${product.brand || ''}`);
  const words = new Set(identity.split(' '));
  const literalMatched = meaningfulTokens(query).filter(token => words.has(token) || words.has(token.replace(/^ال/, ''))).length;
  const synMatched = Array.isArray(options.synonymTokens)
    ? options.synonymTokens.filter((rawTok) => {
        const clean = normalize(rawTok);
        if (!clean || clean.length < 2 || STOP.has(clean)) return false;
        return clean.includes(' ') ? identity.includes(clean) : (words.has(clean) || words.has(clean.replace(/^ال/, '')));
      }).length
    : 0;
  let bias = 0;
  if (SENSOR.test(normalize(query)) && !/(?:تليميكانيك|صناعي|حثي|سعوي|كهروضوئ|telemecanique|industrial)/i.test(normalize(query))) {
    if (SECURITY_SENSOR_PATTERN.test(identity)) bias += 40;
    if (INDUSTRIAL_SENSOR_PATTERN.test(identity) || PLUMBING_SENSOR_PATTERN.test(identity)) bias -= 50;
  }
  return 10 + literalMatched * 3 + Math.min(3, synMatched) * 2 + (normalize(product.code) === normalize(query) ? 100 : 0) + bias;
}

export function filterRelevantCatalogProducts<T extends CatalogProductLike>(
  products: readonly T[],
  query: string,
  options: CatalogRelevanceOptions = {}
): T[] {
  const intent = inferCatalogIntent(query);
  if (intent.kind === 'policy') return [];
  const effectiveQuery = intent.kind === 'contextual' && options.contextQuery ? options.contextQuery : query;
  const seen = new Set<string>();
  return products.filter(product => {
    if (!options.includeUnavailable && !isProductOrderable(product)) return false;
    if (product.id && seen.has(product.id)) return false;
    const relevant = intent.kind === 'contextual' && Boolean(options.activeProductId) && product.id === options.activeProductId
      ? true
      : isRelevantCatalogProduct(product, effectiveQuery, { synonymTokens: options.synonymTokens });
    if (relevant && product.id) seen.add(product.id);
    return relevant;
  });
}

/** Translate known internal category keys only; model and SKU identifiers remain verbatim. */
export function toCustomerDisplayText(value: unknown): string {
  let text = String(value ?? '').normalize('NFKC');
  for (const [slug, label] of Object.entries(CATEGORY_LABELS)) {
    const escaped = slug.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    text = text.replace(new RegExp(`(?<![A-Za-z0-9_-])${escaped}(?![A-Za-z0-9_-])`, 'gi'), label);
  }
  return text
    .replace(/```(?:[a-z]+)?\s*([\s\S]*?)```/gi, '$1')
    .replace(/`+/g, '')
    .replace(/^\s*#{1,6}\s+/gm, '')
    .replace(/^\s*[-*]\s+/gm, '• ')
    .trim();
}
