import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildViolationRowsFromAllocations,
  splitAmountEquallyAcrossTargets,
} from '../lib/violationAllocations.ts';

test('splitAmountEquallyAcrossTargets divides total with exact halala precision', () => {
  const split = splitAmountEquallyAcrossTargets(100, [
    { project_id: 'p1', site_name: 'فيلا 657', job_order_id: 'jo1', order_number: 'JO-2026-0009' },
    { project_id: 'p2', site_name: 'فيلا 658', job_order_id: 'jo2', order_number: 'JO-2026-0010' },
    { project_id: 'p3', site_name: 'فيلا 623', job_order_id: 'jo3', order_number: 'JO-2026-0012' },
  ]);

  assert.equal(split.length, 3);
  assert.equal(split[0].amount, 33.33);
  assert.equal(split[1].amount, 33.33);
  assert.equal(split[2].amount, 33.34);
  const sum = Math.round(split.reduce((s, x) => s + x.amount, 0) * 100) / 100;
  assert.equal(sum, 100);
});

test('buildViolationRowsFromAllocations expands multi-project/multi-job-order splits and rejects mismatched sums', () => {
  const base = {
    date: '2026-12-23',
    emp_name: 'أحمد',
    partner_id: 'emp-1',
    violation_type: 'غرامة',
    reason: 'تأخير موقع',
    amount: 300,
  };

  const rows = buildViolationRowsFromAllocations(base, [
    { project_id: 'p1', site_name: 'فيلا 657 (AE)', job_order_id: 'jo1', order_number: 'JO-2026-0009', amount: 180 },
    { project_id: 'p2', site_name: 'فيلا 658 (AM)', job_order_id: 'jo2', order_number: 'JO-2026-0010', amount: 120 },
  ]);

  assert.equal(rows.length, 2);
  assert.equal(rows[0].project_id, 'p1');
  assert.equal(rows[0].job_order_id, 'jo1');
  assert.equal(rows[0].amount, 180);
  assert.match(rows[0].reason, /توزيع 1\/2/);
  assert.equal(rows[1].project_id, 'p2');
  assert.equal(rows[1].job_order_id, 'jo2');
  assert.equal(rows[1].amount, 120);
  assert.match(rows[1].reason, /توزيع 2\/2/);

  assert.throws(
    () =>
      buildViolationRowsFromAllocations(base, [
        { project_id: 'p1', site_name: 'فيلا 657', job_order_id: 'jo1', amount: 100 },
        { project_id: 'p2', site_name: 'فيلا 658', job_order_id: 'jo2', amount: 100 },
      ]),
    /لا يساوي إجمالي الخصم/
  );
});

test('violations page and logic wire multi-project & multi-job-order distribution UI', () => {
  const pageSrc = fs.readFileSync(path.join(process.cwd(), 'app', 'violations', 'page.tsx'), 'utf8');
  const logicSrc = fs.readFileSync(path.join(process.cwd(), 'app', 'violations', 'violations_logic.ts'), 'utf8');
  assert.match(pageSrc, /توزيع الخصم على المشاريع وأوامر الشغل/);
  assert.match(pageSrc, /توزيع بالتساوي/);
  assert.match(pageSrc, /splitAmountEquallyAcrossTargets/);
  assert.match(logicSrc, /buildViolationRowsFromAllocations/);
});
