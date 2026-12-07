// قوالب واقتراحات ذكية لإضافة المشاريع الجديدة من بيانات المشاريع المسجلة فعلياً في نفس الشركة.
// يجمع النماذج (AM / AE / C ...)، المساحات المتشابهة، العميل، قيمة التعاقد، الميزانية، والمهندسين.

function cleanText(v) {
  return typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '';
}

function normalizeModelKey(v) {
  return cleanText(v)
    .toLowerCase()
    .replace(/[\u064b-\u065f\u0670\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/\s+/g, '');
}

function posNum(v) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function fmtNum(n) {
  return Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 });
}

function uniqueValues(list, limit = 6) {
  const seen = new Set();
  const out = [];
  for (const raw of list) {
    const val = cleanText(raw);
    if (!val) continue;
    const key = normalizeModelKey(val);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(val);
    if (out.length >= limit) break;
  }
  return out;
}

/**
 * استخراج قائمة النماذج المسجلة (unit_type) مرتبة حسب الأكثر استخداماً.
 */
export function extractModelOptions(projects = [], limit = 8) {
  const counts = new Map();
  for (const p of projects || []) {
    const label = cleanText(p?.unit_type);
    if (!label) continue;
    const key = normalizeModelKey(label);
    const cur = counts.get(key) || { label, count: 0 };
    cur.count += 1;
    counts.set(key, cur);
  }
  return [...counts.values()]
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'ar'))
    .slice(0, limit)
    .map((x) => x.label);
}

/**
 * استخراج قوالب جاهزة لمشاريع مشابهة بنفس النموذج (أو كل المشاريع عند عدم التحديد).
 * تُدمج القوالب المتطابقة تماماً في المساحة والتعاقد والميزانية والعميل حتى لا تتكرر الأزرار.
 */
export function buildModelTemplates(projects = [], unitType = '', limit = 6) {
  const targetKey = normalizeModelKey(unitType);
  const pool = (projects || []).filter((p) => {
    if (!targetKey) return Boolean(cleanText(p?.unit_type) || posNum(p?.unit_area));
    return normalizeModelKey(p?.unit_type) === targetKey;
  });

  // نرتب الأحدث والأكثر اكتمالاً للبيانات أولاً
  const scored = pool.map((p, idx) => {
    const area = posNum(p?.unit_area);
    const contract = posNum(p?.contract_value);
    const client = cleanText(p?.client_name);
    const manager = cleanText(p?.project_manager);
    const engineer = cleanText(p?.engineer_in_charge);
    const location = cleanText(p?.location_address);
    const completeness =
      (area ? 3 : 0) +
      (contract ? 3 : 0) +
      (client ? 2 : 0) +
      (manager ? 1 : 0) +
      (engineer ? 1 : 0) +
      (location ? 1 : 0);
    return { p, idx, completeness };
  });

  scored.sort((a, b) => b.completeness - a.completeness || a.idx - b.idx);

  const bySignature = new Map();
  for (const { p } of scored) {
    const area = posNum(p?.unit_area);
    const contract = posNum(p?.contract_value);
    const down = posNum(p?.down_payment);
    const client = cleanText(p?.client_name);
    const manager = cleanText(p?.project_manager);
    const engineer = cleanText(p?.engineer_in_charge);
    const engineerPhone = cleanText(p?.engineer_phone);
    const location = cleanText(p?.location_address);
    const status = cleanText(p?.status);
    const stage = cleanText(p?.current_stage);
    const sourceName = cleanText(p?.Property || p?.project_name || p?.project_code) || 'مشروع سابق';

    if (!area && !contract && !client && !manager && !location) continue;

    const sig = [
      area ?? '',
      contract ?? '',
      normalizeModelKey(client),
      normalizeModelKey(location),
    ].join('|');

    const existing = bySignature.get(sig);
    if (existing) {
      existing.matchCount += 1;
      continue;
    }

    const values = {
      ...(cleanText(p?.unit_type) ? { unit_type: cleanText(p?.unit_type) } : {}),
      ...(area ? { unit_area: area } : {}),
      ...(client ? { client_name: client } : {}),
      ...(contract ? { contract_value: contract } : {}),
      ...(down ? { down_payment: down } : {}),
      ...(manager ? { project_manager: manager } : {}),
      ...(engineer ? { engineer_in_charge: engineer } : {}),
      ...(engineerPhone ? { engineer_phone: engineerPhone } : {}),
      ...(location ? { location_address: location } : {}),
      ...(status ? { status } : {}),
      ...(stage ? { current_stage: stage } : {}),
    };

    const parts = [];
    if (area) parts.push(`${fmtNum(area)} م²`);
    if (contract) parts.push(`تعاقد ${fmtNum(contract)}`);
    if (!contract && manager) parts.push(manager);

    const shortSummary = parts.join(' · ') || client || sourceName;
    const label = `📋 ${sourceName} (${shortSummary})`.slice(0, 62);

    bySignature.set(sig, {
      id: p?.id || `tpl-${bySignature.size + 1}`,
      sourceName,
      unitType: cleanText(p?.unit_type),
      matchCount: 1,
      label,
      shortSummary,
      values,
    });

    if (bySignature.size >= limit) break;
  }

  return [...bySignature.values()];
}

/**
 * اقتراحات ذكية لحقل واحد أثناء الإدخال اليدوي (مساحات متشابهة لنفس النموذج، عملاء، مديرين، مهندسين، مواقع).
 */
export function buildFieldSuggestions(projects = [], fieldKey = '', unitType = '', limit = 5) {
  const targetKey = normalizeModelKey(unitType);
  const sameModel = targetKey
    ? (projects || []).filter((p) => normalizeModelKey(p?.unit_type) === targetKey)
    : [];
  const orderedPool = [...sameModel, ...(projects || [])];

  if (fieldKey === 'unit_type') {
    return extractModelOptions(projects, limit);
  }
  if (fieldKey === 'unit_area' || fieldKey === 'contract_value') {
    const seen = new Set();
    const out = [];
    for (const p of orderedPool) {
      const n = posNum(p?.[fieldKey]);
      if (!n) continue;
      const key = String(n);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(key);
      if (out.length >= limit) break;
    }
    return out;
  }
  if (['client_name', 'project_manager', 'engineer_in_charge', 'location_address'].includes(fieldKey)) {
    return uniqueValues(orderedPool.map((p) => p?.[fieldKey]), limit);
  }
  return [];
}

export function formatTemplateDetails(tpl, index) {
  const v = tpl.values || {};
  const bits = [];
  if (v.unit_area) bits.push(`مساحة ${fmtNum(v.unit_area)} م²`);
  if (v.contract_value) bits.push(`تعاقد ${fmtNum(v.contract_value)}`);
  if (v.client_name) bits.push(`عميل: ${v.client_name}`);
  if (v.project_manager) bits.push(`مدير: ${v.project_manager}`);
  if (v.engineer_in_charge) bits.push(`مهندس: ${v.engineer_in_charge}`);
  if (v.location_address) bits.push(`موقع: ${v.location_address}`);
  const repeatNote = tpl.matchCount > 1 ? ` (مطابق لـ ${tpl.matchCount} فلل)` : '';
  return `${index}) ${tpl.sourceName}${repeatNote}\n   ${bits.join(' · ')}`;
}
