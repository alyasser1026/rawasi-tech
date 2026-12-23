'use client';
import { currencySymbol } from '@/lib/currency';

import React, { useState, useMemo, useEffect } from 'react';
import { useJobOrdersLogic } from './joborders_logic';
import { THEME } from '@/lib/theme';
import SecureAction from '@/components/SecureAction';      
import MasterPage from '@/components/MasterPage';

// 🧱 المكونات
import RawasiSmartTable from '@/components/rawasismarttable';
import RawasiSidebarManager from '@/components/RawasiSidebarManager'; 
import SmartCombo from '@/components/SmartCombo'; 

// 🎬 المودالات
import JobOrderModal from './JobOrderModal';
import JobOrderLedgerModal from './JobOrderLedgerModal'; 
import MultiVillaJobOrderReportModal from './MultiVillaJobOrderReportModal';
import LoadingScreen from '@/components/LoadingScreen';
import { HardHat, Handshake, Activity, CircleCheck, CirclePause, ClipboardList, Building2, BookOpen, Edit3, CheckCircle2, Clock, Wallet, Layers, AlertTriangle } from 'lucide-react';
import { computeJobOrderProgressAndTimeline } from '@/lib/jobOrderProgress';
import { resolveJobOrderTargetBudget, roundMoney2 } from '@/lib/projectBudgetCalculations';
import { formatCompactCurrency } from '@/lib/helpers';
import KpiStrip from '@/components/KpiStrip';
import PhiIcon from '@/components/PhiIcon';

