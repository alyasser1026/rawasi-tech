import test from 'node:test';
import assert from 'node:assert/strict';
import { filterLaborLogs } from '../lib/laborLogsFilter.ts';

const SAMPLE_LOGS = [
  {
    id: '1',
    work_date: '2026-12-03',
    worker_name: 'أحمد إبراهيم سلامة',
    site_ref: 'فيلا التجمع الخامس',
    work_item: 'بياض محارة',
    skill_level: 'معلم',
    sub_contractor: 'مؤسسة النور للمقاولات',
    production_desc: 'واجهات الدور الأرضي',
    notes: 'إنجاز ممتاز',
    unit: 'م2',
    tareeha: '50',
    productivity: '45',
    daily_wage: 450,
    is_posted: true,
  },
  {
    id: '2',
    work_date: '2026-12-04',
    worker_name: 'محمود مصطفى',
    site_ref: 'مشروع الشيخ زايد',
    work_item: 'بناء طوب',
    skill_level: 'صنايعي',
    sub_contractor: 'شركة الرواد',
    production_desc: 'قواطيع الدور الثاني',
    notes: 'صرف نص يوم إضافي',
    unit: 'م2',
    tareeha: '40',
    productivity: '40',
    daily_wage: 300,
    is_posted: false,
  },
  {
    id: '3',
    work_date: '2026-11-28',
    worker_name: 'كريم عبد الله',
    site_ref: 'كمبوند المعادى',
    work_item: 'نجارة مسلحة',
    skill_level: 'مساعد',
    sub_contractor: null,
    production_desc: 'شدة أعمدة',
    notes: '',
    unit: 'م3',
    tareeha: '10',
    productivity: '10',
    daily_wage: 250,
    is_posted: null,
  },
];

test('normalizes hamza, taa marbuta, alef maksura, and Arabic-Indic numerals', () => {
  assert.equal(filterLaborLogs(SAMPLE_LOGS, { searchTerm: 'احمد' }).map((r) => r.id).join(','), '1');
  assert.equal(filterLaborLogs(SAMPLE_LOGS, { searchTerm: 'ابراهيم سلامه' }).map((r) => r.id).join(','), '1');
  assert.equal(filterLaborLogs(SAMPLE_LOGS, { searchTerm: 'المعادي' }).map((r) => r.id).join(','), '3');
  assert.equal(filterLaborLogs(SAMPLE_LOGS, { searchTerm: '٤٥٠' }).map((r) => r.id).join(','), '1');
});

test('supports multi-word cross-column search and previously omitted fields', () => {
  // worker_name + site_ref across different columns
  assert.equal(filterLaborLogs(SAMPLE_LOGS, { searchTerm: 'احمد التجمع' }).map((r) => r.id).join(','), '1');
  // skill_level search
  assert.equal(filterLaborLogs(SAMPLE_LOGS, { searchTerm: 'معلم' }).map((r) => r.id).join(','), '1');
  // sub_contractor search
  assert.equal(filterLaborLogs(SAMPLE_LOGS, { searchTerm: 'الرواد' }).map((r) => r.id).join(','), '2');
  // work_date search with Arabic digits
  assert.equal(filterLaborLogs(SAMPLE_LOGS, { searchTerm: '٢٠٢٦-١١-٢٨' }).map((r) => r.id).join(','), '3');
});

test('deduplicates, sorts newest-first, and filters status + date range', () => {
  const dupFirst = { ...SAMPLE_LOGS[1], daily_wage: 999, _offline_queued: true };
  const out = filterLaborLogs([dupFirst, ...SAMPLE_LOGS], {});
  assert.deepEqual(out.map((r) => r.id), ['2', '1', '3']);
  assert.equal(out[0].daily_wage, 999);

  assert.deepEqual(filterLaborLogs(SAMPLE_LOGS, { filterStatus: 'معتمد' }).map((r) => r.id), ['1']);
  assert.deepEqual(filterLaborLogs(SAMPLE_LOGS, { filterStatus: 'معلق' }).map((r) => r.id), ['2', '3']);
  assert.deepEqual(
    filterLaborLogs(SAMPLE_LOGS, { dateFrom: '2026-12-01', dateTo: '2026-12-03' }).map((r) => r.id),
    ['1']
  );
});
