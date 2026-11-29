import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BOQ_STATUS,
  boqStatusAfterRecord,
  computeProjectProgress,
  stageNameFromItem,
} from '../app/requests-handovers/progress_sync.ts';

const A = 'معتمد (Code A)';
const B = 'معتمد بملاحظات (Code B)';
const C = 'مرفوض / إعادة تسليم (Code C)';
const P = 'تحت الفحص';

test('تسليم معتمد (A أو B): البند انتهى وإنجازه 100% حتى لو المدخل أقل', () => {
  for (const decision of [A, B]) {
    assert.deepEqual(
      boqStatusAfterRecord({ kind: 'handover', decision, completionPct: 60, currentStatus: 'تحت التنفيذ' }),
      { status: 'انتهى', completionPct: 100 }
    );
  }
});

test('تسليم تحت الفحص: قيد التسليم بدون تغيير نسبة الإنجاز، ولا ينزّل بند انتهى', () => {
  assert.deepEqual(
    boqStatusAfterRecord({ kind: 'handover', decision: P, completionPct: 100, currentStatus: 'تحت التنفيذ' }),
    { status: 'قيد التسليم', completionPct: null }
  );
  assert.equal(boqStatusAfterRecord({ kind: 'handover', decision: P, completionPct: 100, currentStatus: 'انتهى' }), null);
});

test('تسليم مرفوض (Code C): لا تغيير', () => {
  assert.equal(boqStatusAfterRecord({ kind: 'handover', decision: C, completionPct: 100 }), null);
});

test('ركوست فحص واستلام معتمد: انتهى لو 100% وإلا تحت التنفيذ بنسبته؛ غير المعتمد لا يغيّر', () => {
  assert.deepEqual(boqStatusAfterRecord({ kind: 'request', decision: A, completionPct: 100 }), { status: 'انتهى', completionPct: 100 });
  assert.deepEqual(boqStatusAfterRecord({ kind: 'request', decision: B, completionPct: 70 }), { status: 'تحت التنفيذ', completionPct: 70 });
  assert.deepEqual(boqStatusAfterRecord({ kind: 'request', decision: B, completionPct: 250 }), { status: 'انتهى', completionPct: 100 });
  assert.equal(boqStatusAfterRecord({ kind: 'request', decision: P, completionPct: 100 }), null);
  assert.equal(boqStatusAfterRecord({ kind: 'request', decision: C, completionPct: 100 }), null);
});

test('القيم المكتوبة هي نفس قيم شاشة المقايسة', () => {
  assert.deepEqual(Object.values(BOQ_STATUS), ['لم يتم البدئ', 'تحت التنفيذ', 'قيد التسليم', 'انتهى']);
});

test('stageNameFromItem: الجزء العربي قبل / أو - الإنجليزي ويتقص عند 100', () => {
  assert.equal(stageNameFromItem('أعمال الحفر / Excavation Works'), 'أعمال الحفر');
  assert.equal(stageNameFromItem('لبشة مسلحة / Reinforced Concrete (R.C.) '), 'لبشة مسلحة');
  assert.equal(stageNameFromItem('اعمده و كمر الميزانين - Pillar it'), 'اعمده و كمر الميزانين');
  assert.equal(stageNameFromItem('بند عادي'), 'بند عادي');
  assert.equal(stageNameFromItem('س'.repeat(300)).length, 100);
  assert.equal(stageNameFromItem(null), '');
});

const row = (id, name, status, start, extra = {}) => ({ id, work_item: name, item_type: 'فرعي', execution_status: status, start_date: start, created_at: `2026-11-0${id}T00:00:00Z`, ...extra });

test('مرحلة المشروع = آخر بند تحت التنفيذ (بتاريخ البدء)', () => {
  const rows = [
    row(1, 'أعمال الحفر / Excavation', 'انتهى', '2026-12-01'),
    row(2, 'فرشة نظافة / PC', 'تحت التنفيذ', '2026-12-05'),
    row(3, 'لبشة مسلحة / RC', 'تحت التنفيذ', '2026-12-14'),
    row(4, 'سقف البدروم / Slab', 'لم يتم البدئ', '2027-01-16'),
  ];
  assert.deepEqual(computeProjectProgress(rows, 'قيد التنفيذ'), { stage: 'لبشة مسلحة', status: null });
});

test('لو مفيش تحت التنفيذ يبقى آخر بند قيد التسليم', () => {
  const rows = [row(1, 'أ', 'انتهى', '2026-12-01'), row(2, 'ب / B', 'قيد التسليم', '2026-12-05')];
  assert.equal(computeProjectProgress(rows, 'قيد التنفيذ').stage, 'ب');
});

test('مفيش بند شغال: تم الانتهاء من آخر بند منتهي، أو من جميع الأعمال لو كله خلص', () => {
  const some = [row(1, 'المساطر / Screed', 'انتهى', '2026-12-01'), row(2, 'الدهانات', 'لم يتم البدئ', '2026-12-09')];
  assert.equal(computeProjectProgress(some, 'قيد التنفيذ').stage, 'تم الانتهاء من المساطر');
  const all = [row(1, 'أ', 'انتهى', '2026-12-01'), row(2, 'ب', 'انتهى', '2026-12-09')];
  assert.equal(computeProjectProgress(all, 'قيد التنفيذ').stage, 'تم الانتهاء من جميع الأعمال');
  assert.deepEqual(computeProjectProgress([row(1, 'أ', 'لم يتم البدئ', null)], 'قيد التنفيذ'), { stage: null, status: null });
  assert.deepEqual(computeProjectProgress([], 'قيد التنفيذ'), { stage: null, status: null });
});

test('بنود العناوين الرئيسية لا تتحسب، والبنود بلا تاريخ تترتب بتاريخ الإنشاء', () => {
  const rows = [
    row(1, 'أعمال التشطيبات', 'تحت التنفيذ', null, { item_type: 'رئيسي' }),
    row(2, 'المساطر', 'تحت التنفيذ', null),
    row(3, 'الدهانات', 'تحت التنفيذ', null),
  ];
  assert.equal(computeProjectProgress(rows, 'قيد التنفيذ').stage, 'الدهانات');
  const onlyHeader = [row(1, 'أعمال التشطيبات', 'انتهى', null, { item_type: 'رئيسي' })];
  assert.equal(computeProjectProgress(onlyHeader, 'قيد التنفيذ').stage, null);
});

test('حالة المشروع: قيد الدراسة تتحول لقيد التنفيذ لو فيه بند اتبدأ، وغير كده لا تتغير', () => {
  const started = [row(1, 'أ', 'انتهى', null), row(2, 'ب', 'لم يتم البدئ', null)];
  assert.equal(computeProjectProgress(started, 'قيد الدراسة').status, 'قيد التنفيذ');
  assert.equal(computeProjectProgress(started, 'قيد التنفيذ').status, null);
  assert.equal(computeProjectProgress(started, 'مكتمل').status, null);
  assert.equal(computeProjectProgress([row(1, 'أ', 'لم يتم البدئ', null)], 'قيد الدراسة').status, null);
});
