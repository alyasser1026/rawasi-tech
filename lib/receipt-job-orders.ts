export interface ReceiptJobOrderAllocation {
  job_order_id: string;
  order_number?: string;
  project_id: string | null;
  project_name?: string;
  amount: number;
  description?: string;
}

const toCents = (value: number): number => Math.round((Number(value || 0) + Number.EPSILON) * 100);
const fromCents = (cents: number): number => Number((cents / 100).toFixed(2));

/**
 * Extracts all unique job orders linked to an invoice's lines_data and distributes
 * `targetAmount` (e.g. remaining balance or partial payment) proportionally across them
 * in exact halalas/piasters so SUM(alloc.amount) === targetAmount.
 */
export function buildReceiptJobOrderAllocationsFromInvoice(
  invoice: {
    lines_data?: any[];
    lines?: any[];
    total_amount?: number;
    remaining_amount?: number;
  },
  targetAmount: number,
  projects: Array<{ id: string; Property?: string; project_name?: string; name?: string }> = []
): ReceiptJobOrderAllocation[] {
  const rawLines = Array.isArray(invoice?.lines_data)
    ? invoice.lines_data
    : Array.isArray(invoice?.lines)
      ? invoice.lines
      : [];

  const projectNameById = new Map<string, string>();
  for (const p of projects || []) {
    if (!p?.id) continue;
    projectNameById.set(String(p.id), String(p.Property || p.project_name || p.name || ''));
  }

  const grouped = new Map<
    string,
    {
      job_order_id: string;
      order_number: string;
      project_id: string | null;
      project_name: string;
      weight: number;
      descriptions: string[];
    }
  >();

  for (const line of rawLines) {
    const joId = typeof line?.job_order_id === 'string' ? line.job_order_id.trim() : '';
    if (!joId) continue;

    const projId = typeof line?.project_id === 'string' && line.project_id.trim() ? line.project_id.trim() : null;
    const projName =
      String(line?.project_name || '').trim() ||
      (projId ? projectNameById.get(projId) || '' : '');
    const orderNo = String(line?.order_number || '').trim();
    const desc = String(line?.description || '').trim();

    // Prefer receivable_amount if present, otherwise base_amount / total_price / qty * unit_price
    const lineWeight =
      Number(line?.receivable_amount) > 0
        ? Number(line.receivable_amount)
        : Number(line?.base_amount) > 0
          ? Number(line.base_amount)
          : Number(line?.total_price) > 0
            ? Number(line.total_price)
            : Number(line?.quantity || 0) * Number(line?.unit_price || 0);

    const existing = grouped.get(joId);
    if (existing) {
      existing.weight += Math.max(0, lineWeight);
      if (!existing.order_number && orderNo) existing.order_number = orderNo;
      if (!existing.project_id && projId) existing.project_id = projId;
      if (!existing.project_name && projName) existing.project_name = projName;
      if (desc && !existing.descriptions.includes(desc)) existing.descriptions.push(desc);
    } else {
      grouped.set(joId, {
        job_order_id: joId,
        order_number: orderNo,
        project_id: projId,
        project_name: projName,
        weight: Math.max(0, lineWeight),
        descriptions: desc ? [desc] : [],
      });
    }
  }

  const list = Array.from(grouped.values());
  if (list.length === 0) return [];

  const totalCents = Math.max(0, toCents(targetAmount));
  const totalWeight = list.reduce((sum, item) => sum + item.weight, 0);

  let allocatedCents = 0;
  return list.map((item, idx) => {
    let itemCents = 0;
    if (idx === list.length - 1) {
      itemCents = Math.max(0, totalCents - allocatedCents);
    } else if (totalWeight > 0) {
      itemCents = Math.round(totalCents * (item.weight / totalWeight));
      allocatedCents += itemCents;
    } else {
      itemCents = Math.round(totalCents / list.length);
      allocatedCents += itemCents;
    }

    return {
      job_order_id: item.job_order_id,
      order_number: item.order_number || undefined,
      project_id: item.project_id,
      project_name: item.project_name || undefined,
      amount: fromCents(itemCents),
      description: item.descriptions.slice(0, 2).join(' + ') || undefined,
    };
  });
}

/**
 * Proportionally redistributes `newTotalAmount` across existing allocations so their sum
 * matches `newTotalAmount` exactly.
 */
