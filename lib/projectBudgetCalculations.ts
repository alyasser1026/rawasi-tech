// =========================================================================
// 📐 دوال حساب الميزانيات والأرباح والانحرافات الموحدة لغرفة المشاريع (/projects)
// تضمن تطابق 100% بين: بطاقات المشاريع، نظرة عامة، جدول المقايسة، التقرير المطبوع، وEVM.
// =========================================================================

const toNum = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

export const roundMoney2 = (n: number): number =>
  Math.round((Number(n || 0) + Number.EPSILON) * 100) / 100;

/**
 * يستخرج المسمى الوظيفي المعتمد للعامل مع إعطاء الأولوية المطلقة
 * لـ partners.job_role المسجل في قائمة الشركاء قبل skill_level على حركة اليومية.
 */
export function resolveAuthoritativeWorkerRole(
  partnerJobRole?: unknown,
  logSkillLevel?: unknown
): string {
  const cleanPartner = String(partnerJobRole || '').trim();
  if (cleanPartner && cleanPartner !== 'بدون مسمى وظيفي') {
    return cleanPartner;
  }
  const cleanLog = String(logSkillLevel || '').trim();
  if (cleanLog && cleanLog !== 'بدون مسمى وظيفي') {
    return cleanLog;
  }
  return cleanPartner || cleanLog || '';
}

/**
 * يحدد هل العامل يُصنّف ضمن (العمال / المساعدين) أم (الفنيين / الصنايعية)
 * اعتماداً على المسمى الوظيفي في قائمة الشركاء (partners.job_role) أولاً.
 */
export function isHelperOrGeneralWorkerRole(
  partnerJobRole?: unknown,
  logSkillLevel?: unknown,
  workerCode?: unknown
): boolean {
  const codeText = String(workerCode || '').trim().toUpperCase();
  if (codeText.startsWith('HLP-')) return true;

  const role = resolveAuthoritativeWorkerRole(partnerJobRole, logSkillLevel);
  if (!role) return false;

  if (role.includes('مساعد')) return true;
  if (/^(عامل|عامل\s+عادي|عامل\s+يومية|عامل\s+نظافة|مناول|شيال|عتال)$/u.test(role)) {
    return true;
  }
  return false;
}

export interface ComputedBoqItemFinancials {
  contractAmount: number;
  totalEstimated: number;
  directActual: number;
  allocatedAbc: number;
  totalActual: number;
  remainingBudget: number;
  itemNetProfit: number;
  isActualStarted: boolean;
}

/**
 * يحسب القيم المالية الموحدة لبند مقايسة واحد (أو صف مرحلة رئيسية مجمّع):
 * - إجمالي الميزانية التقديرية = عمالة + مقاول باطن + خامات + مصروفات
 * - إجمالي الفعلي = عمالة فعلية + خامات فعلية + مصروفات مباشرة/باطن + مصروفات موزعة (ABC)
 * - المتبقي من الميزانية (الانحراف) = الميزانية التقديرية - إجمالي الفعلي (شاملاً ABC)
 * - صافي ربح البند = عند بدء الصرف (قيمة البيع - إجمالي الفعلي)، وقبل الصرف (قيمة البيع - الميزانية التقديرية)
 */
export function computeBoqItemFinancials(item: any): ComputedBoqItemFinancials {
  const qty = toNum(item?.contract_quantity);
  const unitPrice = toNum(item?.unit_contract_price);
  const contractAmount = roundMoney2(toNum(item?.total_contract_amount) || qty * unitPrice);

  const totalEstimated = roundMoney2(
    toNum(item?.estimated_labor_cost) +
      toNum(item?.estimated_subcontractor_cost) +
      toNum(item?.estimated_material_cost) +
      toNum(item?.estimated_expenses_cost)
  );

  const directActual = roundMoney2(
    toNum(item?.actual_labor_cost) +
      toNum(item?.actual_material_cost) +
      toNum(item?.actual_expenses_cost)
  );
  const allocatedAbc = roundMoney2(toNum(item?.allocated_expenses));
  const totalActual = roundMoney2(directActual + allocatedAbc);

  const remainingBudget = roundMoney2(totalEstimated - totalActual);
  const isActualStarted = totalActual > 0;
  const itemNetProfit = isActualStarted
    ? roundMoney2(contractAmount - totalActual)
    : roundMoney2(contractAmount - totalEstimated);

  return {
    contractAmount,
    totalEstimated,
    directActual,
    allocatedAbc,
    totalActual,
    remainingBudget,
    itemNetProfit,
    isActualStarted,
  };
}

