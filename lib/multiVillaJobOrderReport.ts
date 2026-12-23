import {
  computeJobOrderBudgetComparison,
  computeJobOrderClientReceivable,
  computeJobOrderProfitAfterRetention,
  computeJobOrderSubcontractorTotals,
  isHelperOrGeneralWorkerRole,
  resolveJobOrderTargetBudget,
  roundMoney2,
  type JobOrderClientReceivableBreakdown,
  type JobOrderProfitAfterRetention,
} from './projectBudgetCalculations.ts';

export interface MultiVillaJobOrderRow {
  jobOrderId: string;
  orderNumber: string;
  projectId: string;
  villaName: string;
  workItem: string;
  status: string;
  executorName: string;
  boqBudget: number;
  plannedTechManDays: number;
  plannedTechCost: number;
  plannedHelperManDays: number;
  plannedHelperCost: number;
  techDays: number;
  techCost: number;
  helperDays: number;
  helperCost: number;
  laborTotal: number;
  materialsTotal: number;
  directExpensesTotal: number;
  allocatedExpensesTotal: number;
  subClaimsTotal: number;
  penaltiesTotal: number;
  totalActualCost: number;
  budgetRemaining: number;
  invoicesTotal: number;
  receiptsTotal: number;
  clientReceivable: JobOrderClientReceivableBreakdown;
  profitSummary: JobOrderProfitAfterRetention;
  netCashFlow: number;
}

export interface MultiVillaGroupSummary {
  projectId: string;
  villaName: string;
  ordersCount: number;
  boqBudget: number;
  laborTotal: number;
  laborDays: number;
  materialsTotal: number;
  expensesTotal: number;
  subClaimsTotal: number;
  penaltiesTotal: number;
  totalActualCost: number;
  companyActualCost: number;
  invoicesTotal: number;
  receiptsTotal: number;
  grossContractAmount: number;
  clientMaterialsAmount: number;
  laborNetAmount: number;
  retentionAmount: number;
  netAfterRetention: number;
  remainingWithRetention: number;
  remainingAtClient: number;
  profitWithRetention: number;
  profitAfterRetention: number;
}

export interface MultiVillaUnifiedLedgerRow {
  source_id?: string;
  job_order_id: string;
  order_number: string;
  project_id: string;
  villa_name: string;
  work_item: string;
  trans_date: string;
  trans_type: string;
  trans_desc: string;
  qty: number;
  amount: number;
  worker_role?: string;
  is_abc?: boolean;
}

export interface MultiVillaReportAggregation {
  rows: MultiVillaJobOrderRow[];
  byVilla: MultiVillaGroupSummary[];
  unifiedLedger: MultiVillaUnifiedLedgerRow[];
  totals: {
    ordersCount: number;
    villasCount: number;
    workItemsCount: number;
    boqBudget: number;
    budgetRemaining: number;
    plannedTechManDays: number;
    plannedTechCost: number;
    plannedHelperManDays: number;
    plannedHelperCost: number;
    techDays: number;
    techCost: number;
    helperDays: number;
    helperCost: number;
    laborTotal: number;
    materialsTotal: number;
    directExpensesTotal: number;
    allocatedExpensesTotal: number;
    subClaimsTotal: number;
    penaltiesTotal: number;
    totalActualCost: number;
    companyActualCost: number;
    invoicesTotal: number;
    receiptsTotal: number;
    grossContractAmount: number;
    clientMaterialsAmount: number;
    laborNetAmount: number;
    retentionAmount: number;
    netAfterRetention: number;
    remainingWithRetention: number;
    remainingAtClient: number;
    profitWithRetention: number;
    profitAfterRetention: number;
    netCashFlow: number;
  };
}

export function formatVillaDisplayName(jo: any): string {
  const baseName = String(
    jo?.projects?.Property || jo?.projects?.project_name || jo?.boq_budget?.Property || 'مشروع غير محدد'
  ).trim();
  const unitType = String(jo?.projects?.unit_type || '').trim();
  if (unitType && !baseName.includes(`(${unitType})`)) {
    return `${baseName} (${unitType})`;
  }
  return baseName;
}

export function extractDistinctVillas(jobOrders: any[]): Array<{ id: string; name: string; count: number }> {
  const map = new Map<string, { id: string; name: string; count: number }>();
  for (const jo of jobOrders || []) {
    const pid = String(jo?.project_id || '');
    if (!pid) continue;
    const name = formatVillaDisplayName(jo);
    const existing = map.get(pid);
    if (existing) {
      existing.count += 1;
    } else {
      map.set(pid, { id: pid, name, count: 1 });
    }
  }
  return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name, 'ar'));
}

