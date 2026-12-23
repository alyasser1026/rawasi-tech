export interface ViolationAllocationTarget {
  project_id: string;
  site_name: string;
  job_order_id: string;
  order_number?: string;
  work_item?: string;
  amount: number;
}

const roundMoney2 = (n: number): number =>
  Math.round((Number(n || 0) + Number.EPSILON) * 100) / 100;

/**
 * Splits a total deduction amount equally across the selected (project, job_order) targets,
 * placing any ±0.01 halala rounding remainder on the last target so the sum strictly equals totalAmount.
 */
export function splitAmountEquallyAcrossTargets<T extends Omit<ViolationAllocationTarget, 'amount'>>(
  totalAmount: number,
  targets: T[]
): Array<T & { amount: number }> {
  const cleanTotal = roundMoney2(Math.max(0, Number(totalAmount || 0)));
  if (!Array.isArray(targets) || targets.length === 0) return [];
  if (targets.length === 1) {
    return [{ ...targets[0], amount: cleanTotal }];
  }

  const baseShare = roundMoney2(cleanTotal / targets.length);
  let running = 0;

  return targets.map((t, idx) => {
    if (idx === targets.length - 1) {
      const remainder = roundMoney2(Math.max(0, cleanTotal - running));
      return { ...t, amount: remainder };
    }
    running = roundMoney2(running + baseShare);
    return { ...t, amount: baseShare };
  });
}

/**
 * Validates and expands a base violation payload across one or more (project, job_order) allocations.
 * - If allocations is empty: returns a single general violation row (project_id = null, job_order_id = null).
 * - If allocations has 1 item: returns a single row linked to that project & job order.
 * - If allocations has N > 1 items: validates that sum(alloc.amount) === totalAmount (within 0.01)
 *   and produces N balanced violation rows with clear per-share reason labels.
 */
export function buildViolationRowsFromAllocations(
  basePayload: Record<string, any>,
  allocations: ViolationAllocationTarget[]
): Array<Record<string, any>> {
  const totalAmount = roundMoney2(Number(basePayload?.amount || 0));
  if (!Number.isFinite(totalAmount) || totalAmount <= 0) {
    throw new Error('يرجى إدخال قيمة مبلغ مخصوم أكبر من صفر');
  }

  const validAllocs = (allocations || []).filter(
    (a) => a && a.project_id && a.job_order_id
  );

  if (validAllocs.length === 0) {
    return [
      {
        ...basePayload,
        amount: totalAmount,
        project_id: basePayload.project_id || null,
        site_name: basePayload.site_name || null,
        job_order_id: basePayload.job_order_id || null,
      },
    ];
  }

  if (validAllocs.length === 1) {
    const only = validAllocs[0];
    return [
      {
        ...basePayload,
        amount: totalAmount,
        project_id: only.project_id,
        site_name: only.site_name || basePayload.site_name || null,
        job_order_id: only.job_order_id,
      },
    ];
  }

  const positiveAllocs = validAllocs.map((a) => ({
    ...a,
    amount: roundMoney2(Number(a.amount || 0)),
  }));

  if (positiveAllocs.some((a) => a.amount <= 0)) {
    throw new Error('كل أمر شغل مختار يجب أن يحصل على مبلغ أكبر من صفر');
  }

  const sumAllocated = roundMoney2(
    positiveAllocs.reduce((sum, a) => sum + a.amount, 0)
  );
  if (Math.abs(sumAllocated - totalAmount) > 0.01) {
    throw new Error(
      `مجموع التوزيع (${sumAllocated.toFixed(2)}) لا يساوي إجمالي الخصم (${totalAmount.toFixed(2)})`
    );
  }

  const baseReason = String(basePayload.reason || '').trim();
  const totalCount = positiveAllocs.length;

  return positiveAllocs.map((alloc, idx) => {
    const shareTag = `توزيع ${idx + 1}/${totalCount} (${alloc.site_name}${alloc.order_number ? ` - ${alloc.order_number}` : ''})`;
    const reason = baseReason ? `${baseReason} — [${shareTag}]` : shareTag;
    return {
      ...basePayload,
      amount: alloc.amount,
      project_id: alloc.project_id,
      site_name: alloc.site_name,
      job_order_id: alloc.job_order_id,
      reason,
    };
  });
}
