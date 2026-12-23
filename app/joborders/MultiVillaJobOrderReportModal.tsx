"use client";

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import * as XLSX from 'xlsx';
import { THEME } from '@/lib/theme';
import { formatCurrency, fetchAllSupabaseData } from '@/lib/helpers';
import { supabase } from '@/lib/supabase';
import LoadingScreen from '@/components/LoadingScreen';
import ReportOfficialHeader from '@/components/ReportOfficialHeader';
import ReportContactFooter from '@/components/ReportContactFooter';
import { printReportElement } from '@/lib/printReportElement';
import { buildDocumentFileName } from '@/lib/documentFileName';
import { fetchDailyWorkerExpenseAllocations } from '@/lib/dailyWorkerExpenseAllocation';
import {
  isHelperOrGeneralWorkerRole,
  resolveAuthoritativeWorkerRole,
} from '@/lib/projectBudgetCalculations';
import {
  aggregateMultiVillaJobOrderReport,
  extractDistinctVillas,
  extractDistinctWorkItems,
  filterJobOrdersByVillasAndItems,
} from '@/lib/multiVillaJobOrderReport';
import {
  AlertTriangle,
  BookOpen,
  Building2,
  Check,
  CheckSquare,
  Download,
  FileSpreadsheet,
  Filter,
  HardHat,
  Layers,
  Package,
  Printer,
  Receipt,
  Search,
  Square,
  Users,
  Wallet,
  X,
} from 'lucide-react';

interface MultiVillaJobOrderReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** Optional pre-loaded job orders from JobOrders page; if omitted, fetched automatically */
  jobOrders?: any[];
  /** Optional pre-selected job order IDs (e.g. checked checkboxes on JobOrders page) */
  initialSelectedJobOrderIds?: string[];
}