/**
 * يحسم الميزانية المعتمدة للمشروع:
 * مجموع بنود المقايسة (BOQ) هو المصدر المعتمد متى وُجدت بنود، مع الرجوع لقيمة المشروع اليدوية فقط إذا لم تُدخل مقايسة بعد.
 */
export function resolveAuthoritativeProjectBudget(
  boqBudgetTotal: unknown,
  rawProjectBudget: unknown
): number {
  const boq = roundMoney2(toNum(boqBudgetTotal));
  if (boq > 0) return boq;
  const raw = roundMoney2(toNum(rawProjectBudget));
  return raw > 0 ? raw : 0;
}

/**
 * يحسم قيمة التعاقد المعتمدة للمشروع:
 * مجموع تعاقد بنود المقايسة (BOQ) أولاً متى وُجد، وإلا قيمة التعاقد المسجلة على المشروع.
 */
export function resolveAuthoritativeProjectContract(
  boqContractTotal: unknown,
  rawProjectContract: unknown
): number {
  const boq = roundMoney2(toNum(boqContractTotal));
  if (boq > 0) return boq;
  const raw = roundMoney2(toNum(rawProjectContract));
  return raw > 0 ? raw : 0;
}

/**
 * يحسم الميزانية التقديرية لأمر الشغل من إجمالي الميزانية التقديرية لبند المقايسة المربوط به
 * (عمالة + مقاول باطن + خامات + مصروفات) بدلاً من مبلغ التعاقد (unit_contract_price × contract_quantity).
 * يرجع إلى (assigned_qty × unit_price) فقط عند عدم وجود بند مقايسة مربوط.
 */
export function resolveJobOrderTargetBudget(
  jobOrder: any,
  boqOverride?: any
): number {
  const boq = boqOverride ?? jobOrder?.boq_budget ?? null;
  const hasEstimatedFields =
    Boolean(boq) &&
    typeof boq === 'object' &&
    ('estimated_labor_cost' in boq ||
      'estimated_material_cost' in boq ||
      'estimated_subcontractor_cost' in boq ||
      'estimated_expenses_cost' in boq);

  if (hasEstimatedFields) {
    return computeBoqItemFinancials(boq).totalEstimated;
  }

  const fallbackAssigned = roundMoney2(
    toNum(jobOrder?.assigned_qty) * toNum(jobOrder?.unit_price)
  );
  if (fallbackAssigned > 0) return fallbackAssigned;

  return roundMoney2(toNum(jobOrder?.boq_total_budget));
}

/**
 * يحسب سعر الوحدة التقديري لبند المقايسة (إجمالي الميزانية التقديرية ÷ كمية العقد)
 * لاستخدامه كقيمة افتراضية عند إنشاء أمر شغل بالتنفيذ الذاتي بدلاً من سعر بيع العقد.
 */
export function resolveBoqEstimatedUnitCost(boq: any): number {
  if (!boq || typeof boq !== 'object') return 0;
  const totalEstimated = computeBoqItemFinancials(boq).totalEstimated;
  if (totalEstimated <= 0) return 0;
  const qty = toNum(boq?.contract_quantity);
  if (qty > 0) return roundMoney2(totalEstimated / qty);
  return totalEstimated;
}