export function extractDistinctWorkItems(
  jobOrders: any[],
  selectedProjectIds: string[] = []
): Array<{ workItem: string; count: number }> {
  const projectSet = selectedProjectIds.length > 0 ? new Set(selectedProjectIds.map(String)) : null;
  const map = new Map<string, number>();
  for (const jo of jobOrders || []) {
    if (projectSet && !projectSet.has(String(jo?.project_id || ''))) continue;
    const wi = String(jo?.boq_budget?.work_item || jo?.job_order_name || 'بند عام').trim();
    map.set(wi, (map.get(wi) || 0) + 1);
  }
  return Array.from(map.entries())
    .map(([workItem, count]) => ({ workItem, count }))
    .sort((a, b) => a.workItem.localeCompare(b.workItem, 'ar'));
}

export function filterJobOrdersByVillasAndItems(
  jobOrders: any[],
  selectedProjectIds: string[],
  selectedWorkItems: string[],
  statusFilter = ''
): any[] {
  const projectSet = selectedProjectIds.length > 0 ? new Set(selectedProjectIds.map(String)) : null;
  const itemSet = selectedWorkItems.length > 0 ? new Set(selectedWorkItems.map((s) => String(s).trim())) : null;

  return (jobOrders || []).filter((jo) => {
    if (projectSet && !projectSet.has(String(jo?.project_id || ''))) return false;
    const wi = String(jo?.boq_budget?.work_item || jo?.job_order_name || 'بند عام').trim();
    if (itemSet && !itemSet.has(wi)) return false;
    if (statusFilter && String(jo?.status || '') !== statusFilter) return false;
    return true;
  });
}

function isHelperWorkerRow(desc: string, explicitRole?: string): boolean {
  if (explicitRole && String(explicitRole).trim()) {
    return isHelperOrGeneralWorkerRole(explicitRole);
  }
  const match = String(desc || '').match(/\(([^)]+)\)/);
  if (match?.[1]) {
    return isHelperOrGeneralWorkerRole(match[1]);
  }
  return String(desc || '').includes('مساعد') || String(desc || '').includes('عامل عادي');
}