export default function MultiVillaJobOrderReportModal({
  isOpen,
  onClose,
  jobOrders: externalJobOrders,
  initialSelectedJobOrderIds = [],
}: MultiVillaJobOrderReportModalProps) {
  const [mounted, setMounted] = useState(false);
  const [internalJobOrders, setInternalJobOrders] = useState<any[]>([]);
  const [loadingJobOrders, setLoadingJobOrders] = useState(false);

  const [selectedProjectIds, setSelectedProjectIds] = useState<string[]>([]);
  const [selectedWorkItems, setSelectedWorkItems] = useState<string[]>([]);
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [villaSearch, setVillaSearch] = useState('');
  const [showPicker, setShowPicker] = useState(true);
  const [activeTab, setActiveTab] = useState<string>('ملخص الفلل والبنود');

  const [loadingLedger, setLoadingLedger] = useState(false);
  const [ledgerRows, setLedgerRows] = useState<any[]>([]);
  const [allocatedOverheads, setAllocatedOverheads] = useState<any[]>([]);
  const [clientMaterialReceipts, setClientMaterialReceipts] = useState<any[]>([]);

  useEffect(() => {
    setMounted(true);
  }, []);

  // Load job orders if not supplied by parent (e.g. when opened from /reports)
  useEffect(() => {
    if (!isOpen) return;
    if (Array.isArray(externalJobOrders) && externalJobOrders.length > 0) {
      setInternalJobOrders(externalJobOrders);
      return;
    }
    let cancelled = false;
    setLoadingJobOrders(true);
    (async () => {
      try {
        const data = await fetchAllSupabaseData(
          supabase,
          'job_orders',
          `
            *,
            projects:project_id(project_name, Property, unit_type),
            partners!job_orders_contractor_id_fkey(name),
            boq_budget:boq_budget_id(id, work_item, budget_code, Property, contract_quantity, actual_quantity, completed_percentage, execution_status, unit, start_date, end_date, total_contract_amount, unit_contract_price, estimated_labor_cost, estimated_material_cost, estimated_subcontractor_cost, estimated_expenses_cost, tech_count, tech_days, tech_daily_wage, helper_count, helper_days, helper_daily_wage, labor_days, subcontractor_rebar_cost, subcontractor_concrete_cost, subcontractor_other_cost),
            contractor_assignments:contractor_assignments!contractor_assignments_job_order_id_fkey(
              id, contractor_id, assigned_qty, unit_price, status, claim_id,
              partners:contractor_id(id, name, code),
              sub_claims:sub_claims!contractor_assignments_claim_id_fkey(id, total_amount, net_amount, paid_amount, status, is_posted)
            )
          `,
          'created_at',
          false
        );
        if (!cancelled) setInternalJobOrders(data || []);
      } catch {
        try {
          const fallback = await fetchAllSupabaseData(
            supabase,
            'job_orders',
            `*, projects:project_id(project_name, Property, unit_type), partners!job_orders_contractor_id_fkey(name), boq_budget:boq_budget_id(id, work_item, budget_code, Property, contract_quantity, unit, total_contract_amount, unit_contract_price, estimated_labor_cost, estimated_material_cost, estimated_subcontractor_cost, estimated_expenses_cost, tech_count, tech_days, tech_daily_wage, helper_count, helper_days, helper_daily_wage, labor_days)`,
            'created_at',
            false
          );
          if (!cancelled) setInternalJobOrders(fallback || []);
        } catch {
          if (!cancelled) setInternalJobOrders([]);
        }
      } finally {
        if (!cancelled) setLoadingJobOrders(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isOpen, externalJobOrders]);

  const allJobOrders = useMemo(
    () => (Array.isArray(externalJobOrders) && externalJobOrders.length > 0 ? externalJobOrders : internalJobOrders),
    [externalJobOrders, internalJobOrders]
  );

  // Pre-seed selection if user opened modal with checked job orders
  useEffect(() => {
    if (!isOpen || !allJobOrders.length) return;
    if (initialSelectedJobOrderIds.length > 0) {
      const idSet = new Set(initialSelectedJobOrderIds.map(String));
      const matched = allJobOrders.filter((jo) => idSet.has(String(jo.id)));
      const pIds = Array.from(new Set(matched.map((jo) => String(jo.project_id || '')).filter(Boolean)));
      const wItems = Array.from(
        new Set(matched.map((jo) => String(jo?.boq_budget?.work_item || jo?.job_order_name || 'بند عام').trim()).filter(Boolean))
      );
      setSelectedProjectIds(pIds);
      setSelectedWorkItems(wItems);
    }
  }, [isOpen, initialSelectedJobOrderIds, allJobOrders]);

  const distinctVillas = useMemo(() => extractDistinctVillas(allJobOrders), [allJobOrders]);
  const visibleVillas = useMemo(() => {
    const q = villaSearch.trim().toLowerCase();
    if (!q) return distinctVillas;
    return distinctVillas.filter((v) => v.name.toLowerCase().includes(q));
  }, [distinctVillas, villaSearch]);

  const distinctWorkItems = useMemo(
    () => extractDistinctWorkItems(allJobOrders, selectedProjectIds),
    [allJobOrders, selectedProjectIds]
  );

  const matchedJobOrders = useMemo(
    () => filterJobOrdersByVillasAndItems(allJobOrders, selectedProjectIds, selectedWorkItems, statusFilter),
    [allJobOrders, selectedProjectIds, selectedWorkItems, statusFilter]
  );

  const matchedIdsKey = useMemo(
    () => matchedJobOrders.map((jo) => String(jo.id)).sort().join(','),
    [matchedJobOrders]
  );

  // Batch-fetch ledger, labor roles, ABC allocations, and client materials for matched job orders
  useEffect(() => {
    if (!isOpen) return;
    const ids = matchedIdsKey ? matchedIdsKey.split(',') : [];
    if (ids.length === 0) {
      setLedgerRows([]);
      setAllocatedOverheads([]);
      setClientMaterialReceipts([]);
      setLoadingLedger(false);
      return;
    }

    let cancelled = false;
    setLoadingLedger(true);

    (async () => {
      try {
        const [{ data: ledger }, { data: laborLogMeta }, { data: clientReceipts }, allOverheads] = await Promise.all([
          supabase
            .from('job_order_ledger_view')
            .select('*')
            .in('job_order_id', ids)
            .order('trans_date', { ascending: false }),
          supabase
            .from('labor_daily_logs')
            .select('id, skill_level, worker_partner_id, partners:worker_partner_id(job_role)')
            .in('job_order_id', ids),
          supabase
            .from('material_receipts')
            .select('id, job_order_id, receipt_type, total_amount, status')
            .in('job_order_id', ids),
          fetchDailyWorkerExpenseAllocations(supabase),
        ]);

        if (cancelled) return;

        const laborRoleByLogId = new Map<string, string>();
        (laborLogMeta || []).forEach((logRow: any) => {
          const partnerObj = Array.isArray(logRow.partners) ? logRow.partners[0] : logRow.partners;
          const role = resolveAuthoritativeWorkerRole(partnerObj?.job_role, logRow?.skill_level);
          if (logRow?.id && role) laborRoleByLogId.set(String(logRow.id), role);
        });

        const normalizedLedger = (ledger || []).map((row: any) => {
          if (row?.trans_type !== 'يوميات عمالة') return row;
          const authoritativeRole = row?.source_id ? laborRoleByLogId.get(String(row.source_id)) : undefined;
          if (!authoritativeRole) return row;
          const rawDesc = String(row.trans_desc || '');
          const updatedDesc = /\([^)]*\)/.test(rawDesc)
            ? rawDesc.replace(/\([^)]*\)/, `(${authoritativeRole})`)
            : rawDesc;
          return {
            ...row,
            worker_role: authoritativeRole,
            trans_desc: updatedDesc,
          };
        });

        const idSet = new Set(ids);
        const filteredOverheads = (allOverheads || []).filter(
          (ao: any) => !ao?.source_has_job_order && idSet.has(String(ao?.job_order_id || ''))
        );

        setLedgerRows(normalizedLedger);
        setAllocatedOverheads(filteredOverheads);
        setClientMaterialReceipts(clientReceipts || []);
      } catch (err) {
        console.error('MultiVillaJobOrderReportModal fetch error:', err);
        if (!cancelled) {
          setLedgerRows([]);
          setAllocatedOverheads([]);
          setClientMaterialReceipts([]);
        }
      } finally {
        if (!cancelled) setLoadingLedger(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isOpen, matchedIdsKey]);

  const report = useMemo(
    () =>
      aggregateMultiVillaJobOrderReport({
        jobOrders: matchedJobOrders,
        ledgerRows,
        allocatedOverheads,
        clientMaterialReceipts,
      }),
    [matchedJobOrders, ledgerRows, allocatedOverheads, clientMaterialReceipts]
  );

  const toggleProject = (pid: string) => {
    setSelectedProjectIds((prev) => (prev.includes(pid) ? prev.filter((x) => x !== pid) : [...prev, pid]));
  };

  const toggleWorkItem = (wi: string) => {
    setSelectedWorkItems((prev) => (prev.includes(wi) ? prev.filter((x) => x !== wi) : [...prev, wi]));
  };

  const selectedVillaNamesSummary = useMemo(() => {
    if (selectedProjectIds.length === 0) return `جميع الفلل (${distinctVillas.length})`;
    const map = new Map(distinctVillas.map((v) => [v.id, v.name]));
    const names = selectedProjectIds.map((id) => map.get(id)).filter(Boolean) as string[];
    if (names.length <= 4) return names.join(' ، ');
    return `${names.slice(0, 4).join(' ، ')} (+${names.length - 4} فلل)`;
  }, [selectedProjectIds, distinctVillas]);

  const selectedItemsSummary = useMemo(() => {
    if (selectedWorkItems.length === 0) return `جميع البنود (${distinctWorkItems.length})`;
    if (selectedWorkItems.length <= 2) return selectedWorkItems.join(' ، ');
    return `${selectedWorkItems.slice(0, 2).join(' ، ')} (+${selectedWorkItems.length - 2} بنود)`;
  }, [selectedWorkItems, distinctWorkItems]);

  const handlePrint = useCallback(() => {
    const title = buildDocumentFileName({
      docType: 'كشف_حساب_مجمع_فلل_وبنود',
      docNumber: `${report.totals.villasCount}V-${report.totals.ordersCount}JO`,
      prefix: 'MVJO',
    }).baseName;
    printReportElement('multi-villa-jo-printable', title);
  }, [report.totals.villasCount, report.totals.ordersCount]);

  const visibleUnifiedLedger = useMemo(
    () => report.unifiedLedger.filter((r) => r.trans_type !== 'فواتير' && r.trans_type !== 'سندات قبض'),
    [report.unifiedLedger]
  );

  const handleExportExcel = useCallback(() => {
    const wb = XLSX.utils.book_new();

    const summarySheet = report.rows.map((r) => ({
      'الفيلا / المشروع': r.villaName,
      'رقم أمر الشغل': r.orderNumber,
      'بند الأعمال': r.workItem,
      'الحالة': r.status,
      'الميزانية التقديرية': r.boqBudget,
      'سعر البند التعاقدي': r.clientReceivable.grossContractAmount,
      'خامات العميل': r.clientReceivable.clientMaterialsAmount,
      'شغل اليد (مع الضمان)': r.clientReceivable.laborNetAmount,
      'ضمان الأعمال': r.clientReceivable.retentionAmount,
      'عند العميل (بعد خصم الضمان)': r.clientReceivable.netAfterRetention,
      'التكلفة الفعلية الكلية': r.totalActualCost,
      'تكلفة الشركة الفعلية': r.profitSummary.companyActualCost,
      'مكسب البند (مع الضمان)': r.profitSummary.profitWithRetention,
      'مكسب البند (بعد خصم الضمان)': r.profitSummary.profitAfterRetention,
    }));
    summarySheet.push({
      'الفيلا / المشروع': 'الإجمالي العام',
      'رقم أمر الشغل': `${report.totals.ordersCount} أمر`,
      'بند الأعمال': `${report.totals.villasCount} فيلا`,
      'الحالة': '---',
      'الميزانية التقديرية': report.totals.boqBudget,
      'سعر البند التعاقدي': report.totals.grossContractAmount,
      'خامات العميل': report.totals.clientMaterialsAmount,
      'شغل اليد (مع الضمان)': report.totals.laborNetAmount,
      'ضمان الأعمال': report.totals.retentionAmount,
      'عند العميل (بعد خصم الضمان)': report.totals.netAfterRetention,
      'التكلفة الفعلية الكلية': report.totals.totalActualCost,
      'تكلفة الشركة الفعلية': report.totals.companyActualCost,
      'مكسب البند (مع الضمان)': report.totals.profitWithRetention,
      'مكسب البند (بعد خصم الضمان)': report.totals.profitAfterRetention,
    });
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summarySheet), 'ملخص الفلل والبنود');

    const ledgerSheet = visibleUnifiedLedger.map((l) => ({
      'التاريخ': l.trans_date ? String(l.trans_date).slice(0, 10) : '---',
      'الفيلا': l.villa_name,
      'أمر الشغل': l.order_number,
      'البند': l.work_item,
      'نوع الحركة': l.trans_type,
      'البيان والتفاصيل': l.trans_desc,
      'الكمية': l.qty,
      'المبلغ': l.amount,
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(ledgerSheet), 'دفتر الأستاذ الموحد');

    const fileName = buildDocumentFileName({
      docType: 'كشف_حساب_مجمع_فلل_وبنود',
      docNumber: `${report.totals.villasCount}V-${report.totals.ordersCount}JO`,
      prefix: 'MVJO',
    }).baseName;
    XLSX.writeFile(wb, `${fileName}.xlsx`);
  }, [report, visibleUnifiedLedger]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        handlePrint();
      }
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, handlePrint, onClose]);

  const countByType = (type: string) => {
    if (type === 'الكل') return visibleUnifiedLedger.length;
    return visibleUnifiedLedger.filter((d) => d.trans_type === type).length;
  };

  const tabs = [
    { id: 'ملخص الفلل والبنود', label: 'ملخص الفلل والبنود', icon: Building2, count: report.rows.length },
    { id: 'الكل', label: 'الكل (دفتر الأستاذ الموحد)', icon: BookOpen, count: countByType('الكل') },
    { id: 'يوميات عمالة', label: 'يوميات العمالة', icon: Users, count: countByType('يوميات عمالة') },
    { id: 'دفعات مقاولين', label: 'مستخلصات المقاولين', icon: HardHat, count: countByType('دفعات مقاولين') },
    { id: 'مصروفات نثرية', label: 'المصروفات المباشرة', icon: Wallet, count: countByType('مصروفات نثرية') },
    { id: 'خامات مصروفة', label: 'الخامات المنصرفة', icon: Package, count: countByType('خامات مصروفة') },
    { id: 'جزاءات', label: 'الجزاءات', icon: AlertTriangle, count: countByType('جزاءات') },
    { id: 'تقرير الطباعة', label: 'معاينة وطباعة التقرير الشامل', icon: Printer, count: null },
  ];

  const activeLedgerRows = useMemo(() => {
    if (activeTab === 'الكل') return visibleUnifiedLedger;
    return visibleUnifiedLedger.filter((r) => r.trans_type === activeTab);
  }, [activeTab, visibleUnifiedLedger]);

  const activeLedgerSum = useMemo(
    () => activeLedgerRows.reduce((s, r) => s + Number(r.amount || 0), 0),
    [activeLedgerRows]
  );

  const formatDaysNum = (val: number) =>
    Number.isInteger(val) ? val.toLocaleString('en-US') : val.toLocaleString('en-US', { maximumFractionDigits: 2 });

  const formatDateClean = (d: any) => {
    if (!d) return '---';
    const str = String(d);
    return str.includes('T') ? str.split('T')[0] : str.slice(0, 10);
  };

  const getTypeBadgeStyle = (type: string, desc = '', workerRole?: string) => {
    if (type === 'يوميات عمالة') {
      const isHelper = workerRole
        ? isHelperOrGeneralWorkerRole(workerRole)
        : desc.includes('مساعد') || desc.includes('عامل عادي');
      return isHelper
        ? { bg: 'rgba(13, 148, 136, 0.14)', color: '#0f766e', label: '🤝 يومية مساعدين' }
        : { bg: 'rgba(2, 132, 199, 0.14)', color: '#0369a1', label: '👷 يومية فنيين' };
    }
    if (type === 'دفعات مقاولين') return { bg: 'rgba(217, 119, 6, 0.14)', color: '#b45309', label: '🏗️ مستخلص مقاول' };
    if (type === 'مصروفات نثرية') return { bg: 'rgba(147, 51, 234, 0.14)', color: '#7e22ce', label: '💸 مصروف مباشر' };
    if (type === 'خامات مصروفة') return { bg: 'rgba(234, 88, 12, 0.14)', color: '#c2410c', label: '📦 خامات منصرفة' };
    if (type === 'سندات قبض') return { bg: 'rgba(22, 163, 74, 0.14)', color: '#15803d', label: '💰 تحصيل عميل' };
    if (type === 'فواتير') return { bg: 'rgba(37, 99, 235, 0.14)', color: '#1d4ed8', label: '📄 فاتورة مبيعات' };
    return { bg: 'rgba(225, 29, 72, 0.14)', color: '#be123c', label: type || 'حركة مالية' };
  };

  if (!isOpen || !mounted) return null;

  const t = report.totals;

  const renderPrintableDocument = () => (
    <div
      id="multi-villa-jo-printable"
      style={{
        background: '#ffffff',
        color: '#0f172a',
        padding: '1.75rem',
        borderRadius: '16px',
        boxShadow: '0 4px 20px rgba(0,0,0,0.06)',
        direction: 'rtl',
        fontFamily: "'Cairo', 'Tajawal', system-ui, -apple-system, sans-serif",
      }}
    >
      <style>{`
        #multi-villa-jo-printable thead th {
          color: #ffffff !important;
          background-color: #1e293b !important;
          font-weight: 900 !important;
          -webkit-print-color-adjust: exact !important;
          print-color-adjust: exact !important;
        }
        #multi-villa-jo-printable .mv-villa-ledger-table thead th {
          background-color: #334155 !important;
          color: #ffffff !important;
        }
        @media print {
          @page { size: A4 landscape; margin: 10mm 12mm; }
          html, body { background: #ffffff !important; color: #0f172a !important; }
          #multi-villa-jo-printable { box-shadow: none !important; padding: 0 !important; }
          #multi-villa-jo-printable thead th {
            color: #ffffff !important;
            background-color: #1e293b !important;
          }
          #multi-villa-jo-printable .mv-villa-ledger-table thead th {
            background-color: #334155 !important;
            color: #ffffff !important;
          }
          table { page-break-inside: auto !important; }
          tr { page-break-inside: avoid !important; }
          thead { display: table-header-group !important; }
          tfoot { display: table-row-group !important; }
        }
      `}</style>

      <ReportOfficialHeader
        title="كشف حساب ومطابقة أوامر الشغل المجمّع (متعدد الفلل والبنود)"
        subtitle="بيان موحّد للتكاليف الفعلية والمستحق عند العميل مع الضمان وبعد خصم الضمان ومكسب البنود"
        projectName={selectedVillaNamesSummary}
        reportRefCode={`MVJO-${t.villasCount}V-${t.ordersCount}O`}
        issueDate={new Date().toISOString().split('T')[0]}
        details={[
          { label: 'الفلل المختارة', value: selectedVillaNamesSummary },
          { label: 'البنود المختارة', value: selectedItemsSummary },
          { label: 'عدد أوامر الشغل', value: `${t.ordersCount} أمر تشغيل (${t.villasCount} فيلا)` },
          { label: 'عند العميل (مع الضمان)', value: formatCurrency(t.laborNetAmount), accent: true },
          { label: 'عند العميل (بعد خصم الضمان)', value: formatCurrency(t.netAfterRetention), accent: true },
          { label: 'مكسب البنود (بعد الضمان)', value: `${t.profitAfterRetention > 0 ? '+' : ''}${formatCurrency(t.profitAfterRetention)}`, accent: true },
        ]}
        meta={[
          { label: 'تاريخ الطباعة', value: new Date().toLocaleDateString('ar-EG') },
          { label: 'حالة التقرير', value: 'مطابق لدفتر الأستاذ' },
        ]}
      />

      {/* KPI Strip for Print */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: '0.6rem', margin: '1rem 0', pageBreakInside: 'avoid' }}>
        <div style={{ background: '#f8fafc', border: '1px solid #cbd5e1', borderRadius: '10px', padding: '0.65rem', textAlign: 'center' }}>
          <div style={{ fontSize: '10px', color: '#64748b', fontWeight: 800 }}>🎯 الميزانية التقديرية</div>
          <div style={{ fontSize: '12.5px', fontWeight: 900, color: '#334155', marginTop: '0.2rem' }} dir="ltr">{formatCurrency(t.boqBudget)}</div>
        </div>
        <div style={{ background: '#fef2f2', border: '1px solid #fecaca', borderRadius: '10px', padding: '0.65rem', textAlign: 'center' }}>
          <div style={{ fontSize: '10px', color: '#991b1b', fontWeight: 800 }}>🛑 التكلفة الفعلية</div>
          <div style={{ fontSize: '12.5px', fontWeight: 900, color: '#dc2626', marginTop: '0.2rem' }} dir="ltr">{formatCurrency(t.totalActualCost)}</div>
          <div style={{ fontSize: '9.5px', color: '#7f1d1d', fontWeight: 700 }}>شركة: {formatCurrency(t.companyActualCost)}</div>
        </div>
        <div style={{ background: '#fffbeb', border: '1px solid #fde68a', borderRadius: '10px', padding: '0.65rem', textAlign: 'center' }}>
          <div style={{ fontSize: '10px', color: '#92400e', fontWeight: 800 }}>⏳ عند العميل (مع الضمان)</div>
          <div style={{ fontSize: '12.5px', fontWeight: 900, color: '#d97706', marginTop: '0.2rem' }} dir="ltr">{formatCurrency(t.laborNetAmount)}</div>
          <div style={{ fontSize: '9.5px', color: '#78350f', fontWeight: 700 }}>ضمان: {formatCurrency(t.retentionAmount)}</div>
        </div>
        <div style={{ background: '#f5f3ff', border: '1px solid #ddd6fe', borderRadius: '10px', padding: '0.65rem', textAlign: 'center' }}>
          <div style={{ fontSize: '10px', color: '#5b21b6', fontWeight: 800 }}>✅ بعد خصم الضمان</div>
          <div style={{ fontSize: '12.5px', fontWeight: 900, color: '#6d28d9', marginTop: '0.2rem' }} dir="ltr">{formatCurrency(t.netAfterRetention)}</div>
          <div style={{ fontSize: '9.5px', color: '#4c1d95', fontWeight: 700 }}>خامات عميل: {formatCurrency(t.clientMaterialsAmount)}</div>
        </div>
        <div style={{ background: t.profitAfterRetention >= 0 ? '#f0fdf4' : '#fef2f2', border: `1px solid ${t.profitAfterRetention >= 0 ? '#bbf7d0' : '#fecaca'}`, borderRadius: '10px', padding: '0.65rem', textAlign: 'center' }}>
          <div style={{ fontSize: '10px', color: t.profitAfterRetention >= 0 ? '#166534' : '#991b1b', fontWeight: 800 }}>📈 مكسب البنود (بعد الضمان)</div>
          <div style={{ fontSize: '12.5px', fontWeight: 900, color: t.profitAfterRetention >= 0 ? '#16a34a' : '#dc2626', marginTop: '0.2rem' }} dir="ltr">
            {t.profitAfterRetention > 0 ? '+' : ''}{formatCurrency(t.profitAfterRetention)}
          </div>
          <div style={{ fontSize: '9.5px', color: '#475569', fontWeight: 700 }}>مع الضمان: {formatCurrency(t.profitWithRetention)}</div>
        </div>
      </div>

      {/* Per-Job-Order Summary Table */}
      <h4 style={{ margin: '1rem 0 0.5rem', fontSize: '13px', fontWeight: 900, color: '#0f172a' }}>
        1) ملخص الفلل والبنود المختارة ({report.rows.length} أمر شغل)
      </h4>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '11px', textAlign: 'right', marginBottom: '1.25rem' }}>
        <thead>
          <tr style={{ background: '#1e293b', color: '#ffffff' }}>
            <th style={{ padding: '0.5rem 0.6rem' }}>الفيلا</th>
            <th style={{ padding: '0.5rem 0.6rem' }}>أمر الشغل</th>
            <th style={{ padding: '0.5rem 0.6rem' }}>البند</th>
            <th style={{ padding: '0.5rem 0.5rem', textAlign: 'left' }}>سعر البند</th>
            <th style={{ padding: '0.5rem 0.5rem', textAlign: 'left' }}>خامات عميل</th>
            <th style={{ padding: '0.5rem 0.5rem', textAlign: 'left' }}>مع الضمان</th>
            <th style={{ padding: '0.5rem 0.5rem', textAlign: 'left' }}>بعد الضمان</th>
            <th style={{ padding: '0.5rem 0.5rem', textAlign: 'left' }}>تكلفة الشركة</th>
            <th style={{ padding: '0.5rem 0.5rem', textAlign: 'left' }}>مكسب بعد الضمان</th>
          </tr>
        </thead>
        <tbody>
          {report.rows.map((r, idx) => (
            <tr key={r.jobOrderId} style={{ background: idx % 2 === 0 ? '#ffffff' : '#f8fafc', borderBottom: '1px solid #e2e8f0' }}>
              <td style={{ padding: '0.45rem 0.6rem', fontWeight: 800 }}>{r.villaName}</td>
              <td style={{ padding: '0.45rem 0.6rem', fontWeight: 800 }} dir="ltr">{r.orderNumber}</td>
              <td style={{ padding: '0.45rem 0.6rem' }}>{r.workItem}</td>
              <td style={{ padding: '0.45rem 0.5rem', textAlign: 'left', fontVariantNumeric: 'tabular-nums' }} dir="ltr">{formatCurrency(r.clientReceivable.grossContractAmount)}</td>
              <td style={{ padding: '0.45rem 0.5rem', textAlign: 'left', fontVariantNumeric: 'tabular-nums' }} dir="ltr">{formatCurrency(r.clientReceivable.clientMaterialsAmount)}</td>
              <td style={{ padding: '0.45rem 0.5rem', textAlign: 'left', fontVariantNumeric: 'tabular-nums', fontWeight: 800 }} dir="ltr">{formatCurrency(r.clientReceivable.laborNetAmount)}</td>
              <td style={{ padding: '0.45rem 0.5rem', textAlign: 'left', fontVariantNumeric: 'tabular-nums', fontWeight: 800, color: '#6d28d9' }} dir="ltr">{formatCurrency(r.clientReceivable.netAfterRetention)}</td>
              <td style={{ padding: '0.45rem 0.5rem', textAlign: 'left', fontVariantNumeric: 'tabular-nums', color: '#dc2626' }} dir="ltr">{formatCurrency(r.profitSummary.companyActualCost)}</td>
              <td style={{ padding: '0.45rem 0.5rem', textAlign: 'left', fontVariantNumeric: 'tabular-nums', fontWeight: 900, color: r.profitSummary.profitAfterRetention >= 0 ? '#059669' : '#dc2626' }} dir="ltr">
                {r.profitSummary.profitAfterRetention > 0 ? '+' : ''}{formatCurrency(r.profitSummary.profitAfterRetention)}
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr style={{ background: '#e2e8f0', fontWeight: 900 }}>
            <td colSpan={3} style={{ padding: '0.55rem 0.6rem' }}>الإجمالي العام ({t.villasCount} فيلا — {t.ordersCount} أمر)</td>
            <td style={{ padding: '0.55rem 0.5rem', textAlign: 'left' }} dir="ltr">{formatCurrency(t.grossContractAmount)}</td>
            <td style={{ padding: '0.55rem 0.5rem', textAlign: 'left' }} dir="ltr">{formatCurrency(t.clientMaterialsAmount)}</td>
            <td style={{ padding: '0.55rem 0.5rem', textAlign: 'left' }} dir="ltr">{formatCurrency(t.laborNetAmount)}</td>
            <td style={{ padding: '0.55rem 0.5rem', textAlign: 'left', color: '#6d28d9' }} dir="ltr">{formatCurrency(t.netAfterRetention)}</td>
            <td style={{ padding: '0.55rem 0.5rem', textAlign: 'left', color: '#dc2626' }} dir="ltr">{formatCurrency(t.companyActualCost)}</td>
            <td style={{ padding: '0.55rem 0.5rem', textAlign: 'left', color: t.profitAfterRetention >= 0 ? '#059669' : '#dc2626' }} dir="ltr">
              {t.profitAfterRetention > 0 ? '+' : ''}{formatCurrency(t.profitAfterRetention)}
            </td>
          </tr>
        </tfoot>
      </table>

      {/* Unified Detailed Ledger Grouped Per Villa */}
      <h4 style={{ margin: '1.15rem 0 0.6rem', fontSize: '13px', fontWeight: 900, color: '#0f172a', pageBreakAfter: 'avoid' }}>
        2) كشف الحركات التفصيلي حسب كل فيلا ({report.byVilla.length} فيلا — {visibleUnifiedLedger.length} حركة)
      </h4>
      <div style={{ display: 'block' }}>
        {report.byVilla.map((villa, villaIdx) => {
          const villaMovements = visibleUnifiedLedger.filter(
            (r) => (r.project_id || r.villa_name) === villa.projectId
          );
          const villaMovementsSum = villaMovements.reduce((s, r) => s + Number(r.amount || 0), 0);
          return (
            <div
              key={villa.projectId}
              style={{
                border: '1.5px solid #cbd5e1',
                borderRadius: '10px',
                overflow: 'visible',
                background: '#ffffff',
                marginBottom: '1.15rem',
                pageBreakBefore: villaIdx > 0 ? 'auto' : 'auto',
              }}
            >
              {/* ترويسة وسامري الفيلا داخل الإطار — جدول ثابت لضمان الظهور الكامل في طباعة PDF */}
              <div style={{ background: '#f8fafc', padding: '0.7rem 0.85rem', borderBottom: '1.5px solid #cbd5e1', pageBreakInside: 'avoid', breakInside: 'avoid', pageBreakAfter: 'avoid', breakAfter: 'avoid' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.45rem' }}>
                  <div style={{ fontSize: '13.5px', fontWeight: 900, color: '#0f172a' }}>
                    🏢 {villa.villaName}
                  </div>
                  <div style={{ fontSize: '10.5px', fontWeight: 800, color: '#475569' }}>
                    {villa.ordersCount} أمر شغل • {villaMovements.length} حركة
                  </div>
                </div>
                <table style={{ width: '100%', tableLayout: 'fixed', borderCollapse: 'separate', borderSpacing: '5px 0', margin: '0 -5px' }}>
                  <tbody>
                    <tr>
                      <td style={{ background: '#ffffff', border: '1px solid #cbd5e1', borderRadius: '8px', padding: '0.45rem 0.4rem', textAlign: 'center', verticalAlign: 'top' }}>
                        <div style={{ fontSize: '9.5px', color: '#64748b', fontWeight: 800 }}>المتعاقد عليه</div>
                        <div style={{ fontSize: '11.5px', fontWeight: 900, color: '#0f172a', marginTop: '2px' }} dir="ltr">{formatCurrency(villa.grossContractAmount)}</div>
                      </td>
                      <td style={{ background: '#f5f3ff', border: '1px solid #c4b5fd', borderRadius: '8px', padding: '0.45rem 0.4rem', textAlign: 'center', verticalAlign: 'top' }}>
                        <div style={{ fontSize: '9.5px', color: '#5b21b6', fontWeight: 800 }}>بعد الخصم (خامات + 10%)</div>
                        <div style={{ fontSize: '11.5px', fontWeight: 900, color: '#6d28d9', marginTop: '2px' }} dir="ltr">{formatCurrency(villa.netAfterRetention)}</div>
                        <div style={{ fontSize: '8.5px', color: '#6b21a8', fontWeight: 700, marginTop: '2px' }}>خامات: {formatCurrency(villa.clientMaterialsAmount)} | ضمان: {formatCurrency(villa.retentionAmount)}</div>
                      </td>
                      <td style={{ background: '#eff6ff', border: '1px solid #93c5fd', borderRadius: '8px', padding: '0.45rem 0.4rem', textAlign: 'center', verticalAlign: 'top' }}>
                        <div style={{ fontSize: '9.5px', color: '#1e40af', fontWeight: 800 }}>العمالة اليومية</div>
                        <div style={{ fontSize: '11.5px', fontWeight: 900, color: '#1d4ed8', marginTop: '2px' }} dir="ltr">{formatCurrency(villa.laborTotal)}</div>
                        <div style={{ fontSize: '8.5px', color: '#1e3a8a', fontWeight: 700, marginTop: '2px' }}>
                          {formatDaysNum(villa.laborDays)} يوم{villa.subClaimsTotal > 0 ? ` | مقاولين: ${formatCurrency(villa.subClaimsTotal)}` : ''}{villa.penaltiesTotal > 0 ? ` | خصومات: -${formatCurrency(villa.penaltiesTotal)}` : ''}
                        </div>
                      </td>
                      <td style={{ background: '#fff7ed', border: '1px solid #fdba74', borderRadius: '8px', padding: '0.45rem 0.4rem', textAlign: 'center', verticalAlign: 'top' }}>
                        <div style={{ fontSize: '9.5px', color: '#9a3412', fontWeight: 800 }}>الخامات</div>
                        <div style={{ fontSize: '11.5px', fontWeight: 900, color: '#c2410c', marginTop: '2px' }} dir="ltr">{formatCurrency(villa.materialsTotal)}</div>
                      </td>
                      <td style={{ background: '#faf5ff', border: '1px solid #d8b4fe', borderRadius: '8px', padding: '0.45rem 0.4rem', textAlign: 'center', verticalAlign: 'top' }}>
                        <div style={{ fontSize: '9.5px', color: '#6b21a8', fontWeight: 800 }}>المصروفات</div>
                        <div style={{ fontSize: '11.5px', fontWeight: 900, color: '#7e22ce', marginTop: '2px' }} dir="ltr">{formatCurrency(villa.expensesTotal)}</div>
                      </td>
                      <td style={{ background: villa.profitAfterRetention >= 0 ? '#f0fdf4' : '#fef2f2', border: `1px solid ${villa.profitAfterRetention >= 0 ? '#86efac' : '#fca5a5'}`, borderRadius: '8px', padding: '0.45rem 0.4rem', textAlign: 'center', verticalAlign: 'top' }}>
                        <div style={{ fontSize: '9.5px', color: villa.profitAfterRetention >= 0 ? '#166534' : '#991b1b', fontWeight: 800 }}>مكسب الفيلا</div>
                        <div style={{ fontSize: '11.5px', fontWeight: 900, color: villa.profitAfterRetention >= 0 ? '#16a34a' : '#dc2626', marginTop: '2px' }} dir="ltr">
                          {villa.profitAfterRetention > 0 ? '+' : ''}{formatCurrency(villa.profitAfterRetention)}
                        </div>
                        <div style={{ fontSize: '8.5px', color: '#475569', fontWeight: 700, marginTop: '2px' }}>مع الضمان: {formatCurrency(villa.profitWithRetention)}</div>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>

              {/* جدول حركات الفيلا */}
              <table className="mv-villa-ledger-table" style={{ width: '100%', borderCollapse: 'collapse', fontSize: '10.5px', textAlign: 'right' }}>
                <thead>
                  <tr style={{ background: '#334155', color: '#ffffff' }}>
                    <th style={{ padding: '0.42rem 0.5rem' }}>التاريخ</th>
                    <th style={{ padding: '0.42rem 0.5rem' }}>أمر الشغل</th>
                    <th style={{ padding: '0.42rem 0.5rem' }}>البند</th>
                    <th style={{ padding: '0.42rem 0.5rem' }}>النوع</th>
                    <th style={{ padding: '0.42rem 0.5rem' }}>البيان والتفاصيل</th>
                    <th style={{ padding: '0.42rem 0.5rem', textAlign: 'center' }}>الكمية</th>
                    <th style={{ padding: '0.42rem 0.5rem', textAlign: 'left' }}>المبلغ</th>
                  </tr>
                </thead>
                <tbody>
                  {villaMovements.length === 0 ? (
                    <tr>
                      <td colSpan={7} style={{ padding: '0.75rem', textAlign: 'center', color: '#64748b' }}>
                        لا توجد حركات مسجلة لهذه الفيلا.
                      </td>
                    </tr>
                  ) : (
                    villaMovements.map((row, idx) => (
                      <tr key={`${row.job_order_id}-${row.source_id || idx}-${idx}`} style={{ background: idx % 2 === 0 ? '#ffffff' : '#f8fafc', borderBottom: '1px solid #e2e8f0' }}>
                        <td style={{ padding: '0.38rem 0.5rem', whiteSpace: 'nowrap' }} dir="ltr">{formatDateClean(row.trans_date)}</td>
                        <td style={{ padding: '0.38rem 0.5rem', whiteSpace: 'nowrap', fontWeight: 800 }} dir="ltr">{row.order_number}</td>
                        <td style={{ padding: '0.38rem 0.5rem', fontWeight: 800, color: '#0f172a', maxWidth: '12rem' }}>{row.work_item}</td>
                        <td style={{ padding: '0.38rem 0.5rem', fontWeight: 800, whiteSpace: 'nowrap' }}>{row.trans_type}</td>
                        <td style={{ padding: '0.38rem 0.5rem' }}>{row.trans_desc}</td>
                        <td style={{ padding: '0.38rem 0.5rem', textAlign: 'center' }}>{row.qty}</td>
                        <td style={{ padding: '0.38rem 0.5rem', textAlign: 'left', fontWeight: 800, fontVariantNumeric: 'tabular-nums' }} dir="ltr">{formatCurrency(row.amount)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
                {villaMovements.length > 0 && (
                  <tfoot>
                    <tr style={{ background: '#f1f5f9', fontWeight: 900 }}>
                      <td colSpan={6} style={{ padding: '0.45rem 0.5rem' }}>إجمالي حركات {villa.villaName} ({villaMovements.length} حركة)</td>
                      <td style={{ padding: '0.45rem 0.5rem', textAlign: 'left', fontVariantNumeric: 'tabular-nums' }} dir="ltr">{formatCurrency(villaMovementsSum)}</td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          );
        })}
      </div>

      <div style={{ marginTop: '1.25rem' }}>
        <ReportContactFooter />
      </div>
    </div>
  );

  return createPortal(
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9999,
        background: 'rgba(15, 23, 42, 0.72)',
        backdropFilter: 'blur(8px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '1rem',
        direction: 'rtl',
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '82rem',
          maxHeight: '94vh',
          background: 'var(--surface-card, #ffffff)',
          color: 'var(--text-primary, #1e293b)',
          borderRadius: '20px',
          display: 'flex',
          flexDirection: 'column',
          overflowY: 'auto',
          overflowX: 'hidden',
          boxShadow: '0 32px 70px rgba(0, 0, 0, 0.4)',
        }}
      >
        {/* 1️⃣ الهيدر الداكن ومؤشرات كشف الحساب المجمّع */}
        <div
          style={{
            background: `linear-gradient(135deg, ${THEME.coffeeDark} 0%, ${THEME.coffeeMain} 100%)`,
            padding: '1.35rem 1.65rem',
            color: '#ffffff',
            borderBottom: `3px solid ${THEME.goldAccent}`,
            flexShrink: 0,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '0.85rem' }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', background: 'rgba(255,255,255,0.14)', padding: '0.3rem 0.85rem', borderRadius: '999px', fontSize: 'var(--fs-xs)', fontWeight: 900 }}>
                  <Layers size={14} /> كشف حساب مجمّع لأوامر الشغل (متعدد الفلل والبنود)
                </span>
                <span style={{ background: THEME.goldAccent, color: '#ffffff', padding: '0.25rem 0.75rem', borderRadius: '8px', fontSize: 'var(--fs-xs)', fontWeight: 900 }}>
                  {t.villasCount} فيلا • {t.ordersCount} أمر شغل
                </span>
              </div>
              <h2 style={{ margin: '0.55rem 0 0.25rem', fontSize: 'var(--fs-xl)', fontWeight: 900, color: '#ffffff' }}>
                {selectedVillaNamesSummary}
              </h2>
              <div style={{ fontSize: 'var(--fs-xs)', color: 'rgba(255,255,255,0.82)', fontWeight: 700 }}>
                البنود: {selectedItemsSummary}
              </div>
            </div>

            <div style={{ display: 'flex', gap: '0.55rem', alignItems: 'center', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => setShowPicker((p) => !p)}
                style={{
                  background: showPicker ? 'rgba(245, 158, 11, 0.28)' : 'rgba(255,255,255,0.14)',
                  border: 'none',
                  color: '#ffffff',
                  padding: '0.55rem 1rem',
                  borderRadius: '12px',
                  cursor: 'pointer',
                  fontWeight: 900,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.4rem',
                  fontSize: 'var(--fs-xs)',
                }}
              >
                <Filter size={15} /> {showPicker ? 'إخفاء اختيار الفلل والبنود' : 'تعديل الفلل والبنود'}
              </button>
              <button
                type="button"
                onClick={handleExportExcel}
                disabled={report.rows.length === 0}
                style={{
                  background: 'rgba(14, 165, 233, 0.28)',
                  border: 'none',
                  color: '#ffffff',
                  padding: '0.55rem 1rem',
                  borderRadius: '12px',
                  cursor: report.rows.length === 0 ? 'not-allowed' : 'pointer',
                  fontWeight: 900,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.4rem',
                  fontSize: 'var(--fs-xs)',
                  opacity: report.rows.length === 0 ? 0.5 : 1,
                }}
              >
                <Download size={15} /> تصدير Excel
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveTab('تقرير الطباعة');
                  setTimeout(handlePrint, 180);
                }}
                disabled={report.rows.length === 0}
                style={{
                  background: 'linear-gradient(135deg, #10b981 0%, #059669 100%)',
                  border: 'none',
                  color: '#ffffff',
                  padding: '0.55rem 1.1rem',
                  borderRadius: '12px',
                  cursor: report.rows.length === 0 ? 'not-allowed' : 'pointer',
                  fontWeight: 900,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.4rem',
                  fontSize: 'var(--fs-xs)',
                  boxShadow: '0 4px 14px rgba(16, 185, 129, 0.4)',
                  opacity: report.rows.length === 0 ? 0.5 : 1,
                }}
              >
                <Printer size={15} /> طباعة التقرير الشامل
              </button>
              <button
                type="button"
                onClick={onClose}
                style={{
                  background: 'rgba(255,255,255,0.14)',
                  border: 'none',
                  color: '#ffffff',
                  padding: '0.55rem 1rem',
                  borderRadius: '12px',
                  cursor: 'pointer',
                  fontWeight: 900,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.35rem',
                  fontSize: 'var(--fs-xs)',
                }}
              >
                <X size={15} /> إغلاق
              </button>
            </div>
          </div>

          {/* 2️⃣ لوحة اختيار الفلل والبنود (متعددة الاختيار) */}
          {showPicker && (
            <div
              style={{
                marginTop: '1rem',
                padding: '1rem 1.15rem',
                borderRadius: '14px',
                background: 'rgba(15, 23, 42, 0.45)',
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(18rem, 1fr))',
                gap: '1rem',
              }}
            >
              {/* اختيار الفلل */}
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem', gap: '0.5rem' }}>
                  <span style={{ fontSize: 'var(--fs-xs)', fontWeight: 900, color: '#fde68a', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                    <Building2 size={14} /> اختر الفلل / المشاريع ({selectedProjectIds.length === 0 ? 'الكل' : selectedProjectIds.length})
                  </span>
                  <div style={{ display: 'flex', gap: '0.4rem' }}>
                    <button
                      type="button"
                      onClick={() => setSelectedProjectIds(distinctVillas.map((v) => v.id))}
                      style={{ background: 'rgba(255,255,255,0.14)', border: 'none', color: '#ffffff', padding: '0.2rem 0.55rem', borderRadius: '6px', fontSize: '11px', fontWeight: 800, cursor: 'pointer' }}
                    >
                      تحديد الكل
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedProjectIds([])}
                      style={{ background: 'rgba(239,68,68,0.22)', border: 'none', color: '#fecaca', padding: '0.2rem 0.55rem', borderRadius: '6px', fontSize: '11px', fontWeight: 800, cursor: 'pointer' }}
                    >
                      مسح
                    </button>
                  </div>
                </div>
                <div style={{ position: 'relative', marginBottom: '0.5rem' }}>
                  <Search size={13} style={{ position: 'absolute', right: '0.65rem', top: '50%', transform: 'translateY(-50%)', color: 'rgba(255,255,255,0.6)' }} />
                  <input
                    type="text"
                    value={villaSearch}
                    onChange={(e) => setVillaSearch(e.target.value)}
                    placeholder="ابحث باسم الفيلا..."
                    style={{
                      width: '100%',
                      padding: '0.4rem 2rem 0.4rem 0.7rem',
                      borderRadius: '8px',
                      border: 'none',
                      background: 'rgba(255,255,255,0.12)',
                      color: '#ffffff',
                      fontSize: '12px',
                      fontWeight: 700,
                      outline: 'none',
                    }}
                  />
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem', maxHeight: '8.5rem', overflowY: 'auto' }}>
                  {visibleVillas.map((v) => {
                    const active = selectedProjectIds.includes(v.id);
                    return (
                      <button
                        key={v.id}
                        type="button"
                        onClick={() => toggleProject(v.id)}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '0.35rem',
                          padding: '0.32rem 0.7rem',
                          borderRadius: '999px',
                          border: 'none',
                          cursor: 'pointer',
                          fontSize: '12px',
                          fontWeight: 800,
                          background: active ? THEME.goldAccent : 'rgba(255,255,255,0.12)',
                          color: '#ffffff',
                          transition: 'all 0.15s ease',
                        }}
                      >
                        {active ? <CheckSquare size={13} /> : <Square size={13} />}
                        <span>{v.name}</span>
                        <span style={{ opacity: 0.8, fontSize: '11px' }}>({v.count})</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* اختيار البنود والحالة */}
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem', gap: '0.5rem' }}>
                  <span style={{ fontSize: 'var(--fs-xs)', fontWeight: 900, color: '#bae6fd', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                    <Check size={14} /> اختر البنود ({selectedWorkItems.length === 0 ? 'كل البنود' : selectedWorkItems.length})
                  </span>
                  <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
                    <select
                      value={statusFilter}
                      onChange={(e) => setStatusFilter(e.target.value)}
                      style={{
                        background: 'rgba(255,255,255,0.14)',
                        color: '#ffffff',
                        border: 'none',
                        borderRadius: '6px',
                        padding: '0.2rem 0.5rem',
                        fontSize: '11px',
                        fontWeight: 800,
                        outline: 'none',
                        cursor: 'pointer',
                      }}
                    >
                      <option value="" style={{ color: '#0f172a' }}>كل الحالات</option>
                      <option value="جاري التنفيذ" style={{ color: '#0f172a' }}>جاري التنفيذ</option>
                      <option value="مكتمل" style={{ color: '#0f172a' }}>مكتمل</option>
                      <option value="مفوتر" style={{ color: '#0f172a' }}>مفوتر</option>
                      <option value="تم التحصيل" style={{ color: '#0f172a' }}>تم التحصيل</option>
                      <option value="مسودة" style={{ color: '#0f172a' }}>مسودة</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => setSelectedWorkItems(distinctWorkItems.map((w) => w.workItem))}
                      style={{ background: 'rgba(255,255,255,0.14)', border: 'none', color: '#ffffff', padding: '0.2rem 0.55rem', borderRadius: '6px', fontSize: '11px', fontWeight: 800, cursor: 'pointer' }}
                    >
                      الكل
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedWorkItems([])}
                      style={{ background: 'rgba(239,68,68,0.22)', border: 'none', color: '#fecaca', padding: '0.2rem 0.55rem', borderRadius: '6px', fontSize: '11px', fontWeight: 800, cursor: 'pointer' }}
                    >
                      مسح
                    </button>
                  </div>
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem', maxHeight: '10.5rem', overflowY: 'auto' }}>
                  {distinctWorkItems.map((w) => {
                    const active = selectedWorkItems.includes(w.workItem);
                    return (
                      <button
                        key={w.workItem}
                        type="button"
                        onClick={() => toggleWorkItem(w.workItem)}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '0.35rem',
                          padding: '0.32rem 0.7rem',
                          borderRadius: '10px',
                          border: 'none',
                          cursor: 'pointer',
                          fontSize: '12px',
                          fontWeight: 800,
                          textAlign: 'right',
                          background: active ? '#0284c7' : 'rgba(255,255,255,0.12)',
                          color: '#ffffff',
                          transition: 'all 0.15s ease',
                        }}
                      >
                        {active ? <CheckSquare size={13} /> : <Square size={13} />}
                        <span>{w.workItem}</span>
                        <span style={{ opacity: 0.8, fontSize: '11px' }}>({w.count})</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* 3️⃣ شبكة الكروت المالية المطابقة لكشف حساب أمر الشغل */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(11.2rem, 1fr))', gap: '0.7rem', marginTop: '1.1rem' }}>
            <div style={{ background: 'rgba(14, 165, 233, 0.2)', padding: '0.8rem 0.95rem', borderRadius: '12px' }}>
              <div style={{ fontSize: '11px', color: '#bae6fd', fontWeight: 800 }}>🎯 الميزانية التقديرية الإجمالية</div>
              <div style={{ fontSize: 'var(--fs-lg)', fontWeight: 900, marginTop: '0.2rem', color: '#7dd3fc', fontVariantNumeric: 'tabular-nums' }}>{formatCurrency(t.boqBudget)}</div>
              <div style={{ fontSize: '11px', fontWeight: 800, marginTop: '0.15rem', color: t.budgetRemaining < 0 ? '#fca5a5' : '#86efac', fontVariantNumeric: 'tabular-nums' }}>
                {t.budgetRemaining < 0 ? `تجاوز: ${formatCurrency(Math.abs(t.budgetRemaining))}` : `متبقي: ${formatCurrency(t.budgetRemaining)}`}
              </div>
            </div>

            <div style={{ background: 'rgba(255,255,255,0.1)', padding: '0.8rem 0.95rem', borderRadius: '12px' }}>
              <div style={{ fontSize: '11px', color: 'rgba(255,255,255,0.78)', fontWeight: 800 }}>👷 يوميات الفنيين (فعلي / ميزانية)</div>
              <div style={{ fontSize: 'var(--fs-lg)', fontWeight: 900, marginTop: '0.2rem', color: '#7dd3fc', fontVariantNumeric: 'tabular-nums' }}>
                {formatDaysNum(t.techDays)} / {formatDaysNum(t.plannedTechManDays)} يوم
              </div>
              <div style={{ fontSize: '11px', color: 'rgba(255,255,255,0.82)', fontWeight: 800, marginTop: '0.15rem', fontVariantNumeric: 'tabular-nums' }}>
                فعلي: {formatCurrency(t.techCost)} | ميزانية: {formatCurrency(t.plannedTechCost)}
              </div>
            </div>

            <div style={{ background: 'rgba(255,255,255,0.1)', padding: '0.8rem 0.95rem', borderRadius: '12px' }}>
              <div style={{ fontSize: '11px', color: 'rgba(255,255,255,0.78)', fontWeight: 800 }}>🤝 يوميات المساعدين (فعلي / ميزانية)</div>
              <div style={{ fontSize: 'var(--fs-lg)', fontWeight: 900, marginTop: '0.2rem', color: '#5eead4', fontVariantNumeric: 'tabular-nums' }}>
                {formatDaysNum(t.helperDays)} / {formatDaysNum(t.plannedHelperManDays)} يوم
              </div>
              <div style={{ fontSize: '11px', color: 'rgba(255,255,255,0.82)', fontWeight: 800, marginTop: '0.15rem', fontVariantNumeric: 'tabular-nums' }}>
                فعلي: {formatCurrency(t.helperCost)} | ميزانية: {formatCurrency(t.plannedHelperCost)}
              </div>
            </div>

            <div style={{ background: 'rgba(255,255,255,0.1)', padding: '0.8rem 0.95rem', borderRadius: '12px' }}>
              <div style={{ fontSize: '11px', color: 'rgba(255,255,255,0.78)', fontWeight: 800 }}>🏗️ مستخلصات المقاولين</div>
              <div style={{ fontSize: 'var(--fs-lg)', fontWeight: 900, marginTop: '0.2rem', color: '#fcd34d', fontVariantNumeric: 'tabular-nums' }}>{formatCurrency(t.subClaimsTotal)}</div>
            </div>

            <div style={{ background: 'rgba(255,255,255,0.1)', padding: '0.8rem 0.95rem', borderRadius: '12px' }}>
              <div style={{ fontSize: '11px', color: 'rgba(255,255,255,0.78)', fontWeight: 800 }}>💸 مصروفات وخامات مباشرة</div>
              <div style={{ fontSize: 'var(--fs-lg)', fontWeight: 900, marginTop: '0.2rem', color: '#ffffff', fontVariantNumeric: 'tabular-nums' }}>
                {formatCurrency(t.directExpensesTotal + t.materialsTotal + t.allocatedExpensesTotal)}
              </div>
            </div>

            <div style={{ background: 'rgba(225, 29, 72, 0.2)', padding: '0.8rem 0.95rem', borderRadius: '12px' }}>
              <div style={{ fontSize: '11px', color: '#fecdd3', fontWeight: 800 }}>⚖️ الخصومات / الجزاءات</div>
              <div style={{ fontSize: 'var(--fs-lg)', fontWeight: 900, marginTop: '0.2rem', color: '#fda4af', fontVariantNumeric: 'tabular-nums' }}>
                {formatCurrency(t.penaltiesTotal)}
              </div>
              <div style={{ fontSize: '11px', color: 'rgba(254,205,211,0.85)', fontWeight: 700, marginTop: '0.15rem' }}>
                تُخصم من تكلفة الأوامر
              </div>
            </div>

            <div style={{ background: 'rgba(244, 63, 94, 0.22)', padding: '0.8rem 0.95rem', borderRadius: '12px' }}>
              <div style={{ fontSize: '11px', color: '#fecdd3', fontWeight: 800 }}>🛑 إجمالي التكلفة الفعلية</div>
              <div style={{ fontSize: 'var(--fs-lg)', fontWeight: 900, marginTop: '0.2rem', color: '#fda4af', fontVariantNumeric: 'tabular-nums' }}>{formatCurrency(t.totalActualCost)}</div>
              <div style={{ fontSize: '11px', color: 'rgba(254,205,211,0.9)', fontWeight: 800, marginTop: '0.15rem', fontVariantNumeric: 'tabular-nums' }}>
                تكلفة الشركة: {formatCurrency(t.companyActualCost)}
              </div>
            </div>

            <div style={{ background: 'rgba(245, 158, 11, 0.22)', padding: '0.8rem 0.95rem', borderRadius: '12px' }}>
              <div style={{ fontSize: '11px', color: '#fef08a', fontWeight: 800 }}>⏳ عند العميل (مع الضمان)</div>
              <div style={{ fontSize: 'var(--fs-lg)', fontWeight: 900, marginTop: '0.2rem', color: '#fde047', fontVariantNumeric: 'tabular-nums' }}>{formatCurrency(t.laborNetAmount)}</div>
              <div style={{ fontSize: '11px', color: 'rgba(254,240,138,0.9)', fontWeight: 800, marginTop: '0.15rem', fontVariantNumeric: 'tabular-nums' }}>
                ضمان الأعمال (10%): {formatCurrency(t.retentionAmount)}
              </div>
            </div>

            <div style={{ background: 'rgba(139, 92, 246, 0.22)', padding: '0.8rem 0.95rem', borderRadius: '12px' }}>
              <div style={{ fontSize: '11px', color: '#ede9fe', fontWeight: 800 }}>✅ عند العميل (بعد خصم الضمان)</div>
              <div style={{ fontSize: 'var(--fs-lg)', fontWeight: 900, marginTop: '0.2rem', color: '#ddd6fe', fontVariantNumeric: 'tabular-nums' }}>{formatCurrency(t.netAfterRetention)}</div>
              <div style={{ fontSize: '11px', color: 'rgba(237,233,254,0.9)', fontWeight: 800, marginTop: '0.15rem', fontVariantNumeric: 'tabular-nums' }}>
                {t.clientMaterialsAmount > 0 ? `خامات عميل: ${formatCurrency(t.clientMaterialsAmount)}` : `سعر البنود: ${formatCurrency(t.grossContractAmount)}`}
              </div>
            </div>

            <div style={{ background: t.profitAfterRetention >= 0 ? 'rgba(16, 185, 129, 0.26)' : 'rgba(239, 68, 68, 0.26)', padding: '0.8rem 0.95rem', borderRadius: '12px' }}>
              <div style={{ fontSize: '11px', color: t.profitAfterRetention >= 0 ? '#a7f3d0' : '#fecaca', fontWeight: 800 }}>
                {t.profitAfterRetention >= 0 ? '📈 مكسب البنود (بعد الضمان)' : '📉 خسارة البنود (بعد الضمان)'}
              </div>
              <div style={{ fontSize: 'var(--fs-lg)', fontWeight: 900, marginTop: '0.2rem', color: t.profitAfterRetention >= 0 ? '#6ee7b7' : '#fca5a5', fontVariantNumeric: 'tabular-nums' }} dir="ltr">
                {t.profitAfterRetention > 0 ? '+' : ''}{formatCurrency(t.profitAfterRetention)}
              </div>
              <div style={{ fontSize: '11px', color: 'rgba(255,255,255,0.9)', fontWeight: 800, marginTop: '0.15rem', fontVariantNumeric: 'tabular-nums' }}>
                مع الضمان: {t.profitWithRetention > 0 ? '+' : ''}{formatCurrency(t.profitWithRetention)}
              </div>
            </div>
          </div>
        </div>

        {/* 4️⃣ شريط التبويبات */}
        <div style={{ display: 'flex', gap: '0.35rem', background: 'var(--surface-sunken, #f8fafc)', padding: '0.65rem 1.25rem', overflowX: 'auto', flexShrink: 0 }}>
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.4rem',
                  whiteSpace: 'nowrap',
                  padding: '0.5rem 0.9rem',
                  borderRadius: '10px',
                  border: 'none',
                  background: isActive ? THEME.primary : 'transparent',
                  color: isActive ? '#ffffff' : 'var(--text-secondary, #475569)',
                  fontWeight: 900,
                  fontSize: 'var(--fs-xs)',
                  cursor: 'pointer',
                }}
              >
                <Icon size={14} />
                <span>{tab.label}</span>
                {tab.count !== null && (
                  <span style={{ background: isActive ? 'rgba(255,255,255,0.22)' : 'var(--surface-subcard, #e2e8f0)', color: isActive ? '#ffffff' : 'var(--text-primary, #1e293b)', padding: '1px 6px', borderRadius: '999px', fontSize: '10.5px', fontWeight: 900 }}>
                    {tab.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* 5️⃣ محتوى التبويب النشط */}
        <div style={{ padding: '1.25rem 1.5rem', flex: 1 }}>
          {loadingJobOrders || loadingLedger ? (
            <LoadingScreen message="جاري تجميع كشف الحساب الموحّد للفلل والبنود..." fullScreen={false} />
          ) : report.rows.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '3rem 1rem', color: 'var(--text-secondary)', fontWeight: 800 }}>
              لا توجد أوامر شغل مطابقة للفلل والبنود المختارة. جرّب تعديل الفلاتر بالأعلى.
            </div>
          ) : activeTab === 'تقرير الطباعة' ? (
            renderPrintableDocument()
          ) : activeTab === 'ملخص الفلل والبنود' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
              {/* تجميع حسب الفيلا */}
              {report.byVilla.length > 1 && (
                <div style={{ borderRadius: '14px', overflowX: 'auto', background: 'var(--surface-subcard)', boxShadow: 'var(--shadow-ambient)' }}>
                  <div style={{ padding: '0.75rem 1rem', fontWeight: 900, fontSize: 'var(--fs-sm)', color: 'var(--text-primary)' }}>
                    🏢 ملخص مجمّع حسب الفيلا ({report.byVilla.length} فلل)
                  </div>
                  <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'right', fontSize: 'var(--fs-xs)', minWidth: '54rem' }}>
                    <thead>
                      <tr style={{ background: 'var(--surface-sunken)', color: 'var(--text-secondary)', fontWeight: 900 }}>
                        <th style={{ padding: '0.65rem 0.85rem' }}>الفيلا</th>
                        <th style={{ padding: '0.65rem 0.6rem', textAlign: 'center' }}>الأوامر</th>
                        <th style={{ padding: '0.65rem 0.6rem', textAlign: 'left' }}>سعر البنود</th>
                        <th style={{ padding: '0.65rem 0.6rem', textAlign: 'left' }}>خامات العميل</th>
                        <th style={{ padding: '0.65rem 0.6rem', textAlign: 'left' }}>مع الضمان</th>
                        <th style={{ padding: '0.65rem 0.6rem', textAlign: 'left' }}>بعد الضمان</th>
                        <th style={{ padding: '0.65rem 0.6rem', textAlign: 'left' }}>تكلفة الشركة</th>
                        <th style={{ padding: '0.65rem 0.85rem', textAlign: 'left' }}>المكسب (بعد الضمان)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.byVilla.map((v) => (
                        <tr key={v.projectId} style={{ background: 'var(--surface-card)', fontWeight: 800 }}>
                          <td style={{ padding: '0.65rem 0.85rem', color: 'var(--text-primary)', fontWeight: 900 }}>{v.villaName}</td>
                          <td style={{ padding: '0.65rem 0.6rem', textAlign: 'center' }}>{v.ordersCount}</td>
                          <td style={{ padding: '0.65rem 0.6rem', textAlign: 'left', fontVariantNumeric: 'tabular-nums' }} dir="ltr">{formatCurrency(v.grossContractAmount)}</td>
                          <td style={{ padding: '0.65rem 0.6rem', textAlign: 'left', fontVariantNumeric: 'tabular-nums' }} dir="ltr">{formatCurrency(v.clientMaterialsAmount)}</td>
                          <td style={{ padding: '0.65rem 0.6rem', textAlign: 'left', fontVariantNumeric: 'tabular-nums', color: 'var(--status-warning, #d97706)' }} dir="ltr">{formatCurrency(v.laborNetAmount)}</td>
                          <td style={{ padding: '0.65rem 0.6rem', textAlign: 'left', fontVariantNumeric: 'tabular-nums', color: '#7c3aed' }} dir="ltr">{formatCurrency(v.netAfterRetention)}</td>
                          <td style={{ padding: '0.65rem 0.6rem', textAlign: 'left', fontVariantNumeric: 'tabular-nums', color: 'var(--status-negative, #dc2626)' }} dir="ltr">{formatCurrency(v.companyActualCost)}</td>
                          <td style={{ padding: '0.65rem 0.85rem', textAlign: 'left', fontVariantNumeric: 'tabular-nums', fontWeight: 900, color: v.profitAfterRetention >= 0 ? 'var(--status-positive, #059669)' : 'var(--status-negative, #dc2626)' }} dir="ltr">
                            {v.profitAfterRetention > 0 ? '+' : ''}{formatCurrency(v.profitAfterRetention)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {/* جدول تفصيلي لكل أمر شغل */}
              <div style={{ borderRadius: '14px', overflowX: 'auto', background: 'var(--surface-subcard)', boxShadow: 'var(--shadow-ambient)' }}>
                <div style={{ padding: '0.75rem 1rem', fontWeight: 900, fontSize: 'var(--fs-sm)', color: 'var(--text-primary)' }}>
                  📋 تفصيل أوامر الشغل المختارة ({report.rows.length} أمر)
                </div>
                <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'right', fontSize: 'var(--fs-xs)', minWidth: '64rem' }}>
                  <thead>
                    <tr style={{ background: 'var(--surface-sunken)', color: 'var(--text-secondary)', fontWeight: 900 }}>
                      <th style={{ padding: '0.65rem 0.85rem' }}>الفيلا</th>
                      <th style={{ padding: '0.65rem 0.6rem' }}>أمر الشغل</th>
                      <th style={{ padding: '0.65rem 0.6rem' }}>البند</th>
                      <th style={{ padding: '0.65rem 0.6rem', textAlign: 'left' }}>سعر البند</th>
                      <th style={{ padding: '0.65rem 0.6rem', textAlign: 'left' }}>خامات عميل</th>
                      <th style={{ padding: '0.65rem 0.6rem', textAlign: 'left' }}>مع الضمان</th>
                      <th style={{ padding: '0.65rem 0.6rem', textAlign: 'left' }}>بعد الضمان</th>
                      <th style={{ padding: '0.65rem 0.6rem', textAlign: 'left' }}>تكلفة الشركة</th>
                      <th style={{ padding: '0.65rem 0.85rem', textAlign: 'left' }}>مكسب بعد الضمان</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.rows.map((r) => (
                      <tr key={r.jobOrderId} style={{ background: 'var(--surface-card)', fontWeight: 800 }}>
                        <td style={{ padding: '0.65rem 0.85rem', fontWeight: 900 }}>{r.villaName}</td>
                        <td style={{ padding: '0.65rem 0.6rem', whiteSpace: 'nowrap' }} dir="ltr">#{r.orderNumber}</td>
                        <td style={{ padding: '0.65rem 0.6rem', maxWidth: '16rem' }}>{r.workItem}</td>
                        <td style={{ padding: '0.65rem 0.6rem', textAlign: 'left', fontVariantNumeric: 'tabular-nums' }} dir="ltr">{formatCurrency(r.clientReceivable.grossContractAmount)}</td>
                        <td style={{ padding: '0.65rem 0.6rem', textAlign: 'left', fontVariantNumeric: 'tabular-nums' }} dir="ltr">{formatCurrency(r.clientReceivable.clientMaterialsAmount)}</td>
                        <td style={{ padding: '0.65rem 0.6rem', textAlign: 'left', fontVariantNumeric: 'tabular-nums', color: 'var(--status-warning, #d97706)' }} dir="ltr">{formatCurrency(r.clientReceivable.laborNetAmount)}</td>
                        <td style={{ padding: '0.65rem 0.6rem', textAlign: 'left', fontVariantNumeric: 'tabular-nums', color: '#7c3aed' }} dir="ltr">{formatCurrency(r.clientReceivable.netAfterRetention)}</td>
                        <td style={{ padding: '0.65rem 0.6rem', textAlign: 'left', fontVariantNumeric: 'tabular-nums', color: 'var(--status-negative, #dc2626)' }} dir="ltr">{formatCurrency(r.profitSummary.companyActualCost)}</td>
                        <td style={{ padding: '0.65rem 0.85rem', textAlign: 'left', fontVariantNumeric: 'tabular-nums', fontWeight: 900, color: r.profitSummary.profitAfterRetention >= 0 ? 'var(--status-positive, #059669)' : 'var(--status-negative, #dc2626)' }} dir="ltr">
                          {r.profitSummary.profitAfterRetention > 0 ? '+' : ''}{formatCurrency(r.profitSummary.profitAfterRetention)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr style={{ background: 'var(--surface-sunken)', fontWeight: 900, fontSize: 'var(--fs-sm)' }}>
                      <td colSpan={3} style={{ padding: '0.75rem 0.85rem' }}>الإجمالي العام ({t.villasCount} فيلا — {t.ordersCount} أمر)</td>
                      <td style={{ padding: '0.75rem 0.6rem', textAlign: 'left', fontVariantNumeric: 'tabular-nums' }} dir="ltr">{formatCurrency(t.grossContractAmount)}</td>
                      <td style={{ padding: '0.75rem 0.6rem', textAlign: 'left', fontVariantNumeric: 'tabular-nums' }} dir="ltr">{formatCurrency(t.clientMaterialsAmount)}</td>
                      <td style={{ padding: '0.75rem 0.6rem', textAlign: 'left', fontVariantNumeric: 'tabular-nums', color: 'var(--status-warning, #d97706)' }} dir="ltr">{formatCurrency(t.laborNetAmount)}</td>
                      <td style={{ padding: '0.75rem 0.6rem', textAlign: 'left', fontVariantNumeric: 'tabular-nums', color: '#7c3aed' }} dir="ltr">{formatCurrency(t.netAfterRetention)}</td>
                      <td style={{ padding: '0.75rem 0.6rem', textAlign: 'left', fontVariantNumeric: 'tabular-nums', color: 'var(--status-negative, #dc2626)' }} dir="ltr">{formatCurrency(t.companyActualCost)}</td>
                      <td style={{ padding: '0.75rem 0.85rem', textAlign: 'left', fontVariantNumeric: 'tabular-nums', color: t.profitAfterRetention >= 0 ? 'var(--status-positive, #059669)' : 'var(--status-negative, #dc2626)' }} dir="ltr">
                        {t.profitAfterRetention > 0 ? '+' : ''}{formatCurrency(t.profitAfterRetention)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
              {report.byVilla.map((villa) => {
                const villaRows = activeLedgerRows.filter(
                  (r) => (r.project_id || r.villa_name) === villa.projectId
                );
                if (activeTab !== 'الكل' && villaRows.length === 0) return null;
                const villaSum = villaRows.reduce((s, r) => s + Number(r.amount || 0), 0);

                return (
                  <div
                    key={villa.projectId}
                    style={{
                      borderRadius: '16px',
                      overflow: 'hidden',
                      background: 'var(--surface-subcard)',
                      boxShadow: 'var(--shadow-ambient)',
                    }}
                  >
                    {/* ترويسة وسامري الفيلا داخل الإطار */}
                    <div style={{ padding: '0.95rem 1.15rem', background: 'var(--surface-sunken)' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.75rem' }}>
                        <div style={{ fontSize: 'var(--fs-md)', fontWeight: 900, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                          <Building2 size={16} color={THEME.goldAccent} />
                          <span>{villa.villaName}</span>
                        </div>
                        <span style={{ fontSize: 'var(--fs-xs)', fontWeight: 800, color: 'var(--text-secondary)' }}>
                          {villa.ordersCount} أمر شغل • {villaRows.length} حركة
                        </span>
                      </div>

                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(9.5rem, 1fr))', gap: '0.55rem' }}>
                        <div style={{ background: 'var(--surface-card)', borderRadius: '10px', padding: '0.6rem 0.75rem' }}>
                          <div style={{ fontSize: '11px', color: 'var(--text-secondary)', fontWeight: 800 }}>المبلغ المتعاقد عليه</div>
                          <div style={{ fontSize: 'var(--fs-sm)', fontWeight: 900, color: 'var(--text-primary)', marginTop: '0.15rem', fontVariantNumeric: 'tabular-nums' }} dir="ltr">
                            {formatCurrency(villa.grossContractAmount)}
                          </div>
                        </div>

                        <div style={{ background: 'var(--surface-card)', borderRadius: '10px', padding: '0.6rem 0.75rem' }}>
                          <div style={{ fontSize: '11px', color: 'var(--text-secondary)', fontWeight: 800 }}>بعد الخصم (خامات + 10%)</div>
                          <div style={{ fontSize: 'var(--fs-sm)', fontWeight: 900, color: '#7c3aed', marginTop: '0.15rem', fontVariantNumeric: 'tabular-nums' }} dir="ltr">
                            {formatCurrency(villa.netAfterRetention)}
                          </div>
                          <div style={{ fontSize: '10.5px', color: 'var(--text-secondary)', fontWeight: 700, marginTop: '0.1rem' }}>
                            خامات: {formatCurrency(villa.clientMaterialsAmount)} | ضمان: {formatCurrency(villa.retentionAmount)}
                          </div>
                        </div>

                        <div style={{ background: 'var(--surface-card)', borderRadius: '10px', padding: '0.6rem 0.75rem' }}>
                          <div style={{ fontSize: '11px', color: 'var(--text-secondary)', fontWeight: 800 }}>العمالة اليومية</div>
                          <div style={{ fontSize: 'var(--fs-sm)', fontWeight: 900, color: '#0284c7', marginTop: '0.15rem', fontVariantNumeric: 'tabular-nums' }} dir="ltr">
                            {formatCurrency(villa.laborTotal)}
                          </div>
                          <div style={{ fontSize: '10.5px', color: 'var(--text-secondary)', fontWeight: 700, marginTop: '0.1rem' }}>
                            {formatDaysNum(villa.laborDays)} يومية{villa.subClaimsTotal > 0 ? ` | مقاولين: ${formatCurrency(villa.subClaimsTotal)}` : ''}{villa.penaltiesTotal > 0 ? ` | خصومات: -${formatCurrency(villa.penaltiesTotal)}` : ''}
                          </div>
                        </div>

                        <div style={{ background: 'var(--surface-card)', borderRadius: '10px', padding: '0.6rem 0.75rem' }}>
                          <div style={{ fontSize: '11px', color: 'var(--text-secondary)', fontWeight: 800 }}>الخامات</div>
                          <div style={{ fontSize: 'var(--fs-sm)', fontWeight: 900, color: '#ea580c', marginTop: '0.15rem', fontVariantNumeric: 'tabular-nums' }} dir="ltr">
                            {formatCurrency(villa.materialsTotal)}
                          </div>
                        </div>

                        <div style={{ background: 'var(--surface-card)', borderRadius: '10px', padding: '0.6rem 0.75rem' }}>
                          <div style={{ fontSize: '11px', color: 'var(--text-secondary)', fontWeight: 800 }}>المصروفات</div>
                          <div style={{ fontSize: 'var(--fs-sm)', fontWeight: 900, color: '#9333ea', marginTop: '0.15rem', fontVariantNumeric: 'tabular-nums' }} dir="ltr">
                            {formatCurrency(villa.expensesTotal)}
                          </div>
                        </div>

                        <div
                          style={{
                            background: villa.profitAfterRetention >= 0 ? 'var(--status-positive-soft, rgba(16, 185, 129, 0.14))' : 'var(--status-negative-soft, rgba(239, 68, 68, 0.14))',
                            borderRadius: '10px',
                            padding: '0.6rem 0.75rem',
                          }}
                        >
                          <div style={{ fontSize: '11px', color: villa.profitAfterRetention >= 0 ? 'var(--status-positive, #059669)' : 'var(--status-negative, #dc2626)', fontWeight: 800 }}>
                            مكسب الفيلا (بعد الضمان)
                          </div>
                          <div style={{ fontSize: 'var(--fs-sm)', fontWeight: 900, color: villa.profitAfterRetention >= 0 ? 'var(--status-positive, #059669)' : 'var(--status-negative, #dc2626)', marginTop: '0.15rem', fontVariantNumeric: 'tabular-nums' }} dir="ltr">
                            {villa.profitAfterRetention > 0 ? '+' : ''}{formatCurrency(villa.profitAfterRetention)}
                          </div>
                          <div style={{ fontSize: '10.5px', color: 'var(--text-secondary)', fontWeight: 700, marginTop: '0.1rem' }}>
                            مع الضمان: {villa.profitWithRetention > 0 ? '+' : ''}{formatCurrency(villa.profitWithRetention)}
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* جدول حركات الفيلا */}
                    <div style={{ overflowX: 'auto' }}>
                      <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'right', fontSize: 'var(--fs-xs)', minWidth: '56rem' }}>
                        <thead>
                          <tr style={{ background: 'var(--surface-subcard)', color: 'var(--text-secondary)', fontWeight: 900 }}>
                            <th style={{ padding: '0.65rem 0.85rem' }}>التاريخ</th>
                            <th style={{ padding: '0.65rem 0.65rem' }}>أمر الشغل</th>
                            <th style={{ padding: '0.65rem 0.65rem' }}>البند</th>
                            <th style={{ padding: '0.65rem 0.65rem' }}>النوع</th>
                            <th style={{ padding: '0.65rem 0.65rem' }}>البيان والتفاصيل</th>
                            <th style={{ padding: '0.65rem 0.65rem', textAlign: 'center' }}>الكمية</th>
                            <th style={{ padding: '0.65rem 0.85rem', textAlign: 'left' }}>المبلغ</th>
                          </tr>
                        </thead>
                        <tbody>
                          {villaRows.length === 0 ? (
                            <tr>
                              <td colSpan={7} style={{ padding: '1.25rem', textAlign: 'center', color: 'var(--text-secondary)', fontWeight: 800 }}>
                                لا توجد حركات مسجلة لهذه الفيلا في هذا التبويب.
                              </td>
                            </tr>
                          ) : (
                            villaRows.map((row, idx) => {
                              const badge = getTypeBadgeStyle(row.trans_type, row.trans_desc, row.worker_role);
                              return (
                                <tr key={`${row.job_order_id}-${row.source_id || idx}-${idx}`} style={{ background: 'var(--surface-card)', fontWeight: 700 }}>
                                  <td style={{ padding: '0.6rem 0.85rem', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }} dir="ltr">{formatDateClean(row.trans_date)}</td>
                                  <td style={{ padding: '0.6rem 0.65rem', whiteSpace: 'nowrap', color: 'var(--text-secondary)', fontWeight: 800 }} dir="ltr">#{row.order_number}</td>
                                  <td style={{ padding: '0.6rem 0.65rem', fontWeight: 900, color: 'var(--text-primary)', maxWidth: '15rem' }}>{row.work_item}</td>
                                  <td style={{ padding: '0.6rem 0.65rem', whiteSpace: 'nowrap' }}>
                                    <span style={{ padding: '0.2rem 0.55rem', borderRadius: '999px', background: badge.bg, color: badge.color, fontWeight: 800, fontSize: '11.5px' }}>
                                      {badge.label}
                                    </span>
                                  </td>
                                  <td style={{ padding: '0.6rem 0.65rem' }}>{row.trans_desc}</td>
                                  <td style={{ padding: '0.6rem 0.65rem', textAlign: 'center', fontVariantNumeric: 'tabular-nums' }}>{row.qty}</td>
                                  <td style={{ padding: '0.6rem 0.85rem', textAlign: 'left', fontWeight: 900, fontVariantNumeric: 'tabular-nums' }} dir="ltr">{formatCurrency(row.amount)}</td>
                                </tr>
                              );
                            })
                          )}
                        </tbody>
                        {villaRows.length > 0 && (
                          <tfoot>
                            <tr style={{ background: 'var(--surface-sunken)', fontWeight: 900, fontSize: 'var(--fs-sm)' }}>
                              <td colSpan={6} style={{ padding: '0.7rem 0.85rem' }}>إجمالي حركات {villa.villaName} ({villaRows.length} حركة)</td>
                              <td style={{ padding: '0.7rem 0.85rem', textAlign: 'left', fontVariantNumeric: 'tabular-nums' }} dir="ltr">{formatCurrency(villaSum)}</td>
                            </tr>
                          </tfoot>
                        )}
                      </table>
                    </div>
                  </div>
                );
              })}

              {activeLedgerRows.length === 0 && (
                <div style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-secondary)', fontWeight: 800, borderRadius: '14px', background: 'var(--surface-subcard)' }}>
                  لا توجد حركات مسجلة في هذا التبويب للفلل والبنود المختارة.
                </div>
              )}

              {activeLedgerRows.length > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.85rem 1.15rem', borderRadius: '12px', background: 'var(--surface-sunken)', fontWeight: 900, fontSize: 'var(--fs-sm)' }}>
                  <span>الإجمالي الكلي لحركات التبويب ({activeLedgerRows.length} حركة)</span>
                  <span style={{ fontVariantNumeric: 'tabular-nums' }} dir="ltr">{formatCurrency(activeLedgerSum)}</span>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