/**
 * يحسب تكلفة مستخلصات مقاولي الباطن المعتمدة (أساس الاستحقاق) والمبالغ المسددة نقداً
 * لأمر شغل واحد، مع توزيع نسبي دقيق إذا كان المستخلص مشتركاً بين أكثر من أمر شغل / فيلا.
 */
export function computeJobOrderSubcontractorTotals(
  contractorAssignments: any[] = []
): { claimedTotal: number; paidTotal: number } {
  if (!Array.isArray(contractorAssignments) || contractorAssignments.length === 0) {
    return { claimedTotal: 0, paidTotal: 0 };
  }

  const claimById = new Map<string, any>();
  const joGrossByClaimId = new Map<string, number>();

  for (const ca of contractorAssignments) {
    if (!ca) continue;
    const asgGross = toNum(ca.assigned_qty) * toNum(ca.unit_price);
    const claimsList = Array.isArray(ca.sub_claims)
      ? ca.sub_claims
      : ca.sub_claims
        ? [ca.sub_claims]
        : [];
    for (const claim of claimsList) {
      if (!claim?.id) continue;
      const status = String(claim.status || '').trim();
      if (status === 'ملغي' || status === 'مرفوض') continue;
      const cid = String(claim.id);
      if (!claimById.has(cid)) claimById.set(cid, claim);
      joGrossByClaimId.set(cid, (joGrossByClaimId.get(cid) || 0) + asgGross);
    }
  }

  let claimedTotal = 0;
  let paidTotal = 0;

  for (const [cid, claim] of claimById.entries()) {
    const claimTotalGross = toNum(claim.total_amount);
    const joClaimGross = joGrossByClaimId.get(cid) || 0;
    let ratio = 1;
    if (claimTotalGross > 0 && joClaimGross > 0) {
      ratio = Math.min(1, Math.max(0, joClaimGross / claimTotalGross));
    } else if (claimTotalGross > 0 && joClaimGross === 0) {
      ratio = 0;
    }

    const claimAccrued =
      toNum(claim.net_amount) > 0
        ? toNum(claim.net_amount)
        : toNum(claim.total_amount);

    claimedTotal += claimAccrued * ratio;
    paidTotal += toNum(claim.paid_amount) * ratio;
  }

  return {
    claimedTotal: roundMoney2(claimedTotal),
    paidTotal: roundMoney2(paidTotal),
  };
}

export interface JobOrderBudgetComparisonRow {
  key: 'tech_labor' | 'helper_labor' | 'total_labor' | 'materials' | 'subcontractors' | 'expenses' | 'penalties';
  label: string;
  subtitle?: string;
  tabTarget?: string;
  isSubRow?: boolean;
  hasDays: boolean;
  plannedDays: number | null;
  actualDays: number | null;
  daysVariance: number | null;
  daysUsagePercent: number | null;
  plannedAmount: number;
  actualAmount: number;
  amountVariance: number;
  amountUsagePercent: number | null;
  status: 'within' | 'warning' | 'over' | 'unbudgeted_spend' | 'idle';
}

export interface JobOrderBudgetComparisonResult {
  plannedTechCount: number;
  plannedTechDaysEach: number;
  plannedTechDailyWage: number;
  plannedTechManDays: number;
  plannedTechCost: number;
  plannedHelperCount: number;
  plannedHelperDaysEach: number;
  plannedHelperDailyWage: number;
  plannedHelperManDays: number;
  plannedHelperCost: number;
  plannedTotalManDays: number;
  actualTechManDays: number;
  actualHelperManDays: number;
  actualTotalManDays: number;
  manDaysVariance: number;
  rows: JobOrderBudgetComparisonRow[];
  totalPlanned: number;
  totalActual: number;
  totalVariance: number;
  totalUsagePercent: number | null;
  hasBoqBreakdown: boolean;
}

