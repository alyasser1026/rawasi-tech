import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  aggregateMultiVillaJobOrderReport,
  extractDistinctVillas,
  extractDistinctWorkItems,
  filterJobOrdersByVillasAndItems,
} from '../lib/multiVillaJobOrderReport.ts';

const sampleJobOrders = [
  {
    id: 'jo-1',
    order_number: 'JO-2026-0009',
    project_id: 'p-657',
    assigned_qty: 600.19,
    unit_price: 6,
    retention_percent: 10,
    status: 'جاري التنفيذ',
    executor_type: 'تنفيذ ذاتي',
    projects: { Property: 'فيلا 657', unit_type: 'AE' },
    boq_budget: {
      work_item: 'تأسيس حوائط وأسقف دهان (3 سكينة معجون)',
      contract_quantity: 600.19,
      unit_contract_price: 6,
      total_contract_amount: 3601.14,
      estimated_labor_cost: 1200,
      estimated_material_cost: 960,
      estimated_expenses_cost: 200,
      estimated_subcontractor_cost: 0,
    },
  },
  {
    id: 'jo-2',
    order_number: 'JO-2026-0005',
    project_id: 'p-657',
    assigned_qty: 600.19,
    unit_price: 1,
    retention_percent: 10,
    status: 'مكتمل',
    executor_type: 'تنفيذ ذاتي',
    projects: { Property: 'فيلا 657', unit_type: 'AE' },
    boq_budget: {
      work_item: 'أعمال تقفيل مساطر',
      contract_quantity: 600.19,
      unit_contract_price: 1,
      total_contract_amount: 600.19,
      estimated_labor_cost: 450,
      estimated_material_cost: 0,
      estimated_expenses_cost: 50,
      estimated_subcontractor_cost: 0,
    },
  },
  {
    id: 'jo-3',
    order_number: 'JO-2026-0015',
    project_id: 'p-599',
    assigned_qty: 532.27,
    unit_price: 1,
    retention_percent: 10,
    status: 'جاري التنفيذ',
    executor_type: 'تنفيذ ذاتي',
    projects: { Property: 'فيلا 599' },
    boq_budget: {
      work_item: 'أعمال تقفيل مساطر',
      contract_quantity: 532.27,
      unit_contract_price: 1,
      total_contract_amount: 532.27,
      estimated_labor_cost: 360,
      estimated_material_cost: 0,
      estimated_expenses_cost: 75,
      estimated_subcontractor_cost: 0,
    },
  },
];

test('extractDistinctVillas, extractDistinctWorkItems, and filterJobOrdersByVillasAndItems filter accurately', () => {
  const villas = extractDistinctVillas(sampleJobOrders);
  assert.equal(villas.length, 2);

  const itemsFor599 = extractDistinctWorkItems(sampleJobOrders, ['p-599']);
  assert.equal(itemsFor599.length, 1);
  assert.equal(itemsFor599[0].workItem, 'أعمال تقفيل مساطر');

  const masaterAcrossBoth = filterJobOrdersByVillasAndItems(
    sampleJobOrders,
    ['p-657', 'p-599'],
    ['أعمال تقفيل مساطر']
  );
  assert.equal(masaterAcrossBoth.length, 2);
  assert.deepEqual(masaterAcrossBoth.map((j) => j.id).sort(), ['jo-2', 'jo-3']);
});

