import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeBoqItemFinancials,
  resolveAuthoritativeProjectBudget,
  resolveAuthoritativeProjectContract,
  resolveJobOrderTargetBudget,
  resolveBoqEstimatedUnitCost,
  computeJobOrderBudgetComparison,
  resolveAuthoritativeWorkerRole,
  isHelperOrGeneralWorkerRole,
  computeJobOrderSubcontractorTotals,
} from '../lib/projectBudgetCalculations.ts';

test('computeBoqItemFinancials includes ABC allocated expenses in remainingBudget and computes profit from contract value (not zero actual_revenue)', () => {
  // فيلا 623 - بند أعمال تقفيل مساطر (مقاول باطن 435 وبيع 532.27 وإيراد محصل 0)
  const itemDone = computeBoqItemFinancials({
    contract_quantity: 532.27,
    unit_contract_price: 1,
    total_contract_amount: 532.27,
    estimated_labor_cost: 0,
    estimated_subcontractor_cost: 435,
    estimated_material_cost: 0,
    estimated_expenses_cost: 0,
    actual_labor_cost: 0,
    actual_material_cost: 0,
    actual_expenses_cost: 435,
    allocated_expenses: 0,
    actual_revenue: 0,
  });

  assert.equal(itemDone.totalEstimated, 435);
  assert.equal(itemDone.totalActual, 435);
  assert.equal(itemDone.remainingBudget, 0);
  // كان يظهر خطأً -435 بسبب استخدام actual_revenue (0) بدلاً من قيمة التعاقد!
  assert.equal(itemDone.itemNetProfit, 97.27);

  // بند تأسيس دهان مع مصروفات موزعة ABC = 887.56
  const itemWithAbc = computeBoqItemFinancials({
    total_contract_amount: 3193.62,
    estimated_labor_cost: 1050,
    estimated_subcontractor_cost: 0,
    estimated_material_cost: 800,
    estimated_expenses_cost: 175,
    actual_labor_cost: 2050,
    actual_material_cost: 960,
    actual_expenses_cost: 0,
    allocated_expenses: 887.56,
    actual_revenue: 0,
  });

  assert.equal(itemWithAbc.totalEstimated, 2025);
  assert.equal(itemWithAbc.directActual, 3010);
  assert.equal(itemWithAbc.allocatedAbc, 887.56);
  assert.equal(itemWithAbc.totalActual, 3897.56);
  // المتبقي من الميزانية يجب أن يخصم ABC أيضاً (-1872.56 وليس -985!)
  assert.equal(itemWithAbc.remainingBudget, -1872.56);
  assert.equal(itemWithAbc.itemNetProfit, -703.94);
});

test('computeBoqItemFinancials computes estimated profit when nothing has been spent yet', () => {
  // فيلا 694 - لم يبدأ الصرف بعد
  const unstarted = computeBoqItemFinancials({
    contract_quantity: 629.46,
    unit_contract_price: 1,
    estimated_subcontractor_cost: 775,
    actual_labor_cost: 0,
    actual_material_cost: 0,
    actual_expenses_cost: 0,
    allocated_expenses: 0,
  });

  assert.equal(unstarted.isActualStarted, false);
  assert.equal(unstarted.contractAmount, 629.46);
  assert.equal(unstarted.totalEstimated, 775);
  assert.equal(unstarted.remainingBudget, 775);
  assert.equal(unstarted.itemNetProfit, -145.54);
});

test('BOQ budget and contract totals take priority over stale manual projects table columns', () => {
  assert.equal(resolveAuthoritativeProjectBudget(2605, 1000), 2605);
  assert.equal(resolveAuthoritativeProjectBudget(775, 0), 775);
  assert.equal(resolveAuthoritativeProjectBudget(0, 1200000), 1200000);
  assert.equal(resolveAuthoritativeProjectContract(3662.89, 1500), 3662.89);
  assert.equal(resolveAuthoritativeProjectContract(0, 1500000), 1500000);
});