function classifyBudgetStatus(
  planned: number,
  actual: number,
  isDeduction = false
): 'within' | 'warning' | 'over' | 'unbudgeted_spend' | 'idle' {
  if (isDeduction) return 'within';
  if (planned <= 0 && actual <= 0) return 'idle';
  if (planned <= 0 && actual > 0) return 'unbudgeted_spend';
  if (actual > planned) return 'over';
  const pct = (actual / planned) * 100;
  if (pct >= 85) return 'warning';
  return 'within';
}

/**
 * يقارن بين جميع بنود الميزانية التقديرية لبند المقايسة (عدد يوميات الفنيين والمساعدين وتكاليفهم،
 * الخامات، مقاولي الباطن، المصروفات المباشرة والمحمّلة ABC) وبين المنصرف الفعلي في دفتر أستاذ أمر الشغل.
 */
export function computeJobOrderBudgetComparison(
  boq: any,
  actuals: {
    techDays: number;
    techCost: number;
    helperDays: number;
    helperCost: number;
    materialsTotal: number;
    subClaimsTotal: number;
    directExpensesTotal: number;
    allocatedExpensesTotal: number;
    penaltiesTotal?: number;
  }
): JobOrderBudgetComparisonResult {
  const b = boq && typeof boq === 'object' ? boq : null;
  const hasBoqBreakdown = Boolean(b);

  const plannedTechCount = toNum(b?.tech_count);
  const plannedTechDailyWage = toNum(b?.tech_daily_wage);
  const rawTechDays = b?.tech_days;
  const fallbackLaborDays = toNum(b?.labor_days);
  const plannedTechDaysEach =
    rawTechDays !== null && rawTechDays !== undefined
      ? toNum(rawTechDays)
      : fallbackLaborDays;

  const plannedHelperCount = toNum(b?.helper_count);
  const plannedHelperDailyWage = toNum(b?.helper_daily_wage);
  const rawHelperDays = b?.helper_days;
  const plannedHelperDaysEach =
    rawHelperDays !== null && rawHelperDays !== undefined
      ? toNum(rawHelperDays)
      : fallbackLaborDays;

  // إجمالي عدد يوميات العمالة المخططة = عدد الأفراد × عدد أيام العمل
  const plannedTechManDays =
    plannedTechCount > 0 && plannedTechDaysEach > 0
      ? roundMoney2(plannedTechCount * plannedTechDaysEach)
      : 0;
  const plannedHelperManDays =
    plannedHelperCount > 0 && plannedHelperDaysEach > 0
      ? roundMoney2(plannedHelperCount * plannedHelperDaysEach)
      : 0;
  const plannedTotalManDays = roundMoney2(plannedTechManDays + plannedHelperManDays);

  const plannedTechCost = roundMoney2(plannedTechManDays * plannedTechDailyWage);
  const plannedHelperCost = roundMoney2(plannedHelperManDays * plannedHelperDailyWage);

  const rawEstLabor = roundMoney2(toNum(b?.estimated_labor_cost));
  const plannedLaborCost =
    rawEstLabor > 0 ? rawEstLabor : roundMoney2(plannedTechCost + plannedHelperCost);
  const plannedMaterialCost = roundMoney2(toNum(b?.estimated_material_cost));
  const plannedSubcontractorCost = roundMoney2(toNum(b?.estimated_subcontractor_cost));
  const plannedExpensesCost = roundMoney2(toNum(b?.estimated_expenses_cost));

  const actualTechManDays = roundMoney2(toNum(actuals.techDays));
  const actualTechCost = roundMoney2(toNum(actuals.techCost));
  const actualHelperManDays = roundMoney2(toNum(actuals.helperDays));
  const actualHelperCost = roundMoney2(toNum(actuals.helperCost));
  const actualTotalManDays = roundMoney2(actualTechManDays + actualHelperManDays);
  const actualLaborCost = roundMoney2(actualTechCost + actualHelperCost);

  const actualMaterials = roundMoney2(toNum(actuals.materialsTotal));
  const actualSubClaims = roundMoney2(toNum(actuals.subClaimsTotal));
  const actualDirectExpenses = roundMoney2(toNum(actuals.directExpensesTotal));
  const actualAllocatedAbc = roundMoney2(toNum(actuals.allocatedExpensesTotal));
  const actualExpensesCombined = roundMoney2(actualDirectExpenses + actualAllocatedAbc);
  const actualPenalties = roundMoney2(toNum(actuals.penaltiesTotal));

  const calcPct = (actual: number, planned: number): number | null => {
    if (planned <= 0) return actual > 0 ? 100 : null;
    return roundMoney2((actual / planned) * 100);
  };

  const rows: JobOrderBudgetComparisonRow[] = [
    {
      key: 'tech_labor',
      label: 'يوميات الفنيين (صنايعية)',
      subtitle:
        plannedTechCount > 0 && plannedTechDaysEach > 0
          ? `${plannedTechCount} فني × ${plannedTechDaysEach} يوم × ${plannedTechDailyWage} ر.س`
          : undefined,
      tabTarget: 'يوميات عمالة',
      isSubRow: true,
      hasDays: true,
      plannedDays: plannedTechManDays,
      actualDays: actualTechManDays,
      daysVariance: roundMoney2(plannedTechManDays - actualTechManDays),
      daysUsagePercent: calcPct(actualTechManDays, plannedTechManDays),
      plannedAmount: plannedTechCost,
      actualAmount: actualTechCost,
      amountVariance: roundMoney2(plannedTechCost - actualTechCost),
      amountUsagePercent: calcPct(actualTechCost, plannedTechCost),
      status: classifyBudgetStatus(
        plannedTechCost > 0 ? plannedTechCost : plannedTechManDays,
        plannedTechCost > 0 ? actualTechCost : actualTechManDays
      ),
    },
    {
      key: 'helper_labor',
      label: 'يوميات المساعدين (عمال)',
      subtitle:
        plannedHelperCount > 0 && plannedHelperDaysEach > 0
          ? `${plannedHelperCount} مساعد × ${plannedHelperDaysEach} يوم × ${plannedHelperDailyWage} ر.س`
          : undefined,
      tabTarget: 'يوميات عمالة',
      isSubRow: true,
      hasDays: true,
      plannedDays: plannedHelperManDays,
      actualDays: actualHelperManDays,
      daysVariance: roundMoney2(plannedHelperManDays - actualHelperManDays),
      daysUsagePercent: calcPct(actualHelperManDays, plannedHelperManDays),
      plannedAmount: plannedHelperCost,
      actualAmount: actualHelperCost,
      amountVariance: roundMoney2(plannedHelperCost - actualHelperCost),
      amountUsagePercent: calcPct(actualHelperCost, plannedHelperCost),
      status: classifyBudgetStatus(
        plannedHelperCost > 0 ? plannedHelperCost : plannedHelperManDays,
        plannedHelperCost > 0 ? actualHelperCost : actualHelperManDays
      ),
    },
    {
      key: 'total_labor',
      label: 'إجمالي العمالة (يوميات وتكلفة)',
      subtitle:
        plannedTotalManDays === 0 && plannedLaborCost > 0
          ? 'ميزانية عمالة إجمالية بدون تفصيل أيام'
          : undefined,
      tabTarget: 'يوميات عمالة',
      hasDays: true,
      plannedDays: plannedTotalManDays,
      actualDays: actualTotalManDays,
      daysVariance: roundMoney2(plannedTotalManDays - actualTotalManDays),
      daysUsagePercent: calcPct(actualTotalManDays, plannedTotalManDays),
      plannedAmount: plannedLaborCost,
      actualAmount: actualLaborCost,
      amountVariance: roundMoney2(plannedLaborCost - actualLaborCost),
      amountUsagePercent: calcPct(actualLaborCost, plannedLaborCost),
      status: classifyBudgetStatus(plannedLaborCost, actualLaborCost),
    },
    {
      key: 'materials',
      label: 'الخامات والمواد',
      tabTarget: 'خامات مصروفة',
      hasDays: false,
      plannedDays: null,
      actualDays: null,
      daysVariance: null,
      daysUsagePercent: null,
      plannedAmount: plannedMaterialCost,
      actualAmount: actualMaterials,
      amountVariance: roundMoney2(plannedMaterialCost - actualMaterials),
      amountUsagePercent: calcPct(actualMaterials, plannedMaterialCost),
      status: classifyBudgetStatus(plannedMaterialCost, actualMaterials),
    },
    {
      key: 'subcontractors',
      label: 'مقاولي الباطن والمستخلصات',
      tabTarget: 'دفعات مقاولين',
      hasDays: false,
      plannedDays: null,
      actualDays: null,
      daysVariance: null,
      daysUsagePercent: null,
      plannedAmount: plannedSubcontractorCost,
      actualAmount: actualSubClaims,
      amountVariance: roundMoney2(plannedSubcontractorCost - actualSubClaims),
      amountUsagePercent: calcPct(actualSubClaims, plannedSubcontractorCost),
      status: classifyBudgetStatus(plannedSubcontractorCost, actualSubClaims),
    },
    {
      key: 'expenses',
      label: 'المصروفات النثرية والتحميل (ABC)',
      subtitle:
        actualDirectExpenses > 0 || actualAllocatedAbc > 0
          ? `مباشرة: ${actualDirectExpenses.toLocaleString('en-US')} | تحميل ABC: ${actualAllocatedAbc.toLocaleString('en-US')}`
          : undefined,
      tabTarget: 'مصروفات نثرية',
      hasDays: false,
      plannedDays: null,
      actualDays: null,
      daysVariance: null,
      daysUsagePercent: null,
      plannedAmount: plannedExpensesCost,
      actualAmount: actualExpensesCombined,
      amountVariance: roundMoney2(plannedExpensesCost - actualExpensesCombined),
      amountUsagePercent: calcPct(actualExpensesCombined, plannedExpensesCost),
      status: classifyBudgetStatus(plannedExpensesCost, actualExpensesCombined),
    },
  ];

  if (actualPenalties > 0) {
    rows.push({
      key: 'penalties',
      label: 'الجزاءات المخصومة من التكلفة',
      tabTarget: 'جزاءات',
      hasDays: false,
      plannedDays: null,
      actualDays: null,
      daysVariance: null,
      daysUsagePercent: null,
      plannedAmount: 0,
      actualAmount: -actualPenalties,
      amountVariance: actualPenalties,
      amountUsagePercent: null,
      status: 'within',
    });
  }

  const totalPlanned = roundMoney2(
    plannedLaborCost + plannedMaterialCost + plannedSubcontractorCost + plannedExpensesCost
  );
  const totalActual = roundMoney2(
    actualLaborCost + actualMaterials + actualSubClaims + actualExpensesCombined - actualPenalties
  );
  const totalVariance = roundMoney2(totalPlanned - totalActual);
  const totalUsagePercent = calcPct(totalActual, totalPlanned);

  return {
    plannedTechCount,
    plannedTechDaysEach,
    plannedTechDailyWage,
    plannedTechManDays,
    plannedTechCost,
    plannedHelperCount,
    plannedHelperDaysEach,
    plannedHelperDailyWage,
    plannedHelperManDays,
    plannedHelperCost,
    plannedTotalManDays,
    actualTechManDays,
    actualHelperManDays,
    actualTotalManDays,
    manDaysVariance: roundMoney2(plannedTotalManDays - actualTotalManDays),
    rows,
    totalPlanned,
    totalActual,
    totalVariance,
    totalUsagePercent,
    hasBoqBreakdown,
  };
}