export function aggregateMultiVillaJobOrderReport(params: {
  jobOrders: any[];
  ledgerRows: any[];
  allocatedOverheads?: any[];
  clientMaterialReceipts?: any[];
  subClaimsByJobOrder?: Map<string, number> | Record<string, number>;
}): MultiVillaReportAggregation {
  const {
    jobOrders = [],
    ledgerRows = [],
    allocatedOverheads = [],
    clientMaterialReceipts = [],
    subClaimsByJobOrder,
  } = params;

  const joById = new Map<string, any>();
  for (const jo of jobOrders) {
    if (jo?.id) joById.set(String(jo.id), jo);
  }

  // Group client material receipts (توريد عميل) per job_order_id
  const clientMaterialsMap = new Map<string, number>();
  for (const mr of clientMaterialReceipts || []) {
    if (!mr?.job_order_id) continue;
    if (mr.receipt_type !== 'توريد عميل') continue;
    if (mr.status === 'ملغي') continue;
    const key = String(mr.job_order_id);
    if (!joById.has(key)) continue;
    clientMaterialsMap.set(key, roundMoney2((clientMaterialsMap.get(key) || 0) + Number(mr.total_amount || 0)));
  }

  // Build unified ledger per job order + combined list
  const ledgerByJo = new Map<string, MultiVillaUnifiedLedgerRow[]>();
  const unifiedLedger: MultiVillaUnifiedLedgerRow[] = [];

  const pushLedgerRow = (joId: string, row: Omit<MultiVillaUnifiedLedgerRow, 'job_order_id' | 'order_number' | 'project_id' | 'villa_name' | 'work_item'>) => {
    const jo = joById.get(joId);
    if (!jo) return;
    const enriched: MultiVillaUnifiedLedgerRow = {
      ...row,
      job_order_id: joId,
      order_number: String(jo.order_number || 'JO'),
      project_id: String(jo.project_id || ''),
      villa_name: formatVillaDisplayName(jo),
      work_item: String(jo?.boq_budget?.work_item || jo?.job_order_name || 'بند عام'),
    };
    unifiedLedger.push(enriched);
    const list = ledgerByJo.get(joId) || [];
    list.push(enriched);
    ledgerByJo.set(joId, list);
  };

  for (const row of ledgerRows || []) {
    const joId = String(row?.job_order_id || '');
    if (!joId || !joById.has(joId)) continue;
    pushLedgerRow(joId, {
      source_id: row.source_id ? String(row.source_id) : undefined,
      trans_date: String(row.trans_date || ''),
      trans_type: String(row.trans_type || ''),
      trans_desc: String(row.trans_desc || ''),
      qty: Number(row.qty || 0),
      amount: Number(row.amount || 0),
      worker_role: row.worker_role,
      is_abc: Boolean(row.is_abc),
    });
  }

  for (const ao of allocatedOverheads || []) {
    if (ao?.source_has_job_order) continue;
    const joId = String(ao?.job_order_id || '');
    if (!joId || !joById.has(joId)) continue;
    const workers = ao['عمال اليوم للأمر'] || ao['يوميات الشهر للأمر'] || 1;
    const totalPool = ao['إجمالي عمال اليوم'] || workers;
    pushLedgerRow(joId, {
      source_id: ao.id ? String(ao.id) : undefined,
      trans_date: String(ao['تاريخ المصروف الأصلي'] || ''),
      trans_type: 'مصروفات نثرية',
      trans_desc: `[تحميل مالي ABC - ${workers}/${totalPool} عامل (${ao['نسبة التحميل (%)']}%)] ${ao['البيان / الوصف']} (${ao['آلية التوزيع']})`,
      qty: 1,
      amount: Number(ao['المبلغ المحمل (ر.س)'] || 0),
      is_abc: true,
    });
  }

  unifiedLedger.sort((a, b) => String(b.trans_date || '').localeCompare(String(a.trans_date || '')));

  const rows: MultiVillaJobOrderRow[] = [];
  const villaMap = new Map<string, MultiVillaGroupSummary>();
  const distinctWorkItems = new Set<string>();

  const totals = {
    ordersCount: 0,
    villasCount: 0,
    workItemsCount: 0,
    boqBudget: 0,
    budgetRemaining: 0,
    plannedTechManDays: 0,
    plannedTechCost: 0,
    plannedHelperManDays: 0,
    plannedHelperCost: 0,
    techDays: 0,
    techCost: 0,
    helperDays: 0,
    helperCost: 0,
    laborTotal: 0,
    materialsTotal: 0,
    directExpensesTotal: 0,
    allocatedExpensesTotal: 0,
    subClaimsTotal: 0,
    penaltiesTotal: 0,
    totalActualCost: 0,
    companyActualCost: 0,
    invoicesTotal: 0,
    receiptsTotal: 0,
    grossContractAmount: 0,
    clientMaterialsAmount: 0,
    laborNetAmount: 0,
    retentionAmount: 0,
    netAfterRetention: 0,
    remainingWithRetention: 0,
    remainingAtClient: 0,
    profitWithRetention: 0,
    profitAfterRetention: 0,
    netCashFlow: 0,
  };

  for (const jo of jobOrders) {
    const joId = String(jo.id);
    const joLedger = ledgerByJo.get(joId) || [];
    const villaName = formatVillaDisplayName(jo);
    const workItem = String(jo?.boq_budget?.work_item || jo?.job_order_name || 'بند عام');
    distinctWorkItems.add(workItem);

    let techDays = 0;
    let techCost = 0;
    let helperDays = 0;
    let helperCost = 0;
    let materialsTotal = 0;
    let directExpensesTotal = 0;
    let allocatedExpensesTotal = 0;
    let subClaimsFromView = 0;
    let penaltiesTotal = 0;
    let invoicesTotal = 0;
    let receiptsTotal = 0;

    for (const item of joLedger) {
      const amt = Number(item.amount || 0);
      if (item.trans_type === 'يوميات عمالة') {
        const days = Number(item.qty || 1);
        if (isHelperWorkerRow(item.trans_desc, item.worker_role)) {
          helperDays += days;
          helperCost += amt;
        } else {
          techDays += days;
          techCost += amt;
        }
      } else if (item.trans_type === 'خامات مصروفة') {
        materialsTotal += amt;
      } else if (item.trans_type === 'مصروفات نثرية') {
        if (item.is_abc || String(item.trans_desc).includes('[تحميل مالي')) {
          allocatedExpensesTotal += amt;
        } else {
          directExpensesTotal += amt;
        }
      } else if (item.trans_type === 'دفعات مقاولين') {
        subClaimsFromView += amt;
      } else if (item.trans_type === 'جزاءات') {
        penaltiesTotal += amt;
      } else if (item.trans_type === 'فواتير') {
        invoicesTotal += amt;
      } else if (item.trans_type === 'سندات قبض') {
        receiptsTotal += amt;
      }
    }

    const fromAssignments =
      subClaimsByJobOrder instanceof Map
        ? Number(subClaimsByJobOrder.get(joId) || 0)
        : subClaimsByJobOrder && typeof subClaimsByJobOrder === 'object'
          ? Number(subClaimsByJobOrder[joId] || 0)
          : computeJobOrderSubcontractorTotals(jo.contractor_assignments || []).claimedTotal;
    const subClaimsTotal = roundMoney2(Math.max(subClaimsFromView, fromAssignments));

    const laborTotal = roundMoney2(techCost + helperCost);
    materialsTotal = roundMoney2(materialsTotal);
    directExpensesTotal = roundMoney2(directExpensesTotal);
    allocatedExpensesTotal = roundMoney2(allocatedExpensesTotal);
    penaltiesTotal = roundMoney2(penaltiesTotal);
    invoicesTotal = roundMoney2(invoicesTotal);
    receiptsTotal = roundMoney2(receiptsTotal);

    const totalActualCost = roundMoney2(
      laborTotal + materialsTotal + directExpensesTotal + allocatedExpensesTotal + subClaimsTotal - penaltiesTotal
    );
    const boqBudget = resolveJobOrderTargetBudget(jo);
    const budgetRemaining = roundMoney2(boqBudget - totalActualCost);

    const comparison = computeJobOrderBudgetComparison(jo?.boq_budget || null, {
      techDays,
      techCost,
      helperDays,
      helperCost,
      materialsTotal,
      subClaimsTotal,
      directExpensesTotal,
      allocatedExpensesTotal,
      penaltiesTotal,
    });

    const clientReceivable = computeJobOrderClientReceivable(jo, {
      grossAmountOverride: invoicesTotal > 0 ? invoicesTotal : undefined,
      clientMaterialsAmount: clientMaterialsMap.get(joId) || 0,
      collectedAmount: receiptsTotal,
      defaultRetentionPercent: 10,
    });

    const profitSummary = computeJobOrderProfitAfterRetention(
      clientReceivable,
      totalActualCost,
      materialsTotal
    );

    const netCashFlow = roundMoney2(receiptsTotal - totalActualCost);
    const contractorNames = (jo.assigned_contractors || []).map((c: any) => c?.name).filter(Boolean);
    const executorName =
      jo.executor_type === 'تنفيذ ذاتي' && contractorNames.length === 0
        ? 'تنفيذ ذاتي'
        : contractorNames.length > 0
          ? contractorNames.join(' + ')
          : jo?.partners?.name || 'غير محدد';

    const rowObj: MultiVillaJobOrderRow = {
      jobOrderId: joId,
      orderNumber: String(jo.order_number || 'JO'),
      projectId: String(jo.project_id || ''),
      villaName,
      workItem,
      status: String(jo.status || 'جاري التنفيذ'),
      executorName,
      boqBudget,
      plannedTechManDays: comparison.plannedTechManDays,
      plannedTechCost: comparison.plannedTechCost,
      plannedHelperManDays: comparison.plannedHelperManDays,
      plannedHelperCost: comparison.plannedHelperCost,
      techDays: roundMoney2(techDays),
      techCost: roundMoney2(techCost),
      helperDays: roundMoney2(helperDays),
      helperCost: roundMoney2(helperCost),
      laborTotal,
      materialsTotal,
      directExpensesTotal,
      allocatedExpensesTotal,
      subClaimsTotal,
      penaltiesTotal,
      totalActualCost,
      budgetRemaining,
      invoicesTotal,
      receiptsTotal,
      clientReceivable,
      profitSummary,
      netCashFlow,
    };
    rows.push(rowObj);

    // Aggregate per-villa group
    const pid = rowObj.projectId || villaName;
    const vg = villaMap.get(pid) || {
      projectId: pid,
      villaName,
      ordersCount: 0,
      boqBudget: 0,
      laborTotal: 0,
      laborDays: 0,
      materialsTotal: 0,
      expensesTotal: 0,
      subClaimsTotal: 0,
      penaltiesTotal: 0,
      totalActualCost: 0,
      companyActualCost: 0,
      invoicesTotal: 0,
      receiptsTotal: 0,
      grossContractAmount: 0,
      clientMaterialsAmount: 0,
      laborNetAmount: 0,
      retentionAmount: 0,
      netAfterRetention: 0,
      remainingWithRetention: 0,
      remainingAtClient: 0,
      profitWithRetention: 0,
      profitAfterRetention: 0,
    };
    vg.ordersCount += 1;
    vg.boqBudget = roundMoney2(vg.boqBudget + boqBudget);
    vg.laborTotal = roundMoney2(vg.laborTotal + laborTotal);
    vg.laborDays = roundMoney2(vg.laborDays + techDays + helperDays);
    vg.materialsTotal = roundMoney2(vg.materialsTotal + materialsTotal);
    vg.expensesTotal = roundMoney2(vg.expensesTotal + directExpensesTotal + allocatedExpensesTotal);
    vg.subClaimsTotal = roundMoney2(vg.subClaimsTotal + subClaimsTotal);
    vg.penaltiesTotal = roundMoney2(vg.penaltiesTotal + penaltiesTotal);
    vg.totalActualCost = roundMoney2(vg.totalActualCost + totalActualCost);
    vg.companyActualCost = roundMoney2(vg.companyActualCost + profitSummary.companyActualCost);
    vg.invoicesTotal = roundMoney2(vg.invoicesTotal + invoicesTotal);
    vg.receiptsTotal = roundMoney2(vg.receiptsTotal + receiptsTotal);
    vg.grossContractAmount = roundMoney2(vg.grossContractAmount + clientReceivable.grossContractAmount);
    vg.clientMaterialsAmount = roundMoney2(vg.clientMaterialsAmount + clientReceivable.clientMaterialsAmount);
    vg.laborNetAmount = roundMoney2(vg.laborNetAmount + clientReceivable.laborNetAmount);
    vg.retentionAmount = roundMoney2(vg.retentionAmount + clientReceivable.retentionAmount);
    vg.netAfterRetention = roundMoney2(vg.netAfterRetention + clientReceivable.netAfterRetention);
    vg.remainingWithRetention = roundMoney2(vg.remainingWithRetention + clientReceivable.remainingWithRetention);
    vg.remainingAtClient = roundMoney2(vg.remainingAtClient + clientReceivable.remainingAtClient);
    vg.profitWithRetention = roundMoney2(vg.profitWithRetention + profitSummary.profitWithRetention);
    vg.profitAfterRetention = roundMoney2(vg.profitAfterRetention + profitSummary.profitAfterRetention);
    villaMap.set(pid, vg);

    // Aggregate grand totals
    totals.ordersCount += 1;
    totals.boqBudget += boqBudget;
    totals.plannedTechManDays += comparison.plannedTechManDays;
    totals.plannedTechCost += comparison.plannedTechCost;
    totals.plannedHelperManDays += comparison.plannedHelperManDays;
    totals.plannedHelperCost += comparison.plannedHelperCost;
    totals.techDays += techDays;
    totals.techCost += techCost;
    totals.helperDays += helperDays;
    totals.helperCost += helperCost;
    totals.laborTotal += laborTotal;
    totals.materialsTotal += materialsTotal;
    totals.directExpensesTotal += directExpensesTotal;
    totals.allocatedExpensesTotal += allocatedExpensesTotal;
    totals.subClaimsTotal += subClaimsTotal;
    totals.penaltiesTotal += penaltiesTotal;
    totals.totalActualCost += totalActualCost;
    totals.companyActualCost += profitSummary.companyActualCost;
    totals.invoicesTotal += invoicesTotal;
    totals.receiptsTotal += receiptsTotal;
    totals.grossContractAmount += clientReceivable.grossContractAmount;
    totals.clientMaterialsAmount += clientReceivable.clientMaterialsAmount;
    totals.laborNetAmount += clientReceivable.laborNetAmount;
    totals.retentionAmount += clientReceivable.retentionAmount;
    totals.netAfterRetention += clientReceivable.netAfterRetention;
    totals.remainingWithRetention += clientReceivable.remainingWithRetention;
    totals.remainingAtClient += clientReceivable.remainingAtClient;
    totals.profitWithRetention += profitSummary.profitWithRetention;
    totals.profitAfterRetention += profitSummary.profitAfterRetention;
  }

  // Round grand totals
  for (const key of Object.keys(totals) as Array<keyof typeof totals>) {
    if (key !== 'ordersCount' && key !== 'villasCount' && key !== 'workItemsCount') {
      totals[key] = roundMoney2(totals[key]);
    }
  }
  totals.villasCount = villaMap.size;
  totals.workItemsCount = distinctWorkItems.size;
  totals.budgetRemaining = roundMoney2(totals.boqBudget - totals.totalActualCost);
  totals.netCashFlow = roundMoney2(totals.receiptsTotal - totals.totalActualCost);

  const byVilla = Array.from(villaMap.values()).sort((a, b) => a.villaName.localeCompare(b.villaName, 'ar'));
  rows.sort((a, b) => a.villaName.localeCompare(b.villaName, 'ar') || a.orderNumber.localeCompare(b.orderNumber, 'en'));

  return { rows, byVilla, unifiedLedger, totals };
}
