"use client";
import { useState, useMemo, useDeferredValue } from 'react';
import { supabase } from '@/lib/supabase';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useToast } from '@/lib/toast-context';
import { fetchPaginatedData } from '@/lib/supabase-pagination';
import { fetchAllSupabaseData } from '@/lib/helpers';
import {
    buildViolationRowsFromAllocations,
    type ViolationAllocationTarget
} from '@/lib/violationAllocations';

export function useViolationsLogic() {
    const queryClient = useQueryClient();
    const { showToast } = useToast();

    const updateRowsInCache = (targetIds: any[], updatedFields: any) => {
        queryClient.setQueryData(['violations'], (oldData: any[]) => {
            if (!oldData) return [];
            const stringIds = targetIds.map(String);
            return oldData.map(row =>
                stringIds.includes(String(row.id)) ? { ...row, ...updatedFields } : row
            );
        });
    };

    const [globalSearch, setGlobalSearch] = useState('');
    const deferredSearch = useDeferredValue(globalSearch);
    const [filterStatus, setFilterStatus] = useState('الكل');
    const [selectedIds, setSelectedIds] = useState<string[]>([]);
    const [isEditModalOpen, setIsEditModalOpen] = useState(false);
    const [editingRecord, setEditingRecord] = useState<any>(null);

    const { data: violations = [], isLoading: isFetching } = useQuery({
        queryKey: ['violations'],
        queryFn: async () => {
            const buildQuery = () => supabase
                .from('violations')
                .select(`
                    *,
                    partner:partners!partner_id(partner_type, name),
                    project:projects!project_id(Property, unit_type),
                    job_order:job_orders!job_order_id(order_number, boq_budget:boq_budget_id(work_item)),
                    debit_acc:accounts!violations_debit_account_id_fkey(name),
                    credit_acc:accounts!violations_credit_account_id_fkey(name)
                `)
                .order('date', { ascending: false })
                .order('created_at', { ascending: false })
                .order('id', { ascending: true });
            try {
                return await fetchPaginatedData(buildQuery, 'id');
            } catch {
                const fallbackQuery = () => supabase
                    .from('violations')
                    .select(`
                        *,
                        partner:partners!partner_id(partner_type, name),
                        project:projects!project_id(Property),
                        debit_acc:accounts!violations_debit_account_id_fkey(name),
                        credit_acc:accounts!violations_credit_account_id_fkey(name)
                    `)
                    .order('date', { ascending: false })
                    .order('created_at', { ascending: false })
                    .order('id', { ascending: true });
                return await fetchPaginatedData(fallbackQuery, 'id');
            }
        }
    });

    const { data: projectsList = [] } = useQuery({
        queryKey: ['violations_projects_list'],
        queryFn: async () => {
            return await fetchAllSupabaseData(supabase, 'projects', 'id, Property, project_name, unit_type', 'Property', true) || [];
        }
    });

    const { data: jobOrdersList = [] } = useQuery({
        queryKey: ['violations_job_orders_list'],
        queryFn: async () => {
            return await fetchAllSupabaseData(
                supabase,
                'job_orders',
                'id, order_number, project_id, status, projects:project_id(Property, project_name, unit_type), boq_budget:boq_budget_id(work_item)',
                'created_at',
                false
            ) || [];
        }
    });

    const { displayedViolations, totalSum, totalCount } = useMemo(() => {
        let result = violations;
        if (filterStatus !== 'الكل') {
            result = result.filter(v => v.is_posted === (filterStatus === 'معتمد'));
        }
        if (deferredSearch) {
            const lower = deferredSearch.toLowerCase().trim();
            result = result.filter(v =>
                (v.emp_name?.toLowerCase().includes(lower)) ||
                (v.partner?.name?.toLowerCase().includes(lower)) ||
                (v.reason?.toLowerCase().includes(lower)) ||
                (v.violation_type?.toLowerCase().includes(lower)) ||
                (v.site_name?.toLowerCase().includes(lower)) ||
                (v.project?.Property?.toLowerCase().includes(lower)) ||
                (v.job_order?.order_number?.toLowerCase().includes(lower))
            );
        }
        const sum = result.reduce((acc, curr) => acc + (Number(curr.amount) || 0), 0);
        return { displayedViolations: result, totalSum: sum, totalCount: result.length };
    }, [violations, deferredSearch, filterStatus]);

    const postMutation = useMutation({
        mutationFn: async (idsToPost: string[]) => {
            if (!idsToPost || idsToPost.length === 0) throw new Error('لا يوجد سجلات للترحيل');
            const previousData = queryClient.getQueryData(['violations']);
            updateRowsInCache(idsToPost, { is_posted: true });

            const chunkSize = 30;
            for (let i = 0; i < idsToPost.length; i += chunkSize) {
                const chunk = idsToPost.slice(i, i + chunkSize);
                const { error } = await supabase.rpc('post_violations_bulk_journal', { violation_ids: chunk });
                if (error) {
                    queryClient.setQueryData(['violations'], previousData);
                    throw error;
                }
            }
        },
        onSuccess: (_data, ids) => {
            showToast(`تم الترحيل وخصم المبالغ من ذمم ${ids.length} سجل`, 'success');
            setSelectedIds([]);
            queryClient.invalidateQueries({ queryKey: ['violations'] });
        },
        onError: (err: any) => showToast(`فشل الترحيل: ${err.message}`, 'error')
    });

    const unpostMutation = useMutation({
        mutationFn: async (idsToSuspend: string[]) => {
            if (!idsToSuspend || idsToSuspend.length === 0) throw new Error('لا يوجد سجلات للتعليق');
            const previousData = queryClient.getQueryData(['violations']);
            updateRowsInCache(idsToSuspend, { is_posted: false });

            const chunkSize = 30;
            for (let i = 0; i < idsToSuspend.length; i += chunkSize) {
                const chunk = idsToSuspend.slice(i, i + chunkSize);
                const { error } = await supabase.rpc('unpost_violations_bulk_journal', { violation_ids: chunk });
                if (error) {
                    queryClient.setQueryData(['violations'], previousData);
                    throw error;
                }
            }
        },
        onSuccess: () => {
            showToast('تم فك الترحيل وحذف القيود بنجاح', 'warning');
            setSelectedIds([]);
            queryClient.invalidateQueries({ queryKey: ['violations'] });
        },
        onError: (err: any) => showToast(`عذراً: ${err.message}`, 'error')
    });

    const deleteMutation = useMutation({
        mutationFn: async (ids: string[]) => {
            for (const vId of ids) {
                const { data: existing } = await supabase.from('violations').select('is_posted').eq('id', vId).single();
                if (existing?.is_posted) {
                    throw new Error("لا يمكن حذف مخالفة مرحلة. يرجى فك الترحيل أولاً.");
                }
            }

            const chunkSize = 50;
            for (let i = 0; i < ids.length; i += chunkSize) {
                const chunk = ids.slice(i, i + chunkSize);
                const { error } = await supabase.rpc('delete_violations_bulk', { p_ids: chunk });
                if (error) throw error;
            }
            return ids;
        },
        onSuccess: () => {
            showToast('تم الحذف بنجاح', 'success');
            setSelectedIds([]);
            queryClient.invalidateQueries({ queryKey: ['violations'] });
            queryClient.invalidateQueries({ queryKey: ['job_orders'] });
            queryClient.invalidateQueries({ queryKey: ['job_order_performance'] });
        },
        onError: (err: any) => showToast(`خطأ في الحذف: ${err.message}`, 'error')
    });

    // 🧠 التوجيه المحاسبي الديناميكي الذكي + دعم التوزيع على عدة مشاريع وأوامر شغل
    const saveMutation = useMutation({
        mutationFn: async (payload: any) => {
            if (payload.id) {
                const { data: existing } = await supabase.from('violations').select('is_posted').eq('id', payload.id).single();
                if (existing?.is_posted) {
                    throw new Error("لا يمكن تعديل مخالفة مرحلة. يرجى فك الترحيل أولاً.");
                }
            }

            const {
                partner,
                project,
                job_order,
                debit_acc,
                credit_acc,
                allocations: rawAllocations,
                selected_project_ids,
                ...cleanPayload
            } = payload;

            const allocations: ViolationAllocationTarget[] = Array.isArray(rawAllocations) ? rawAllocations : [];

            if (allocations.length === 0 && cleanPayload.project_id && !cleanPayload.job_order_id) {
                throw new Error("يرجى اختيار أمر الشغل عشان الجزاء يتحمّل عليه");
            }

            // الحسابات بالكود جوه الشركة المفتوحة:
            // المدين دايماً 216 (رواتب وأجور مستحقة)، والدائن حسب نوع الحركة
            const creditCode = cleanPayload.violation_type === 'استقطاع سكن' ? '45'
                : cleanPayload.violation_type === 'سداد سلفة عمالة' ? '127'
                : cleanPayload.violation_type === 'سداد سلفة موظفين' ? '128'
                : '46';
            const { data: accs, error: accErr } = await supabase.from('accounts').select('id, code').in('code', ['216', creditCode]);
            if (accErr) throw accErr;
            const FIXED_DEBIT_ID = accs?.find((a: any) => a.code === '216')?.id;
            const dynamicCreditId = accs?.find((a: any) => a.code === creditCode)?.id;
            if (!FIXED_DEBIT_ID || !dynamicCreditId) {
                throw new Error(`الحساب رقم ${!FIXED_DEBIT_ID ? '216' : creditCode} مش موجود في دليل حسابات الشركة المفتوحة`);
            }

            const baseRecord = {
                ...cleanPayload,
                debit_account_id: FIXED_DEBIT_ID,
                credit_account_id: dynamicCreditId,
                is_posted: cleanPayload.id ? cleanPayload.is_posted : false
            };

            const rowsToSave = buildViolationRowsFromAllocations(baseRecord, allocations);

            if (cleanPayload.id) {
                const [firstRow, ...extraRows] = rowsToSave;
                const { id: existingId, ...updateFields } = firstRow;
                const { error } = await supabase.from('violations').update(updateFields).eq('id', cleanPayload.id);
                if (error) throw error;

                if (extraRows.length > 0) {
                    const insertExtras = extraRows.map(({ id: _ignored, ...rest }) => ({
                        ...rest,
                        is_posted: false,
                    }));
                    const { error: extraErr } = await supabase.from('violations').insert(insertExtras);
                    if (extraErr) throw extraErr;
                }
            } else {
                const insertRows = rowsToSave.map(({ id: _ignored, ...rest }) => rest);
                const { error } = await supabase.from('violations').insert(insertRows);
                if (error) throw error;
            }

            return rowsToSave.length;
        },
        onSuccess: (count) => {
            showToast(
                count && count > 1
                    ? `تم حفظ وتوزيع الخصم على ${count} أمر شغل بنجاح`
                    : 'تم الحفظ والتوجيه المحاسبي بنجاح',
                'success'
            );
            setIsEditModalOpen(false);
            queryClient.invalidateQueries({ queryKey: ['violations'] });
            queryClient.invalidateQueries({ queryKey: ['job_orders'] });
            queryClient.invalidateQueries({ queryKey: ['job_order_performance'] });
        },
        onError: (err: any) => showToast(`خطأ في الحفظ: ${err.message}`, 'error')
    });

    const isTotalLoading = isFetching || saveMutation.isPending || postMutation.isPending || unpostMutation.isPending || deleteMutation.isPending;

    return {
        data: displayedViolations,
        projectsList,
        jobOrdersList,
        isLoading: isTotalLoading,
        totals: { totalSum, totalCount },
        actions: {
            setGlobalSearch,
            setFilterStatus,
            setSelectedIds,
            handleEdit: (record: any = null) => {
                if (record) {
                    const initialAllocations: ViolationAllocationTarget[] =
                        record.project_id && record.job_order_id
                            ? [{
                                project_id: String(record.project_id),
                                site_name: String(record.project?.Property || record.site_name || 'مشروع'),
                                job_order_id: String(record.job_order_id),
                                order_number: record.job_order?.order_number || '',
                                work_item: record.job_order?.boq_budget?.work_item || '',
                                amount: Number(record.amount || 0),
                            }]
                            : [];
                    setEditingRecord({
                        ...record,
                        selected_project_ids: record.project_id ? [String(record.project_id)] : [],
                        allocations: initialAllocations,
                    });
                } else {
                    setEditingRecord({
                        date: new Date().toISOString().split('T')[0],
                        emp_name: '',
                        amount: 0,
                        is_posted: false,
                        violation_type: 'غرامة',
                        selected_project_ids: [],
                        allocations: [],
                    });
                }
                setIsEditModalOpen(true);
            },
            handleSave: () => saveMutation.mutate(editingRecord),
            handlePost: () => postMutation.mutate(selectedIds),
            handleUnpost: () => unpostMutation.mutate(selectedIds),
            handleDelete: async () => { if (confirm('تأكيد الحذف؟')) deleteMutation.mutate(selectedIds); },
            handleEmployeeSelect: (v: any) => setEditingRecord((prev: any) => ({
                ...prev,
                emp_name: v?.name || v,
                partner_id: v?.id || null,
                profession: v?.partner_type || ''
            }))
        },
        state: { selectedIds, filterStatus, isEditModalOpen, editingRecord, setIsEditModalOpen, setEditingRecord }
    };
}
