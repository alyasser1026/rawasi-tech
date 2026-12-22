import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  computeJobOrderClientReceivable,
  computeJobOrderProfitAfterRetention,
  summarizeJobOrdersClientReceivables,
} from '../lib/projectBudgetCalculations.ts';

test('computeJobOrderClientReceivable deducts client materials first, then 10% retention on labor only', () => {
  // Real Villa 657 paint foundation example: 600.19 × 6 = 3,601.14, client materials = 960, retention = 10%
  // Labor net = 3,601.14 - 960 = 2,641.14
  // Retention (10% on labor only, NOT on materials) = 264.11
  // Net at client = 2,641.14 - 264.11 = 2,377.03
  const result = computeJobOrderClientReceivable(
    {
      assigned_qty: 600.19,
      unit_price: 4.05, // self-execution estimated cost must NOT override BOQ selling price
      retention_percent: 10,
      boq_budget: {
        contract_quantity: 600.19,
        unit_contract_price: 6,
        total_contract_amount: 3601.14,
      },
    },
    { clientMaterialsAmount: 960 }
  );

  assert.equal(result.grossContractAmount, 3601.14);
  assert.equal(result.clientMaterialsAmount, 960);
  assert.equal(result.laborNetAmount, 2641.14);
  assert.equal(result.retentionPercent, 10);
  assert.equal(result.retentionAmount, 264.11);
  assert.equal(result.netAfterRetention, 2377.03);
  assert.equal(result.collectedAmount, 0);
  assert.equal(result.remainingAtClient, 2377.03);
});

test('computeJobOrderClientReceivable handles zero-material items, partial qty, and collected receipts', () => {
  // Partial quantity job order (e.g. 629.46 out of 800 contracted at 1 SAR/unit)
  const partial = computeJobOrderClientReceivable(
    {
      assigned_qty: 629.46,
      unit_price: 1,
      retention_percent: null, // defaults to 10%
      boq_budget: {
        contract_quantity: 800,
        unit_contract_price: 1,
        total_contract_amount: 800,
      },
    },
    { clientMaterialsAmount: 0, collectedAmount: 200 }
  );

  assert.equal(partial.grossContractAmount, 629.46);
  assert.equal(partial.laborNetAmount, 629.46);
  assert.equal(partial.retentionPercent, 10);
  assert.equal(partial.retentionAmount, 62.95);
  assert.equal(partial.netAfterRetention, 566.51);
  assert.equal(partial.collectedAmount, 200);
  assert.equal(partial.remainingWithRetention, 429.46);
  assert.equal(partial.remainingAtClient, 366.51);
});

test('summarizeJobOrdersClientReceivables aggregates across filtered job orders and UI wires both with/after retention', () => {
  const first = computeJobOrderClientReceivable(
    {
      assigned_qty: 600.19,
      unit_price: 6,
      retention_percent: 10,
      boq_budget: { contract_quantity: 600.19, unit_contract_price: 6, total_contract_amount: 3601.14 },
    },
    { clientMaterialsAmount: 960 }
  );
  const second = computeJobOrderClientReceivable(
    {
      assigned_qty: 600.19,
      unit_price: 1,
      retention_percent: 10,
      boq_budget: { contract_quantity: 600.19, unit_contract_price: 1, total_contract_amount: 600.19 },
    },
    { clientMaterialsAmount: 0 }
  );

  const summary = summarizeJobOrdersClientReceivables([
    { client_receivable: first },
    { client_receivable: second },
  ]);

  assert.equal(summary.grossContractAmount, 4201.33);
  assert.equal(summary.clientMaterialsAmount, 960);
  assert.equal(summary.laborNetAmount, 3241.33);
  assert.equal(summary.retentionAmount, 324.13);
  assert.equal(summary.netAfterRetention, 2917.2);
  assert.equal(summary.remainingWithRetention, 3241.33);
  assert.equal(summary.remainingAtClient, 2917.2);

  const pageSrc = fs.readFileSync(path.join(process.cwd(), 'app', 'joborders', 'page.tsx'), 'utf8');
  assert.match(pageSrc, /عند العميل \(مع الضمان\)/);
  assert.match(pageSrc, /عند العميل \(بعد خصم 10%\)/);
  assert.match(pageSrc, /clientRemainingWithRetention/);
  assert.match(pageSrc, /clientReceivableRemaining/);

  const ledgerSrc = fs.readFileSync(path.join(process.cwd(), 'app', 'joborders', 'JobOrderLedgerModal.tsx'), 'utf8');
  assert.match(ledgerSrc, /عند العميل \(مع ضمان الأعمال\)/);
  assert.match(ledgerSrc, /عند العميل \(بعد خصم الضمان/);
  assert.match(ledgerSrc, /مكسب البند \(بعد خصم الضمان\)/);
  assert.match(ledgerSrc, /computeJobOrderClientReceivable/);
  assert.match(ledgerSrc, /computeJobOrderProfitAfterRetention/);
});

test('computeJobOrderProfitAfterRetention calculates exact profit without double-counting client materials', () => {
  // Villa 599 (JO-2026-0015): 532.27 contract, 0 client materials, 10% retention -> 479.04 net, 451.50 actual cost
  const v599Rec = computeJobOrderClientReceivable(
    {
      assigned_qty: 532.27,
      unit_price: 1,
      retention_percent: 10,
      boq_budget: { contract_quantity: 532.27, unit_contract_price: 1, total_contract_amount: 532.27 },
    },
    { clientMaterialsAmount: 0 }
  );
  const v599Profit = computeJobOrderProfitAfterRetention(v599Rec, 451.5, 0);
  assert.equal(v599Profit.companyActualCost, 451.5);
  assert.equal(v599Profit.profitAfterRetention, 27.54);
  assert.equal(v599Profit.profitWithRetention, 80.77);

  // Villa 657 paint item with 960 client materials issued: 3601.14 - 960 = 2641.14, 10% ret = 264.11 -> 2377.03 net
  // Total ledger cost = 2460 (1500 labor/exp + 960 client materials issued) -> company cost = 1500 -> profit = 877.03
  const v657Rec = computeJobOrderClientReceivable(
    {
      assigned_qty: 600.19,
      unit_price: 6,
      retention_percent: 10,
      boq_budget: { contract_quantity: 600.19, unit_contract_price: 6, total_contract_amount: 3601.14 },
    },
    { clientMaterialsAmount: 960 }
  );
  const v657Profit = computeJobOrderProfitAfterRetention(v657Rec, 2460, 960);
  assert.equal(v657Profit.companyActualCost, 1500);
  assert.equal(v657Profit.profitAfterRetention, 877.03);
  assert.equal(v657Profit.profitWithRetention, 1141.14);
});
