"use client";
import { useState, useEffect, useMemo, useDeferredValue } from 'react';
import { supabase } from '@/lib/supabase'; 
import { useToast } from '@/lib/toast-context'; 
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'; 
import { fetchAllSupabaseData } from '@/lib/helpers';
import { computeJobOrderProgressAndTimeline } from '@/lib/jobOrderProgress';
import { fetchDailyWorkerExpenseAllocations } from '@/lib/dailyWorkerExpenseAllocation';
import {
    computeJobOrderClientReceivable,
    computeJobOrderSubcontractorTotals,
    resolveJobOrderTargetBudget,
    roundMoney2,
    summarizeJobOrdersClientReceivables
} from '@/lib/projectBudgetCalculations';

export function useJobOrdersLogic() {
    const { showToast } = useToast(); 
    const queryClient = useQueryClient();
    
    // ================= State Management =================
    const [globalSearch, setGlobalSearch] = useState('');
    const deferredSearch = useDeferredValue(globalSearch); 
    const [dateFrom, setDateFrom] = useState('');
    const [dateTo, setDateTo] = useState('');
    const [statusFilter, setStatusFilter] = useState('');
    const [executorFilter, setExecutorFilter] = useState('');
    const [workitemFilter, setWorkitemFilter] = useState('');
    const [projectFilter, setProjectFilter] = useState('');
    const [partnerFilter, setPartnerFilter] = useState('');
    const [financialFilter, setFinancialFilter] = useState('');
    
    const [selectedIds, setSelectedIds] = useState<string[]>([]);
    const [currentPage, setCurrentPage] = useState(1);
    const [rowsPerPage, setRowsPerPage] = useState(50);
    const [isEditModalOpen, setIsEditModalOpen] = useState(false);
    const [currentRecord, setCurrentRecord] = useState<any>({});
    
    // 🚀 حالات المودال الجديد (دفتر الأستاذ التحليلي)
    const [isLedgerOpen, setIsLedgerOpen] = useState(false);
    const [ledgerRecord, setLedgerRecord] = useState<any>(null);

    // ================= Fetching Data (React Query) =================
    
    // 1. جلب البيانات الأساسية مع الإسناد والمستخلصات
    const { data: baseJobOrders = [], isLoading: isJoLoading } = useQuery({
        queryKey: ['job_orders'],
        queryFn: async () => {
            try {
                const data = await fetchAllSupabaseData(supabase, 'job_orders', `
                    *, 
                    projects:project_id(project_name, Property, unit_type), 
                    partners!job_orders_contractor_id_fkey(name), 
                    boq_budget:boq_budget_id(id, work_item, budget_code, Property, contract_quantity, actual_quantity, completed_percentage, execution_status, unit, start_date, end_date, total_contract_amount, unit_contract_price, estimated_labor_cost, estimated_material_cost, estimated_subcontractor_cost, estimated_expenses_cost, tech_count, tech_days, tech_daily_wage, helper_count, helper_days, helper_daily_wage, labor_days, subcontractor_rebar_cost, subcontractor_concrete_cost, subcontractor_other_cost),
                    contractor_assignments:contractor_assignments!contractor_assignments_job_order_id_fkey(
                        id,
                        contractor_id,
                        assigned_qty,
                        unit_price,
                        status,
                        claim_id,
                        partners:contractor_id ( id, name, code ),
                        sub_claims:sub_claims!contractor_assignments_claim_id_fkey ( id, total_amount, net_amount, paid_amount, materials_deduction, other_deductions, advance_payment, retention_amount, status, is_posted )
                    )
                `, 'created_at', false);
                return data || [];
            } catch (err: any) {
                console.warn('Fallback job_orders query due to relation ambiguity:', err?.message);
                const rawJobOrders = await fetchAllSupabaseData(supabase, 'job_orders', `
                    *, 
                    projects:project_id(project_name, Property, unit_type), 
                    partners!job_orders_contractor_id_fkey(name), 
                    boq_budget:boq_budget_id(id, work_item, budget_code, Property, contract_quantity, actual_quantity, completed_percentage, execution_status, unit, start_date, end_date, total_contract_amount, unit_contract_price, estimated_labor_cost, estimated_material_cost, estimated_subcontractor_cost, estimated_expenses_cost, tech_count, tech_days, tech_daily_wage, helper_count, helper_days, helper_daily_wage, labor_days, subcontractor_rebar_cost, subcontractor_concrete_cost, subcontractor_other_cost)
                `, 'created_at', false) || [];

                try {
                    const rawAssignments = await fetchAllSupabaseData(supabase, 'contractor_assignments', `
                        id,
                        job_order_id,
                        contractor_id,
                        assigned_qty,
                        unit_price,
                        status,
                        claim_id,
                        partners:contractor_id ( id, name, code ),
                        sub_claims:claim_id ( id, total_amount, net_amount, paid_amount, materials_deduction, other_deductions, advance_payment, retention_amount, status, is_posted )
                    `, 'id', true) || [];

                    const asgMap = new Map<string, any[]>();
                    rawAssignments.forEach((asg: any) => {
                        if (!asg.job_order_id) return;
                        if (!asgMap.has(asg.job_order_id)) asgMap.set(asg.job_order_id, []);
                        asgMap.get(asg.job_order_id)!.push(asg);
                    });

                    return rawJobOrders.map((jo: any) => ({
                        ...jo,
                        contractor_assignments: asgMap.get(jo.id) || []
                    }));
                } catch {
                    return rawJobOrders;
                }
            }
        }
    });

    // 2. جلب الأداء المالي (بأمان لمنع الكراش)
    const { data: joPerformance = [], isLoading: isPerfLoading } = useQuery({
        queryKey: ['job_order_performance'],
        queryFn: async () => {
            return await fetchAllSupabaseData(supabase, 'job_order_performance', '*') || [];
        }
    });

    const { data: projects = [], isLoading: isProjLoading } = useQuery({
        queryKey: ['projects'],
        queryFn: async () => {
            return await fetchAllSupabaseData(supabase, 'projects', 'id, project_name, Property') || [];
        }
    });

    // 3. جلب المصروفات غير المحدد لها فيلا أو أمر شغل وتوزيعها حسب اليوم وعدد العمالة
    const { data: generalAllocations = [], isLoading: isAllocLoading } = useQuery({
        queryKey: ['advanced_cost_allocation'],
        queryFn: async () => {
            return await fetchDailyWorkerExpenseAllocations(supabase) || [];
        }
    });

    // 4. جلب خامات العميل المورّدة لأوامر الشغل (توريد عميل) لخصمها من سعر البند قبل احتساب ضمان الـ 10%
    const { data: clientMaterialReceipts = [] } = useQuery({
        queryKey: ['job_orders_client_materials'],
        queryFn: async () => {
            try {
                return await fetchAllSupabaseData(
                    supabase,
                    'material_receipts',
                    'id, job_order_id, receipt_type, total_amount, status'
                ) || [];
            } catch {
                return [];
            }
        }
    });

    // 5. جلب سندات القبض المرتبطة بأوامر الشغل لخصم المحصّل من المتبقي عند العميل
    const { data: jobOrderReceipts = [] } = useQuery({
        queryKey: ['job_orders_receipt_vouchers'],
        queryFn: async () => {
            try {
                return await fetchAllSupabaseData(
                    supabase,
                    'receipt_vouchers',
                    'id, amount, status, job_order_id, job_order_allocations'
                ) || [];
            } catch {
                try {
                    return await fetchAllSupabaseData(
                        supabase,
                        'receipt_vouchers',
                        'id, amount, status, job_order_id'
                    ) || [];
                } catch {
                    return [];
                }
            }
        }
    });

    const clientMaterialsByJobOrder = useMemo(() => {
        const map = new Map<string, number>();
        (clientMaterialReceipts || []).forEach((mr: any) => {
            if (!mr?.job_order_id) return;
            if (mr.receipt_type !== 'توريد عميل') return;
            if (mr.status === 'ملغي') return;
            const key = String(mr.job_order_id);
            map.set(key, roundMoney2((map.get(key) || 0) + Number(mr.total_amount || 0)));
        });
        return map;
    }, [clientMaterialReceipts]);

    // 6. جلب الخصومات / الجزاءات المرتبطة بأوامر الشغل لعرضها في السامري
    const { data: jobOrderViolations = [] } = useQuery({
        queryKey: ['job_orders_violations'],
        queryFn: async () => {
            try {
                return await fetchAllSupabaseData(
                    supabase,
                    'violations',
                    'id, job_order_id, amount, is_deleted'
                ) || [];
            } catch {
                return [];
            }
        }
    });

    const violationsByJobOrder = useMemo(() => {
        const map = new Map<string, number>();
        (jobOrderViolations || []).forEach((v: any) => {
            if (!v?.job_order_id || v.is_deleted === true) return;
            const key = String(v.job_order_id);
            map.set(key, roundMoney2((map.get(key) || 0) + Number(v.amount || 0)));
        });
        return map;
    }, [jobOrderViolations]);

    const collectedByJobOrder = useMemo(() => {
        const map = new Map<string, number>();
        (jobOrderReceipts || []).forEach((rv: any) => {
            if (!rv || rv.status === 'ملغي') return;
            const allocs = Array.isArray(rv.job_order_allocations) ? rv.job_order_allocations : [];
            if (allocs.length > 0) {
                allocs.forEach((alloc: any) => {
                    if (!alloc?.job_order_id) return;
                    const key = String(alloc.job_order_id);
                    map.set(key, roundMoney2((map.get(key) || 0) + Number(alloc.amount || 0)));
                });
            } else if (rv.job_order_id) {
                const key = String(rv.job_order_id);
                map.set(key, roundMoney2((map.get(key) || 0) + Number(rv.amount || 0)));
            }
        });
        return map;
    }, [jobOrderReceipts]);

    // ================= Data Merging & Filtering =================
    
    const mergedJobOrders = useMemo(() => {
        if (!baseJobOrders.length) return [];
        
        return baseJobOrders.map(jo => {
            const perf = joPerformance.find((p: any) => p.job_order_id === jo.id) || {};
            let effectiveCost = Number(perf.effective_cost || 0); // التكلفة المسحوبة من عرض الأداء

            // إضافة المصروفات العامة أو غير المحدد لها أمر شغل (حسب اليوم وعدد العمالة)
            const joAllocations = generalAllocations.filter(
                (a: any) => String(a.job_order_id) === String(jo.id) && !a.source_has_job_order
            );
            const totalAllocatedOverhead = joAllocations.reduce(
                (sum: number, curr: any) => sum + Number(curr['المبلغ المحمل (ر.س)'] || 0),
                0
            );
            
            effectiveCost += totalAllocatedOverhead;

            // 🚀 احتساب تكلفة مستخلصات مقاولي الباطن على أساس الاستحقاق (المستخلصات المعتمدة + تتبع المسدد نقداً)
            // ليتطابق 100% مع دفتر الأستاذ (JobOrderLedgerModal) وغرفة المشاريع والميزانية التقديرية
            const { claimedTotal: subClaimedTotal, paidTotal: subPaidTotal } =
                computeJobOrderSubcontractorTotals(jo.contractor_assignments || []);

            // استخراج أسماء ومعرفات جميع المقاولين المسندين لأمر الشغل (أمر الشغل مفتوح لأكثر من مقاول)
            const assignedContractorsMap = new Map<string, { id: string; name: string; code?: string }>();
            if (jo.contractor_id && jo.partners?.name) {
                assignedContractorsMap.set(jo.contractor_id, { id: jo.contractor_id, name: jo.partners.name });
            }
            (jo.contractor_assignments || []).forEach((ca: any) => {
                const pObj = Array.isArray(ca.partners) ? ca.partners[0] : ca.partners;
                if (ca.contractor_id && (pObj?.name || !assignedContractorsMap.has(ca.contractor_id))) {
                    assignedContractorsMap.set(ca.contractor_id, {
                        id: ca.contractor_id,
                        name: pObj?.name || jo.partners?.name || 'مقاول',
                        code: pObj?.code
                    });
                }
            });
            const assignedContractors = Array.from(assignedContractorsMap.values());
            const itemProgress = computeJobOrderProgressAndTimeline(jo, baseJobOrders);
            const linkedBoqBudget = resolveJobOrderTargetBudget(jo);
            const finalEffectiveCost = roundMoney2(effectiveCost + subClaimedTotal);
            const clientReceivable = computeJobOrderClientReceivable(jo, {
                clientMaterialsAmount: clientMaterialsByJobOrder.get(String(jo.id)) || 0,
                collectedAmount: collectedByJobOrder.get(String(jo.id)) || 0,
                defaultRetentionPercent: 10,
            });

            return { 
                ...jo, 
                ...perf,
                boq_total_budget: linkedBoqBudget, // إجمالي الميزانية التقديرية لبند المقايسة المربوط (وليس مبلغ التعاقد)
                target_budget: linkedBoqBudget,
                total_profit_or_loss: roundMoney2(linkedBoqBudget - finalEffectiveCost),
                item_progress: itemProgress,
                assigned_contractors: assignedContractors,
                subcontractor_claimed: subClaimedTotal, // إجمالي مستخلصات المقاول المعتمدة (تُستهلك من الميزانية فوراً)
                subcontractor_paid: subPaidTotal, // المسدد نقداً للمقاول من إجمالي المستخلصات
                total_allocated_overhead: totalAllocatedOverhead, // المصروفات العامة المحملة على أمر الشغل
                effective_cost_with_overhead: roundMoney2(effectiveCost),
                final_effective_cost: finalEffectiveCost, // إجمالي التكلفة الفعلية متضمناً العمالة والخامات والمستخلصات المعتمدة
                violations_total: violationsByJobOrder.get(String(jo.id)) || 0, // إجمالي الخصومات / الجزاءات على أمر الشغل
                client_receivable: clientReceivable // صافي المستحق طرف العميل بعد خصم الخامات ثم خصم 10% ضمان أعمال من شغل اليد
            }; 
        });
    }, [baseJobOrders, joPerformance, generalAllocations, clientMaterialsByJobOrder, collectedByJobOrder, violationsByJobOrder]);

    const allFiltered = useMemo(() => {
        if (!mergedJobOrders) return [];
        return mergedJobOrders.filter((jo: any) => {
            const searchLower = String(deferredSearch || '').toLowerCase();
            
            const orderNum = String(jo.order_number || '').toLowerCase();
            const projName = String(jo.projects?.project_name || jo.projects?.Property || '').toLowerCase();
            const partnerName = String(jo.partners?.name || '').toLowerCase();
            const allContractorNames = (jo.assigned_contractors || []).map((c: any) => c.name || '').join(' ').toLowerCase();
            const propName = String(jo.boq_budget?.Property || '').toLowerCase();
            const combName = String(jo.job_order_name || '').toLowerCase();

            const matchesSearch = 
                orderNum.includes(searchLower) || 
                projName.includes(searchLower) ||
                partnerName.includes(searchLower) ||
                allContractorNames.includes(searchLower) ||
                propName.includes(searchLower) ||
                combName.includes(searchLower);
            
            let matchesDate = true;
            const joDate = jo.start_date || jo.created_at ? new Date(jo.start_date || jo.created_at) : null;
            if (joDate) {
                if (dateFrom) matchesDate = matchesDate && joDate >= new Date(dateFrom);
                if (dateTo) matchesDate = matchesDate && joDate <= new Date(dateTo);
            }
            
            let matchesStatus = true;
            if (statusFilter && jo.status !== statusFilter) matchesStatus = false;
            
            let matchesExecutor = true;
            if (executorFilter && jo.executor_type !== executorFilter) matchesExecutor = false;

            let matchesWorkitem = true;
            if (workitemFilter && jo.boq_budget?.work_item !== workitemFilter) matchesWorkitem = false;

            let matchesProject = true;
            if (projectFilter && jo.project_id !== projectFilter) matchesProject = false;

            let matchesPartner = true;
            if (partnerFilter) {
                const hasContractor = jo.contractor_id === partnerFilter ||
                    (jo.assigned_contractors || []).some((c: any) => c.id === partnerFilter);
                if (!hasContractor) matchesPartner = false;
            }

            let matchesFinancial = true;
            if (financialFilter) {
                const targetBudget = resolveJobOrderTargetBudget(jo); 
                const finalCost = Number(jo.final_effective_cost || 0);
                const calculatedProfit = roundMoney2(targetBudget - finalCost);

                if (financialFilter === 'رابح' && (calculatedProfit <= 0 || targetBudget === 0)) matchesFinancial = false;
                if (financialFilter === 'خاسر' && calculatedProfit >= 0) matchesFinancial = false;
                if (financialFilter === 'تعادل' && (calculatedProfit !== 0 || finalCost === 0)) matchesFinancial = false;
                if (financialFilter === 'لم يبدأ' && (calculatedProfit !== 0 || finalCost > 0)) matchesFinancial = false;
            }

            return matchesSearch && matchesDate && matchesStatus && matchesExecutor && matchesWorkitem && matchesProject && matchesPartner && matchesFinancial;
        });
    }, [mergedJobOrders, deferredSearch, dateFrom, dateTo, statusFilter, executorFilter, workitemFilter, projectFilter, partnerFilter, financialFilter]);

    const paginatedJobOrders = useMemo(() => {
        const start = (currentPage - 1) * rowsPerPage;
        return allFiltered.slice(start, start + rowsPerPage);
    }, [allFiltered, currentPage, rowsPerPage]);

    const kpis = useMemo(() => {
        const clientSummary = summarizeJobOrdersClientReceivables(allFiltered);
        return {
            total: allFiltered.length,
            completed: allFiltered.filter((i: any) => i.status === 'مكتمل').length,
            running: allFiltered.filter((i: any) => i.status === 'جاري التنفيذ').length,
            suspended: allFiltered.filter((i: any) => i.status === 'موقوف').length,
            clientGrossContract: clientSummary.grossContractAmount,
            clientMaterialsTotal: clientSummary.clientMaterialsAmount,
            clientLaborNet: clientSummary.laborNetAmount,
            clientRetentionTotal: clientSummary.retentionAmount,
            clientNetAfterRetention: clientSummary.netAfterRetention,
            clientCollectedTotal: clientSummary.collectedAmount,
            clientRemainingWithRetention: clientSummary.remainingWithRetention,
            clientReceivableRemaining: clientSummary.remainingAtClient,
            totalViolations: roundMoney2(allFiltered.reduce((sum: number, i: any) => sum + Number(i.violations_total || 0), 0)),
        };
    }, [allFiltered]);

    // ================= Handlers =================
    const handleAddNew = () => { 
        setCurrentRecord({ 
            executor_type: 'تنفيذ ذاتي',
            status: 'مسودة', 
            start_date: new Date().toISOString().split('T')[0],
            retention_percent: 10,
            extra_contractors: []
        }); 
        setIsEditModalOpen(true); 
    };

    const handleEdit = (jo: any) => {
        const extraContractors = (jo.contractor_assignments || [])
            .filter((ca: any) => ca.contractor_id && ca.contractor_id !== jo.contractor_id)
            .map((ca: any) => {
                const pObj = Array.isArray(ca.partners) ? ca.partners[0] : ca.partners;
                return {
                    id: ca.id,
                    contractor_id: ca.contractor_id,
                    contractor_name: pObj?.name || 'مقاول',
                    assigned_qty: ca.assigned_qty ?? jo.assigned_qty ?? 1,
                    unit_price: ca.unit_price ?? 0,
                    claim_id: ca.claim_id || null,
                    status: ca.status || 'جاري التنفيذ'
                };
            });
        setCurrentRecord({ ...jo, client_name: jo.partners?.name || '', extra_contractors: extraContractors });
        setIsEditModalOpen(true);
    };

    // ================= Mutations =================
    const saveMutation = useMutation({
        mutationFn: async (record: any) => {
            const qty = Number(record.assigned_qty) || 0;
            const price = Number(record.unit_price) || 0;

            if (qty <= 0) throw new Error("عفواً، الكمية المسندة يجب أن تكون أكبر من صفر");
            if (price < 0) throw new Error("عفواً، سعر الوحدة لا يمكن أن يكون قيمة سالبة");
            if (record.executor_type === 'مقاول باطن' && !record.contractor_id) {
                throw new Error("عفواً، يجب اختيار اسم مقاول الباطن الأساسي لإتمام الأمر");
            }

            const retentionInput = String(record.retention_percent ?? '').trim();
            const retentionPercent = retentionInput === '' ? null : Number(retentionInput);
            if (retentionPercent === null && !record.id) {
                throw new Error('يرجى إدخال نسبة ضمان الأعمال، أو كتابة صفر إذا لم يوجد ضمان');
            }
            if (retentionPercent !== null && (!Number.isFinite(retentionPercent) || retentionPercent < 0 || retentionPercent > 100 || retentionPercent !== Number(retentionPercent.toFixed(2)))) {
                throw new Error('نسبة ضمان الأعمال يجب أن تكون من 0 إلى 100 وبحد أقصى منزلتين عشريتين');
            }

            const cleanId = (id: any) => (id && typeof id === 'string' && id.trim() !== '') ? id : null;
            // الرقم الجديد بيتحدد في قاعدة البيانات (JO-السنة-0001)؛ الأمر المحفوظ بيفضل برقمه
            const uniqueOrderNumber = record.order_number || null;

            const payload = {
                order_number: uniqueOrderNumber,
                project_id: cleanId(record.project_id),
                boq_budget_id: cleanId(record.boq_budget_id),
                executor_type: record.executor_type || 'تنفيذ ذاتي',
                contractor_id: record.executor_type === 'مقاول باطن' ? cleanId(record.contractor_id) : null,
                assigned_qty: qty,
                unit_price: price,
                retention_percent: retentionPercent,
                status: record.status || 'مسودة',
                start_date: record.start_date || new Date().toISOString().split('T')[0],
                end_date: record.end_date || null,
                notes: record.notes
            };

            const saveWithFallback = async (dataPayload: any): Promise<string> => {
                const isRetentionError = (err: any) => 
                    err && (String(err.message).includes('retention_percent') || err.code === 'PGRST204' || err.code === '42703' || String(err.details).includes('retention_percent'));

                if (record.id) {
                    let { data: updated, error } = await supabase.from('job_orders').update(dataPayload).eq('id', record.id).select('id').single();
                    if (isRetentionError(error)) {
                        const fallbackPayload = { ...dataPayload };
                        delete fallbackPayload.retention_percent;
                        const retry = await supabase.from('job_orders').update(fallbackPayload).eq('id', record.id).select('id').single();
                        error = retry.error;
                        updated = retry.data;
                    }
                    if (error) throw error;
                    return updated?.id || record.id;
                } else {
                    let { data: inserted, error } = await supabase.from('job_orders').insert([dataPayload]).select('id').single();
                    if (isRetentionError(error)) {
                        const fallbackPayload = { ...dataPayload };
                        delete fallbackPayload.retention_percent;
                        const retry = await supabase.from('job_orders').insert([fallbackPayload]).select('id').single();
                        error = retry.error;
                        inserted = retry.data;
                    }
                    if (error) throw error;
                    return inserted?.id;
                }
            };

            const savedJoId = await saveWithFallback(payload);

            // حفظ المقاولين الإضافيين على نفس أمر الشغل (تعدد المقاولين)
            if (savedJoId && payload.executor_type === 'مقاول باطن' && Array.isArray(record.extra_contractors)) {
                const extraRows = record.extra_contractors
                    .filter((ec: any) => ec && ec.contractor_id && ec.contractor_id !== payload.contractor_id);

                // إزالة أي إسناد غير مفوتر تم حذفه من القائمة في المودال
                if (Array.isArray(record.removed_assignment_ids) && record.removed_assignment_ids.length > 0) {
                    await supabase
                        .from('contractor_assignments')
                        .delete()
                        .in('id', record.removed_assignment_ids)
                        .is('claim_id', null);
                }

                for (const ec of extraRows) {
                    const ecQty = Number(ec.assigned_qty) > 0 ? Number(ec.assigned_qty) : qty;
                    const ecPrice = Number(ec.unit_price) >= 0 ? Number(ec.unit_price) : 0;
                    if (ec.id) {
                        if (!ec.claim_id) {
                            await supabase
                                .from('contractor_assignments')
                                .update({
                                    assigned_qty: ecQty,
                                    unit_price: ecPrice,
                                    project_id: payload.project_id,
                                    boq_budget_id: payload.boq_budget_id
                                })
                                .eq('id', ec.id);
                        }
                    } else {
                        const { error: ecErr } = await supabase
                            .from('contractor_assignments')
                            .insert([{
                                job_order_id: savedJoId,
                                contractor_id: ec.contractor_id,
                                project_id: payload.project_id,
                                boq_budget_id: payload.boq_budget_id,
                                assigned_qty: ecQty,
                                unit_price: ecPrice,
                                status: 'جاري التنفيذ'
                            }]);
                        if (ecErr && !String(ecErr.message).includes('duplicate')) {
                            throw ecErr;
                        }
                    }
                }
            }
        },
        onSuccess: () => {
            setIsEditModalOpen(false);
            showToast("تم حفظ أمر التشغيل والمقاولين بنجاح", "success");
            queryClient.invalidateQueries({ queryKey: ['job_orders'] });
            queryClient.invalidateQueries({ queryKey: ['boq_budget'] });
            queryClient.invalidateQueries({ queryKey: ['projects'] });
            queryClient.invalidateQueries({ queryKey: ['job_order_performance'] });
            queryClient.invalidateQueries({ queryKey: ['contractor_tasks'] });
            queryClient.invalidateQueries({ queryKey: ['sub_contractors_list'] });
        },
        onError: (err: any) => showToast(`${err.message}`, "error")
    });

    const changeStatusMutation = useMutation({
        mutationFn: async (newStatus: string) => {
            if (!selectedIds.length) return;
            const { error } = await supabase.from('job_orders').update({ status: newStatus }).in('id', selectedIds);
            if (error) throw error;
        },
        onSuccess: (_, newStatus) => {
            if (newStatus === 'مكتمل') {
                showToast(`تم إكمال أوامر الشغل المحددة وتحديث تقدم بنود المقايسة والجدول الزمني بنجاح`, "success");
            } else {
                showToast(`تم تغيير الحالة إلى ${newStatus} بنجاح`, "success");
            }
            setSelectedIds([]);
            queryClient.invalidateQueries({ queryKey: ['job_orders'] });
            queryClient.invalidateQueries({ queryKey: ['boq_budget'] });
            queryClient.invalidateQueries({ queryKey: ['projects'] });
            queryClient.invalidateQueries({ queryKey: ['job_order_performance'] });
        },
        onError: (err: any) => showToast(`خطأ في تحديث الحالة: ${err.message}`, "error")
    });
    const changeSingleStatusMutation = useMutation({
        mutationFn: async ({ id, newStatus }: { id: string, newStatus: string }) => {
            const { error } = await supabase.from('job_orders').update({ status: newStatus }).eq('id', id);
            if (error) throw error;
        },
        onSuccess: (_, variables) => {
            const targetJo = baseJobOrders.find((j: any) => j.id === variables.id);
            if (targetJo && variables.newStatus === 'مكتمل') {
                const simulated = { ...targetJo, status: 'مكتمل' };
                const p = computeJobOrderProgressAndTimeline(simulated, baseJobOrders);
                const toastMsg = `تم إكمال أمر الشغل #${targetJo.order_number || ''} بنجاح!\n` +
                    `📊 تقدم بند [${p.workItemName}]: ${p.progressPercent}% (${p.isFullyCompleted ? 'مكتمل بالكامل' : `${p.completedQty}/${p.contractQty} ${p.unit}`})\n` +
                    `⏱️ الموقف الزمني: ${p.timelineBadgeText} (${p.timelineStatusDesc})`;
                showToast(toastMsg, "success");
            } else {
                showToast(`تم تغيير الحالة إلى ${variables.newStatus} بنجاح`, "success");
            }
            queryClient.invalidateQueries({ queryKey: ['job_orders'] });
            queryClient.invalidateQueries({ queryKey: ['boq_budget'] });
            queryClient.invalidateQueries({ queryKey: ['projects'] });
            queryClient.invalidateQueries({ queryKey: ['job_order_performance'] });
        },
        onError: (err: any) => showToast(`خطأ في تحديث الحالة: ${err.message}`, "error")
    });

    const deleteMutation = useMutation({
        mutationFn: async () => {
            if (!selectedIds.length) return;
            const { error } = await supabase.from('job_orders').delete().in('id', selectedIds);
            if (error) throw error;
        },
        onSuccess: () => {
            showToast("تم حذف أوامر التشغيل المحددة نهائياً", "success");
            setSelectedIds([]);
            queryClient.invalidateQueries({ queryKey: ['job_orders'] });
        },
        onError: (err: any) => showToast(`خطأ في الحذف: ${err.message}`, "error")
    });

    const isSaving = saveMutation.isPending || changeStatusMutation.isPending || deleteMutation.isPending;
    const isLoading = isJoLoading || isProjLoading || isPerfLoading || isSaving;

    return {
        jobOrders: paginatedJobOrders,
        allJobOrders: mergedJobOrders,
        allFiltered,
        projects,
        isLoading,
        isSaving,
        globalSearch, setGlobalSearch: (v: string) => { setGlobalSearch(v); setCurrentPage(1); },
        dateFrom, setDateFrom: (v: string) => { setDateFrom(v); setCurrentPage(1); },
        dateTo, setDateTo: (v: string) => { setDateTo(v); setCurrentPage(1); },
        statusFilter, setStatusFilter: (v: string) => { setStatusFilter(v); setCurrentPage(1); },
        executorFilter, setExecutorFilter: (v: string) => { setExecutorFilter(v); setCurrentPage(1); },
        workitemFilter, setWorkitemFilter: (v: string) => { setWorkitemFilter(v); setCurrentPage(1); },
        projectFilter, setProjectFilter: (v: string) => { setProjectFilter(v); setCurrentPage(1); },
        partnerFilter, setPartnerFilter: (v: string) => { setPartnerFilter(v); setCurrentPage(1); },
        financialFilter, setFinancialFilter: (v: string) => { setFinancialFilter(v); setCurrentPage(1); },
        selectedIds, setSelectedIds,
        currentPage, setCurrentPage,
        rowsPerPage, setRowsPerPage: (v: number) => { setRowsPerPage(v); setCurrentPage(1); },
        kpis,
        isEditModalOpen, setIsEditModalOpen,
        currentRecord, setCurrentRecord,
        isLedgerOpen, setIsLedgerOpen,
        ledgerRecord, setLedgerRecord,
        handleAddNew, handleEdit, 
        handleSave: (record: any) => {
            if (record && record.status === 'مكتمل') {
                return showToast("لا يمكن تعديل أمر تشغيل مكتمل.", "error");
            }
            saveMutation.mutate(record);
        },
        handleUpdateSingleStatus: (id: string, newStatus: string) => changeSingleStatusMutation.mutate({ id, newStatus }),
        handleCompleteSelected: () => changeStatusMutation.mutate('مكتمل'), 
        handleSuspendSelected: () => changeStatusMutation.mutate('موقوف'), 
        handleDeleteSelected: () => {
            const completed = baseJobOrders.filter((o:any) => selectedIds.includes(String(o.id)) && o.status === 'مكتمل');
            if (completed.length > 0) {
                return showToast("لا يمكن حذف أوامر تشغيل مكتملة.", "error");
            }
            if (!selectedIds.length || !confirm("هل أنت متأكد من الحذف النهائي لأوامر التشغيل المحددة؟")) return;
            deleteMutation.mutate();
        }
    };
}