export default function JobOrdersPage() {
  const logic = useJobOrdersLogic(); 
  
  const [mounted, setMounted] = useState(false);
  const [isMultiReportOpen, setIsMultiReportOpen] = useState(false);
  useEffect(() => {
    setMounted(true);
  }, []);

  // 🚀 استخراج العناصر الحالية لتحديد الكل بأمان
  const currentVisibleIds = useMemo(() => {
    return logic.allFiltered
      .slice((logic.currentPage - 1) * logic.rowsPerPage, logic.currentPage * logic.rowsPerPage)
      .map((v: any) => String(v.id));
  }, [logic.allFiltered, logic.currentPage, logic.rowsPerPage]);

  const isAllVisibleSelected = currentVisibleIds.length > 0 && currentVisibleIds.every((id: string) => logic.selectedIds.includes(id));

  // =========================================================================
  // 💎 أعمدة الجدول (متوافقة مع RawasiSmartTable)
  // =========================================================================
// jobOrderColumns removed

  // =========================================================================
  // 🎛️ أزرار السايد بار
  // =========================================================================
  const sidebarActions = useMemo(() => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9375rem' }}>
      <SecureAction module="job_orders" action="create">
        <button className="btn-main-glass gold" onClick={logic.handleAddNew}>
          إصدار أمر تشغيل جديد
        </button>
      </SecureAction>

      <button
        type="button"
        className="btn-main-glass green"
        onClick={() => setIsMultiReportOpen(true)}
        title="اختر مجموعة فلل وبنود لإصدار كشف حساب مجمّع مطابق لدفتر الأستاذ"
      >
        <Layers size={16} />
        <span>كشف حساب مجمع (فلل وبنود)</span>
      </button>

      {logic.selectedIds.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', marginTop: '0.3125rem', paddingTop: '0.9375rem', borderTop: '1px dashed rgba(255,255,255,0.2)' }}>
          <p style={{fontSize:'var(--fs-xs)', textAlign:'center', color:'#94a3b8', fontWeight:900, marginBottom:'-0.3125rem'}}>الإجراءات المجمعة ({logic.selectedIds.length})</p>
          
          <SecureAction module="job_orders" action="edit">
            <button className="btn-main-glass green" onClick={logic.handleCompleteSelected} disabled={logic.isSaving}>
              {logic.isSaving ? 'جاري...' : 'تعيين كمكتمل'}
            </button>
          </SecureAction>

          <SecureAction module="job_orders" action="edit">
            <button className="btn-main-glass yellow" onClick={logic.handleSuspendSelected} disabled={logic.isSaving}>
              إيقاف مؤقت
            </button>
          </SecureAction>

          <SecureAction module="job_orders" action="delete">
            <button className="btn-main-glass red" onClick={logic.handleDeleteSelected} disabled={logic.isSaving}>
              حذف نهائي
            </button>
          </SecureAction>
        </div>
      )}
    </div>
  ), [logic.selectedIds, logic]);

  return (
    <MasterPage 
      title="أوامر التشغيل (Job Orders)" 
      subtitle="إدارة ومتابعة التكاليف وإسناد الأعمال للمقاولين والعمالة"
    >
      
      <RawasiSidebarManager 
        summary={
          <KpiStrip compact items={[
            { label: 'إجمالي الأوامر', value: logic.kpis.total.toLocaleString('en-US'), tone: 'brand', icon: <ClipboardList /> },
            { label: 'جاري التنفيذ', value: logic.kpis.running.toLocaleString('en-US'), tone: 'info', icon: <Activity /> },
            { label: 'موقوف', value: logic.kpis.suspended.toLocaleString('en-US'), tone: 'danger', icon: <CirclePause /> },
            { label: 'مكتمل', value: logic.kpis.completed.toLocaleString('en-US'), tone: 'success', icon: <CircleCheck /> },
            {
              label: 'عند العميل (مع الضمان)',
              amount: logic.kpis.clientRemainingWithRetention,
              tone: 'info',
              icon: <Wallet />,
              hint: `شغل يد ${formatCompactCurrency(logic.kpis.clientLaborNet)} | الضمان ${formatCompactCurrency(logic.kpis.clientRetentionTotal)}`,
            },
            {
              label: 'عند العميل (بعد خصم 10%)',
              amount: logic.kpis.clientReceivableRemaining,
              tone: 'warning',
              icon: <Wallet />,
              hint: logic.kpis.clientCollectedTotal > 0
                ? `صافي بعد الضمان ${formatCompactCurrency(logic.kpis.clientNetAfterRetention)} − محصّل ${formatCompactCurrency(logic.kpis.clientCollectedTotal)}`
                : `البند ${formatCompactCurrency(logic.kpis.clientGrossContract)} − خامات ${formatCompactCurrency(logic.kpis.clientMaterialsTotal)} − ضمان ${formatCompactCurrency(logic.kpis.clientRetentionTotal)}`,
            },
            {
              label: 'الخصومات / الجزاءات',
              amount: logic.kpis.totalViolations,
              tone: 'danger',
              icon: <AlertTriangle />,
              hint: 'تُخصم تلقائياً من تكلفة أوامر الشغل',
            },
          ]} />
        }
        actions={sidebarActions}
        customFilters={
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9375rem', maxHeight: '60vh', overflowY: 'auto', paddingRight: '0.3125rem' }}>
                <SmartCombo 
                    label="تصفية بالمشروع (العقار)"
                    icon="🏢"
                    table="projects"
                    displayCol="Property"
                    searchCols="Property,project_name,project_code"
                    placeholder="ابحث عن عقار..."
                    enableClear={true}
                    onSelect={(item:any) => logic.setProjectFilter(item?.id || '')}
                />

                <SmartCombo 
                    label="تصفية بالمقاول / الجهة"
                    icon="🤝"
                    table="partners"
                    displayCol="name"
                    placeholder="ابحث عن مقاول..."
                    enableClear={true}
                    onSelect={(item:any) => logic.setPartnerFilter(item?.id || '')}
                />

                <SmartCombo 
                    label="تصفية بالبند (العمل)"
                    icon="🛠️"
                    table="boq_budget_distinct"
                    displayCol="work_item"
                    placeholder="ابحث عن بند..."
                    enableClear={true}
                    onSelect={(item:any) => logic.setWorkitemFilter(item?.work_item || '')}
                />

                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.375rem' }}>
                    <label style={{ fontSize: 'var(--fs-sm)', fontWeight: 800, color: '#27272a', display: 'flex', alignItems: 'center', gap: '0.375rem' }}>
                        حالة الأمر
                    </label>
                    <select 
                        value={logic.statusFilter}
                        onChange={(e) => logic.setStatusFilter(e.target.value)}
                        style={{ width: '100%', padding: '0.625rem', borderRadius: '12px', border: '1px solid rgba(194,65,12, 0.3)', background: 'rgba(255, 255, 255, 0.8)', color: '#1e293b', outline: 'none', fontWeight: 800, cursor: 'pointer', backdropFilter: 'blur(8px)' }}
                    >
                        <option value="">جميع الحالات</option>
                        <option value="مسودة">مسودة</option>
                        <option value="جاري التنفيذ">جاري التنفيذ</option>
                        <option value="مكتمل">مكتمل</option>
                        <option value="موقوف">موقوف</option>
                        <option value="جاري التسليم">جاري التسليم</option>
                        <option value="مفوتر">مفوتر</option>
                        <option value="تم التحصيل">تم التحصيل</option>
                    </select>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.375rem' }}>
                    <label style={{ fontSize: 'var(--fs-sm)', fontWeight: 800, color: '#27272a', display: 'flex', alignItems: 'center', gap: '0.375rem' }}>
                        جهة التنفيذ
                    </label>
                    <select 
                        value={logic.executorFilter}
                        onChange={(e) => logic.setExecutorFilter(e.target.value)}
                        style={{ width: '100%', padding: '0.625rem', borderRadius: '12px', border: '1px solid rgba(194,65,12, 0.3)', background: 'rgba(255, 255, 255, 0.8)', color: '#1e293b', outline: 'none', fontWeight: 800, cursor: 'pointer', backdropFilter: 'blur(8px)' }}
                    >
                        <option value="">جميع الجهات</option>
                        <option value="مقاول باطن">مقاول باطن</option>
                        <option value="تنفيذ ذاتي">تنفيذ ذاتي (عمالة الشركة)</option>
                    </select>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.375rem' }}>
                    <label style={{ fontSize: 'var(--fs-sm)', fontWeight: 800, color: '#27272a', display: 'flex', alignItems: 'center', gap: '0.375rem' }}>
                        الحالة المالية
                    </label>
                    <select 
                        value={logic.financialFilter}
                        onChange={(e) => logic.setFinancialFilter(e.target.value)}
                        style={{ width: '100%', padding: '0.625rem', borderRadius: '12px', border: '1px solid rgba(194,65,12, 0.3)', background: 'rgba(255, 255, 255, 0.8)', color: '#1e293b', outline: 'none', fontWeight: 800, cursor: 'pointer', backdropFilter: 'blur(8px)' }}
                    >
                        <option value="">جميع الحالات</option>
                        <option value="رابح">رابح</option>
                        <option value="خاسر">خاسر</option>
                        <option value="تعادل">تعادل</option>
                        <option value="لم يبدأ">لم يبدأ</option>
                    </select>
                </div>
            </div>
        }
        onSearch={logic.setGlobalSearch}
        onDateFilter={(start, end) => { logic.setDateFrom(start); logic.setDateTo(end); }}
        watchDeps={[logic.selectedIds, logic.allFiltered.length, logic.kpis, logic.statusFilter, logic.executorFilter, logic.workitemFilter, logic.projectFilter, logic.partnerFilter, logic.financialFilter]}
      />

      <style>{`
        .custom-checkbox { width: 1.25rem; height: 1.25rem; accent-color: ${THEME.goldAccent || '#d97706'}; cursor: pointer; transition: 0.1s; border-radius: 4px; }
        .btn-main-glass { width: 100%; padding: 0.875rem; border-radius: 16px; border: 1px solid rgba(255,255,255,0.2); backdrop-filter: blur(15px); font-weight: 900; cursor: pointer; transition: 0.2s; font-size: var(--fs-sm); display: flex; align-items: center; justify-content: center; gap: 0.5rem; }
        .btn-main-glass.gold { background: linear-gradient(135deg, rgba(194,65,12, 0.9), rgba(194,65,12, 1)); color: white; }
        .btn-main-glass.green { background: linear-gradient(135deg, rgba(16, 185, 129, 0.8), rgba(5, 150, 105, 0.9)); color: white; }
        .btn-main-glass.yellow { background: linear-gradient(135deg, rgba(245, 158, 11, 0.8), rgba(217, 119, 6, 0.9)); color: white; }
        .btn-main-glass.red { background: rgba(239, 68, 68, 0.1); color: #ef4444; border: 1px solid rgba(239, 68, 68, 0.2); }
        .btn-main-glass:hover:not(:disabled) { transform: translateY(-3px); filter: brightness(1.1); }
        .btn-main-glass:disabled { opacity: 0.5; cursor: not-allowed; }
      `}</style>

            {(logic.isLoading && logic.allFiltered.length === 0) ? (
        <LoadingScreen message="جاري تحميل أوامر التشغيل..." fullScreen={false} />
      ) : (
        <div style={{ padding: '0.625rem' }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(18.5rem, 1fr))', gap: '1.25rem' }}>
            {logic.allFiltered.slice((logic.currentPage - 1) * logic.rowsPerPage, logic.currentPage * logic.rowsPerPage).map((row: any) => {
              const isSelected = logic.selectedIds.includes(String(row.id));
              const contractorNames = (row.assigned_contractors || []).map((c: any) => c.name).filter(Boolean);
              const isSelf = row.executor_type === 'تنفيذ ذاتي' && contractorNames.length === 0;
              const executorName = isSelf
                ? 'تنفيذ ذاتي (عمالة الشركة)'
                : (contractorNames.length > 1
                    ? `${contractorNames.join(' + ')} (${contractorNames.length} مقاولين)`
                    : (contractorNames[0] || row.partners?.name || 'غير محدد'));
              
              const targetBudget = resolveJobOrderTargetBudget(row); 
              const materialsAndExpenses = Number(
                row.effective_cost_with_overhead ??
                  (Number(row.effective_cost || 0) + Number(row.total_allocated_overhead || 0))
              ); 
              const subcontractorClaimed = Number(row.subcontractor_claimed ?? row.subcontractor_paid ?? 0);
              const subcontractorPaid = Number(row.subcontractor_paid || 0); 
              const finalCost = roundMoney2(materialsAndExpenses + subcontractorClaimed);
              const calculatedProfit = roundMoney2(targetBudget - finalCost);
              
              let usagePercent = targetBudget > 0 ? (finalCost / targetBudget) * 100 : 0;
              let progressColor = usagePercent > 95 ? '#ef4444' : (usagePercent > 80 ? '#f59e0b' : '#10b981');

              let profitColor = '#10b981'; 
              let profitBg = 'rgba(16, 185, 129, 0.1)';
              let profitLabel = 'الربح الصافي:';
              
              if (calculatedProfit < 0) {
                  profitColor = '#ef4444'; 
                  profitBg = 'rgba(239, 68, 68, 0.1)';
                  profitLabel = 'الخسارة:';
              } else if (calculatedProfit === 0 && finalCost === 0) {
                  profitColor = '#94a3b8'; 
                  profitBg = '#f1f5f9';
                  profitLabel = 'لم يبدأ:';
              } else if (calculatedProfit === 0 && finalCost > 0) {
                  profitColor = '#f59e0b'; 
                  profitBg = 'rgba(245, 158, 11, 0.1)';
                  profitLabel = 'تعادل:';
              }

              let badgeStyle = { bg: '#f1f5f9', color: '#475569', dot: '#94a3b8', icon: '📄' };
              if (row.status === 'جاري التنفيذ') badgeStyle = { bg: '#dbeafe', color: '#2563eb', dot: '#3b82f6', icon: '⏳' };
              if (row.status === 'مكتمل') badgeStyle = { bg: '#dcfce3', color: '#10b981', dot: '#22c55e', icon: '✅' };
              if (row.status === 'موقوف') badgeStyle = { bg: '#fee2e2', color: '#dc2626', dot: '#ef4444', icon: '⏸️' };
              if (row.status === 'جاري التسليم') badgeStyle = { bg: '#fef08a', color: '#a16207', dot: '#fb923c', icon: '🚚' };
              if (row.status === 'مفوتر') badgeStyle = { bg: '#e0e7ff', color: '#4338ca', dot: '#6366f1', icon: '🧾' };
              if (row.status === 'تم التحصيل') badgeStyle = { bg: '#d1fae5', color: '#047857', dot: '#10b981', icon: '💰' };

              const itemProg = row.item_progress || computeJobOrderProgressAndTimeline(row, logic.allFiltered);

              let timelineToneColor = '#059669';
              let timelineToneBg = 'rgba(16, 185, 129, 0.1)';
              if (itemProg.timelineTone === 'danger') {
                timelineToneColor = '#dc2626';
                timelineToneBg = 'rgba(239, 68, 68, 0.1)';
              } else if (itemProg.timelineTone === 'warning') {
                timelineToneColor = '#d97706';
                timelineToneBg = 'rgba(245, 158, 11, 0.1)';
              } else if (itemProg.timelineTone === 'info') {
                timelineToneColor = '#2563eb';
                timelineToneBg = 'rgba(37, 99, 235, 0.1)';
              } else if (itemProg.timelineTone === 'neutral') {
                timelineToneColor = '#64748b';
                timelineToneBg = 'rgba(100, 116, 139, 0.1)';
              }

              return (
                <div 
                  key={row.id}
                  onClick={() => { logic.setLedgerRecord(row); logic.setIsLedgerOpen(true); }}
                  style={{ 
                    background: 'var(--surface-card)', 
                    border: 'none', 
                    borderRadius: 'var(--phi-radius-card, 20px)', 
                    padding: '1.25rem', 
                    cursor: 'pointer',
                    boxShadow: isSelected ? '0 0 0 2px var(--accent-main), var(--shadow-ambient)' : 'var(--shadow-ambient)',
                    transition: 'all 0.25s ease',
                    position: 'relative',
                    overflow: 'hidden',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '0.85rem'
                  }}
                  onMouseEnter={(e) => { e.currentTarget.style.transform = 'translateY(-4px)'; e.currentTarget.style.boxShadow = isSelected ? '0 0 0 2px var(--accent-main), var(--shadow-elevation)' : 'var(--shadow-elevation)'; }}
                  onMouseLeave={(e) => { e.currentTarget.style.transform = 'translateY(0)'; e.currentTarget.style.boxShadow = isSelected ? '0 0 0 2px var(--accent-main), var(--shadow-ambient)' : 'var(--shadow-ambient)'; }}
                >
                  {/* 1️⃣ ترويسة الكارت: رقم الأمر + التاريخ + شارة الحالة المعتمدة */}
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                      <div className="jo-checkbox-wrap" onClick={(e) => e.stopPropagation()}>
                        <input 
                          type="checkbox" 
                          className="custom-checkbox" 
                          checked={isSelected} 
                          onChange={(e) => {
                              e.stopPropagation();
                              if (isSelected) logic.setSelectedIds(logic.selectedIds.filter((i:any) => i !== String(row.id))); 
                              else logic.setSelectedIds([...logic.selectedIds, String(row.id)]); 
                          }} 
                        />
                      </div>
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                          <span
                            dir="ltr"
                            style={{
                              color: 'var(--text-primary, #0f172a)',
                              fontSize: 'var(--fs-md, 15px)',
                              fontWeight: 900,
                              letterSpacing: '0.3px'
                            }}
                          >
                            #{row.order_number}
                          </span>
                        </div>
                        <div style={{ fontSize: '11px', color: 'var(--text-secondary, #64748b)', fontWeight: 700, marginTop: '1px' }}>
                          {row.start_date ? new Date(row.start_date).toLocaleDateString('en-GB') : '---'}
                        </div>
                      </div>
                    </div>

                    <div style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.35rem',
                      padding: '0.3rem 0.7rem',
                      borderRadius: '999px',
                      fontSize: '11.5px',
                      fontWeight: 800,
                      backgroundColor: badgeStyle.bg,
                      color: badgeStyle.color,
                      border: `1px solid ${badgeStyle.dot}35`
                    }}>
                      <PhiIcon value={badgeStyle.icon} size={13} />
                      <span>{row.status}</span>
                    </div>
                  </div>

                  {/* 2️⃣ كتلة هوية المشروع وبند الأعمال المنسقة */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                      <div
                        style={{
                          width: '32px',
                          height: '32px',
                          borderRadius: '8px',
                          background: 'rgba(249, 115, 22, 0.1)',
                          color: '#ea580c',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0
                        }}
                      >
                        <Building2 size={17} />
                      </div>
                      <h3
                        style={{
                          margin: 0,
                          fontSize: 'var(--fs-md, 16px)',
                          fontWeight: 900,
                          color: 'var(--text-primary, #0f172a)',
                          lineHeight: 1.3
                        }}
                      >
                        {row.projects?.Property || row.projects?.project_name || 'مشروع غير محدد'}
                        {row.projects?.unit_type ? (
                          <span style={{ marginRight: '0.35rem', fontSize: 'var(--fs-xs, 12px)', fontWeight: 800, color: 'var(--accent-ink, #ea580c)' }}>
                            ({row.projects.unit_type})
                          </span>
                        ) : null}
                      </h3>
                    </div>

                    {row.boq_budget?.work_item && (
                      <div
                        style={{
                          fontSize: 'var(--fs-xs, 12px)',
                          color: 'var(--text-secondary)',
                          fontWeight: 700,
                          background: 'var(--surface-sunken)',
                          boxShadow: 'var(--shadow-sunken)',
                          padding: '0.45rem 0.7rem',
                          borderRadius: '10px',
                          border: 'none',
                          lineHeight: 1.4
                        }}
                      >
                        {row.boq_budget.work_item}
                      </div>
                    )}

                    <div>
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '0.35rem',
                          padding: '0.25rem 0.65rem',
                          borderRadius: '8px',
                          fontSize: 'var(--fs-xs, 12px)',
                          fontWeight: 800,
                          background: isSelf ? 'var(--status-info-soft, rgba(14, 165, 233, 0.14))' : 'var(--status-warning-soft, rgba(245, 158, 11, 0.14))',
                          color: isSelf ? 'var(--status-info, #0369a1)' : 'var(--status-warning, #b45309)',
                          border: 'none'
                        }}
                      >
                        {isSelf ? <HardHat size={13} /> : <Handshake size={13} />}
                        <span>{executorName}</span>
                      </span>
                    </div>
                  </div>

                  {/* 🎯 مؤشر إنجاز البند بالمشروع والموقف الزمني المعتمد */}
                  <div
                    style={{
                      background: 'var(--surface-sunken)',
                      boxShadow: 'var(--shadow-sunken)',
                      border: 'none',
                      borderRadius: '12px',
                      padding: '0.7rem 0.8rem',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '0.45rem'
                    }}
                  >
                    {/* سطر نسبة إنجاز البند بالمشروع */}
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ fontSize: 'var(--fs-xs, 12px)', color: 'var(--text-secondary)', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                        <CheckCircle2 size={13} color={itemProg.isFullyCompleted ? 'var(--status-positive, #16a34a)' : 'var(--accent-ink, #ea580c)'} />
                        إنجاز البند بالمشروع
                      </span>
                      <span
                        style={{
                          fontSize: 'var(--fs-xs, 12px)',
                          fontWeight: 900,
                          color: itemProg.isFullyCompleted ? 'var(--status-positive, #16a34a)' : 'var(--accent-ink, #ea580c)'
                        }}
                      >
                        {itemProg.progressPercent}% ({itemProg.isFullyCompleted ? 'مكتمل بالكامل' : `${itemProg.completedQty}/${itemProg.contractQty} ${itemProg.unit}`})
                      </span>
                    </div>

                    {/* شريط تقدم البند */}
                    <div style={{ width: '100%', height: '5px', background: 'var(--table-head-bg, rgba(148, 163, 184, 0.18))', borderRadius: '999px', overflow: 'hidden' }}>
                      <div
                        style={{
                          width: `${itemProg.progressPercent}%`,
                          height: '100%',
                          background: itemProg.isFullyCompleted ? '#16a34a' : '#f97316',
                          borderRadius: '999px',
                          transition: 'width 0.4s ease'
                        }}
                      />
                    </div>

                    {/* سطر الموقف الزمني المعتمد */}
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        paddingTop: '0.25rem',
                        borderTop: '1px dashed var(--table-zebra-bg, rgba(148, 163, 184, 0.2))',
                        marginTop: '0.1rem'
                      }}
                    >
                      <span style={{ fontSize: 'var(--fs-xs, 12px)', color: 'var(--text-secondary)', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                        <Clock size={12} color={timelineToneColor} />
                        الموقف الزمني:
                      </span>
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '0.25rem',
                          padding: '0.2rem 0.5rem',
                          borderRadius: '6px',
                          fontSize: 'var(--fs-xs, 12px)',
                          fontWeight: 900,
                          backgroundColor: timelineToneBg,
                          color: timelineToneColor,
                          border: 'none'
                        }}
                        title={itemProg.timelineStatusDesc}
                      >
                        {itemProg.timelineBadgeText}
                      </span>
                    </div>
                  </div>

                  {/* 3️⃣ الكتلة المالية المنظمة والمتناسقة */}
                  <div
                    style={{
                      background: 'var(--surface-sunken)',
                      boxShadow: 'var(--shadow-sunken)',
                      border: 'none',
                      borderRadius: '14px',
                      padding: '0.85rem',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '0.45rem',
                      fontSize: 'var(--fs-xs, 12px)'
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ color: 'var(--text-secondary)', fontWeight: 800 }}>أصل الموازنة التقديرية</span>
                      <span style={{ color: 'var(--status-info, #0284c7)', fontWeight: 900, fontSize: 'var(--fs-sm, 13px)' }} dir="ltr">
                        {targetBudget.toLocaleString()} {currencySymbol()}
                      </span>
                    </div>

                    {row.client_receivable && row.client_receivable.grossContractAmount > 0 && (
                      <>
                        <div
                          style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
                          title={`سعر البند (${row.client_receivable.grossContractAmount.toLocaleString()}) − خامات (${row.client_receivable.clientMaterialsAmount.toLocaleString()}) = شغل يد مع الضمان (${row.client_receivable.laborNetAmount.toLocaleString()})${row.client_receivable.collectedAmount > 0 ? ` − محصّل (${row.client_receivable.collectedAmount.toLocaleString()})` : ''}`}
                        >
                          <span style={{ color: 'var(--text-secondary)', fontWeight: 800 }}>
                            عند العميل (مع الضمان)
                          </span>
                          <span style={{ color: 'var(--status-info, #0284c7)', fontWeight: 900, fontSize: 'var(--fs-sm, 13px)', fontVariantNumeric: 'tabular-nums' }} dir="ltr">
                            {row.client_receivable.remainingWithRetention.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {currencySymbol()}
                          </span>
                        </div>
                        <div
                          style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
                          title={`شغل يد (${row.client_receivable.laborNetAmount.toLocaleString()}) − ضمان ${row.client_receivable.retentionPercent}% (${row.client_receivable.retentionAmount.toLocaleString()}) = صافي بعد الضمان (${row.client_receivable.netAfterRetention.toLocaleString()})${row.client_receivable.collectedAmount > 0 ? ` − محصّل (${row.client_receivable.collectedAmount.toLocaleString()})` : ''}`}
                        >
                          <span style={{ color: 'var(--text-secondary)', fontWeight: 800 }}>
                            عند العميل (بعد خصم {row.client_receivable.retentionPercent}%)
                          </span>
                          <span style={{ color: 'var(--accent-ink, #d97706)', fontWeight: 900, fontSize: 'var(--fs-sm, 13px)', fontVariantNumeric: 'tabular-nums' }} dir="ltr">
                            {row.client_receivable.remainingAtClient.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {currencySymbol()}
                          </span>
                        </div>
                      </>
                    )}

                    {row.executor_type === 'مقاول باطن' || subcontractorClaimed > 0 ? (
                      <>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', color: 'var(--text-secondary)' }}>
                          <span style={{ fontWeight: 700 }}>مواد ومصروفات مباشرة</span>
                          <span style={{ color: 'var(--status-warning, #d97706)', fontWeight: 800 }} dir="ltr">
                            - {materialsAndExpenses.toLocaleString()} {currencySymbol()}
                          </span>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', color: 'var(--text-secondary)' }}>
                          <span style={{ fontWeight: 700 }}>مستخلصات مقاولي الباطن</span>
                          <span style={{ color: '#a78bfa', fontWeight: 800 }} dir="ltr">
                            - {subcontractorClaimed.toLocaleString()} {currencySymbol()}
                          </span>
                        </div>
                        {subcontractorClaimed > 0 && (
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 'var(--fs-xs, 12px)', color: 'var(--text-secondary)' }}>
                            <span style={{ fontWeight: 700 }}>
                              {subcontractorPaid >= subcontractorClaimed ? 'سداد المقاول (مكتمل)' : 'مسدد نقداً للمقاول'}
                            </span>
                            <span style={{ color: subcontractorPaid >= subcontractorClaimed ? 'var(--status-positive, #059669)' : 'var(--status-warning, #d97706)', fontWeight: 800 }} dir="ltr">
                              {subcontractorPaid.toLocaleString()} / {subcontractorClaimed.toLocaleString()} {currencySymbol()}
                            </span>
                          </div>
                        )}
                      </>
                    ) : (
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', color: 'var(--text-secondary)' }}>
                        <span style={{ fontWeight: 700 }}>منصرف عمالة وخامات</span>
                        <span style={{ color: 'var(--status-negative, #dc2626)', fontWeight: 800 }} dir="ltr">
                          - {materialsAndExpenses.toLocaleString()} {currencySymbol()}
                        </span>
                      </div>
                    )}

                    {Number(row.violations_total || 0) > 0 && (
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', color: 'var(--text-secondary)' }}>
                        <span style={{ fontWeight: 800 }}>خصومات / جزاءات (تُخفض التكلفة)</span>
                        <span style={{ color: 'var(--status-positive, #059669)', fontWeight: 900, fontVariantNumeric: 'tabular-nums' }} dir="ltr">
                          - {Number(row.violations_total).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {currencySymbol()}
                        </span>
                      </div>
                    )}

                    <div
                      style={{
                        borderTop: '1px dashed var(--table-zebra-bg, rgba(148, 163, 184, 0.2))',
                        paddingTop: '0.4rem',
                        marginTop: '0.1rem',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center'
                      }}
                    >
                      <span style={{ color: 'var(--text-primary)', fontWeight: 900 }}>إجمالي التكلفة المنصرفة</span>
                      <span style={{ color: 'var(--status-negative, #dc2626)', fontWeight: 900, fontSize: 'var(--fs-sm, 13px)' }} dir="ltr">
                        {finalCost.toLocaleString()} {currencySymbol()}
                      </span>
                    </div>

                    <div
                      style={{
                        background: profitBg,
                        border: 'none',
                        borderRadius: '10px',
                        padding: '0.45rem 0.75rem',
                        marginTop: '0.2rem',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center'
                      }}
                    >
                      <span style={{ color: profitColor, fontWeight: 900 }}>{profitLabel}</span>
                      <span style={{ color: profitColor, fontWeight: 900, fontSize: 'var(--fs-sm, 13.5px)' }} dir="ltr">
                        {calculatedProfit > 0 ? '+ ' : ''}{Math.abs(calculatedProfit).toLocaleString()} {currencySymbol()}
                      </span>
                    </div>

                    {/* شريط استهلاك الميزانية المتناسق */}
                    <div style={{ marginTop: '0.35rem' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--fs-xs, 12px)', color: 'var(--text-secondary)', marginBottom: '0.3rem', fontWeight: 800 }}>
                        <span>استهلاك الميزانية</span>
                        <span style={{ color: progressColor, fontWeight: 900 }}>{usagePercent.toFixed(1)}%</span>
                      </div>
                      <div style={{ width: '100%', height: '7px', background: 'var(--table-head-bg, rgba(148, 163, 184, 0.18))', borderRadius: '999px', overflow: 'hidden' }}>
                        <div
                          style={{
                            width: `${Math.min(usagePercent, 100)}%`,
                            height: '100%',
                            background: progressColor,
                            borderRadius: '999px',
                            transition: 'width 0.4s ease'
                          }}
                        />
                      </div>
                    </div>
                  </div>

                  {/* 4️⃣ شريط الإجراءات الموحد والمتناسق */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', marginTop: 'auto', paddingTop: '0.4rem' }}>
                    {/* سطر الحالة السريعة بعرض كافي ومريح بدون أي قص للنص */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                      <span style={{ fontSize: 'var(--fs-xs, 12px)', color: 'var(--text-secondary)', fontWeight: 800, whiteSpace: 'nowrap' }}>
                        الحالة:
                      </span>
                      <select 
                        value={row.status}
                        onChange={(e) => { e.stopPropagation(); logic.handleUpdateSingleStatus(row.id, e.target.value); }}
                        onClick={(e) => e.stopPropagation()}
                        style={{
                          flex: 1,
                          minHeight: 'var(--control-h, 38px)',
                          padding: '0 0.75rem',
                          background: 'var(--surface-sunken)',
                          color: 'var(--text-primary)',
                          boxShadow: 'var(--shadow-sunken)',
                          border: 'none',
                          borderRadius: 'var(--phi-radius-control, 12px)',
                          fontSize: 'var(--fs-xs, 12px)',
                          fontWeight: 800,
                          cursor: 'pointer',
                          outline: 'none',
                          transition: 'all 0.2s ease'
                        }}
                      >
                        <option value="مسودة">مسودة</option>
                        <option value="جاري التنفيذ">جاري التنفيذ</option>
                        <option value="مكتمل">مكتمل</option>
                        <option value="موقوف">موقوف</option>
                        <option value="جاري التسليم">جاري التسليم</option>
                        <option value="مفوتر">مفوتر</option>
                        <option value="تم التحصيل">تم التحصيل</option>
                      </select>
                    </div>

                    {/* أزرار الإجراءات المتناسقة */}
                    <div style={{ display: 'flex', gap: '0.5rem' }}>
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); logic.setLedgerRecord(row); logic.setIsLedgerOpen(true); }}
                        style={{
                          flex: 1,
                          minHeight: 'var(--control-h, 38px)',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: '0.4rem',
                          background: 'var(--status-positive-soft, rgba(16, 185, 129, 0.14))',
                          color: 'var(--status-positive, #059669)',
                          border: 'none',
                          borderRadius: 'var(--phi-radius-control, 12px)',
                          fontWeight: 900,
                          fontSize: 'var(--fs-xs, 12.5px)',
                          cursor: 'pointer',
                          transition: 'all 0.2s ease'
                        }}
                        onMouseEnter={(e) => { e.currentTarget.style.filter = 'brightness(1.08)'; }}
                        onMouseLeave={(e) => { e.currentTarget.style.filter = 'none'; }}
                        title="فتح دفتر أستاذ ومطابقة أمر الشغل والتقرير الشامل"
                      >
                        <BookOpen size={15} /> الليدجر
                      </button>

                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); logic.handleEdit(row); }}
                        style={{
                          minHeight: 'var(--control-h, 38px)',
                          padding: '0 1.15rem',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: '0.4rem',
                          background: 'var(--surface-subcard)',
                          color: 'var(--text-primary)',
                          boxShadow: 'var(--shadow-elevation)',
                          border: 'none',
                          borderRadius: 'var(--phi-radius-control, 12px)',
                          fontWeight: 800,
                          fontSize: 'var(--fs-xs, 12.5px)',
                          cursor: 'pointer',
                          transition: 'all 0.2s ease'
                        }}
                        onMouseEnter={(e) => { e.currentTarget.style.background = 'var(--surface-card-hover)'; }}
                        onMouseLeave={(e) => { e.currentTarget.style.background = 'var(--surface-subcard)'; }}
                        title="تعديل بيانات أمر الشغل"
                      >
                        <Edit3 size={15} /> تعديل
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '0.9375rem', marginTop: '1.875rem', padding: '0.9375rem', background: 'var(--surface-card)', borderRadius: 'var(--phi-radius-card, 18px)', border: 'none', boxShadow: 'var(--shadow-ambient)' }}>
              <button 
                  onClick={() => logic.setCurrentPage((p:number) => Math.max(1, p - 1))} 
                  disabled={logic.currentPage === 1}
                  style={{ padding: '0.5rem 0.9375rem', borderRadius: '10px', border: 'none', background: logic.currentPage === 1 ? 'var(--surface-sunken)' : 'var(--surface-subcard)', color: logic.currentPage === 1 ? 'var(--text-muted)' : 'var(--text-primary)', boxShadow: logic.currentPage === 1 ? 'none' : 'var(--shadow-elevation)', cursor: logic.currentPage === 1 ? 'not-allowed' : 'pointer', fontWeight: 800 }}
              >
                  السابق
              </button>
              <div style={{ fontWeight: 900, color: '#2d1a11' }}>
                  صفحة {logic.currentPage} من {Math.ceil(logic.allFiltered.length / logic.rowsPerPage) || 1}
              </div>
              <button 
                  onClick={() => logic.setCurrentPage((p:number) => Math.min(Math.ceil(logic.allFiltered.length / logic.rowsPerPage), p + 1))} 
                  disabled={logic.currentPage >= Math.ceil(logic.allFiltered.length / logic.rowsPerPage)}
                  style={{ padding: '0.5rem 0.9375rem', borderRadius: '10px', border: 'none', background: logic.currentPage >= Math.ceil(logic.allFiltered.length / logic.rowsPerPage) ? 'var(--surface-sunken)' : 'var(--surface-subcard)', color: logic.currentPage >= Math.ceil(logic.allFiltered.length / logic.rowsPerPage) ? 'var(--text-muted)' : 'var(--text-primary)', boxShadow: logic.currentPage >= Math.ceil(logic.allFiltered.length / logic.rowsPerPage) ? 'none' : 'var(--shadow-elevation)', cursor: 'pointer', fontWeight: 800 }}
              >
                  التالي
              </button>
          </div>
        </div>
      )}

      {/* المودال الخاص بإضافة/تعديل أمر التشغيل */}
      {mounted && logic.isEditModalOpen && (
        <JobOrderModal 
          isOpen={logic.isEditModalOpen} 
          onClose={() => logic.setIsEditModalOpen(false)} 
          record={logic.currentRecord} 
          setRecord={logic.setCurrentRecord} 
          onSave={logic.handleSave} 
          isSaving={logic.isSaving}
        />
      )}

      {/* 🚀 المودال الجديد: دفتر الأستاذ التحليلي */}
      {mounted && logic.isLedgerOpen && (
        <JobOrderLedgerModal 
          isOpen={logic.isLedgerOpen} 
          onClose={() => logic.setIsLedgerOpen(false)} 
          jobOrder={logic.ledgerRecord} 
        />
      )}

      {/* 🏢 كشف الحساب المجمّع لمجموعة فلل وبنود */}
      {mounted && isMultiReportOpen && (
        <MultiVillaJobOrderReportModal
          isOpen={isMultiReportOpen}
          onClose={() => setIsMultiReportOpen(false)}
          jobOrders={logic.allJobOrders}
          initialSelectedJobOrderIds={logic.selectedIds}
        />
      )}
      
    </MasterPage>
  );
}