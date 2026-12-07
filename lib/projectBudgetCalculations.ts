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