test('aggregateMultiVillaJobOrderReport rolls up multiple villas and items without double-counting client materials', () => {
  const result = aggregateMultiVillaJobOrderReport({
    jobOrders: sampleJobOrders,
    ledgerRows: [
      { job_order_id: 'jo-1', trans_date: '2026-12-10', trans_type: 'يوميات عمالة', trans_desc: 'العامل: أحمد (فني)', qty: 5, amount: 800 },
      { job_order_id: 'jo-1', trans_date: '2026-12-11', trans_type: 'خامات مصروفة', trans_desc: 'صرف خامات: معجون', qty: 40, amount: 960 },
      { job_order_id: 'jo-3', trans_date: '2026-12-12', trans_type: 'يوميات عمالة', trans_desc: 'العامل: علي (مساعد)', qty: 3, amount: 360 },
      { job_order_id: 'jo-3', trans_date: '2026-12-12', trans_type: 'مصروفات نثرية', trans_desc: 'مصروف نقل', qty: 1, amount: 91.5 },
    ],
    clientMaterialReceipts: [
      { job_order_id: 'jo-1', receipt_type: 'توريد عميل', total_amount: 960, status: 'معتمد' },
    ],
  });

  assert.equal(result.totals.villasCount, 2);
  assert.equal(result.totals.ordersCount, 3);
  assert.equal(result.byVilla.length, 2);
  assert.equal(result.unifiedLedger.length, 4);

  // jo-1: contract 3601.14 - 960 = 2641.14 labor, 10% ret = 264.11, net = 2377.03; company cost = 1760 - 960 = 800 -> profit = 1577.03
  // jo-2: contract 600.19, ret = 60.02, net = 540.17; cost = 0 -> profit = 540.17
  // jo-3: contract 532.27, ret = 53.23, net = 479.04; cost = 451.50 -> profit = 27.54
  assert.equal(result.totals.grossContractAmount, 4733.6);
  assert.equal(result.totals.clientMaterialsAmount, 960);
  assert.equal(result.totals.laborNetAmount, 3773.6);
  assert.equal(result.totals.retentionAmount, 377.36);
  assert.equal(result.totals.netAfterRetention, 3396.24);
  assert.equal(result.totals.totalActualCost, 2211.5);
  assert.equal(result.totals.companyActualCost, 1251.5);
  assert.equal(result.totals.profitAfterRetention, 2144.74);

  const villa599 = result.byVilla.find((v) => v.projectId === 'p-599');
  assert.ok(villa599);
  assert.equal(villa599.laborTotal, 360);
  assert.equal(villa599.laborDays, 3);
  assert.equal(villa599.expensesTotal, 91.5);
  assert.equal(villa599.materialsTotal, 0);
  assert.equal(villa599.profitAfterRetention, 27.54);

  const villa657 = result.byVilla.find((v) => v.projectId === 'p-657');
  assert.ok(villa657);
  assert.equal(villa657.villaName, 'فيلا 657 (AE)');
  assert.equal(villa657.laborTotal, 800);
  assert.equal(villa657.materialsTotal, 960);
  assert.equal(villa657.clientMaterialsAmount, 960);
});

test('MultiVillaJobOrderReportModal is wired into both Job Orders and Reports pages and renders per-villa frames', () => {
  const joPage = fs.readFileSync(path.join(process.cwd(), 'app', 'joborders', 'page.tsx'), 'utf8');
  const reportsPage = fs.readFileSync(path.join(process.cwd(), 'app', 'reports', 'page.tsx'), 'utf8');
  const modalSrc = fs.readFileSync(path.join(process.cwd(), 'app', 'joborders', 'MultiVillaJobOrderReportModal.tsx'), 'utf8');
  assert.match(joPage, /MultiVillaJobOrderReportModal/);
  assert.match(joPage, /كشف حساب مجمع/);
  assert.match(reportsPage, /MultiVillaJobOrderReportModal/);
  assert.match(reportsPage, /كشف حساب أوامر الشغل/);
  assert.match(modalSrc, /r\.trans_type !== 'فواتير' && r\.trans_type !== 'سندات قبض'/);
  assert.match(modalSrc, /كشف الحركات التفصيلي حسب كل فيلا/);
  assert.match(modalSrc, /مكسب الفيلا/);
  assert.match(modalSrc, /العمالة اليومية/);
  assert.match(modalSrc, /row\.work_item/);
  assert.doesNotMatch(modalSrc, /فواتير المبيعات/);
  assert.doesNotMatch(modalSrc, /المحصل الفعلي/);
});