export interface JobOrderClientReceivableBreakdown {
  grossContractAmount: number;
  clientMaterialsAmount: number;
  laborNetAmount: number;
  retentionPercent: number;
  retentionAmount: number;
  netAfterRetention: number;
  collectedAmount: number;
  remainingWithRetention: number;
  remainingAtClient: number;
}

/**
 * يحسب صافي المستحق طرف العميل لأمر تشغيل بعد طرح خامات العميل ثم خصم نسبة ضمان الأعمال (الافتراضي 10%)
 * من صافي شغل اليد فقط (وليس من الخامات)، مع طرح ما تم تحصيله فعلياً بسندات القبض:
 * 1) إجمالي سعر البند التعاقدي (من boq_budget أو assigned_qty × unit_price)
 * 2) (-) الخامات المخصومة (توريد العميل) = صافي شغل اليد (المبلغ مع ضمان الأعمال)
 * 3) (-) ضمان الأعمال (نسبة الضمان × صافي شغل اليد) = الصافي المستحق بعد خصم الضمان
 * 4) (-) المحصّل بسندات القبض = المتبقي مع الضمان / المتبقي بعد خصم الضمان
 */
export function computeJobOrderClientReceivable(
  jobOrder: any,
  options: {
    boqOverride?: any;
    grossAmountOverride?: number;
    clientMaterialsAmount?: number;
    collectedAmount?: number;
    defaultRetentionPercent?: number;
  } = {}
): JobOrderClientReceivableBreakdown {
  const boq = options.boqOverride ?? jobOrder?.boq_budget ?? null;
  const assignedQty = toNum(jobOrder?.assigned_qty);
  const joUnitPrice = toNum(jobOrder?.unit_price);

  let grossContractAmount = 0;
  if (options.grossAmountOverride !== undefined && toNum(options.grossAmountOverride) > 0) {
    grossContractAmount = roundMoney2(toNum(options.grossAmountOverride));
  } else if (boq && typeof boq === 'object') {
    const boqUnitPrice = toNum(boq.unit_contract_price);
    const boqContractQty = toNum(boq.contract_quantity);
    const boqContractTotal =
      toNum(boq.total_contract_amount) || roundMoney2(boqContractQty * boqUnitPrice);

    if (assignedQty > 0 && boqUnitPrice > 0) {
      if (boqContractQty > 0 && Math.abs(assignedQty - boqContractQty) < 0.001) {
        grossContractAmount = roundMoney2(boqContractTotal);
      } else {
        grossContractAmount = roundMoney2(assignedQty * boqUnitPrice);
      }
    } else if (boqContractTotal > 0) {
      grossContractAmount = roundMoney2(boqContractTotal);
    } else {
      grossContractAmount = roundMoney2(assignedQty * joUnitPrice);
    }
  } else {
    grossContractAmount = roundMoney2(assignedQty * joUnitPrice);
  }

  const clientMaterialsAmount = roundMoney2(Math.max(0, toNum(options.clientMaterialsAmount)));
  const laborNetAmount = roundMoney2(Math.max(0, grossContractAmount - clientMaterialsAmount));

  const rawRet = jobOrder?.retention_percent;
  const fallbackRet = options.defaultRetentionPercent ?? 10;
  const parsedRet =
    rawRet !== null && rawRet !== undefined && String(rawRet).trim() !== '' && Number.isFinite(Number(rawRet))
      ? Number(rawRet)
      : fallbackRet;
  const retentionPercent = Math.min(100, Math.max(0, parsedRet));

  const retentionAmount = roundMoney2(laborNetAmount * (retentionPercent / 100));
  const netAfterRetention = roundMoney2(Math.max(0, laborNetAmount - retentionAmount));
  const collectedAmount = roundMoney2(Math.max(0, toNum(options.collectedAmount)));
  const remainingWithRetention = roundMoney2(Math.max(0, laborNetAmount - collectedAmount));
  const remainingAtClient = roundMoney2(Math.max(0, netAfterRetention - collectedAmount));

  return {
    grossContractAmount,
    clientMaterialsAmount,
    laborNetAmount,
    retentionPercent,
    retentionAmount,
    netAfterRetention,
    collectedAmount,
    remainingWithRetention,
    remainingAtClient,
  };
}