test('resolveJobOrderTargetBudget uses linked BOQ estimated budget total instead of contract amount', () => {
  // فيلا 652 - JO-2026-0011 (تنفيذ ذاتي): مبلغ التعاقد 3601.14، الميزانية التقديرية 1280+1000+200 = 2480
  const selfExecJo = {
    assigned_qty: 600.19,
    unit_price: 6,
    boq_total_budget: 3601.14,
    boq_budget: {
      contract_quantity: 600.19,
      unit_contract_price: 6,
      total_contract_amount: 3601.14,
      estimated_labor_cost: 1280,
      estimated_material_cost: 1000,
      estimated_subcontractor_cost: 0,
      estimated_expenses_cost: 200,
    },
  };
  assert.equal(resolveJobOrderTargetBudget(selfExecJo), 2480);

  // فيلا 657 - JO-2026-0005 (مقاول باطن): مبلغ التعاقد 600.19، ميزانية البند 580
  const subExecJo = {
    assigned_qty: 600.19,
    unit_price: 1,
    boq_total_budget: 600.19,
    boq_budget: {
      contract_quantity: 600.19,
      unit_contract_price: 1,
      total_contract_amount: 600.19,
      estimated_labor_cost: 0,
      estimated_material_cost: 0,
      estimated_subcontractor_cost: 580,
      estimated_expenses_cost: 0,
    },
  };
  assert.equal(resolveJobOrderTargetBudget(subExecJo), 580);

  // بند مربوط لكن لم تُدخل له ميزانية بعد (كل التقديرات = 0) -> يرجع 0 ولا يسحب مبلغ التعاقد!
  const zeroBudgetBoqJo = {
    assigned_qty: 100,
    unit_price: 50,
    boq_total_budget: 5000,
    boq_budget: {
      total_contract_amount: 5000,
      estimated_labor_cost: 0,
      estimated_material_cost: 0,
      estimated_subcontractor_cost: 0,
      estimated_expenses_cost: 0,
    },
  };
  assert.equal(resolveJobOrderTargetBudget(zeroBudgetBoqJo), 0);

  // أمر شغل غير مربوط ببند مقايسة أصلاً -> يرجع لـ assigned_qty * unit_price
  const unlinkedJo = {
    assigned_qty: 10,
    unit_price: 250,
    boq_budget: null,
  };
  assert.equal(resolveJobOrderTargetBudget(unlinkedJo), 2500);
});

test('resolveBoqEstimatedUnitCost computes unit cost from BOQ estimated budget (not contract price)', () => {
  const unitCost = resolveBoqEstimatedUnitCost({
    contract_quantity: 600.19,
    unit_contract_price: 6,
    estimated_labor_cost: 1280,
    estimated_material_cost: 1000,
    estimated_subcontractor_cost: 0,
    estimated_expenses_cost: 200,
  });
  // 2480 / 600.19 = 4.13
  assert.equal(unitCost, 4.13);
  assert.equal(
    resolveBoqEstimatedUnitCost({
      contract_quantity: 0,
      estimated_subcontractor_cost: 580,
    }),
    580
  );
  assert.equal(
    resolveBoqEstimatedUnitCost({
      contract_quantity: 500,
      unit_contract_price: 10,
      estimated_labor_cost: 0,
      estimated_material_cost: 0,
      estimated_subcontractor_cost: 0,
      estimated_expenses_cost: 0,
    }),
    0
  );
});

