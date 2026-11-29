/**
 * app/requests-handovers/record_items.ts
 * منطق بنود الركوست / محضر التسليم (أكثر من بند في مستند واحد).
 * دوال نقية بلا React أو Supabase عشان تتختبر بسهولة.
 *
 * التخزين: بتتحفظ داخل meta.items في عمود notes بتاع project_site_visits (بدون تغيير في قاعدة البيانات).
 * الحقول القديمة (boq_id وrequestedQty وapprovedQty وunit وcompletionPct) بتفضل موجودة كملخص للبنود،
 * فأي شاشة أو تقرير بيقرأ الحقول القديمة يفضل شغال.
 */

export interface RecordItem {
  /** معرّف محلي للصف في الواجهة (مش بيتربط بقاعدة البيانات) */
  key: string;
  /** معرّف بند المقايسة، أو null لو بند يدوي */
  boqId: string | null;
  name: string;
  unit: string;
  requestedQty: number;
  approvedQty: number;
  completionPct: number;
}

export interface ItemsSummary {
  boqItemName: string;
  requestedQty: number;
  approvedQty: number;
  unit: string;
  completionPct: number;
}

const MAX_ITEMS = 200;

function num(v: unknown, fallback = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

export function clampPct(v: unknown): number {
  return Math.min(100, Math.max(0, num(v, 0)));
}

export function makeItemKey(seed?: string | number): string {
  return `it-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}${seed ?? ''}`;
}

/** تنضيف قائمة بنود جاية من meta أو من الفورم */
export function normalizeItems(raw: unknown): RecordItem[] {
  if (!Array.isArray(raw)) return [];
  const out: RecordItem[] = [];
  const seenBoq = new Set<string>();
  for (const r of raw.slice(0, MAX_ITEMS)) {
    if (!r || typeof r !== 'object') continue;
    const o = r as Record<string, unknown>;
    const name = String(o.name ?? '').trim();
    if (!name) continue;
    const boqId = o.boqId ? String(o.boqId) : null;
    if (boqId) {
      if (seenBoq.has(boqId)) continue;
      seenBoq.add(boqId);
    }
    out.push({
      key: o.key ? String(o.key) : makeItemKey(out.length),
      boqId,
      name,
      unit: String(o.unit ?? '').trim() || 'مقطوعية',
      requestedQty: Math.max(0, num(o.requestedQty, 0)),
      approvedQty: Math.max(0, num(o.approvedQty, 0)),
      completionPct: clampPct(o.completionPct),
    });
  }
  return out;
}

/** بند واحد من سجل قديم (قبل دعم تعدد البنود) */
export function itemFromLegacy(args: {
  boqId?: string | null;
  name?: string | null;
  unit?: string | null;
  requestedQty?: number;
  approvedQty?: number;
  completionPct?: number;
}): RecordItem[] {
  if (!args.boqId) return [];
  return normalizeItems([
    {
      key: `legacy-${args.boqId}`,
      boqId: args.boqId,
      name: args.name || 'بند مقايسة',
      unit: args.unit || 'مقطوعية',
      requestedQty: args.requestedQty ?? 0,
      approvedQty: args.approvedQty ?? 0,
      completionPct: args.completionPct ?? 0,
    },
  ]);
}

/** ملخص البنود للحقول القديمة والجداول والتصدير */
export function summarizeItems(items: RecordItem[]): ItemsSummary | null {
  if (!items.length) return null;
  if (items.length === 1) {
    const it = items[0];
    return {
      boqItemName: it.name,
      requestedQty: it.requestedQty,
      approvedQty: it.approvedQty,
      unit: it.unit,
      completionPct: Math.round(it.completionPct),
    };
  }
  const names = items.map((i) => i.name);
  const boqItemName =
    items.length === 2 ? `${names[0]} + ${names[1]}` : `${names[0]} + ${items.length - 1} بنود أخرى`;
  const units = new Set(items.map((i) => i.unit));
  const completionPct = Math.round(items.reduce((s, i) => s + i.completionPct, 0) / items.length);
  if (units.size === 1) {
    return {
      boqItemName,
      requestedQty: round3(items.reduce((s, i) => s + i.requestedQty, 0)),
      approvedQty: round3(items.reduce((s, i) => s + i.approvedQty, 0)),
      unit: items[0].unit,
      completionPct,
    };
  }
  // وحدات مختلفة: الجمع بين وحدات مختلفة بلا معنى، فنعرض عدد البنود المعتمدة من الإجمالي
  return {
    boqItemName,
    requestedQty: items.length,
    approvedQty: items.filter((i) => i.approvedQty > 0).length,
    unit: 'بنود',
    completionPct,
  };
}

/** تطبيق قرار "معتمد بدون ملاحظات" على كل البنود */
export function approveAllItems(items: RecordItem[]): RecordItem[] {
  return items.map((i) => ({ ...i, approvedQty: i.requestedQty, completionPct: 100 }));
}

/** عنوان تلقائي مقترح للمستند حسب البنود المختارة */
export function suggestTitle(kind: 'request' | 'handover', items: RecordItem[]): string {
  if (!items.length) return '';
  const prefix = kind === 'handover' ? 'تسليم' : 'فحص واستلام';
  if (items.length === 1) return `${prefix} بند: ${items[0].name}`;
  // أسماء البنود كلها لو العنوان قصير، وإلا أول بند وبعده "وأخرى" (العنوان بيتعدل يدوياً بعد كده لو حابب)
  const joined = `${prefix} ${items.length} بنود: ${items.map((i) => i.name).join(' + ')}`;
  if (items.length <= 3 && joined.length <= 90) return joined;
  return `${prefix} ${items.length} بنود: ${items[0].name} وأخرى`;
}

/** نص تفصيل البنود (للإكسل) */
export function describeItems(items: RecordItem[]): string {
  return items
    .map((i) => `${i.name} (${i.approvedQty}/${i.requestedQty} ${i.unit} • ${Math.round(i.completionPct)}%)`)
    .join(' | ');
}