export function redistributeAllocationsToAmount(
  allocations: ReceiptJobOrderAllocation[],
  newTotalAmount: number
): ReceiptJobOrderAllocation[] {
  if (!Array.isArray(allocations) || allocations.length === 0) return [];
  const totalCents = Math.max(0, toCents(newTotalAmount));
  const currentSum = allocations.reduce((sum, a) => sum + Math.max(0, Number(a.amount || 0)), 0);

  let allocatedCents = 0;
  return allocations.map((alloc, idx) => {
    let nextCents = 0;
    if (idx === allocations.length - 1) {
      nextCents = Math.max(0, totalCents - allocatedCents);
    } else if (currentSum > 0) {
      nextCents = Math.round(totalCents * (Math.max(0, Number(alloc.amount || 0)) / currentSum));
      allocatedCents += nextCents;
    } else {
      nextCents = Math.round(totalCents / allocations.length);
      allocatedCents += nextCents;
    }
    return {
      ...alloc,
      amount: fromCents(nextCents),
    };
  });
}

/**
 * Normalizes and validates multi-job-order payload before inserting/updating `receipt_vouchers`.
 */
export function normalizeReceiptJobOrderPayload(record: {
  amount?: number | string;
  project_ids?: string[] | null;
  job_order_id?: string | null;
  job_order_allocations?: ReceiptJobOrderAllocation[] | null;
}): {
  ok: true;
  job_order_id: string | null;
  job_order_allocations: ReceiptJobOrderAllocation[];
  project_ids: string[] | null;
} | {
  ok: false;
  error: string;
} {
  const cleanId = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
  const amount = Number(record.amount || 0);
  if (!Number.isFinite(amount) || amount <= 0) {
    return { ok: false, error: 'يجب أن يكون المبلغ أكبر من صفر' };
  }

  const rawAllocs = Array.isArray(record.job_order_allocations) ? record.job_order_allocations : [];
  const seen = new Set<string>();
  const cleanedAllocs: ReceiptJobOrderAllocation[] = [];

  for (const row of rawAllocs) {
    const joId = cleanId(row?.job_order_id);
    if (!joId || seen.has(joId)) continue;
    seen.add(joId);
    const rowAmount = Number(row?.amount ?? 0);
    if (!Number.isFinite(rowAmount) || rowAmount < 0) {
      return { ok: false, error: 'مبلغ أحد أوامر الشغل غير صالح' };
    }
    cleanedAllocs.push({
      job_order_id: joId,
      order_number: row?.order_number ? String(row.order_number).trim() : undefined,
      project_id: cleanId(row?.project_id),
      project_name: row?.project_name ? String(row.project_name).trim() : undefined,
      amount: Number(rowAmount.toFixed(2)),
      description: row?.description ? String(row.description).trim() : undefined,
    });
  }

  const scalarJobOrderId = cleanId(record.job_order_id);
  const baseProjectIds = Array.isArray(record.project_ids)
    ? record.project_ids.map((id) => cleanId(id)).filter((id): id is string => Boolean(id))
    : [];

  if (cleanedAllocs.length === 0 && scalarJobOrderId) {
    cleanedAllocs.push({
      job_order_id: scalarJobOrderId,
      project_id: baseProjectIds.length === 1 ? baseProjectIds[0] : null,
      amount: Number(amount.toFixed(2)),
    });
  }

  const mergedProjectIds = Array.from(
    new Set([
      ...baseProjectIds,
      ...cleanedAllocs.map((a) => a.project_id).filter((id): id is string => Boolean(id)),
    ])
  );

  if (mergedProjectIds.length > 0 && cleanedAllocs.length === 0) {
    return { ok: false, error: 'يرجى اختيار أمر شغل واحد على الأقل عشان التحصيل يتسجل عليه' };
  }

  if (cleanedAllocs.length > 0) {
    const allocSumCents = cleanedAllocs.reduce((sum, a) => sum + toCents(a.amount), 0);
    const targetCents = toCents(amount);
    if (Math.abs(allocSumCents - targetCents) > 1) {
      return {
        ok: false,
        error: `مجموع مبالغ أوامر الشغل (${fromCents(allocSumCents)}) يجب أن يساوي المبلغ المُحصّل (${fromCents(targetCents)}). اضغط «توزيع تلقائي» لضبطها.`,
      };
    }
  }

  return {
    ok: true,
    job_order_id: cleanedAllocs.length === 1 ? cleanedAllocs[0].job_order_id : null,
    job_order_allocations: cleanedAllocs,
    project_ids: mergedProjectIds.length > 0 ? mergedProjectIds : null,
  };
}