test('computeJobOrderBudgetComparison compares planned vs actual labor days and every budget item accurately', () => {
  // فيلا 623 - تأسيس دهان (7 فنيين × 1 يوم × 150 = 1050، خامات 800، مصروفات 175 = إجمالي 2025)
  const res = computeJobOrderBudgetComparison(
    {
      tech_count: 7,
      tech_days: 1,
      tech_daily_wage: 150,
      helper_count: 0,
      helper_days: 0,
      helper_daily_wage: 0,
      labor_days: 1,
      estimated_labor_cost: 1050,
      estimated_material_cost: 800,
      estimated_subcontractor_cost: 0,
      estimated_expenses_cost: 175,
    },
    {
      techDays: 13,
      techCost: 2050,
      helperDays: 0,
      helperCost: 0,
      materialsTotal: 960,
      subClaimsTotal: 0,
      directExpensesTotal: 0,
      allocatedExpensesTotal: 887.56,
      penaltiesTotal: 0,
    }
  );

  assert.equal(res.plannedTechManDays, 7);
  assert.equal(res.actualTechManDays, 13);
  assert.equal(res.plannedTotalManDays, 7);
  assert.equal(res.actualTotalManDays, 13);
  assert.equal(res.manDaysVariance, -6);

  const techRow = res.rows.find((r) => r.key === 'tech_labor');
  assert.equal(techRow?.plannedDays, 7);
  assert.equal(techRow?.actualDays, 13);
  assert.equal(techRow?.daysVariance, -6);
  assert.equal(techRow?.plannedAmount, 1050);
  assert.equal(techRow?.actualAmount, 2050);
  assert.equal(techRow?.amountVariance, -1000);
  assert.equal(techRow?.status, 'over');

  const matRow = res.rows.find((r) => r.key === 'materials');
  assert.equal(matRow?.plannedAmount, 800);
  assert.equal(matRow?.actualAmount, 960);
  assert.equal(matRow?.amountVariance, -160);

  const expRow = res.rows.find((r) => r.key === 'expenses');
  assert.equal(expRow?.plannedAmount, 175);
  assert.equal(expRow?.actualAmount, 887.56);
  assert.equal(expRow?.amountVariance, -712.56);

  assert.equal(res.totalPlanned, 2025);
  assert.equal(res.totalActual, 3897.56);
  assert.equal(res.totalVariance, -1872.56);
});

test('computeJobOrderBudgetComparison handles fractional days (tech & helper) and zeroed subcontractor helper counts', () => {
  // فيلا 887 - 2 فني × 2.5 يوم = 5 يوميات (800)، 1 مساعد × 0.5 يوم = 0.5 يومية (60)
  const fractional = computeJobOrderBudgetComparison(
    {
      tech_count: 2,
      tech_days: 2.5,
      tech_daily_wage: 160,
      helper_count: 1,
      helper_days: 0.5,
      helper_daily_wage: 120,
      labor_days: 2.5,
      estimated_labor_cost: 860,
      estimated_material_cost: 0,
      estimated_subcontractor_cost: 0,
      estimated_expenses_cost: 150,
    },
    {
      techDays: 4,
      techCost: 640,
      helperDays: 0.5,
      helperCost: 60,
      materialsTotal: 0,
      subClaimsTotal: 0,
      directExpensesTotal: 50,
      allocatedExpensesTotal: 25,
    }
  );
  assert.equal(fractional.plannedTechManDays, 5);
  assert.equal(fractional.plannedHelperManDays, 0.5);
  assert.equal(fractional.plannedTotalManDays, 5.5);
  assert.equal(fractional.actualTotalManDays, 4.5);
  assert.equal(fractional.manDaysVariance, 1);
  assert.equal(fractional.totalPlanned, 1010);
  assert.equal(fractional.totalActual, 775);
  assert.equal(fractional.totalVariance, 235);

  // بند مقاول باطن فيه helper_count = 2 لكن helper_days = 0 -> يجب ألا يحسب يوميات وهمية
  const subOnly = computeJobOrderBudgetComparison(
    {
      tech_count: 0,
      tech_days: 0,
      helper_count: 2,
      helper_days: 0,
      helper_daily_wage: 0,
      labor_days: 0,
      estimated_labor_cost: 0,
      estimated_subcontractor_cost: 580,
    },
    {
      techDays: 0,
      techCost: 0,
      helperDays: 0,
      helperCost: 0,
      materialsTotal: 0,
      subClaimsTotal: 580,
      directExpensesTotal: 0,
      allocatedExpensesTotal: 0,
    }
  );
  assert.equal(subOnly.plannedHelperManDays, 0);
  assert.equal(subOnly.plannedTotalManDays, 0);
  assert.equal(subOnly.totalPlanned, 580);
  assert.equal(subOnly.totalActual, 580);
  assert.equal(subOnly.totalVariance, 0);
});

