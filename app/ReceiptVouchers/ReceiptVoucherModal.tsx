"use client";
import { currencySymbol } from '@/lib/currency';
import React, { useState, useEffect, useRef } from 'react';
import { THEME } from '@/lib/theme';
import { formatCurrency } from '@/lib/helpers';
import { supabase } from '@/lib/supabase';
import LoadingScreen from '@/components/LoadingScreen';
import JobOrderSelector, { type JobOrderOption } from '@/components/JobOrderSelector';
import TelegramAttachmentField from '@/components/TelegramAttachmentField';
import { Plus, RefreshCw, Trash2 } from 'lucide-react';
import {
    buildReceiptJobOrderAllocationsFromInvoice,
    redistributeAllocationsToAmount,
    type ReceiptJobOrderAllocation,
} from '@/lib/receipt-job-orders';

// =========================================================================
// 🔍 مكون البحث الذكي المطور (مع دعم السحب الآلي initialDisplay) 💎
// =========================================================================
const SmartCombo = ({ label, table, onSelect, placeholder, searchCols = 'name,code', displayCol = 'name', filterStatus, tabIndex, multi = false, selectedValues = [], initialDisplay = '' }: any) => {
    const [search, setSearch] = useState<string>(initialDisplay || '');
    const [results, setResults] = useState<any[]>([]);
    const [show, setShow] = useState(false);
    const [isLoading, setIsLoading] = useState(false);
    const [highlightedIndex, setHighlightedIndex] = useState<number>(-1);

    const listRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (initialDisplay) {
            setSearch(initialDisplay);
        } else if (!multi) {
            setSearch('');
        }
    }, [initialDisplay, multi]);

    const loadInitialData = async (query = '') => {
        if (!table) return;
        setIsLoading(true);
        try {
            let q = supabase.from(table).select('*').limit(multi ? 50 : 15);
            if (table === 'accounts') q = q.eq('is_transactional', true);
            if (filterStatus) q = q.eq('status', filterStatus);
            if (query) {
                const orQuery = searchCols.split(',').map((col: string) => `${col}.ilike.%${query}%`).join(',');
                q = q.or(orQuery);
            }
            const { data, error } = await q;
            if (!error) setResults((data as any[]) || []);
        } finally {
            setIsLoading(false);
        }
    };

    const handleKeyDown = (e: React.KeyboardEvent) => {
        if (e.ctrlKey || e.metaKey) return;
        if (!show && e.key === 'ArrowDown') { setShow(true); loadInitialData(search); return; }
        switch (e.key) {
            case 'ArrowDown':
                e.preventDefault();
                setHighlightedIndex(prev => (prev < results.length - 1 ? prev + 1 : prev));
                break;
            case 'ArrowUp':
                e.preventDefault();
                setHighlightedIndex(prev => (prev > 0 ? prev - 1 : prev));
                break;
            case 'Enter':
                if (show && highlightedIndex >= 0) {
                    e.preventDefault();
                    handleItemAction(results[highlightedIndex]);
                }
                break;
            case 'Escape': setShow(false); break;
        }
    };

    const handleItemAction = (item: any) => {
        onSelect(item);
        if (!multi) {
            const displayName = item[displayCol] || item.Property || item.invoice_number || item.name;
            setSearch(displayName);
            setShow(false);
        }
    };

    useEffect(() => {
        if (highlightedIndex >= 0 && listRef.current) {
            const el = listRef.current.children[highlightedIndex] as HTMLElement;
            el?.scrollIntoView({ block: 'nearest' });
        }
    }, [highlightedIndex]);

    return (
        <div style={{ position: 'relative', flex: 1 }}>
            <label style={{ fontSize: 'var(--fs-sm)', fontWeight: 900, color: THEME.primary, display: 'block', marginBottom: '0.375rem' }}>{label}</label>
            <input
                type="text"
                tabIndex={tabIndex}
                placeholder={placeholder || 'ابحث...'}
                value={search}
                onChange={(e) => { setSearch(e.target.value); setShow(true); loadInitialData(e.target.value); }}
                onFocus={() => { setShow(true); loadInitialData(search); }}
                onKeyDown={handleKeyDown}
                className="glass-input"
            />
            {show && (
                <>
                    <div onClick={() => setShow(false)} style={{ position: 'fixed', inset: 0, zIndex: 1999 }} />
                    <div ref={listRef} className="cinematic-scroll glass-dropdown" style={{ zIndex: 2000 }}>
                        {isLoading ? (
                            <LoadingScreen message="جاري البحث..." fullScreen={false} />
                        ) : results.length > 0 ? (
                            results.map((item: any, index: number) => {
                                const isSelected = multi ? selectedValues.some((v: any) => v.id === item.id) : false;
                                const isHighlighted = index === highlightedIndex;
                                return (
                                    <div key={item.id} onClick={() => handleItemAction(item)}
                                         className={`dropdown-item ${isSelected ? 'selected' : ''} ${isHighlighted ? 'highlighted' : ''}`}>
                                        {multi && <input type="checkbox" checked={isSelected} readOnly style={{ width: '1.125rem', height: '1.125rem', accentColor: THEME.success }} />}
                                        <span style={{ fontWeight: isSelected ? '900' : 'bold' }}>{item[displayCol] || item.Property || item.invoice_number || item.name}</span>
                                    </div>
                                );
                            })
                        ) : (
                            <div style={{ padding: '0.9375rem', textAlign: 'center', fontSize: 'var(--fs-sm)', color: '#ef4444', fontWeight: 900 }}>لا توجد نتائج</div>
                        )}
                    </div>
                </>
            )}
        </div>
    );
};

