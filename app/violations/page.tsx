"use client";
import React, { useEffect, useState, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { useViolationsLogic } from './violations_logic';
import { THEME } from '@/lib/theme';
import { formatCurrency } from '@/lib/helpers';
import { usePermissions } from '@/lib/PermissionsContext';
import SecureAction from '@/components/SecureAction';
import SmartCombo from '@/components/SmartCombo';
import MasterPage from '@/components/MasterPage';
import RawasiSidebarManager from '@/components/RawasiSidebarManager';
import RawasiSmartTable from '@/components/rawasismarttable';
import LoadingScreen from '@/components/LoadingScreen';
import { Pencil, Building2, CheckSquare, Square, Scale, Trash2, Search } from 'lucide-react';
import TelegramAttachmentField, { AttachmentViewButton } from '@/components/TelegramAttachmentField';
import VoiceFormTrigger from '@/components/voice/VoiceFormTrigger';
import SendPartnerMessageButton from '@/components/SendPartnerMessageButton';
import {
  splitAmountEquallyAcrossTargets,
  type ViolationAllocationTarget,
} from '@/lib/violationAllocations';

export default function ViolationsPage() {
  const logic = useViolationsLogic();
  const [mounted, setMounted] = useState(false);
  const { can, loading: permsLoading } = usePermissions();

  const [currentPage, setCurrentPage] = useState(1);
  const [projectSearch, setProjectSearch] = useState('');
  const [manualSplitDirty, setManualSplitDirty] = useState(false);
  const rowsPerPage = 50;

  useEffect(() => { setMounted(true); }, []);

  useEffect(() => {
    if (logic.state.isEditModalOpen) {
      setProjectSearch('');
      setManualSplitDirty(false);
    }
  }, [logic.state.isEditModalOpen]);

  const allFilteredIds = useMemo(() => logic.data.map((v: any) => String(v.id)), [logic.data]);
  const isAllSelected = allFilteredIds.length > 0 && allFilteredIds.every((id: string) => logic.state.selectedIds.includes(id));

  const editing = logic.state.editingRecord;
  const selectedProjectIds: string[] = useMemo(
    () => (Array.isArray(editing?.selected_project_ids) ? editing.selected_project_ids.map(String) : []),
    [editing?.selected_project_ids]
  );
  const allocations: ViolationAllocationTarget[] = useMemo(
    () => (Array.isArray(editing?.allocations) ? editing.allocations : []),
    [editing?.allocations]
  );

  const visibleProjects = useMemo(() => {
    const q = projectSearch.trim().toLowerCase();
    const list = logic.projectsList || [];
    if (!q) return list;
    return list.filter((p: any) =>
      String(p.Property || p.project_name || '').toLowerCase().includes(q)
    );
  }, [logic.projectsList, projectSearch]);

  const availableJobOrders = useMemo(() => {
    const list = logic.jobOrdersList || [];
    if (selectedProjectIds.length === 0) return list;
    const set = new Set(selectedProjectIds);
    return list.filter((jo: any) => set.has(String(jo.project_id || '')));
  }, [logic.jobOrdersList, selectedProjectIds]);

  const allocatedSum = useMemo(
    () => Math.round((allocations.reduce((s, a) => s + Number(a.amount || 0), 0) + Number.EPSILON) * 100) / 100,
    [allocations]
  );
  const totalAmountNum = Number(editing?.amount || 0);
  const splitDiff = Math.round((totalAmountNum - allocatedSum + Number.EPSILON) * 100) / 100;

  const setAllocationsAndSync = (nextTargets: ViolationAllocationTarget[], autoEqualize: boolean) => {
    const finalAllocs = autoEqualize
      ? splitAmountEquallyAcrossTargets(totalAmountNum, nextTargets)
      : nextTargets;
    logic.state.setEditingRecord((prev: any) => ({
      ...prev,
      allocations: finalAllocs,
      project_id: finalAllocs.length === 1 ? finalAllocs[0].project_id : null,
      site_name: finalAllocs.length === 1 ? finalAllocs[0].site_name : (finalAllocs.length > 1 ? `موزع (${finalAllocs.length} أوامر)` : null),
      job_order_id: finalAllocs.length === 1 ? finalAllocs[0].job_order_id : null,
    }));
  };

  const toggleProjectSelection = (proj: any) => {
    const pid = String(proj.id);
    const exists = selectedProjectIds.includes(pid);
    const nextProjectIds = exists
      ? selectedProjectIds.filter((id) => id !== pid)
      : [...selectedProjectIds, pid];

    // If unselecting a project, also remove its job orders from allocations
    const nextAllocs = exists
      ? allocations.filter((a) => String(a.project_id) !== pid)
      : allocations;
    const rebalanced = exists && !manualSplitDirty
      ? splitAmountEquallyAcrossTargets(totalAmountNum, nextAllocs)
      : nextAllocs;

    logic.state.setEditingRecord((prev: any) => ({
      ...prev,
      selected_project_ids: nextProjectIds,
      allocations: rebalanced,
      project_id: rebalanced.length === 1 ? rebalanced[0].project_id : null,
      site_name: rebalanced.length === 1 ? rebalanced[0].site_name : (rebalanced.length > 1 ? `موزع (${rebalanced.length} أوامر)` : null),
      job_order_id: rebalanced.length === 1 ? rebalanced[0].job_order_id : null,
    }));
  };

  const toggleJobOrderSelection = (jo: any) => {
    const joId = String(jo.id);
    const exists = allocations.some((a) => String(a.job_order_id) === joId);
    let nextTargets: ViolationAllocationTarget[];
    if (exists) {
      nextTargets = allocations.filter((a) => String(a.job_order_id) !== joId);
    } else {
      const pName = String(jo.projects?.Property || jo.projects?.project_name || 'مشروع');
      const unitType = jo.projects?.unit_type ? ` (${jo.projects.unit_type})` : '';
      nextTargets = [
        ...allocations,
        {
          project_id: String(jo.project_id),
          site_name: `${pName}${unitType}`,
          job_order_id: joId,
          order_number: String(jo.order_number || ''),
          work_item: String(jo.boq_budget?.work_item || ''),
          amount: 0,
        },
      ];
    }
    setManualSplitDirty(false);
    setAllocationsAndSync(nextTargets, true);
  };

  const handleSelectAllAvailableJobOrders = () => {
    const existingIds = new Set(allocations.map((a) => String(a.job_order_id)));
    const added: ViolationAllocationTarget[] = [...allocations];
    for (const jo of availableJobOrders) {
      const joId = String(jo.id);
      if (existingIds.has(joId) || !jo.project_id) continue;
      const pName = String(jo.projects?.Property || jo.projects?.project_name || 'مشروع');
      const unitType = jo.projects?.unit_type ? ` (${jo.projects.unit_type})` : '';
      added.push({
        project_id: String(jo.project_id),
        site_name: `${pName}${unitType}`,
        job_order_id: joId,
        order_number: String(jo.order_number || ''),
        work_item: String(jo.boq_budget?.work_item || ''),
        amount: 0,
      });
    }
    setManualSplitDirty(false);
    setAllocationsAndSync(added, true);
  };

  const handleTotalAmountChange = (val: number) => {
    const nextAmount = Number.isFinite(val) ? val : 0;
    logic.state.setEditingRecord((prev: any) => {
      const prevAllocs: ViolationAllocationTarget[] = Array.isArray(prev?.allocations) ? prev.allocations : [];
      const updatedAllocs =
        prevAllocs.length > 0 && !manualSplitDirty
          ? splitAmountEquallyAcrossTargets(nextAmount, prevAllocs)
          : prevAllocs;
      return {
        ...prev,
        amount: nextAmount,
        allocations: updatedAllocs,
      };
    });
  };

  const columns = useMemo(() => [
    {
      key: 'select',
      label: (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <input type="checkbox" className="custom-checkbox" checked={isAllSelected}
            onChange={() => {
              if (isAllSelected) logic.actions.setSelectedIds(logic.state.selectedIds.filter((id: string) => !allFilteredIds.includes(id)));
              else logic.actions.setSelectedIds([...new Set([...logic.state.selectedIds, ...allFilteredIds])]);
            }}
          />
        </div>
      ),
      render: (row: any) => {
        if (!row) return null;
        const isSelected = logic.state.selectedIds.includes(String(row.id));
        return (
          <div onClick={(e) => e.stopPropagation()} style={{ display: 'flex', justifyContent: 'center' }}>
            <input type="checkbox" className="custom-checkbox" checked={isSelected}
              onChange={(e) => {
                e.stopPropagation();
                if (isSelected) logic.actions.setSelectedIds(logic.state.selectedIds.filter((i: any) => i !== String(row.id)));
                else logic.actions.setSelectedIds([...logic.state.selectedIds, String(row.id)]);
              }}
            />
          </div>
        );
      }
    },
    {
      key: 'date',
      header: 'التاريخ',
      render: (row: any) => row?.date ? <span style={{ color: '#64748b', fontWeight: 900 }}>{row.date}</span> : null
    },
    {
      key: 'emp_name',
      header: 'الموظف / العامل',
      render: (row: any) => row?.emp_name ? <b style={{ color: THEME.primary }}>{row.emp_name}</b> : null
    },
    {
      key: 'project_job_order',
      header: 'المشروع / أمر الشغل',
      render: (row: any) => {
        const site = row?.project?.Property || row?.site_name;
        const orderNum = row?.job_order?.order_number;
        if (!site && !orderNum) return <span style={{ color: '#94a3b8', fontSize: 'var(--fs-xs)', fontWeight: 700 }}>عام</span>;
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
            {site && <span style={{ fontWeight: 800, color: 'var(--text-primary, #1e293b)', fontSize: 'var(--fs-xs)' }}>{site}{row?.project?.unit_type ? ` (${row.project.unit_type})` : ''}</span>}
            {orderNum && <span dir="ltr" style={{ fontWeight: 900, color: '#0284c7', fontSize: '11.5px' }}>#{orderNum}</span>}
          </div>
        );
      }
    },
    {
      key: 'violation_type',
      header: 'نوع الخصم',
      render: (row: any) => {
        const type = row?.violation_type || 'غرامة';
        const bg = type === 'غرامة' ? '#fef2f2' : '#fff7ed';
        const fg = type === 'غرامة' ? '#ef4444' : '#d97706';
        return <span style={{ background: bg, color: fg, padding: '0.25rem 0.5rem', borderRadius: '6px', fontSize: 'var(--fs-xs)', fontWeight: 900 }}>{type}</span>;
      }
    },
    {
      key: 'reason',
      header: 'البيان الوصفي',
      render: (row: any) => row?.reason ? <span style={{ color: '#334155', fontWeight: 800 }}>{row.reason}</span> : null
    },
    {
      key: 'image_url',
      header: 'المرفق',
      render: (row: any) => {
        return <AttachmentViewButton url={row?.image_url} label="المرفق" title={`مخالفة ${row?.emp_name || ''}`} />;
      }
    },
    {
      key: 'amount',
      header: 'المبلغ',
      render: (row: any) => <span style={{ fontWeight: 900, color: THEME.ruby, fontSize: 'var(--fs-lg)', fontVariantNumeric: 'tabular-nums' }}>{formatCurrency(row?.amount || 0)}</span>
    },
    {
      key: 'is_posted',
      header: 'الحالة',
      render: (row: any) => {
        if (!row) return null;
        return row.is_posted ? <span className="badge-glass green">معتمد</span> : <span className="badge-glass yellow">معلق</span>;
      }
    },
    {
      key: 'actions',
      header: 'إجراء',
      render: (row: any) => {
        if (!row) return null;
        return (
          <div style={{ display: 'inline-flex', gap: '0.375rem', alignItems: 'center' }}>
            {can('violations', 'edit') && !row.is_posted ? (
              <button onClick={(e) => { e.stopPropagation(); logic.actions.handleEdit(row); }} className="btn-glass-print"><Pencil size={16} aria-hidden="true" /></button>
            ) : <span style={{ color: '#94a3b8', fontSize: 'var(--fs-xs)', fontWeight: 900 }}>مقفل</span>}
            <SendPartnerMessageButton
              partnerId={row.partner_id}
              partnerName={row.partner?.name || row.emp_name}
              operation={{
                type: 'violation',
                date: row.date,
                project: row.project?.Property,
                amount: row.amount,
                description: row.reason,
                status: row.is_posted ? 'معتمد' : 'معلق',
                extraLines: [
                  { label: 'نوع الخصم / الجزاء', value: row.violation_type || 'غرامة' },
                ],
              }}
            />
          </div>
        );
      }
    }
  ], [can, logic.actions, isAllSelected, allFilteredIds, logic.state.selectedIds]);

  const sidebarActions = useMemo(() => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9375rem' }}>
      <SecureAction module="violations" action="create">
        <button className="btn-main-glass gold" onClick={() => logic.actions.handleEdit()}>تسجيل خصم / غرامة</button>
      </SecureAction>

      {logic.state.selectedIds.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', marginTop: '0.3125rem', paddingTop: '0.9375rem', borderTop: '1px dashed rgba(255,255,255,0.2)' }}>
          <p style={{ fontSize: 'var(--fs-xs)', textAlign: 'center', color: '#94a3b8', fontWeight: 900, margin: 0 }}>تم تحديد ({logic.state.selectedIds.length}) سجل</p>
          <SecureAction module="violations" action="post">
            <button className="btn-main-glass green" onClick={logic.actions.handlePost}>ترحيل للرواتب</button>
          </SecureAction>
          <SecureAction module="violations" action="post">
            <button className="btn-main-glass yellow" onClick={logic.actions.handleUnpost}>فك الترحيل</button>
          </SecureAction>
          <SecureAction module="violations" action="delete">
            <button className="btn-main-glass red" onClick={logic.actions.handleDelete}>حذف نهائي</button>
          </SecureAction>
        </div>
      )}
    </div>
  ), [logic.state.selectedIds, logic.actions]);

  return (
    <>
      <div className="clean-page">
        <MasterPage title="سجل الاستقطاعات والجزاءات" subtitle="تسجيل الغرامات الإدارية واستقطاعات الإعاشة وتوزيعها على المشاريع وأوامر الشغل والرواتب.">
          <RawasiSidebarManager
            summary={
              <div className="summary-glass-card">
                <span style={{ fontSize: 'var(--fs-sm)', fontWeight: 800, color: '#64748b' }}>إجمالي المبالغ المفلترة</span>
                <div className="val" style={{ fontSize: 'var(--fs-2xl)', fontWeight: 900, color: THEME.ruby, marginTop: '0.3125rem' }}>{formatCurrency(logic.totals.totalSum)}</div>
                <div style={{ fontSize: 'var(--fs-xs)', color: '#10b981', fontWeight: 800, marginTop: '0.3125rem' }}>عدد السجلات: {logic.totals.totalCount}</div>
              </div>
            }
            actions={sidebarActions}
            customFilters={
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9375rem', marginTop: '0.625rem' }}>
                <div>
                  <label style={{ color: 'white', fontSize: 'var(--fs-xs)', fontWeight: 900, display: 'block', marginBottom: '0.5rem' }}>الحالة:</label>
                  <div style={{ display: 'flex', gap: '0.3125rem' }}>
                    {['الكل', 'معتمد', 'معلق'].map(type => (
                      <button key={type} onClick={() => { logic.actions.setFilterStatus(type); setCurrentPage(1); }} className={`filter-btn ${logic.state.filterStatus === type ? 'active' : ''}`}>{type}</button>
                    ))}
                  </div>
                </div>
              </div>
            }
            onSearch={(val) => { logic.actions.setGlobalSearch(val); setCurrentPage(1); }}
            watchDeps={[logic.state.selectedIds, logic.totals.totalSum, logic.state.filterStatus]}
          />

          <style>{`
            .custom-checkbox { width: 1.25rem; height: 1.25rem; accent-color: ${THEME.goldAccent}; cursor: pointer; transition: 0.1s; }
            .btn-main-glass { width: 100%; padding: 0.875rem; border-radius: 16px; border: 1px solid rgba(255,255,255,0.2); backdrop-filter: blur(15px); font-weight: 900; cursor: pointer; transition: 0.2s; font-size: var(--fs-sm); display: flex; align-items: center; justify-content: center; gap: 0.5rem; }
            .btn-main-glass.gold { background: linear-gradient(135deg, rgba(194,65,12, 0.9), rgba(194,65,12, 1)); color: white; }
            .btn-main-glass.green { background: linear-gradient(135deg, rgba(34, 197, 94, 0.8), rgba(22, 163, 74, 0.9)); color: white; }
            .btn-main-glass.yellow { background: linear-gradient(135deg, rgba(245, 158, 11, 0.8), rgba(217, 119, 6, 0.9)); color: white; }
            .btn-main-glass.red { background: rgba(239, 68, 68, 0.1); color: #ef4444; border: 1px solid rgba(239, 68, 68, 0.2); }
            .btn-main-glass:hover { transform: translateY(-3px); filter: brightness(1.1); }
            .summary-glass-card { background: rgba(255, 255, 255, 0.1); backdrop-filter: blur(10px); padding: 1.25rem; border-radius: 14px; border: 1px solid rgba(255, 255, 255, 0.2); margin-bottom: 1.5625rem; }
            .filter-btn { flex: 1; padding: 0.5rem; border-radius: 8px; background: rgba(255,255,255,0.1); color: white; border: none; font-weight: 900; cursor: pointer; font-size: var(--fs-xs); transition: 0.3s; }
            .filter-btn.active { background: ${THEME.goldAccent}; color: #1e293b; }
            .badge-glass { padding: 0.25rem 0.625rem; border-radius: 8px; font-size: var(--fs-xs); font-weight: 900; display: inline-block; }
            .badge-glass.green { background: #ecfdf5; color: #059669; }
            .badge-glass.yellow { background: #fff7ed; color: #d97706; }
            .btn-glass-print { background: rgba(0, 0, 0, 0.03); border: 1px solid rgba(0, 0, 0, 0.1); padding: 0.5rem 0.875rem; border-radius: 12px; cursor: pointer; transition: 0.2s; }
            .btn-glass-print:hover { background: rgba(0,0,0,0.08); transform: translateY(-2px); }

            .type-selector { display: flex; gap: 0.625rem; background: var(--surface-sunken); padding: 0.625rem; border-radius: 14px; border: none; box-shadow: var(--shadow-sunken); }
            .type-radio { flex: 1; position: relative; cursor: pointer; }
            .type-radio input { position: absolute; opacity: 0; cursor: pointer; }
            .type-label { display: block; padding: 0.75rem 0.625rem; text-align: center; border-radius: 10px; font-size: var(--fs-sm); font-weight: 900; color: #64748b; cursor: pointer; transition: 0.2s; border: 2px solid transparent; }
            .type-radio input:checked + .type-label.penalty { background: #fef2f2; color: #ef4444; border-color: #fca5a5; }
            .type-radio input:checked + .type-label.housing { background: #fff7ed; color: #d97706; border-color: #fcd34d; }
          `}</style>

          {(logic.isLoading || permsLoading) ? (
            <LoadingScreen message="جاري المزامنة..." fullScreen={false} />
          ) : (
            <RawasiSmartTable data={logic.data} columns={columns} enablePagination={true} currentPage={currentPage} totalItems={logic.data.length} rowsPerPage={rowsPerPage} onPageChange={setCurrentPage} />
          )}
        </MasterPage>
      </div>

      {mounted && logic.state.isEditModalOpen && editing && typeof document !== 'undefined' && createPortal(
        <div className="phi-modal-backdrop modal-overlay" style={{ position: 'fixed', top: 0, left: 0, width: '100vw', height: '100dvh', backgroundColor: 'rgba(15, 23, 42, 0.72)', backdropFilter: 'blur(8px)', display: 'flex', alignItems: 'flex-start', justifyContent: 'center', zIndex: 999999, padding: '3vh 1.25rem', overflowY: 'auto' }}>
          <div className="phi-modal-panel cinematic-scroll" style={{ background: 'var(--surface-card, #ffffff)', color: 'var(--text-primary, #0f172a)', padding: '2rem', borderRadius: '18px', width: '100%', maxWidth: '48rem', direction: 'rtl', boxShadow: '0 25px 50px -12px rgba(0,0,0,0.5)', margin: 'auto' }}>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem', paddingBottom: '0.9rem', gap: '0.625rem', flexWrap: 'wrap' }}>
              <h3 style={{ fontWeight: 900, fontSize: 'var(--fs-xl)', color: THEME.primary, margin: 0 }}>تسجيل وتوزيع حركة خصم / استقطاع</h3>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                <VoiceFormTrigger
                  modalType="violation"
                  label="تسجيل مخالفة بالصوت"
                  onFieldsParsed={(fields) => {
                    logic.state.setEditingRecord((prev: any) => ({
                      ...prev,
                      ...fields,
                      amount: fields.amount !== undefined ? Number(fields.amount) : prev.amount,
                      reason: fields.reason || fields.description || prev.reason,
                      notes: fields.notes || prev.notes,
                    }));
                  }}
                />
                <button onClick={() => { logic.state.setIsEditModalOpen(false); }} style={{ background: 'var(--surface-sunken, #f1f5f9)', border: 'none', width: '2.25rem', height: '2.25rem', borderRadius: '50%', cursor: 'pointer', fontWeight: 900, color: 'var(--text-secondary, #64748b)' }}>✕</button>
              </div>
            </div>

            {/* 🎯 نوع الخصم */}
            <div style={{ marginBottom: '1.25rem' }}>
              <label style={{ fontSize: 'var(--fs-sm)', fontWeight: 900, color: 'var(--text-secondary, #334155)', display: 'block', marginBottom: '0.5rem' }}>حدد طبيعة الخصم (للتوجيه المحاسبي):</label>
              <div className="type-selector">
                <label className="type-radio">
                  <input type="radio" name="v_type" checked={editing.violation_type === 'غرامة'} onChange={() => logic.state.setEditingRecord({ ...editing, violation_type: 'غرامة' })} />
                  <span className="type-label penalty">غرامة / جزاء</span>
                </label>
                <label className="type-radio">
                  <input type="radio" name="v_type" checked={editing.violation_type === 'استقطاع سكن'} onChange={() => logic.state.setEditingRecord({ ...editing, violation_type: 'استقطاع سكن' })} />
                  <span className="type-label housing">استرداد سكن / إعاشة</span>
                </label>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(14rem, 1fr))', gap: '1rem', marginBottom: '1.1rem' }}>
              <div>
                <label style={{ fontSize: 'var(--fs-sm)', fontWeight: 900, color: 'var(--text-secondary, #64748b)', display: 'block', marginBottom: '0.45rem' }}>تاريخ الاستقطاع</label>
                <input type="date" value={editing.date || ''} onChange={(e) => logic.state.setEditingRecord({ ...editing, date: e.target.value })} style={{ padding: '0.85rem', borderRadius: '14px', border: 'none', boxShadow: 'var(--shadow-sunken)', width: '100%', fontWeight: 800, outline: 'none', background: 'var(--surface-sunken)', color: 'var(--text-primary)' }} />
              </div>
              <div style={{ zIndex: 100 }}>
                <SmartCombo
                  label="الموظف / العامل"
                  table="partners"
                  displayCol="name"
                  freeText={true}
                  initialDisplay={editing.emp_name}
                  onSelect={(v: any) => logic.actions.handleEmployeeSelect(v)}
                />
              </div>
              <div>
                <label style={{ fontSize: 'var(--fs-sm)', fontWeight: 900, color: 'var(--text-secondary, #64748b)', display: 'block', marginBottom: '0.45rem' }}>المهنة</label>
                <input type="text" value={editing.profession || ''} readOnly style={{ padding: '0.85rem', borderRadius: '14px', border: 'none', boxShadow: 'var(--shadow-sunken)', width: '100%', fontWeight: 800, outline: 'none', background: 'var(--surface-sunken)', color: 'var(--text-primary)', opacity: 0.7 }} placeholder="تُسحب تلقائياً..." />
              </div>
            </div>

            {/* 💰 إجمالي قيمة الخصم */}
            <div style={{ marginBottom: '1.25rem' }}>
              <label style={{ fontSize: 'var(--fs-sm)', fontWeight: 900, color: THEME.ruby, display: 'block', marginBottom: '0.45rem' }}>إجمالي قيمة المبلغ المخصوم</label>
              <input
                type="number"
                step="0.01"
                value={editing.amount || ''}
                onChange={(e) => handleTotalAmountChange(Number(e.target.value))}
                style={{ padding: '0.85rem 1rem', borderRadius: '14px', border: 'none', boxShadow: 'var(--shadow-sunken)', width: '100%', fontWeight: 900, outline: 'none', background: 'rgba(239, 68, 68, 0.08)', color: THEME.ruby, fontSize: 'var(--fs-xl)', fontVariantNumeric: 'tabular-nums' }}
              />
            </div>

            {/* 🏢 اختيار عدة مشاريع وعدة أوامر شغل لتوزيع الخصم */}
            <div style={{ marginBottom: '1.25rem', padding: '1rem 1.15rem', borderRadius: '16px', background: 'var(--surface-sunken)', boxShadow: 'var(--shadow-sunken)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.65rem' }}>
                <span style={{ fontSize: 'var(--fs-sm)', fontWeight: 900, color: 'var(--text-primary)', display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
                  <Building2 size={16} color={THEME.goldAccent} />
                  <span>توزيع الخصم على المشاريع وأوامر الشغل (اختيار متعدد)</span>
                </span>
                <div style={{ display: 'flex', gap: '0.4rem' }}>
                  <button
                    type="button"
                    onClick={() => logic.state.setEditingRecord((prev: any) => ({ ...prev, selected_project_ids: (logic.projectsList || []).map((p: any) => String(p.id)) }))}
                    style={{ padding: '0.25rem 0.6rem', borderRadius: '8px', border: 'none', background: 'var(--surface-card)', color: 'var(--text-primary)', fontSize: '11.5px', fontWeight: 800, cursor: 'pointer' }}
                  >
                    كل المشاريع
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setManualSplitDirty(false);
                      logic.state.setEditingRecord((prev: any) => ({ ...prev, selected_project_ids: [], allocations: [], project_id: null, site_name: null, job_order_id: null }));
                    }}
                    style={{ padding: '0.25rem 0.6rem', borderRadius: '8px', border: 'none', background: 'rgba(239,68,68,0.12)', color: '#dc2626', fontSize: '11.5px', fontWeight: 800, cursor: 'pointer' }}
                  >
                    مسح التحديد
                  </button>
                </div>
              </div>

              {/* 1. اختيار المشاريع */}
              <div style={{ position: 'relative', marginBottom: '0.55rem' }}>
                <Search size={13} style={{ position: 'absolute', right: '0.7rem', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-secondary)' }} />
                <input
                  type="text"
                  value={projectSearch}
                  onChange={(e) => setProjectSearch(e.target.value)}
                  placeholder="ابحث عن فيلا / مشروع لتصفية أوامر الشغل..."
                  style={{ width: '100%', padding: '0.45rem 2rem 0.45rem 0.75rem', borderRadius: '10px', border: 'none', background: 'var(--surface-card)', color: 'var(--text-primary)', fontSize: '12px', fontWeight: 700, outline: 'none' }}
                />
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem', maxHeight: '7rem', overflowY: 'auto', marginBottom: '0.9rem' }}>
                {visibleProjects.map((p: any) => {
                  const pid = String(p.id);
                  const active = selectedProjectIds.includes(pid);
                  const label = `${p.Property || p.project_name || 'مشروع'}${p.unit_type ? ` (${p.unit_type})` : ''}`;
                  return (
                    <button
                      key={pid}
                      type="button"
                      onClick={() => toggleProjectSelection(p)}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.3rem',
                        padding: '0.3rem 0.7rem',
                        borderRadius: '999px',
                        border: 'none',
                        cursor: 'pointer',
                        fontSize: '12px',
                        fontWeight: 800,
                        background: active ? THEME.goldAccent : 'var(--surface-card)',
                        color: active ? '#ffffff' : 'var(--text-primary)',
                      }}
                    >
                      {active ? <CheckSquare size={13} /> : <Square size={13} />}
                      <span>{label}</span>
                    </button>
                  );
                })}
              </div>

              {/* 2. اختيار أوامر الشغل التابعة للمشاريع المختارة */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem', gap: '0.5rem', flexWrap: 'wrap' }}>
                <span style={{ fontSize: 'var(--fs-xs)', fontWeight: 900, color: 'var(--text-secondary)' }}>
                  اختر أوامر الشغل ({allocations.length} مختار من {availableJobOrders.length}):
                </span>
                <div style={{ display: 'flex', gap: '0.4rem' }}>
                  <button
                    type="button"
                    onClick={handleSelectAllAvailableJobOrders}
                    disabled={availableJobOrders.length === 0}
                    style={{ padding: '0.25rem 0.6rem', borderRadius: '8px', border: 'none', background: 'rgba(2,132,199,0.14)', color: '#0284c7', fontSize: '11.5px', fontWeight: 800, cursor: 'pointer' }}
                  >
                    تحديد كل أوامر الشغل المعروضة
                  </button>
                  {allocations.length > 0 && (
                    <button
                      type="button"
                      onClick={() => { setManualSplitDirty(false); setAllocationsAndSync([], false); }}
                      style={{ padding: '0.25rem 0.6rem', borderRadius: '8px', border: 'none', background: 'rgba(239,68,68,0.12)', color: '#dc2626', fontSize: '11.5px', fontWeight: 800, cursor: 'pointer' }}
                    >
                      إلغاء الأوامر
                    </button>
                  )}
                </div>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem', maxHeight: '8.5rem', overflowY: 'auto', marginBottom: allocations.length > 0 ? '0.9rem' : '0' }}>
                {availableJobOrders.map((jo: any) => {
                  const joId = String(jo.id);
                  const active = allocations.some((a) => String(a.job_order_id) === joId);
                  const villa = jo.projects?.Property || jo.projects?.project_name || '';
                  const item = jo.boq_budget?.work_item ? String(jo.boq_budget.work_item).slice(0, 32) : '';
                  return (
                    <button
                      key={joId}
                      type="button"
                      onClick={() => toggleJobOrderSelection(jo)}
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
                        background: active ? '#0284c7' : 'var(--surface-card)',
                        color: active ? '#ffffff' : 'var(--text-primary)',
                        textAlign: 'right',
                      }}
                    >
                      {active ? <CheckSquare size={13} /> : <Square size={13} />}
                      <span dir="ltr">#{jo.order_number}</span>
                      {villa && <span>• {villa}</span>}
                      {item && <span style={{ opacity: 0.8, fontSize: '11px' }}>({item})</span>}
                    </button>
                  );
                })}
              </div>

              {/* 3. جدول توزيع المبلغ على أوامر الشغل المختارة */}
              {allocations.length > 0 && (
                <div style={{ background: 'var(--surface-card)', borderRadius: '12px', padding: '0.75rem 0.9rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.6rem' }}>
                    <span style={{ fontSize: 'var(--fs-xs)', fontWeight: 900, color: 'var(--text-primary)', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                      <Scale size={14} color={THEME.goldAccent} />
                      <span>توزيع المبلغ على أوامر الشغل ({allocations.length})</span>
                    </span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                      <span
                        style={{
                          fontSize: '11.5px',
                          fontWeight: 900,
                          padding: '0.2rem 0.6rem',
                          borderRadius: '999px',
                          background: Math.abs(splitDiff) <= 0.01 ? 'rgba(16,185,129,0.14)' : 'rgba(239,68,68,0.14)',
                          color: Math.abs(splitDiff) <= 0.01 ? '#059669' : '#dc2626',
                          fontVariantNumeric: 'tabular-nums',
                        }}
                      >
                        {Math.abs(splitDiff) <= 0.01 ? 'متطابق ✅' : `فرق: ${formatCurrency(splitDiff)}`}
                      </span>
                      {allocations.length > 1 && (
                        <button
                          type="button"
                          onClick={() => {
                            setManualSplitDirty(false);
                            setAllocationsAndSync(allocations, true);
                          }}
                          style={{ padding: '0.25rem 0.65rem', borderRadius: '8px', border: 'none', background: 'rgba(245,158,11,0.15)', color: '#b45309', fontSize: '11.5px', fontWeight: 900, cursor: 'pointer' }}
                        >
                          توزيع بالتساوي
                        </button>
                      )}
                    </div>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
                    {allocations.map((alloc) => (
                      <div key={alloc.job_order_id} style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', background: 'var(--surface-sunken)', padding: '0.5rem 0.7rem', borderRadius: '10px', flexWrap: 'wrap' }}>
                        <div style={{ flex: 1, minWidth: '12rem' }}>
                          <div style={{ fontSize: '12px', fontWeight: 900, color: 'var(--text-primary)' }}>
                            {alloc.site_name} <span dir="ltr" style={{ color: '#0284c7' }}>#{alloc.order_number}</span>
                          </div>
                          {alloc.work_item && (
                            <div style={{ fontSize: '11px', color: 'var(--text-secondary)', fontWeight: 700 }}>{alloc.work_item}</div>
                          )}
                        </div>
                        <input
                          type="number"
                          step="0.01"
                          value={alloc.amount}
                          onChange={(e) => {
                            const nextVal = Number(e.target.value);
                            setManualSplitDirty(true);
                            const updated = allocations.map((a) =>
                              a.job_order_id === alloc.job_order_id ? { ...a, amount: Number.isFinite(nextVal) ? nextVal : 0 } : a
                            );
                            setAllocationsAndSync(updated, false);
                          }}
                          style={{ width: '7.5rem', padding: '0.4rem 0.6rem', borderRadius: '8px', border: 'none', background: 'var(--surface-card)', color: THEME.ruby, fontWeight: 900, textAlign: 'left', fontVariantNumeric: 'tabular-nums', outline: 'none' }}
                          dir="ltr"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const remaining = allocations.filter((a) => a.job_order_id !== alloc.job_order_id);
                            setManualSplitDirty(false);
                            setAllocationsAndSync(remaining, true);
                          }}
                          style={{ background: 'rgba(239,68,68,0.12)', border: 'none', color: '#dc2626', width: '2rem', height: '2rem', borderRadius: '8px', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
                          title="إزالة أمر الشغل"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div style={{ marginBottom: '1.25rem' }}>
              <label style={{ fontSize: 'var(--fs-sm)', fontWeight: 900, color: 'var(--text-secondary, #64748b)', display: 'block', marginBottom: '0.45rem' }}>البيان الوصفي (السبب)</label>
              <input type="text" placeholder="مثال: خصم إيجار سكن شهر مايو" value={editing.reason || ''} onChange={(e) => logic.state.setEditingRecord({ ...editing, reason: e.target.value })} style={{ padding: '0.85rem', borderRadius: '14px', border: 'none', boxShadow: 'var(--shadow-sunken)', width: '100%', fontWeight: 800, outline: 'none', background: 'var(--surface-sunken)', color: 'var(--text-primary)' }} />
            </div>

            <div style={{ marginBottom: '1.5rem' }}>
              <TelegramAttachmentField
                module="violations"
                value={editing.image_url || null}
                onChange={(url) =>
                  logic.state.setEditingRecord({
                    ...editing,
                    image_url: url,
                  })
                }
                label="صورة إثبات المخالفة أو المستند المرفق"
                caption={`مخالفة: ${editing.emp_name || ''} - ${editing.reason || ''}`}
                allowStamp={true}
                stampContext={{
                  buildingName: editing.site_name || '',
                  boqItem: editing.violation_type || 'مخالفة',
                  capturedBy: editing.emp_name || '',
                }}
              />
            </div>

            <div className="responsive-actions" style={{ display: 'flex', gap: '0.9375rem', marginTop: '0.625rem' }}>
              <button onClick={logic.actions.handleSave} disabled={logic.isLoading} style={{ flex: 2, background: THEME.ruby, color: 'white', padding: '1.05rem', borderRadius: '16px', border: 'none', fontWeight: 900, opacity: logic.isLoading ? 0.7 : 1, cursor: 'pointer' }}>
                {logic.isLoading
                  ? 'جاري التسجيل...'
                  : allocations.length > 1
                    ? `اعتماد وتوزيع الخصم على ${allocations.length} أوامر شغل`
                    : 'اعتماد الخصم والتوجيه المحاسبي'}
              </button>
              <button onClick={() => { logic.state.setIsEditModalOpen(false); }} style={{ flex: 1, background: 'var(--surface-sunken, #f1f5f9)', color: 'var(--text-secondary, #475569)', padding: '1.05rem', borderRadius: '16px', border: 'none', fontWeight: 900, cursor: 'pointer' }}>
                إلغاء
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </>
  );
}
