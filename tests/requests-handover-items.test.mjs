import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeItems,
  itemFromLegacy,
  summarizeItems,
  approveAllItems,
  suggestTitle,
  describeItems,
  makeItemKey,
} from '../app/requests-handovers/record_items.ts';

test('normalizeItems: يشيل الأسماء الفاضية والمكرر ويضبط الحدود', () => {
  const n = normalizeItems([
    { boqId: 'a', name: ' دهان ', unit: 'م2', requestedQty: 10, approvedQty: 8, completionPct: 150 },
    { boqId: 'a', name: 'مكرر', requestedQty: 1 },
    { boqId: null, name: 'بند يدوي', requestedQty: -5 },
    { name: '' },
    null,
    5,
  ]);
  assert.equal(n.length, 2);
  assert.equal(n[0].name, 'دهان');
  assert.equal(n[0].completionPct, 100);
  assert.equal(n[1].requestedQty, 0);
  assert.equal(n[1].unit, 'مقطوعية');
  assert.deepEqual(normalizeItems('x'), []);
  assert.equal(normalizeItems(Array.from({ length: 300 }, (_, i) => ({ name: `i${i}` }))).length, 200);
  assert.equal(new Set(normalizeItems(Array.from({ length: 50 }, (_, i) => ({ name: `n${i}` }))).map((i) => i.key)).size, 50);
  assert.notEqual(makeItemKey(), makeItemKey());
});

test('itemFromLegacy: السجل القديم ببند واحد، وبدون boq_id يبقى عام', () => {
  assert.deepEqual(itemFromLegacy({ boqId: null }), []);
  const lg = itemFromLegacy({ boqId: 'b1', name: 'سيراميك', unit: 'م2', requestedQty: 20, approvedQty: 20, completionPct: 100 });
  assert.equal(lg.length, 1);
  assert.equal(lg[0].boqId, 'b1');
  assert.deepEqual(summarizeItems(lg), { boqItemName: 'سيراميك', requestedQty: 20, approvedQty: 20, unit: 'م2', completionPct: 100 });
});

test('summarizeItems: نفس الوحدة تتجمع بدون أخطاء فاصلة عائمة', () => {
  const items = normalizeItems([
    { boqId: '1', name: 'أ', unit: 'م2', requestedQty: 10.1, approvedQty: 5.2, completionPct: 50 },
    { boqId: '2', name: 'ب', unit: 'م2', requestedQty: 20.2, approvedQty: 20.2, completionPct: 100 },
    { boqId: '3', name: 'ج', unit: 'م2', requestedQty: 0.3, approvedQty: 0.1, completionPct: 25 },
  ]);
  const s = summarizeItems(items);
  assert.equal(s.unit, 'م2');
  assert.equal(s.requestedQty, 30.6);
  assert.equal(s.approvedQty, 25.5);
  assert.equal(s.completionPct, 58);
  assert.equal(s.boqItemName, 'أ + 2 بنود أخرى');
  assert.equal(summarizeItems(items.slice(0, 2)).boqItemName, 'أ + ب');
  assert.equal(summarizeItems([]), null);
});

test('summarizeItems: وحدات مختلفة تتعرض كعدد بنود (مفيش جمع بلا معنى)', () => {
  const mixed = normalizeItems([
    { boqId: '1', name: 'أ', unit: 'م2', requestedQty: 10, approvedQty: 10, completionPct: 100 },
    { boqId: '2', name: 'ب', unit: 'متر طولي', requestedQty: 5, approvedQty: 0, completionPct: 0 },
  ]);
  const s = summarizeItems(mixed);
  assert.deepEqual([s.unit, s.requestedQty, s.approvedQty, s.completionPct], ['بنود', 2, 1, 50]);
});

test('approveAllItems: يعتمد الكميات المطلوبة ويدّي 100% بدون تعديل الأصل', () => {
  const mixed = normalizeItems([
    { boqId: '1', name: 'أ', unit: 'م2', requestedQty: 10, approvedQty: 10, completionPct: 100 },
    { boqId: '2', name: 'ب', unit: 'م', requestedQty: 5, approvedQty: 0, completionPct: 0 },
  ]);
  const ap = approveAllItems(mixed);
  assert.deepEqual(ap.map((i) => [i.approvedQty, i.completionPct]), [[10, 100], [5, 100]]);
  assert.equal(mixed[1].approvedQty, 0);
});

test('suggestTitle: عنوان قصير حتى مع أسماء بنود طويلة', () => {
  const one = itemFromLegacy({ boqId: 'b1', name: 'سيراميك' });
  assert.equal(suggestTitle('handover', []), '');
  assert.equal(suggestTitle('request', one), 'فحص واستلام بند: سيراميك');
  const three = normalizeItems([{ name: 'أ' }, { name: 'ب' }, { name: 'ج' }]);
  assert.equal(suggestTitle('handover', three), 'تسليم 3 بنود: أ + ب + ج');
  const longNames = normalizeItems([
    { name: 'أعمال لياسة حوائط داخلية بالمونة الأسمنتية' },
    { name: 'دهان معجون وبوية بلاستيك للحوائط والأسقف' },
    { name: 'أعمال عزل مائي للحمامات والمطابخ' },
  ]);
  const t = suggestTitle('handover', longNames);
  assert.ok(t.length <= 90, t);
  assert.ok(t.endsWith('وأخرى'));
  assert.equal(suggestTitle('handover', normalizeItems(Array.from({ length: 5 }, (_, i) => ({ name: `x${i}` })))), 'تسليم 5 بنود: x0 وأخرى');
});

test('describeItems: نص تفصيل للإكسل', () => {
  const items = normalizeItems([{ boqId: '1', name: 'أ', unit: 'م2', requestedQty: 10, approvedQty: 10, completionPct: 100 }]);
  assert.equal(describeItems(items), 'أ (10/10 م2 • 100%)');
});