export function summarizeJobOrdersClientReceivables(
  items: Array<{ client_receivable?: JobOrderClientReceivableBreakdown | null }>
): Omit<JobOrderClientReceivableBreakdown, 'retentionPercent'> {
  let grossContractAmount = 0;
  let clientMaterialsAmount = 0;
  let laborNetAmount = 0;
  let retentionAmount = 0;
  let netAfterRetention = 0;
  let collectedAmount = 0;
  let remainingWithRetention = 0;
  let remainingAtClient = 0;

  for (const item of items || []) {
    const rec = item?.client_receivable;
    if (!rec) continue;
    grossContractAmount += toNum(rec.grossContractAmount);
    clientMaterialsAmount += toNum(rec.clientMaterialsAmount);
    laborNetAmount += toNum(rec.laborNetAmount);
    retentionAmount += toNum(rec.retentionAmount);
    netAfterRetention += toNum(rec.netAfterRetention);
    collectedAmount += toNum(rec.collectedAmount);
    remainingWithRetention += toNum(rec.remainingWithRetention);
    remainingAtClient += toNum(rec.remainingAtClient);
  }

  return {
    grossContractAmount: roundMoney2(grossContractAmount),
    clientMaterialsAmount: roundMoney2(clientMaterialsAmount),
    laborNetAmount: roundMoney2(laborNetAmount),
    retentionAmount: roundMoney2(retentionAmount),
    netAfterRetention: roundMoney2(netAfterRetention),
    collectedAmount: roundMoney2(collectedAmount),
    remainingWithRetention: roundMoney2(remainingWithRetention),
    remainingAtClient: roundMoney2(remainingAtClient),
  };
}