test('worker classification prioritizes partners.job_role over stale log skill_level', () => {
  // زناتي / منصور بس / هيثم: مسجلون في الشركاء كـ "عامل" حتى لو اليومية كانت مكتوبة خطأً "صنايعي"
  assert.equal(resolveAuthoritativeWorkerRole('عامل', 'صنايعي'), 'عامل');
  assert.equal(isHelperOrGeneralWorkerRole('عامل', 'صنايعي'), true);
  assert.equal(isHelperOrGeneralWorkerRole('مساعد', 'صنايعي'), true);
  assert.equal(isHelperOrGeneralWorkerRole('مساعد دهان', 'فني'), true);

  // علاء الاسيوطي / محمد الاسيوطي: مسجلون في الشركاء كـ "فني دهان"
  assert.equal(resolveAuthoritativeWorkerRole('فني دهان', 'صنايعي'), 'فني دهان');
  assert.equal(isHelperOrGeneralWorkerRole('فني دهان', 'صنايعي'), false);
  assert.equal(isHelperOrGeneralWorkerRole('فني دهانات', 'صنايعي'), false);
  assert.equal(isHelperOrGeneralWorkerRole('نجار مسلح', 'صنايعي'), false);

  // إذا كان job_role في الشركاء فارغاً أو "بدون مسمى وظيفي" يرجع إلى skill_level على اليومية
  assert.equal(resolveAuthoritativeWorkerRole('', 'مساعد'), 'مساعد');
  assert.equal(isHelperOrGeneralWorkerRole('بدون مسمى وظيفي', 'عامل'), true);
  assert.equal(isHelperOrGeneralWorkerRole(null, 'صنايعي'), false);
});

test('computeJobOrderSubcontractorTotals counts posted/approved subcontractor claims even when cash paid_amount is 0', () => {
  // JO-2026-0005 (فيلا 657): مستخلص CLM-2026-0003 معتمد بـ 580 ولم يُسدد نقداً بعد (paid_amount = 0)
  const accrued = computeJobOrderSubcontractorTotals([
    {
      assigned_qty: 1,
      unit_price: 580,
      sub_claims: {
        id: 'clm-3',
        total_amount: 580,
        net_amount: 580,
        paid_amount: 0,
        status: 'معتمد',
        is_posted: true,
      },
    },
  ]);
  assert.equal(accrued.claimedTotal, 580);
  assert.equal(accrued.paidTotal, 0);

  // مستخلص مشترك بين أمرين (إجمالي المستخلص 1000، نصيب هذا الأمر 400، المسدد 500 -> نصيب هذا الأمر من السداد 200)
  const shared = computeJobOrderSubcontractorTotals([
    {
      assigned_qty: 1,
      unit_price: 400,
      sub_claims: {
        id: 'clm-shared',
        total_amount: 1000,
        net_amount: 1000,
        paid_amount: 500,
        status: 'معتمد',
      },
    },
  ]);
  assert.equal(shared.claimedTotal, 400);
  assert.equal(shared.paidTotal, 200);

  // مستخلص ملغي لا يُحتسب
  const cancelled = computeJobOrderSubcontractorTotals([
    {
      assigned_qty: 1,
      unit_price: 500,
      sub_claims: { id: 'clm-x', total_amount: 500, net_amount: 500, paid_amount: 0, status: 'ملغي' },
    },
  ]);
  assert.equal(cancelled.claimedTotal, 0);
  assert.equal(cancelled.paidTotal, 0);
});
