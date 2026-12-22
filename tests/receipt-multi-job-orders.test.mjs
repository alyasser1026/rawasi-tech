import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildReceiptJobOrderAllocationsFromInvoice,
  redistributeAllocationsToAmount,
  normalizeReceiptJobOrderPayload,
} from '../lib/receipt-job-orders.ts';

test('buildReceiptJobOrderAllocationsFromInvoice extracts all linked job orders and pro-rates exact balance', () => {
  const invoice = {
    total_amount: 10213.5,
    lines_data: [
      { job_order_id: 'jo-1', order_number: 'JO-2026-0009', project_id: 'p-657', project_name: 'فيلا 657', receivable_amount: 3737.55, description: 'معجون' },
      { job_order_id: 'jo-2', order_number: 'JO-2026-0010', project_id: 'p-658', project_name: 'فيلا 658', receivable_amount: 3258.54, description: 'معجون' },
      { job_order_id: 'jo-3', order_number: 'JO-2026-0006', project_id: 'p-658', project_name: 'فيلا 658', receivable_amount: 543.09, description: 'مساطر' },
      { job_order_id: 'jo-4', order_number: 'JO-2026-0008', project_id: 'p-887', project_name: 'فيلا 887', receivable_amount: 1380.0, description: 'فواصل' },
    ],
  };

  const allocs = buildReceiptJobOrderAllocationsFromInvoice(invoice, 10213.5);
  assert.equal(allocs.length, 4);
  const sum = Number(allocs.reduce((s, a) => s + a.amount, 0).toFixed(2));
  assert.equal(sum, 10213.5, 'Sum of job order allocations must match invoice balance to the exact halala');
  assert.equal(allocs[0].order_number, 'JO-2026-0009');
  assert.equal(allocs[3].project_name, 'فيلا 887');

  // Partial payment redistributes proportionally while preserving exact sum
  const partial = redistributeAllocationsToAmount(allocs, 5000);
  const partialSum = Number(partial.reduce((s, a) => s + a.amount, 0).toFixed(2));
  assert.equal(partialSum, 5000);
});

test('normalizeReceiptJobOrderPayload validates multi-job-order receipts and clears scalar job_order_id when > 1', () => {
  const multi = normalizeReceiptJobOrderPayload({
    amount: 1000,
    project_ids: ['p-1'],
    job_order_allocations: [
      { job_order_id: 'jo-1', order_number: 'JO-1', project_id: 'p-1', amount: 600 },
      { job_order_id: 'jo-2', order_number: 'JO-2', project_id: 'p-2', amount: 400 },
    ],
  });
  assert.equal(multi.ok, true);
  if (multi.ok) {
    assert.equal(multi.job_order_id, null, 'Multi-allocation receipts clear scalar job_order_id to avoid double-counting');
    assert.equal(multi.job_order_allocations.length, 2);
    assert.deepEqual(multi.project_ids, ['p-1', 'p-2']);
  }

  const single = normalizeReceiptJobOrderPayload({
    amount: 750,
    project_ids: ['p-1'],
    job_order_allocations: [
      { job_order_id: 'jo-1', order_number: 'JO-1', project_id: 'p-1', amount: 750 },
    ],
  });
  assert.equal(single.ok, true);
  if (single.ok) {
    assert.equal(single.job_order_id, 'jo-1', 'Single allocation mirrors to scalar job_order_id');
  }

  const mismatch = normalizeReceiptJobOrderPayload({
    amount: 1000,
    project_ids: ['p-1'],
    job_order_allocations: [
      { job_order_id: 'jo-1', project_id: 'p-1', amount: 400 },
      { job_order_id: 'jo-2', project_id: 'p-2', amount: 400 },
    ],
  });
  assert.equal(mismatch.ok, false);
});

test('Invoices page exposes Collect button and SQL migration wires multi-job-order posting and ledger', () => {
  const invoicesPage = fs.readFileSync(path.resolve('app/invoices/page.tsx'), 'utf8');
  assert.ok(invoicesPage.includes('<span>تحصيل</span>'), 'Invoices table must display a clear Collect button');
  assert.ok(invoicesPage.includes('handleOpenPaymentModal'));

  const modal = fs.readFileSync(path.resolve('app/ReceiptVouchers/ReceiptVoucherModal.tsx'), 'utf8');
  assert.ok(modal.includes('buildReceiptJobOrderAllocationsFromInvoice'));
  assert.ok(modal.includes('أوامر الشغل المرتبطة بالتحصيل'));

  const migration = fs.readFileSync(
    path.resolve('supabase/migrations/20261222210000_receipt_voucher_multi_job_orders.sql'),
    'utf8'
  );
  assert.ok(migration.includes('ADD COLUMN IF NOT EXISTS job_order_allocations'));
  assert.ok(migration.includes('CREATE OR REPLACE FUNCTION public.post_receipts_bulk'));
  assert.ok(migration.includes('CREATE OR REPLACE VIEW public.job_order_ledger_view'));
});