export interface JobOrderProfitAfterRetention {
  companyActualCost: number;
  profitWithRetention: number;
  profitAfterRetention: number;
  marginAfterRetentionPercent: number;
}

/**
 * يحسب صافي مكسب (أو خسارة) بند أمر الشغل مخصوماً منه ضمان الأعمال (10% على شغل اليد):
 * - يستبعد من التكلفة الفعلية أي خامات عميل صُرفت بالفعل (Math.min(materialsIssued, clientMaterials))
 *   لمنع خصم خامات العميل مرتين لأنها مطروحة مسبقاً من laborNetAmount و netAfterRetention.
 * - مكسب البند بعد خصم الضمان = netAfterRetention - companyActualCost
 * - مكسب البند مع الضمان = laborNetAmount - companyActualCost
 */
export function computeJobOrderProfitAfterRetention(
  clientReceivable: JobOrderClientReceivableBreakdown,
  totalActualCost: number,
  materialsIssuedTotal = 0
): JobOrderProfitAfterRetention {
  const issued = Math.max(0, toNum(materialsIssuedTotal));
  const clientMat = Math.max(0, toNum(clientReceivable?.clientMaterialsAmount));
  const overlapClientMaterials = Math.min(issued, clientMat);
  const companyActualCost = roundMoney2(Math.max(0, toNum(totalActualCost) - overlapClientMaterials));
  const profitWithRetention = roundMoney2(toNum(clientReceivable?.laborNetAmount) - companyActualCost);
  const profitAfterRetention = roundMoney2(toNum(clientReceivable?.netAfterRetention) - companyActualCost);
  const base = toNum(clientReceivable?.netAfterRetention);
  const marginAfterRetentionPercent = base > 0 ? roundMoney2((profitAfterRetention / base) * 100) : 0;

  return {
    companyActualCost,
    profitWithRetention,
    profitAfterRetention,
    marginAfterRetentionPercent,
  };
}
