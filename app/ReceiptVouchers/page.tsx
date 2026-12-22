"use client";

import React, { useEffect, useState, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { THEME } from '@/lib/theme';
import { formatCurrency } from '@/lib/helpers';
import PaginationPanel from '@/components/PaginationPanel';
import RawasiSmartTable from '@/components/rawasismarttable'; // 💎 الجدول الذكي السيادي
import SecureAction from '@/components/SecureAction'; // 🛡️ حارس الأزرار
import { useReceiptVouchersLogic } from './ReceiptVouchers_logic';
import ReceiptVoucherModal from './ReceiptVoucherModal';
import ReceiptPrintModal from './ReceiptPrintModal';
import MasterPage from '@/components/MasterPage';
import { useSidebar } from '@/lib/SidebarContext';
import SmartCombo from '@/components/SmartCombo';
import LoadingScreen from '@/components/LoadingScreen';
import { AttachmentViewButton } from '@/components/TelegramAttachmentField';
import SendPartnerMessageButton from '@/components/SendPartnerMessageButton';

export default function ReceiptVouchersPage() {
    // 💎 نقطة الاستدعاء الواحدة (Single Source of Truth)
    const logic = useReceiptVouchersLogic();

  // 🚀 اختصار الحفظ (Ctrl + Enter)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (logic.isEditModalOpen && e.ctrlKey && e.key === 'Enter') {
        e.preventDefault();
        if (!logic.isSaving) document.getElementById('receipt-save-button')?.click();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [logic.isEditModalOpen, logic.isSaving]);

  // 🚀 اختصار إضافة جديد (Alt + N)
  useEffect(() => {
    const handleAddShortcut = (e: KeyboardEvent) => {
      if (!logic.isEditModalOpen && e.altKey && (e.code === 'KeyN' || e.key.toLowerCase() === 'n' || e.key === 'ى')) {
        e.preventDefault();
        logic.handleAddNew();
      }
    };
    window.addEventListener('keydown', handleAddShortcut);
    return () => window.removeEventListener('keydown', handleAddShortcut);
  }, [logic.isEditModalOpen, logic.handleAddNew]);
 
    const { setSidebarContent } = useSidebar();
    
    const [mounted, setMounted] = useState(false);
    useEffect(() => setMounted(true), []);

    // 🖨️ معاينة وطباعة سند القبض
    const [printRecord, setPrintRecord] = useState<any>(null);

    // 🚀 استخراج العناصر الحالية لتحديد الكل بأمان (الإضافة الجديدة)
    const currentVisibleIds = useMemo(() => {
        return logic.receipts?.map((v: any) => String(v.id)) || [];
    }, [logic.receipts]);

    const isAllVisibleSelected = currentVisibleIds.length > 0 && currentVisibleIds.every((id: string) => logic.selectedIds.includes(id));

    // =========================================================================
    // 💎 أعمدة الجدول الذكي (معمارية نظيفة وحراس رندر)
    // =========================================================================
    const receiptColumns = [
        {
            // 🚀 تم تحويل الهيدر إلى Checkbox لتحديد الكل
            header: (
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <input 
                        type="checkbox" 
                        className="custom-checkbox"
                        checked={isAllVisibleSelected}
                        title="تحديد كل الصفحة"
                        onChange={(e) => {
                            e.stopPropagation();
                            if (isAllVisibleSelected) {
                                logic.setSelectedIds(logic.selectedIds.filter((id: string) => !currentVisibleIds.includes(id)));
                            } else {
                                logic.setSelectedIds([...new Set([...logic.selectedIds, ...currentVisibleIds])]);
                            }
                        }}
                    />
                </div>
            ),
            accessor: 'id',
            render: (row: any) => {
                if (!row) return null; // 🛡️ حارس دفاعي
                return (
                    <input 
                        type="checkbox" 
                        className="custom-checkbox" 
                        checked={logic.selectedIds.includes(String(row.id))} 
                        onChange={(e) => {
                            e.stopPropagation(); 
                            logic.setSelectedIds(prev => prev.includes(String(row.id)) ? prev.filter(x => x !== String(row.id)) : [...prev, String(row.id)]);
                        }} 
                    />
                );
            }
        },
        {
            header: 'رقم السند',
            accessor: 'receipt_number',
            render: (row: any) => {
                if (!row) return null;
                return (
                    <div style={{ fontWeight: 900, color: THEME.brand.coffee }}>
                        {row.receipt_number}
                        {row.reference_number && <div style={{ fontSize: 'var(--fs-xs)', color: '#64748b', marginTop: '0.25rem' }}>مرجع: {row.reference_number}</div>}
                    </div>
                );
            }
        },
        {
            header: 'التاريخ',
            accessor: 'date',
            render: (row: any) => {
                if (!row) return null;
                return <span style={{ color: '#64748b', fontSize: 'var(--fs-sm)', fontWeight: 700 }}>{row.date}</span>;
            }
        },
        {
            header: 'العميل / الجهة',
            accessor: 'partner_name',
            render: (row: any) => {
                if (!row) return null;
                return <span style={{ fontWeight: 800, color: '#1e293b' }}>{row.partners?.name || '---'}</span>;
            }
        },
        {
            header: 'المشروع / أوامر الشغل',
            accessor: 'project_names',
            render: (row: any) => {
                if (!row) return null;
                const joNums: string[] = Array.isArray(row.job_order_numbers) ? row.job_order_numbers : [];
                return (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem', maxWidth: '13rem' }}>
                        <div style={{ color: THEME.brand.gold, fontSize: 'var(--fs-sm)', fontWeight: 800, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={row.project_names || ''}>
                            {row.project_names || '---'}
                        </div>
                        {joNums.length > 0 && (
                            <div style={{ fontSize: '11px', color: '#64748b', fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={joNums.join(' ، ')} dir="ltr">
                                {joNums.length > 2 ? `${joNums.slice(0, 2).join(' ، ')} (+${joNums.length - 2})` : joNums.join(' ، ')}
                            </div>
                        )}
                    </div>
                );
            }
        },
        {
            header: 'المبلغ',
            accessor: 'amount',
            render: (row: any) => {
                if (!row) return null;
                return <span style={{ color: THEME.success, fontWeight: 900, fontSize: 'var(--fs-md)' }}>{formatCurrency(row.amount)}</span>;
            }
        },
        {
            header: 'المرفق',
            accessor: 'attachment_url',
            render: (row: any) => {
                if (!row) return null;
                if (!row.attachment_url) return <span style={{ color: '#94a3b8', fontSize: 'var(--fs-xs)' }}>—</span>;
                return (
                    <AttachmentViewButton
                        url={row.attachment_url}
                        label="المرفق"
                        title={`مرفق سند قبض ${row.receipt_number || ''}`}
                    />
                );
            }
        },
        {
            header: 'الحالة',
            accessor: 'status',
            render: (row: any) => {
                if (!row) return null;
                const isPosted = row.status === 'معتمد' || row.status === 'معتمد';
                const isRefunded = row.status === 'مسترجع';
                return (
                    <div style={{
                        display: 'inline-flex', alignItems: 'center', gap: '0.375rem', padding: '0.375rem 0.75rem', borderRadius: '12px', fontSize: 'var(--fs-xs)', fontWeight: 900,
                        background: isPosted ? '#ecfdf5' : isRefunded ? '#fef2f2' : '#fff7ed',
                        color: isPosted ? '#059669' : isRefunded ? '#dc2626' : '#d97706',
                    }}>
                        <span style={{ width: '0.375rem', height: '0.375rem', borderRadius: '50%', background: isPosted ? '#10b981' : isRefunded ? '#ef4444' : '#f59e0b' }}></span>
                        {row.status || 'مسودة'}
                    </div>
                );
            }
        },
        {
            header: 'طباعة',
            accessor: 'print_action',
            excludeFromExport: true,
            render: (row: any) => {
                if (!row) return null;
                return (
                    <button
                        type="button"
                        className="btn-main-glass white"
                        style={{ padding: '0.375rem 0.75rem', fontSize: 'var(--fs-xs)', fontWeight: 900, whiteSpace: 'nowrap' }}
                        aria-label={`طباعة سند القبض ${row.receipt_number || ''}`}
                        onClick={(e) => { e.stopPropagation(); setPrintRecord(row); }}
                    >
                        🖨️ طباعة
                    </button>
                );
            }
        },
        {
            header: 'إرسال',
            accessor: 'send_action',
            excludeFromExport: true,
            render: (row: any) => {
                if (!row) return null;
                return (
                    <SendPartnerMessageButton
                        partnerId={row.partner_id}
                        partnerName={row.partners?.name || row.partner_name}
                        operation={{
                            type: 'receipt_voucher',
                            reference: row.receipt_number,
                            date: row.date,
                            amount: row.amount,
                            project: row.project_names,
                            description: row.notes || row.description || 'سند قبض مالي',
                            status: row.status || 'مسودة',
                            extraLines: [
                                { label: 'طريقة التحصيل', value: row.payment_method },
                                { label: 'المرجع', value: row.reference_number },
                            ],
                        }}
                    />
                );
            }
        }
    ];

    // =========================================================================
    // 🚀 السحر: نقل العمليات للسايد بار المركزي (مع حراس الأمان)
    // =========================================================================
    useEffect(() => {
        const selectedCount = logic.selectedIds.length;
        const singleSelected = selectedCount === 1;
        const selectedRecord = singleSelected ? logic.allFiltered.find(r => r.id === logic.selectedIds[0]) : null;
        const canEdit = singleSelected && logic.canUserEdit(selectedRecord);

        setSidebarContent({
            actions: (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.625rem', width: '100%' }}>
                    {/* 🛡️ حماية الإضافة */}
                    <SecureAction module="receipt_vouchers" action="create">
                        <button onClick={logic.handleAddNew} className="btn-main-glass gold" style={{ background: THEME.brand.gold, color: THEME.brand.coffee, border: 'none', padding: '0.875rem', fontWeight: 900 }}>
                            سند قبض جديد
                        </button>
                    </SecureAction>

                    {/* 🖨️ طباعة السند المحدد */}
                    {singleSelected && selectedRecord && (
                        <button onClick={() => setPrintRecord(selectedRecord)} className="btn-main-glass white" style={{ padding: '0.75rem' }}>
                            🖨️ طباعة السند
                        </button>
                    )}

                    {/* 🛡️ حماية التعديل */}
                    {canEdit && (
                        <SecureAction module="receipt_vouchers" action="edit">
                            <button onClick={() => logic.handleEdit(selectedRecord)} className="btn-main-glass white" style={{ padding: '0.75rem' }}>
                                تعديل السند
                            </button>
                        </SecureAction>
                    )}

                    {selectedCount > 0 && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', marginTop: '0.625rem', borderTop: '1px solid rgba(255,255,255,0.1)', paddingTop: '0.9375rem' }}>
                            <span style={{ fontSize: 'var(--fs-xs)', color: THEME.brand.gold, fontWeight: 900, textAlign: 'center' }}>إجراءات جماعية ({selectedCount})</span>
                            
                            {/* 🛡️ حماية الترحيل والإلغاء والتصحيح المجمع */}
                            <SecureAction module="receipt_vouchers" action="post">
                                <button onClick={logic.handlePostSelected} className="btn-main-glass white" style={{ borderColor: THEME.success, color: THEME.success }}>ترحيل</button>
                            </SecureAction>
                            
                            <SecureAction module="receipt_vouchers" action="post">
                                <button onClick={logic.handleUnpostSelected} className="btn-main-glass white" style={{ borderColor: '#f59e0b', color: '#f59e0b' }}>فك الترحيل</button>
                            </SecureAction>
                            
                            {/* 🛠️ زر التصحيح المجمع */}
                            <SecureAction module="receipt_vouchers" action="edit">
                                <button onClick={() => logic.setIsBulkFixModalOpen(true)} className="btn-main-glass white" style={{ borderColor: '#8b5cf6', color: '#8b5cf6' }}>تصحيح مجمع</button>
                            </SecureAction>
                            
                            <SecureAction module="receipt_vouchers" action="delete">
                                <button onClick={logic.handleDeleteSelected} className="btn-main-glass white" style={{ borderColor: '#ef4444', color: '#ef4444', background: '#ef444410' }}>حذف نهائي</button>
                            </SecureAction>
                        </div>
                    )}
                </div>
            ),
            summary: (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                    <div className="summary-glass-card" style={{ borderColor: THEME.brand.gold, padding: '0.9375rem' }}>
                        <span style={{fontSize:'var(--fs-sm)', fontWeight:800, color:'#64748b'}}>إجمالي التحصيلات</span>
                        <div style={{fontSize:'var(--fs-2xl)', fontWeight:900, color: THEME.brand.gold}}>{formatCurrency(logic.kpis.totalAmount)}</div>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(12.5rem, 1fr))', gap: '0.625rem' }}>
                        <div className="summary-glass-card" style={{ borderColor: THEME.success, padding: '0.625rem', textAlign: 'center' }}>
                            <span style={{fontSize:'var(--fs-xs)', fontWeight:800, color:'#64748b'}}>مُرحّل</span>
                            <div style={{fontSize:'var(--fs-lg)', fontWeight:900, color: THEME.success}}>{logic.kpis.posted}</div>
                        </div>
                        <div className="summary-glass-card" style={{ borderColor: '#f59e0b', padding: '0.625rem', textAlign: 'center' }}>
                            <span style={{fontSize:'var(--fs-xs)', fontWeight:800, color:'#64748b'}}>معلق</span>
                            <div style={{fontSize:'var(--fs-lg)', fontWeight:900, color: '#f59e0b'}}>{logic.kpis.pending}</div>
                        </div>
                    </div>
                </div>
            ),
            customFilters: (
                <div style={{ marginTop: '0.625rem' }}>
                    <input 
                        type="text"
                        placeholder="بحث برقم السند، العميل..."
                        value={logic.globalSearch}
                        onChange={(e) => logic.setGlobalSearch(e.target.value)}
                        style={{ width: '100%', padding: '0.875rem', borderRadius: '12px', background: 'rgba(255,255,255,0.1)', border: '1px solid rgba(255,255,255,0.2)', color: 'white', fontWeight: 700, outline: 'none' }}
                        onFocus={(e) => e.target.style.borderColor = THEME.brand.gold}
                        onBlur={(e) => e.target.style.borderColor = 'rgba(255,255,255,0.2)'}
                    />
                </div>
            )
        });

        return () => setSidebarContent({ actions: null, summary: null, customFilters: null });
        // 🚀 التعديل هنا: استخدام قيم نهائية (Primitives) بدلاً من الكائنات لمنع اللوب
    }, [
        logic.selectedIds.length, 
        logic.selectedIds[0], 
        logic.kpis.totalAmount, 
        logic.kpis.posted, 
        logic.kpis.pending, 
        logic.globalSearch, 
        logic.allFiltered.length, 
        setSidebarContent
    ]);

    // =========================================================================
    // 🎨 واجهة المستخدم (التغليف السيادي والجدول الذكي)
    // =========================================================================
    return (
        <MasterPage title="سندات القبض والتحصيلات" subtitle="إدارة السندات، المراجعة، والترحيل المحاسبي">
            
            {logic.isLoading ? (
                <LoadingScreen message="جاري تحميل السندات..." fullScreen={false} />
            ) : (
                <div className="clickable-rows" onKeyDown={logic.handleTableKeyDown} tabIndex={0} style={{ outline: 'none' }}>
                    <RawasiSmartTable 
                        data={logic.receipts} 
                        columns={receiptColumns} 
                        title="" 
                        onRowClick={(row) => {
                            if(logic.canUserEdit(row)) {
                                logic.handleEdit(row);
                            } else {
                                // السند المعتمد مايتعدلش: الضغط عليه بيفتح معاينة الطباعة
                                setPrintRecord(row);
                            }
                        }} 
                    />
                    <div style={{ padding: '1.25rem', display: 'flex', justifyContent: 'center' }}>
                        <PaginationPanel totalItems={logic.allFiltered.length} currentPage={logic.currentPage} rowsPerPage={logic.rowsPerPage} onPageChange={logic.setCurrentPage} onRowsChange={logic.setRowsPerPage} />
                    </div>
                </div>
            )}

            {/* 🖨️ معاينة طباعة سند القبض */}
            {mounted && printRecord && (
                <ReceiptPrintModal isOpen={!!printRecord} onClose={() => setPrintRecord(null)} record={printRecord} />
            )}

            {/* 🛡️ مودال الإضافة والتعديل */}
            {mounted && logic.isEditModalOpen && createPortal(
                <div className="phi-modal-backdrop" style={{
                    position: 'fixed', 
                    inset: 0, 
                    zIndex: 999999, 
                    display: 'flex', 
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'flex-start',
                    background: 'rgba(44, 34, 30, 0.5)',
                    backdropFilter: 'blur(20px) saturate(180%) brightness(0.8)',
                    WebkitBackdropFilter: 'blur(20px) saturate(180%) brightness(0.8)',
                    padding: '2.5rem 1.25rem',
                    overflowY: 'auto',
                    direction: 'rtl'
                }}>
                    <div 
                        style={{ position: 'fixed', inset: 0, zIndex: 0 }} 
                        onClick={() => logic.setIsEditModalOpen(false)} 
                    />

                    <div className="cinematic-scroll phi-modal-frame" style={{
                        background: 'rgba(255, 255, 255, 0.95)', 
                        borderRadius: '14px', 
                        width: '100%', 
                        maxWidth: '61.25rem', 
                        position: 'relative', 
                        zIndex: 10,
                        margin: 'auto', 
                        boxShadow: '0 50px 100px -20px rgba(0, 0, 0, 0.5), 0 0 0 1px rgba(255,255,255,0.5)',
                        animation: 'modalEntrance 0.5s cubic-bezier(0.16, 1, 0.3, 1) forwards'
                    }}>
                        <ReceiptVoucherModal 
                            isOpen={true} 
                            onClose={() => logic.setIsEditModalOpen(false)} 
                            record={logic.currentRecord} 
                            setRecord={logic.setCurrentRecord} 
                            onSave={logic.handleSave} 
                        />
                    </div>
                </div>,
                document.body
            )}

            {/* 🛠️ مودال التصحيح المجمع (Bulk Fix) */}
            {mounted && logic.isBulkFixModalOpen && createPortal(
                <div className="phi-modal-backdrop" style={{
                    position: 'fixed', inset: 0, zIndex: 999999, display: 'flex', alignItems: 'center', justifyContent: 'center', 
                    background: 'rgba(44, 34, 30, 0.5)', backdropFilter: 'blur(10px)', direction: 'rtl'
                }}>
                    <div className="cinematic-scroll phi-modal-panel" style={{ background: 'white', borderRadius: '14px', width: '100%', maxWidth: '31.25rem', padding: '1.875rem', boxShadow: '0 25px 50px -12px rgba(0,0,0,0.5)', zIndex: 10 }}>
                        <h3 style={{ margin: '0 0 0.625rem 0', color: THEME.brand.coffee, fontWeight: 900 }}>التصحيح المجمع للحسابات</h3>
                        <p style={{ fontSize: 'var(--fs-sm)', color: '#64748b', marginBottom: '1.25rem', fontWeight: 800 }}>
                            سيتم تطبيق التعديلات على ({logic.selectedIds.length}) سند مسودة.
                        </p>
                        
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9375rem' }}>
                            <SmartCombo 
                                label="حساب الخزينة / البنك (للتعديل)" 
                                table="accounts" 
                                displayCol="name" 
                                onSelect={(v:any) => logic.setBulkFixAccounts({...logic.bulkFixAccounts, safe_bank_acc_id: v?.id, safe_bank_acc_name: v?.name})} 
                            />
                            <SmartCombo 
                                label="حساب العميل / الجهة (للتعديل)" 
                                table="accounts" 
                                displayCol="name" 
                                onSelect={(v:any) => logic.setBulkFixAccounts({...logic.bulkFixAccounts, partner_acc_id: v?.id, partner_acc_name: v?.name})} 
                            />
                        </div>

                        <div style={{ display: 'flex', gap: '0.625rem', marginTop: '1.875rem' }}>
                            <button onClick={logic.handleBulkFixSave} disabled={logic.isSaving} style={{ flex: 2, background: THEME.brand.gold, color: 'white', border: 'none', padding: '0.875rem', borderRadius: '12px', fontWeight: 900, cursor: 'pointer', transition: '0.2s' }}>
                                {logic.isSaving ? 'جاري الحفظ...' : 'تطبيق التعديل'}
                            </button>
                            <button onClick={() => logic.setIsBulkFixModalOpen(false)} style={{ flex: 1, background: '#f1f5f9', color: '#64748b', border: 'none', padding: '0.875rem', borderRadius: '12px', fontWeight: 900, cursor: 'pointer', transition: '0.2s' }}>
                                إلغاء
                            </button>
                        </div>
                    </div>
                </div>,
                document.body
            )}

            <style>{`
                @keyframes modalEntrance {
                    from { opacity: 0; transform: translateY(50px) scale(0.95); }
                    to { opacity: 1; transform: translateY(0) scale(1); }
                }
                .btn-main-glass { border-radius: 12px; cursor: pointer; transition: 0.2s; font-weight: 900; }
                .btn-main-glass:hover { transform: translateY(-2px); filter: brightness(1.05); }
                body { overflow: hidden; }
            `}</style>
        </MasterPage>
    );
}