// =========================================================================
// 📝 المودال الرئيسي (سند القبض) - يدعم أكثر من أمر شغل في نفس السند
// =========================================================================
export default function ReceiptVoucherModal({ isOpen, onClose, record, setRecord, onSave }: any) {
    const [pendingJoProjectId, setPendingJoProjectId] = useState<string | null>(null);
    const [pendingJobOrder, setPendingJobOrder] = useState<JobOrderOption | null>(null);
    const [pendingJoId, setPendingJoId] = useState<string | null>(null);

    const allocations: ReceiptJobOrderAllocation[] = Array.isArray(record?.job_order_allocations)
        ? record.job_order_allocations
        : [];

    // 🚀 المراقبة الذكية لجلب الأسماء عند الضغط من الخارج
    useEffect(() => {
        const syncNames = async () => {
            if (!isOpen || !record) return;

            let updates: any = {};
            let needsUpdate = false;

            // 1. ترجمة مصفوفة العقارات (project_ids) لأسماء
            if (record.project_ids?.length > 0 && (!record.selected_projects || record.selected_projects.length === 0)) {
                const { data } = await supabase.from('projects').select('id, "Property"').in('id', record.project_ids);
                if (data) {
                    updates.selected_projects = data;
                    needsUpdate = true;
                }
            }

            // 2. ترجمة العميل (partner_id) لاسم
            if (record.partner_id && !record.partner_name) {
                const { data } = await supabase.from('partners').select('name').eq('id', record.partner_id).single();
                if (data) {
                    updates.partner_name = data.name;
                    needsUpdate = true;
                }
            }

            // 3. الحسابات الافتراضية للشركة النشطة (بدلاً من المعرفات الثابتة)
            if (!record.id && (!record.safe_bank_acc_id || !record.partner_acc_id)) {
                const { data: defAccs } = await supabase
                    .from('accounts')
                    .select('id, code, name')
                    .in('code', ['121', '122', '123'])
                    .eq('is_transactional', true);
                if (defAccs && defAccs.length > 0) {
                    const safeAcc = defAccs.find(a => a.code === '122') || defAccs.find(a => a.code === '121');
                    const custAcc = defAccs.find(a => a.code === '123');
                    if (!record.safe_bank_acc_id && safeAcc) {
                        updates.safe_bank_acc_id = safeAcc.id;
                        updates.safe_bank_acc_name = safeAcc.name;
                        needsUpdate = true;
                    }
                    if (!record.partner_acc_id && custAcc) {
                        updates.partner_acc_id = custAcc.id;
                        updates.partner_acc_name = custAcc.name;
                        needsUpdate = true;
                    }
                }
            }

            if (needsUpdate) {
                setRecord((prev: any) => ({ ...prev, ...updates }));
            }
        };

        syncNames();
    }, [isOpen, record?.project_ids, record?.partner_id]);

    // 🧠 1. سحر السحب الآلي عند اختيار الفاتورة يدوياً من الداخل (يجلب كل أوامر الشغل المرتبطة بها)
    const handleInvoiceSelect = async (inv: any) => {
        let remainingAmount = Number(inv.total_amount || 0) - Number(inv.paid_amount || 0);
        const { data: adjRows, error: adjErr } = await supabase.rpc('get_invoice_adjustment_balances', { p_invoice_ids: [inv.id] });
        if (!adjErr && Array.isArray(adjRows) && adjRows[0]) {
            remainingAmount = Number(adjRows[0].balance || 0);
        }

        const [{ data: partnerData }, { data: defAccs }] = await Promise.all([
            inv.partner_id ? supabase.from('partners').select('name').eq('id', inv.partner_id).single() : Promise.resolve({ data: null }),
            supabase.from('accounts').select('id, code, name').in('code', ['121', '122', '123']).eq('is_transactional', true)
        ]);

        let projectsData: any[] = [];
        if (inv.project_ids && inv.project_ids.length > 0) {
            const { data } = await supabase.from('projects').select('id, "Property"').in('id', inv.project_ids);
            projectsData = data || [];
        }

        const defaultCustomerAcc = (defAccs || []).find((a: any) => a.code === '123');
        const defaultSafeAcc = (defAccs || []).find((a: any) => a.code === '122') || (defAccs || []).find((a: any) => a.code === '121');

        let pAccName = defaultCustomerAcc?.name || 'العملاء (أصحاب المشاريع)';
        let pAccId: string | null = defaultCustomerAcc?.id || null;

        if (inv.debit_account_id) {
            pAccId = inv.debit_account_id;
            const { data: accData } = await supabase.from('accounts').select('name').eq('id', inv.debit_account_id).single();
            if (accData) pAccName = accData.name;
        }

        const userTypedAmount = Number(record.amount || 0);
        const amountToSet = userTypedAmount > 0 ? userTypedAmount : (remainingAmount > 0 ? Number(remainingAmount.toFixed(2)) : 0);

        const invoiceAllocations = buildReceiptJobOrderAllocationsFromInvoice(
            inv,
            amountToSet,
            projectsData
        );
        const singleAlloc = invoiceAllocations.length === 1 ? invoiceAllocations[0] : null;

        setRecord({
            ...record,
            job_order_allocations: invoiceAllocations,
            job_order_id: singleAlloc ? singleAlloc.job_order_id : null,
            jo_project_id: singleAlloc?.project_id || (projectsData.length === 1 ? projectsData[0].id : null),
            invoice_id: inv.id,
            invoice_number: inv.invoice_number,
            partner_id: inv.partner_id,
            partner_name: partnerData?.name || '',
            selected_projects: projectsData,
            project_ids: projectsData.map((p: any) => p.id),
            amount: amountToSet,
            partner_acc_id: pAccId,
            partner_acc_name: pAccName,
            safe_bank_acc_id: record.safe_bank_acc_id || defaultSafeAcc?.id || null,
            safe_bank_acc_name: record.safe_bank_acc_name || defaultSafeAcc?.name || 'الخزينة الرئيسية'
        });
    };

    // 🧠 2. دالة اختيار العقارات
    const handleProjectToggle = (proj: any) => {
        const current = record.selected_projects || [];
        const isExists = current.find((p: any) => p.id === proj.id);

        const newList = isExists
            ? current.filter((p: any) => p.id !== proj.id)
            : [...current, { id: proj.id, Property: proj.Property }];

        const newIds = new Set(newList.map((p: any) => String(p.id)));
        const keptAllocations = allocations.filter(
            (a) => !a.project_id || newIds.has(String(a.project_id))
        );
        const rebalanced = keptAllocations.length > 0 && Number(record.amount || 0) > 0
            ? redistributeAllocationsToAmount(keptAllocations, Number(record.amount || 0))
            : keptAllocations;

        const joProjectStillThere = newList.some((p: any) => p.id === record.jo_project_id);
        setRecord({
            ...record,
            selected_projects: newList,
            project_ids: newList.map((p: any) => p.id),
            job_order_allocations: rebalanced,
            jo_project_id: joProjectStillThere ? record.jo_project_id : (newList.length === 1 ? newList[0].id : null),
            job_order_id: rebalanced.length === 1 ? rebalanced[0].job_order_id : null
        });
    };

    // سند قديم عليه أمر شغل واحد: نحوله لصف في جدول التوزيع عشان يظهر ويتعدل بسهولة
    useEffect(() => {
        if (!isOpen || !record?.job_order_id) return;
        if (Array.isArray(record.job_order_allocations) && record.job_order_allocations.length > 0) return;
        supabase
            .from('job_orders')
            .select('id, order_number, project_id, projects:projects!job_orders_project_id_company_fkey("Property")')
            .eq('id', record.job_order_id)
            .maybeSingle()
            .then(({ data }: any) => {
                if (!data?.id) return;
                const projName = Array.isArray(data.projects) ? data.projects[0]?.Property : data.projects?.Property;
                setRecord((prev: any) => {
                    if (Array.isArray(prev?.job_order_allocations) && prev.job_order_allocations.length > 0) return prev;
                    return {
                        ...prev,
                        jo_project_id: data.project_id || prev.jo_project_id || null,
                        job_order_allocations: [
                            {
                                job_order_id: data.id,
                                order_number: data.order_number || undefined,
                                project_id: data.project_id || null,
                                project_name: projName || undefined,
                                amount: Number(prev.amount || 0),
                            },
                        ],
                    };
                });
            });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isOpen, record?.job_order_id]);

    const handleAmountChange = (rawVal: string) => {
        const numeric = Number(rawVal || 0);
        if (allocations.length > 0 && Number.isFinite(numeric) && numeric >= 0) {
            const nextAllocs = redistributeAllocationsToAmount(allocations, numeric);
            setRecord({
                ...record,
                amount: rawVal,
                job_order_allocations: nextAllocs,
                job_order_id: nextAllocs.length === 1 ? nextAllocs[0].job_order_id : null,
            });
        } else {
            setRecord({ ...record, amount: rawVal });
        }
    };

    const handleAddManualJobOrder = () => {
        if (!pendingJoId) return;
        if (allocations.some((a) => a.job_order_id === pendingJoId)) {
            setPendingJoId(null);
            setPendingJobOrder(null);
            return;
        }
        const selectedProjId =
            pendingJobOrder?.project_id ||
            pendingJoProjectId ||
            ((record.selected_projects || []).length === 1 ? record.selected_projects[0].id : null);
        const projObj = (record.selected_projects || []).find((p: any) => String(p.id) === String(selectedProjId));
        const currentAllocated = allocations.reduce((s, a) => s + Number(a.amount || 0), 0);
        const totalAmt = Number(record.amount || 0);
        const suggestedAmt = Math.max(0, Number((totalAmt - currentAllocated).toFixed(2)));
        const nextAllocs: ReceiptJobOrderAllocation[] = [
            ...allocations,
            {
                job_order_id: pendingJoId,
                order_number: pendingJobOrder?.order_number || undefined,
                project_id: selectedProjId || null,
                project_name: projObj?.Property || undefined,
                amount: suggestedAmt,
                description: pendingJobOrder?.boq_budget?.work_item || undefined,
            },
        ];
        setRecord({
            ...record,
            job_order_allocations: nextAllocs,
            job_order_id: nextAllocs.length === 1 ? nextAllocs[0].job_order_id : null,
        });
        setPendingJoId(null);
        setPendingJobOrder(null);
    };

    const handleAllocationAmountChange = (jobOrderId: string, rawVal: string) => {
        const nextAllocs = allocations.map((a) =>
            a.job_order_id === jobOrderId ? { ...a, amount: rawVal === '' ? 0 : Number(rawVal) } : a
        );
        setRecord({
            ...record,
            job_order_allocations: nextAllocs,
            job_order_id: nextAllocs.length === 1 ? nextAllocs[0].job_order_id : null,
        });
    };

    const handleRemoveAllocation = (jobOrderId: string) => {
        const remainingAllocs = allocations.filter((a) => a.job_order_id !== jobOrderId);
        const nextAllocs =
            remainingAllocs.length > 0 && Number(record.amount || 0) > 0
                ? redistributeAllocationsToAmount(remainingAllocs, Number(record.amount || 0))
                : remainingAllocs;
        setRecord({
            ...record,
            job_order_allocations: nextAllocs,
            job_order_id: nextAllocs.length === 1 ? nextAllocs[0].job_order_id : null,
        });
    };

    const handleRedistributeClick = () => {
        if (allocations.length === 0) return;
        const totalAmt = Number(record.amount || 0);
        const nextAllocs = redistributeAllocationsToAmount(allocations, totalAmt);
        setRecord({
            ...record,
            job_order_allocations: nextAllocs,
            job_order_id: nextAllocs.length === 1 ? nextAllocs[0].job_order_id : null,
        });
    };

    const allocatedSum = Number(
        allocations.reduce((sum, a) => sum + Number(a.amount || 0), 0).toFixed(2)
    );
    const totalReceiptAmount = Number(Number(record?.amount || 0).toFixed(2));
    const allocationDiff = Number((totalReceiptAmount - allocatedSum).toFixed(2));

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        onSave(record);
    };

    if (!isOpen || !record) return null;

    return (
        <div style={{ width: '100%', display: 'flex', justifyContent: 'center' }}>

            <style>{`
                .glass-modal {
                    background: rgba(255, 255, 255, 0.95);
                    backdrop-filter: blur(25px);
                    border: 1px solid rgba(255, 255, 255, 0.8);
                    box-shadow: 0 30px 60px rgba(0, 0, 0, 0.15);
                    border-radius: 14px;
                    width: 100%;
                    max-width: 61.25rem;
                    padding: 2.5rem;
                    direction: rtl;
                    margin: auto;
                }
                .glass-input {
                    width: 100%; padding: 0.875rem; border-radius: 12px;
                    border: 1px solid rgba(0, 0, 0, 0.1);
                    background: rgba(255, 255, 255, 0.7);
                    outline: none; transition: all 0.2s;
                    font-weight: 700; color: #1e293b; font-size: var(--fs-md);
                }
                .glass-input:focus {
                    background: #ffffff; border-color: ${THEME.accent};
                    box-shadow: 0 0 0 4px rgba(202, 138, 4, 0.15);
                }
                .glass-dropdown {
                    position: absolute; top: calc(100% + 0.3125rem); left: 0; right: 0;
                    background: rgba(255, 255, 255, 0.95); backdrop-filter: blur(20px);
                    z-index: 2000; border-radius: 12px;
                    box-shadow: 0 15px 35px rgba(0,0,0,0.15); border: 1px solid rgba(255, 255, 255, 0.8);
                    max-height: 12.5rem; overflow-y: auto; padding: 0.375rem;
                }
                .dropdown-item {
                    padding: 0.75rem; cursor: pointer; border-radius: 8px;
                    font-size: var(--fs-sm); transition: all 0.1s; display: flex; align-items: center; gap: 0.625rem; color: #0f172a;
                }
                .dropdown-item.highlighted { background: #f1f5f9; border-right: 4px solid ${THEME.primary}; }
                .dropdown-item.selected { background: #f0fdf4; border-right: 4px solid ${THEME.success}; }

                .btn-save {
                    background: linear-gradient(135deg, #10b981, #059669); color: white;
                    border: none; padding: 1.125rem; border-radius: 16px; font-weight: 900; font-size: var(--fs-lg);
                    cursor: pointer; transition: 0.3s; box-shadow: 0 10px 25px rgba(16, 185, 129, 0.4);
                }
                .btn-save:hover { transform: translateY(-3px); box-shadow: 0 15px 35px rgba(16, 185, 129, 0.5); }

                .btn-cancel {
                    background: rgba(255, 255, 255, 0.6); color: ${THEME.ruby};
                    border: 1px solid rgba(255, 255, 255, 0.8); padding: 1.125rem; border-radius: 16px;
                    font-weight: 900; font-size: var(--fs-lg); cursor: pointer; transition: 0.3s;
                }
                .btn-cancel:hover { background: rgba(255, 255, 255, 0.9); transform: translateY(-2px); }
            `}</style>

            <div className="glass-modal phi-modal-panel" onClick={(e) => e.stopPropagation()}>
                <h2 style={{ color: THEME.primary, borderBottom: `2px solid ${THEME.accent}40`, paddingBottom: '0.9375rem', margin: '0 0 1.875rem 0', fontWeight: 900, fontSize: 'var(--fs-2xl)' }}>
                    {record.id ? 'تعديل سند قبض' : 'إصدار سند قبض جديد'}
                </h2>

                <form onSubmit={handleSubmit} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(11.25rem, 1fr))', gap: '1.25rem' }}>

                    <div>
                        <label style={{ fontSize: 'var(--fs-sm)', fontWeight: 900, color: THEME.primary, display: 'block', marginBottom: '0.375rem' }}>تاريخ السند *</label>
                        <input type="date" required tabIndex={1} value={record.date || ''} onChange={e => setRecord({ ...record, date: e.target.value })} className="glass-input" />
                    </div>

                    <div>
                        <label style={{ fontSize: 'var(--fs-sm)', fontWeight: 900, color: THEME.primary, display: 'block', marginBottom: '0.375rem' }}>طريقة الدفع *</label>
                        <select required tabIndex={2} value={record.payment_method || ''} onChange={e => setRecord({ ...record, payment_method: e.target.value })} className="glass-input" style={{ appearance: 'auto' }}>
                            <option value="نقدي (كاش)">نقدي (كاش)</option>
                            <option value="تحويل بنكي">تحويل بنكي</option>
                            <option value="شيك">شيك</option>
                        </select>
                    </div>

                    <div>
                        <label style={{ fontSize: 'var(--fs-md)', fontWeight: 900, color: THEME.success, display: 'block', marginBottom: '0.375rem' }}>المبلغ المُحصل ({currencySymbol()}) *</label>
                        <input type="number" required tabIndex={3} step="0.01" value={record.amount ?? ''} onChange={e => handleAmountChange(e.target.value)} className="glass-input" style={{ background: '#f0fdf4', color: THEME.success, fontSize: 'var(--fs-xl)', border: `2px solid ${THEME.success}50` }} />
                    </div>

                    {/* --- الصف الثاني --- */}
                    <div style={{ gridColumn: 'span 1', zIndex: 90 }}>
                        <SmartCombo
                            tabIndex={4}
                            label="رقم الفاتورة (سحب آلي)"
                            table="invoices"
                            searchCols="invoice_number"
                            displayCol="invoice_number"
                            initialDisplay={record.invoice_number}
                            onSelect={handleInvoiceSelect}
                        />
                    </div>

                    <div style={{ gridColumn: 'span 1', zIndex: 80 }}>
                        <SmartCombo
                            tabIndex={5}
                            multi={true}
                            label="العقارات (متعدد)"
                            table="projects"
                            searchCols="Property"
                            displayCol="Property"
                            selectedValues={record.selected_projects || []}
                            placeholder={(record.selected_projects?.length > 0) ? `تم اختيار (${record.selected_projects.length}) عقارات` : 'اختر العقارات...'}
                            onSelect={handleProjectToggle}
                        />
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.3125rem', marginTop: '0.5rem' }}>
                            {(record.selected_projects || []).map((p: any) => (
                                <span key={p.id} style={{ background: 'rgba(30, 41, 59, 0.1)', fontSize: 'var(--fs-xs)', padding: '0.25rem 0.625rem', borderRadius: '8px', border: '1px solid rgba(0,0,0,0.1)', fontWeight: 800, color: THEME.primary }}>
                                    {p.Property}
                                </span>
                            ))}
                        </div>
                    </div>

                    <div style={{ gridColumn: 'span 1', zIndex: 70 }}>
                        <SmartCombo
                            tabIndex={6}
                            label="العميل الدافع *"
                            table="partners"
                            searchCols="name"
                            displayCol="name"
                            initialDisplay={record.partner_name}
                            onSelect={(p: any) => setRecord({ ...record, partner_id: p.id, partner_name: p.name })}
                        />
                    </div>

                    {/* --- أوامر الشغل المرتبطة بالتحصيل (يدعم أكثر من أمر شغل) --- */}
                    <div style={{ gridColumn: '1 / -1', background: 'rgba(248, 250, 252, 0.85)', padding: '1.25rem', borderRadius: '14px', boxShadow: '0 4px 16px rgba(15, 23, 42, 0.06)', zIndex: 60 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.85rem' }}>
                            <div>
                                <h4 style={{ color: THEME.primary, margin: 0, fontSize: 'var(--fs-md)', fontWeight: 900 }}>
                                    أوامر الشغل المرتبطة بالتحصيل ({allocations.length})
                                </h4>
                                <span style={{ fontSize: 'var(--fs-xs)', color: '#64748b', fontWeight: 700 }}>
                                    عند اختيار فاتورة أو الضغط على «تحصيل» تنزل كل أوامر الشغل المرتبطة بها تلقائياً ويمكنك تعديل التوزيع أو إضافة أوامر أخرى.
                                </span>
                            </div>
                            {allocations.length > 0 && (
                                <button
                                    type="button"
                                    onClick={handleRedistributeClick}
                                    style={{
                                        display: 'inline-flex', alignItems: 'center', gap: '0.35rem',
                                        padding: '0.4rem 0.75rem', borderRadius: '10px', border: 'none',
                                        background: '#e0f2fe', color: '#0369a1', fontWeight: 800,
                                        fontSize: 'var(--fs-xs)', cursor: 'pointer',
                                    }}
                                >
                                    <RefreshCw size={13} aria-hidden="true" />
                                    توزيع تلقائي للمبلغ
                                </button>
                            )}
                        </div>

                        {allocations.length > 0 && (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', marginBottom: '0.9rem' }}>
                                {allocations.map((alloc, idx) => (
                                    <div
                                        key={alloc.job_order_id}
                                        style={{
                                            display: 'grid',
                                            gridTemplateColumns: 'minmax(7rem, auto) minmax(9rem, 1fr) minmax(8rem, 10rem) auto',
                                            alignItems: 'center',
                                            gap: '0.65rem',
                                            padding: '0.6rem 0.75rem',
                                            borderRadius: '10px',
                                            background: '#ffffff',
                                            boxShadow: '0 1px 4px rgba(15, 23, 42, 0.06)',
                                        }}
                                    >
                                        <span style={{ fontWeight: 900, fontSize: 'var(--fs-xs)', color: '#0f172a', fontVariantNumeric: 'tabular-nums' }} dir="ltr">
                                            {alloc.order_number || `أمر #${idx + 1}`}
                                        </span>
                                        <div style={{ minWidth: 0 }}>
                                            <div style={{ fontWeight: 800, fontSize: 'var(--fs-xs)', color: '#334155' }}>
                                                {alloc.project_name || 'مشروع مرتبط'}
                                            </div>
                                            {alloc.description && (
                                                <div style={{ fontSize: '11px', color: '#64748b', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                                    {alloc.description}
                                                </div>
                                            )}
                                        </div>
                                        <input
                                            type="number"
                                            step="0.01"
                                            min="0"
                                            aria-label={`مبلغ أمر الشغل ${alloc.order_number || idx + 1}`}
                                            value={alloc.amount}
                                            onChange={(e) => handleAllocationAmountChange(alloc.job_order_id, e.target.value)}
                                            className="glass-input"
                                            style={{ padding: '0.45rem 0.65rem', fontSize: 'var(--fs-sm)', fontVariantNumeric: 'tabular-nums', textAlign: 'left' }}
                                            dir="ltr"
                                        />
                                        <button
                                            type="button"
                                            onClick={() => handleRemoveAllocation(alloc.job_order_id)}
                                            title="حذف أمر الشغل من السند"
                                            style={{
                                                border: 'none', background: '#fee2e2', color: '#dc2626',
                                                borderRadius: '8px', padding: '0.45rem', cursor: 'pointer',
                                                display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                                            }}
                                        >
                                            <Trash2 size={15} aria-hidden="true" />
                                        </button>
                                    </div>
                                ))}

                                <div style={{
                                    display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem',
                                    padding: '0.5rem 0.75rem', borderRadius: '10px',
                                    background: Math.abs(allocationDiff) <= 0.01 ? '#ecfdf5' : '#fffbeb',
                                    color: Math.abs(allocationDiff) <= 0.01 ? '#047857' : '#b45309',
                                    fontSize: 'var(--fs-xs)', fontWeight: 800, fontVariantNumeric: 'tabular-nums',
                                }}>
                                    <span>إجمالي الموزّع على أوامر الشغل: {formatCurrency(allocatedSum)}</span>
                                    <span>
                                        {Math.abs(allocationDiff) <= 0.01
                                            ? 'متطابق مع مبلغ السند ✓'
                                            : `الفرق عن مبلغ السند: ${formatCurrency(allocationDiff)}`}
                                    </span>
                                </div>
                            </div>
                        )}

                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(11rem, 1fr))', gap: '0.75rem', alignItems: 'end' }}>
                            {(record.selected_projects || []).length > 1 && (
                                <div>
                                    <label htmlFor="rv-jo-villa" style={{ fontSize: 'var(--fs-xs)', fontWeight: 900, color: THEME.primary, display: 'block', marginBottom: '0.35rem' }}>
                                        اختر الفيلا لإضافة أمر شغل
                                    </label>
                                    <select
                                        id="rv-jo-villa"
                                        className="glass-input"
                                        value={pendingJoProjectId || record.jo_project_id || ''}
                                        onChange={(e) => {
                                            const v = e.target.value || null;
                                            setPendingJoProjectId(v);
                                            setPendingJoId(null);
                                            setPendingJobOrder(null);
                                        }}
                                    >
                                        <option value="">-- اختار الفيلا --</option>
                                        {(record.selected_projects || []).map((p: any) => (
                                            <option key={p.id} value={p.id}>{p.Property}</option>
                                        ))}
                                    </select>
                                </div>
                            )}
                            <div>
                                <JobOrderSelector
                                    label="إضافة أمر شغل للسند"
                                    projectId={
                                        pendingJoProjectId ||
                                        record.jo_project_id ||
                                        ((record.selected_projects || []).length === 1 ? record.selected_projects[0].id : null)
                                    }
                                    value={pendingJoId}
                                    onChange={(id, option) => {
                                        setPendingJoId(id);
                                        setPendingJobOrder(option ?? null);
                                    }}
                                    required={(record.selected_projects || []).length > 0 && allocations.length === 0}
                                />
                            </div>
                            <button
                                type="button"
                                onClick={handleAddManualJobOrder}
                                disabled={!pendingJoId}
                                style={{
                                    display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '0.35rem',
                                    padding: '0.75rem 1rem', borderRadius: '12px', border: 'none',
                                    background: pendingJoId ? '#0f172a' : '#cbd5e1',
                                    color: '#ffffff', fontWeight: 900, fontSize: 'var(--fs-sm)',
                                    cursor: pendingJoId ? 'pointer' : 'not-allowed',
                                }}
                            >
                                <Plus size={16} aria-hidden="true" />
                                إدراج أمر الشغل
                            </button>
                        </div>
                    </div>

                    {/* --- التوجيه المحاسبي --- */}
                    <div style={{ gridColumn: '1 / -1', background: 'rgba(255, 255, 255, 0.5)', padding: '1.5625rem', borderRadius: '14px', border: '1px solid rgba(0,0,0,0.05)', zIndex: 40 }}>
                        <h4 style={{ color: THEME.primary, margin: '0 0 0.9375rem 0', fontSize: 'var(--fs-md)', fontWeight: 900 }}>التوجيه المحاسبي</h4>
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(12.5rem, 1fr))', gap: '1.25rem' }}>
                            <div style={{ zIndex: 30 }}>
                                <SmartCombo tabIndex={10} label="حساب الصندوق/البنك (مدين)" table="accounts" initialDisplay={record.safe_bank_acc_name} onSelect={(a: any) => setRecord({ ...record, safe_bank_acc_id: a.id, safe_bank_acc_name: a.name })} />
                            </div>
                            <div style={{ zIndex: 20 }}>
                                <SmartCombo tabIndex={11} label="الحساب الدائن (تجميعي العملاء)" table="accounts" initialDisplay={record.partner_acc_name || ''} onSelect={(a: any) => setRecord({ ...record, partner_acc_id: a.id, partner_acc_name: a.name })} />
                            </div>
                        </div>
                    </div>

                    <div style={{ gridColumn: '1 / -1' }}>
                        <label style={{ fontSize: 'var(--fs-sm)', fontWeight: 900, color: THEME.primary, display: 'block', marginBottom: '0.375rem' }}>البيان / الملاحظات العامة</label>
                        <input type="text" tabIndex={12} placeholder="بيان السند توضيحي..." value={record.notes || ''} onChange={e => setRecord({ ...record, notes: e.target.value })} className="glass-input" />
                    </div>

                    <div style={{ gridColumn: '1 / -1' }}>
                        <TelegramAttachmentField
                            module="receipt_vouchers"
                            allowOfflineStage={false}
                            label="صورة إيصال التحويل أو الشيك المرفق (Telegram Bot)"
                            value={record.attachment_url || null}
                            onChange={(url) => setRecord({ ...record, attachment_url: url })}
                            caption={record.receipt_number || record.notes || 'سند قبض'}
                            compact={true}
                        />
                    </div>

                    <div style={{ gridColumn: '1 / -1', display: 'flex', gap: '0.9375rem', marginTop: '0.625rem' }}>
                        <button id="receipt-save-button" type="submit" tabIndex={13} className="btn-save" style={{ flex: 2 }}>حفظ وإصدار السند</button>
                        <button type="button" tabIndex={14} onClick={onClose} className="btn-cancel" style={{ flex: 1 }}>إغلاق النافذة</button>
                    </div>
                </form>
            </div>
        </div>
    );
}
