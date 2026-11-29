"use client";
import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import * as XLSX from 'xlsx';
import {
  useRequestsHandoversLogic,
  REQUEST_CATEGORIES,
  HANDOVER_CATEGORIES,
  CHECKLIST_PRESETS,
  type RecordKind,
  type ApprovalDecisionCode,
  type ChecklistItem,
  type EnrichedRequestHandover,
} from './requests_handovers_logic';
import {
  type RecordItem,
  makeItemKey,
  suggestTitle,
  summarizeItems,
  describeItems,
  approveAllItems,
} from './record_items';
import LoadingScreen from '@/components/LoadingScreen';
import ReportOfficialHeader from '@/components/ReportOfficialHeader';
import ReportContactFooter from '@/components/ReportContactFooter';
import { DocNote, DocSection, DocSignatures, DocStats, PHI_DOC_CSS } from '@/components/PrintDocument';
import TelegramAttachmentField, { AttachmentViewButton } from '@/components/TelegramAttachmentField';
import { buildDocumentFileName } from '@/lib/documentFileName';
import { printWithDocumentTitle } from '@/lib/printWithTitle';
import {
  Building2,
  Check,
  CheckCircle2,
  ClipboardCheck,
  ClipboardList,
  Clock,
  FileCheck2,
  FileSpreadsheet,
  Layers,
  Pencil,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Trash2,
  X,
  AlertTriangle,
} from 'lucide-react';

interface RequestsHandoversViewProps {
  lockedProjectId?: string;
  lockedProjectName?: string;
  embeddedInProject?: boolean;
}

function getDecisionStyle(code: ApprovalDecisionCode) {
  if (code === 'معتمد (Code A)') {
    return {
      bg: 'rgba(16, 185, 129, 0.14)',
      color: '#10b981',
      printBg: '#dcfce7',
      printColor: '#15803d',
      short: 'Code A • معتمد',
    };
  }
  if (code === 'معتمد بملاحظات (Code B)') {
    return {
      bg: 'rgba(245, 158, 11, 0.15)',
      color: '#f59e0b',
      printBg: '#fef3c7',
      printColor: '#b45309',
      short: 'Code B • بملاحظات',
    };
  }
  if (code === 'مرفوض / إعادة تسليم (Code C)') {
    return {
      bg: 'rgba(244, 63, 94, 0.15)',
      color: '#f43f5e',
      printBg: '#ffe4e6',
      printColor: '#b91c1c',
      short: 'Code C • مرفوض',
    };
  }
  return {
    bg: 'rgba(14, 165, 233, 0.14)',
    color: '#38bdf8',
    printBg: '#e0f2fe',
    printColor: '#0369a1',
    short: 'تحت الفحص',
  };
}

export default function RequestsHandoversView({
  lockedProjectId,
  lockedProjectName,
  embeddedInProject = false,
}: RequestsHandoversViewProps) {
  const logic = useRequestsHandoversLogic(lockedProjectId);
  const d = logic.data;

  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [singlePrintRec, setSinglePrintRec] = useState<EnrichedRequestHandover | null>(null);
  const [isRegisterPrintOpen, setIsRegisterPrintOpen] = useState(false);
  const [newCheckLabel, setNewCheckLabel] = useState('');
  const [boqSearch, setBoqSearch] = useState('');
  const [titleManual, setTitleManual] = useState(false);
  const [formError, setFormError] = useState('');

  const todayStr = new Date().toISOString().split('T')[0];

  const [form, setForm] = useState<{
    project_id: string;
    items: RecordItem[];
    drawing_id: string;
    jobOrderIds: string[];
    recordKind: RecordKind;
    requestCode: string;
    requestCategory: string;
    title: string;
    stage: string;
    visit_date: string;
    handoverDate: string;
    inspector_name: string;
    consultantName: string;
    clientRepName: string;
    contractorId: string;
    contractorName: string;
    locationZone: string;
    approvalCode: ApprovalDecisionCode;
    cleanNotes: string;
    photo_before_url: string | null;
    photo_after_url: string | null;
    attachmentUrl: string | null;
    checklist: ChecklistItem[];
    syncProjectAndBoqProgress: boolean;
  }>({
    project_id: lockedProjectId || '',
    items: [],
    drawing_id: '',
    jobOrderIds: [],
    recordKind: 'request',
    requestCode: '',
    requestCategory: REQUEST_CATEGORIES[0],
    title: '',
    stage: '',
    visit_date: todayStr,
    handoverDate: todayStr,
    inspector_name: '',
    consultantName: 'الاستشاري الهندسي المشرف',
    clientRepName: 'ممثل المالك',
    contractorId: '',
    contractorName: '',
    locationZone: '',
    approvalCode: 'تحت الفحص',
    cleanNotes: '',
    photo_before_url: null,
    photo_after_url: null,
    attachmentUrl: null,
    checklist: CHECKLIST_PRESETS['مباني وتشطيبات معمارية'].map((label, i) => ({
      id: `chk-${i}`,
      label,
      checked: true,
    })),
    syncProjectAndBoqProgress: true,
  });

  const openCreateModal = (kind: RecordKind) => {
    const defaultProjId =
      lockedProjectId ||
      (logic.selectedProjectId !== 'all' ? logic.selectedProjectId : d?.projects?.[0]?.id || '');
    const projObj = (d?.projects || []).find((p: any) => String(p.id) === String(defaultProjId));
    const defaultCategory = kind === 'handover' ? HANDOVER_CATEGORIES[0] : REQUEST_CATEGORIES[0];
    const code = logic.generateNextCode(kind, defaultCategory);
    const presetKey =
      kind === 'handover' ? 'تسليم ابتدائي / نهائي للعميل' : 'مباني وتشطيبات معمارية';

    setEditingId(undefined);
    setBoqSearch('');
    setTitleManual(false);
    setFormError('');
    setForm({
      project_id: String(defaultProjId || ''),
      items: [],
      drawing_id: '',
      jobOrderIds: [],
      recordKind: kind,
      requestCode: code,
      requestCategory: defaultCategory,
      title: '',
      stage: projObj?.current_stage || 'التشطيبات المعمارية',
      visit_date: todayStr,
      handoverDate: todayStr,
      inspector_name: projObj?.engineer_in_charge || 'مهندس الموقع',
      consultantName: 'الاستشاري الهندسي المشرف',
      clientRepName: projObj?.client_name || 'ممثل المالك',
      contractorId: '',
      contractorName: '',
      locationZone: projObj?.location_address || projObj?.Property || '',
      approvalCode: kind === 'handover' ? 'معتمد (Code A)' : 'تحت الفحص',
      cleanNotes: '',
      photo_before_url: null,
      photo_after_url: null,
      attachmentUrl: null,
      checklist: (CHECKLIST_PRESETS[presetKey] || []).map((label, i) => ({
        id: `chk-${Date.now()}-${i}`,
        label,
        checked: true,
      })),
      syncProjectAndBoqProgress: true,
    });
    setIsFormOpen(true);
  };

  const openEditModal = (rec: EnrichedRequestHandover) => {
    setEditingId(rec.id);
    setBoqSearch('');
    setTitleManual(true);
    setFormError('');
    setForm({
      project_id: rec.project_id,
      items: rec.items.map((i) => ({ ...i })),
      drawing_id: rec.drawing_id || '',
      jobOrderIds: [...rec.jobOrderIds],
      recordKind: rec.recordKind,
      requestCode: rec.requestCode,
      requestCategory: rec.requestCategory,
      title: rec.title,
      stage: rec.stage,
      visit_date: rec.visit_date,
      handoverDate: rec.handoverDate,
      inspector_name: rec.inspector_name,
      consultantName: rec.consultantName,
      clientRepName: rec.clientRepName,
      contractorId: rec.contractorId || '',
      contractorName: rec.contractorName,
      locationZone: rec.locationZone,
      approvalCode: rec.approvalCode,
      cleanNotes: rec.cleanNotes,
      photo_before_url: rec.photo_before_url,
      photo_after_url: rec.photo_after_url,
      attachmentUrl: rec.attachmentUrl,
      checklist:
        rec.checklist.length > 0
          ? rec.checklist
          : CHECKLIST_PRESETS['مباني وتشطيبات معمارية'].map((label, i) => ({
              id: `chk-${i}`,
              label,
              checked: true,
            })),
      syncProjectAndBoqProgress: true,
    });
    setIsFormOpen(true);
  };

  const handleProjectChangeInForm = (newProjId: string) => {
    const projObj = (d?.projects || []).find((p: any) => String(p.id) === String(newProjId));
    setBoqSearch('');
    setForm((prev) => ({
      ...prev,
      project_id: newProjId,
      items: [],
      jobOrderIds: [],
      drawing_id: '',
      stage: projObj?.current_stage || prev.stage,
      inspector_name: projObj?.engineer_in_charge || prev.inspector_name,
      locationZone: projObj?.location_address || projObj?.Property || prev.locationZone,
    }));
  };

  // بند مقايسة -> صف بنود (الكميات الافتراضية من المقايسة أو أمر الشغل)
  const buildItemFromBoq = (b: any, linkedJo?: any): RecordItem => {
    const qty = Number(b?.contract_quantity || linkedJo?.assigned_qty || 1);
    return {
      key: makeItemKey(),
      boqId: String(b.id),
      name: String(b.work_item || 'بند مقايسة'),
      unit: String(b.unit || 'مقطوعية'),
      requestedQty: qty,
      approvedQty: qty,
      completionPct: 100,
    };
  };

  // كل أوامر الشغل المربوطة ببند مقايسة في المشروع (ممكن يكون ليه أكتر من أمر شغل)
  const findLinkedJobOrders = (projectId: string, boqId: string): any[] =>
    (d?.jobOrders || []).filter(
      (j: any) => String(j.project_id) === String(projectId) && String(j.boq_budget_id) === String(boqId)
    );

  // المقاول من أوامر الشغل المحددة: لو اختلفوا بيتعرضوا كلهم في الاسم، والأول هو المختار في القائمة
  const contractorPatch = (prev: typeof form, joIds: string[]): Partial<typeof form> => {
    const seen = new Set<string>();
    const contractors: any[] = [];
    for (const id of joIds) {
      const jo = (d?.jobOrders || []).find((j: any) => String(j.id) === String(id));
      const cid = jo?.contractor_id ? String(jo.contractor_id) : '';
      if (!cid || seen.has(cid)) continue;
      seen.add(cid);
      const c = (d?.partners || []).find((p: any) => String(p.id) === cid);
      if (c) contractors.push(c);
    }
    if (contractors.length === 0) return {};
    return {
      contractorId: String(contractors[0].id),
      contractorName: contractors.map((c) => c.name).join(' + '),
    };
  };

  // تعديل مجموعة أوامر الشغل مع تحديث المقاول (add/remove)
  const withJobOrders = (prev: typeof form, joIds: string[], extra: Partial<typeof form> = {}) => {
    const unique = Array.from(new Set(joIds));
    return { ...prev, ...extra, jobOrderIds: unique, ...contractorPatch(prev, unique) };
  };

  // مع كل تغيير في البنود: العنوان التلقائي يتحدث طالما المستخدم ما كتبش عنوان بإيده
  const applyItems = (prev: typeof form, nextItems: RecordItem[], extra: Partial<typeof form> = {}) => ({
    ...prev,
    ...extra,
    items: nextItems,
    title: titleManual ? prev.title : suggestTitle(prev.recordKind, nextItems),
  });

  // أوامر الشغل اللي تتشال لما بنود معينة تتشال
  const jobOrderIdsOfBoqs = (projectId: string, boqIds: string[]) =>
    new Set(boqIds.flatMap((b) => findLinkedJobOrders(projectId, b).map((j: any) => String(j.id))));

  const toggleBoqItem = (b: any) => {
    setFormError('');
    setForm((prev) => {
      const id = String(b.id);
      if (prev.items.some((i) => i.boqId === id)) {
        // شيل البند وشيل معاه أوامر الشغل المربوطة بيه
        const drop = jobOrderIdsOfBoqs(prev.project_id, [id]);
        return withJobOrders(
          applyItems(prev, prev.items.filter((i) => i.boqId !== id)),
          prev.jobOrderIds.filter((x) => !drop.has(String(x)))
        );
      }
      const linked = findLinkedJobOrders(prev.project_id, id);
      const next = applyItems(prev, [...prev.items, buildItemFromBoq(b, linked[0])]);
      return withJobOrders(next, [...prev.jobOrderIds, ...linked.map((j: any) => String(j.id))]);
    });
  };

  const addBoqItems = (list: any[]) => {
    setFormError('');
    setForm((prev) => {
      const have = new Set(prev.items.map((i) => i.boqId).filter(Boolean) as string[]);
      const fresh = list.filter((b) => !have.has(String(b.id)));
      if (!fresh.length) return prev;
      const add = fresh.map((b) => buildItemFromBoq(b, findLinkedJobOrders(prev.project_id, String(b.id))[0]));
      const linkedIds = fresh.flatMap((b) =>
        findLinkedJobOrders(prev.project_id, String(b.id)).map((j: any) => String(j.id))
      );
      return withJobOrders(applyItems(prev, [...prev.items, ...add]), [...prev.jobOrderIds, ...linkedIds]);
    });
  };

  const addManualItem = () => {
    setFormError('');
    setForm((prev) =>
      applyItems(prev, [
        ...prev.items,
        { key: makeItemKey(), boqId: null, name: '', unit: 'مقطوعية', requestedQty: 1, approvedQty: 1, completionPct: 100 },
      ])
    );
  };

  const updateItem = (key: string, patch: Partial<RecordItem>) => {
    setForm((prev) => ({
      ...prev,
      items: prev.items.map((i) => (i.key === key ? { ...i, ...patch } : i)),
      title:
        titleManual || !('name' in patch)
          ? prev.title
          : suggestTitle(
              prev.recordKind,
              prev.items.map((i) => (i.key === key ? { ...i, ...patch } : i)).filter((i) => i.name.trim())
            ),
    }));
  };

  const removeItem = (key: string) => {
    setForm((prev) => {
      const gone = prev.items.find((i) => i.key === key);
      const next = applyItems(prev, prev.items.filter((i) => i.key !== key));
      if (!gone?.boqId) return next;
      const drop = jobOrderIdsOfBoqs(prev.project_id, [gone.boqId]);
      return withJobOrders(next, prev.jobOrderIds.filter((x) => !drop.has(String(x))));
    });
  };

  const clearAllItems = () => {
    setForm((prev) => {
      const drop = jobOrderIdsOfBoqs(
        prev.project_id,
        prev.items.map((i) => i.boqId).filter(Boolean) as string[]
      );
      return withJobOrders(applyItems(prev, []), prev.jobOrderIds.filter((x) => !drop.has(String(x))));
    });
  };

  // تحديد/إلغاء أمر شغل يدوياً. تحديد أمر شغل مربوط ببند مش موجود بيضيف البند
  const toggleJobOrder = (j: any) => {
    const id = String(j.id);
    setForm((prev) => {
      if (prev.jobOrderIds.includes(id)) {
        return withJobOrders(prev, prev.jobOrderIds.filter((x) => x !== id));
      }
      const boqId = j.boq_budget_id ? String(j.boq_budget_id) : '';
      const boqObj = boqId ? (d?.boqItems || []).find((b: any) => String(b.id) === boqId) : null;
      const base =
        boqObj && !prev.items.some((i) => i.boqId === boqId)
          ? applyItems(prev, [...prev.items, buildItemFromBoq(boqObj, j)])
          : prev;
      return withJobOrders(base, [...prev.jobOrderIds, id]);
    });
  };

  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    const blank = form.items.findIndex((i) => !i.name.trim());
    if (blank !== -1) {
      setFormError(`اكتب اسم البند رقم ${blank + 1} أو احذفه قبل الحفظ`);
      return;
    }
    setFormError('');
    const ok = await logic.saveRecord({
      id: editingId,
      ...form,
    });
    if (ok) {
      setIsFormOpen(false);
    }
  };

  const exportToExcel = () => {
    if (!d) return;
    const rows = d.filteredRecords.map((r) => ({
      'رقم الركوست / المحضر': r.requestCode,
      'النوع': r.recordKind === 'handover' ? 'محضر تسليم' : 'ركوست فحص واستلام',
      'التصنيف الهندسي': r.requestCategory,
      'المشروع / الفيلا': r.project_name,
      'النموذج': r.unit_type,
      'بند المقايسة (BOQ)': r.boq_item_name,
      'عدد البنود': r.items.length || 1,
      'تفصيل البنود': r.items.length ? describeItems(r.items) : '---',
      'أمر الشغل': r.jobOrderNumber,
      'الموضوع / البيان': r.title,
      'المرحلة الهندسية': r.stage,
      'المقاول المنفذ': r.contractorName,
      'مهندس الموقع': r.inspector_name,
      'المهندس الاستشاري': r.consultantName,
      'تاريخ التقديم': r.visit_date,
      'تاريخ التسليم / الفحص': r.handoverDate,
      'الكمية المطلوبة': r.requestedQty,
      'الكمية المعتمدة': r.approvedQty,
      'الوحدة': r.unit,
      'نسبة الإنجاز %': r.completionPct,
      'بنود الفحص المطابقة': `${r.checklist.filter((c) => c.checked).length}/${r.checklist.length}`,
      'القرار الهندسي (Approval Code)': r.approvalCode,
      'ملاحظات وتوصيات الاستشاري': r.cleanNotes || '---',
    }));
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(rows);
    ws['!dir'] = 'rtl';
    XLSX.utils.book_append_sheet(wb, ws, 'الركوستات_والتسليمات');
    const { fileName } = buildDocumentFileName({
      docType: 'سجل_الركوستات_والتسليمات_الهندسية',
      prefix: 'WIR-HND',
      subject: lockedProjectName || 'جميع_المشاريع',
      seedParts: [rows.length],
      ext: 'xlsx',
    });
    XLSX.writeFile(wb, fileName);
  };

  if (logic.isLoading || !d) {
    return <LoadingScreen message="جاري تحميل سجل الركوستات والتسليمات الهندسية للمشاريع..." fullScreen={false} />;
  }

  const s = d.stats;
  const projectBoqs = (d.boqItems || []).filter(
    (b: any) => String(b.project_id) === String(form.project_id)
  );
  const selectedBoqIds = new Set(form.items.map((i) => i.boqId).filter(Boolean) as string[]);
  const boqQ = boqSearch.trim().toLowerCase();
  const filteredBoqs = boqQ
    ? projectBoqs.filter((b: any) => String(b.work_item || '').toLowerCase().includes(boqQ))
    : projectBoqs;
  const itemsTotals = summarizeItems(form.items);
  const projectJobOrders = (d.jobOrders || []).filter(
    (j: any) => String(j.project_id) === String(form.project_id)
  );
  const projectDrawings = (d.drawings || []).filter(
    (dr: any) => String(dr.project_id) === String(form.project_id)
  );
  const contractorsList = (d.partners || []).filter(
    (p: any) => p.partner_type !== 'عميل'
  );

  return (
    <div style={{ direction: 'rtl', display: 'flex', flexDirection: 'column', gap: '1.15rem' }}>
      <style>{`
        .rh-kpi-grid {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(12.5rem, 1fr));
          gap: 0.85rem;
        }
        .rh-kpi-card {
          background: var(--surface-card);
          border-radius: 16px;
          padding: 1rem 1.15rem;
          box-shadow: var(--shadow-ambient);
          display: flex;
          flex-direction: column;
          gap: 0.25rem;
        }
        .rh-kpi-card small {
          font-size: var(--fs-xs);
          font-weight: 800;
          color: var(--text-secondary);
        }
        .rh-kpi-card strong {
          font-size: var(--fs-xl);
          font-weight: 900;
          font-variant-numeric: tabular-nums;
        }
        .rh-kpi-card span {
          font-size: 0.72rem;
          font-weight: 700;
          color: var(--text-muted);
        }
        .rh-card {
          background: var(--surface-card);
          border-radius: 18px;
          padding: 1.15rem 1.25rem;
          box-shadow: var(--shadow-ambient);
        }
        .rh-input {
          width: 100%;
          padding: 0.58rem 0.75rem;
          border-radius: 11px;
          background: var(--surface-sunken);
          border: 1px solid var(--control-edge, rgba(148, 163, 184, 0.18));
          color: var(--text-primary);
          font-weight: 700;
          font-size: var(--fs-sm);
          outline: none;
        }
        .rh-input option {
          background: var(--surface-card);
          color: var(--text-primary);
        }
        .rh-label {
          display: block;
          font-size: var(--fs-xs);
          font-weight: 800;
          color: var(--text-secondary);
          margin-bottom: 0.3rem;
        }
        .rh-table {
          width: 100%;
          min-width: 64rem;
          border-collapse: collapse;
          text-align: center;
        }
        .rh-table th {
          background: var(--table-head-bg);
          color: var(--text-secondary);
          padding: 0.75rem 0.55rem;
          font-size: var(--fs-xs);
          font-weight: 900;
          border-bottom: 1px solid var(--table-zebra-bg);
          white-space: nowrap;
        }
        .rh-table td {
          padding: 0.75rem 0.55rem;
          font-size: var(--fs-xs);
          font-weight: 700;
          color: var(--text-primary);
          border-bottom: 1px solid var(--table-zebra-bg);
          vertical-align: middle;
        }
        .rh-table tbody tr:hover {
          background: var(--table-row-hover);
        }
        .rh-btn {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 0.45rem;
          padding: 0.6rem 1.05rem;
          border-radius: 11px;
          border: none;
          font-weight: 900;
          font-size: var(--fs-xs);
          cursor: pointer;
          transition: 0.18s;
          white-space: nowrap;
        }
        .rh-modal-body {
          flex: 1;
          min-height: 0;
          overflow-y: auto;
          padding: 1rem 1.5rem;
          display: flex;
          flex-direction: column;
          gap: 0.9rem;
        }
        .rh-modal-foot {
          flex-shrink: 0;
          display: flex;
          align-items: center;
          gap: 0.6rem;
          padding: 0.8rem 1.5rem;
          border-top: 1px solid var(--table-zebra-bg);
          background: var(--surface-card);
        }
        .rh-foot-info {
          flex: 1;
          font-size: var(--fs-xs);
          font-weight: 700;
          color: var(--text-muted);
        }
        .rh-sec {
          background: var(--surface-sunken);
          border-radius: 16px;
          padding: 0.95rem 1.05rem;
          display: flex;
          flex-direction: column;
          gap: 0.75rem;
        }
        .rh-sec-head {
          display: flex;
          align-items: center;
          gap: 0.55rem;
        }
        .rh-sec-head strong {
          font-size: var(--fs-sm);
          font-weight: 900;
          color: var(--text-primary);
        }
        .rh-num {
          width: 1.45rem;
          height: 1.45rem;
          border-radius: 50%;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          background: #ea580c;
          color: #fff;
          font-size: 0.72rem;
          font-weight: 900;
          flex-shrink: 0;
        }
        .rh-count {
          margin-inline-start: auto;
          display: inline-flex;
          align-items: center;
          gap: 0.3rem;
          padding: 2px 9px;
          border-radius: 999px;
          background: var(--accent-soft-bg);
          color: var(--accent-ink);
          font-size: 0.7rem;
          font-weight: 900;
        }
        .rh-empty {
          padding: 0.9rem;
          text-align: center;
          font-size: var(--fs-xs);
          font-weight: 700;
          color: var(--text-muted);
          border: 1px dashed var(--control-edge, rgba(148, 163, 184, 0.3));
          border-radius: 12px;
          line-height: 1.8;
        }
        .rh-items-grid {
          display: grid;
          grid-template-columns: minmax(0, 0.9fr) minmax(0, 1.5fr);
          gap: 0.8rem;
          align-items: start;
        }
        @media (max-width: 52rem) {
          .rh-items-grid {
            grid-template-columns: minmax(0, 1fr);
          }
          .rh-modal-body {
            padding: 0.85rem 0.9rem;
          }
        }
        .rh-picker {
          display: flex;
          flex-direction: column;
          gap: 0.5rem;
          min-width: 0;
        }
        .rh-picker-bar {
          display: flex;
          gap: 0.4rem;
          align-items: center;
          flex-wrap: wrap;
        }
        .rh-search {
          flex: 1;
          min-width: 9rem;
          display: flex;
          align-items: center;
          gap: 0.4rem;
          background: var(--surface-card);
          border: 1px solid var(--control-edge, rgba(148, 163, 184, 0.18));
          border-radius: 11px;
          padding: 0 0.6rem;
          color: var(--text-muted);
        }
        .rh-search input {
          flex: 1;
          min-width: 0;
          border: none;
          background: transparent;
          outline: none;
          color: var(--text-primary);
          font-weight: 700;
          font-size: var(--fs-xs);
          padding: 0.5rem 0;
        }
        .rh-picker-list {
          max-height: 19rem;
          overflow-y: auto;
          display: flex;
          flex-direction: column;
          gap: 0.3rem;
        }
        .rh-pick {
          display: flex;
          align-items: center;
          gap: 0.5rem;
          padding: 0.45rem 0.6rem;
          background: var(--surface-card);
          border: 1px solid transparent;
          border-radius: 10px;
          cursor: pointer;
          font-size: var(--fs-xs);
          font-weight: 700;
        }
        .rh-pick:hover {
          border-color: var(--control-edge, rgba(148, 163, 184, 0.3));
        }
        .rh-pick.is-on {
          border-color: #ea580c;
          background: var(--accent-soft-bg);
        }
        .rh-pick-name {
          flex: 1;
          min-width: 0;
          line-height: 1.5;
        }
        .rh-pick-meta {
          color: var(--text-muted);
          font-size: 0.68rem;
          white-space: nowrap;
          font-variant-numeric: tabular-nums;
        }
        .rh-jo {
          margin-top: 0.85rem;
          padding-top: 0.75rem;
          border-top: 1px dashed var(--control-edge, rgba(148, 163, 184, 0.3));
          display: flex;
          flex-direction: column;
          gap: 0.5rem;
        }
        .rh-jo-head {
          display: flex;
          align-items: center;
          gap: 0.5rem;
          flex-wrap: wrap;
          font-size: var(--fs-xs);
        }
        .rh-jo-head small {
          color: var(--text-muted);
          font-weight: 700;
        }
        .rh-jo-list {
          display: grid;
          grid-template-columns: repeat(auto-fill, minmax(17rem, 1fr));
          gap: 0.3rem;
          max-height: 11rem;
          overflow-y: auto;
        }
        .rh-jo-pick em,
        .rh-jo-pick small {
          font-style: normal;
          font-weight: 700;
          color: var(--text-secondary);
        }
        .rh-selected {
          display: flex;
          flex-direction: column;
          gap: 0.5rem;
          min-width: 0;
        }
        .rh-sel-wrap {
          overflow-x: auto;
          border-radius: 12px;
          background: var(--surface-card);
        }
        .rh-sel-table {
          width: 100%;
          min-width: 34rem;
          border-collapse: collapse;
          text-align: center;
        }
        .rh-sel-table th {
          background: var(--table-head-bg);
          color: var(--text-secondary);
          font-size: 0.7rem;
          font-weight: 900;
          padding: 0.5rem 0.35rem;
          white-space: nowrap;
        }
        .rh-sel-table td {
          padding: 0.3rem;
          border-top: 1px solid var(--table-zebra-bg);
          font-size: var(--fs-xs);
          font-weight: 700;
          vertical-align: middle;
        }
        .rh-sel-table tfoot td {
          background: var(--table-head-bg);
          font-weight: 900;
          padding: 0.5rem 0.35rem;
          font-variant-numeric: tabular-nums;
        }
        .rh-item-name {
          display: block;
          max-width: 16rem;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
          padding: 0 0.3rem;
        }
        .rh-cell {
          width: 100%;
          padding: 0.35rem 0.4rem;
          border-radius: 8px;
          background: var(--surface-sunken);
          border: 1px solid transparent;
          color: var(--text-primary);
          font-weight: 700;
          font-size: var(--fs-xs);
          text-align: center;
          outline: none;
          font-variant-numeric: tabular-nums;
        }
        .rh-cell:focus {
          border-color: #ea580c;
        }
        .rh-cell.is-warn {
          border-color: #f59e0b;
          background: rgba(245, 158, 11, 0.12);
        }
        .rh-sel-actions {
          display: flex;
          gap: 0.4rem;
          flex-wrap: wrap;
        }
        .rh-btn-soft {
          background: var(--surface-card);
          color: var(--text-secondary);
          padding: 0.42rem 0.75rem;
        }
        .rh-btn-soft:disabled {
          opacity: 0.5;
          cursor: not-allowed;
        }
        .rh-btn-danger {
          color: #f43f5e;
        }
        .rh-icon-btn {
          background: transparent;
          border: none;
          color: #f43f5e;
          cursor: pointer;
          padding: 4px;
          border-radius: 8px;
          display: inline-flex;
        }
        .rh-icon-btn:hover {
          background: rgba(244, 63, 94, 0.12);
        }
        .rh-chip {
          display: inline-block;
          max-width: 9rem;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
          padding: 1px 7px;
          border-radius: 999px;
          background: var(--accent-soft-bg);
          color: var(--accent-ink);
          font-size: 0.64rem;
          font-weight: 800;
        }
        .rh-chip-count {
          background: #ea580c;
          color: #fff;
        }
        @media (max-width: 40rem) {
          .rh-sel-table { min-width: 0; }
          .rh-sel-table,
          .rh-sel-table tbody,
          .rh-sel-table tfoot { display: block; width: 100%; }
          .rh-sel-table thead { display: none; }
          .rh-sel-table tbody tr,
          .rh-sel-table tfoot tr {
            display: grid;
            grid-template-columns: repeat(4, minmax(0, 1fr));
            gap: 0.3rem 0.4rem;
            position: relative;
            padding: 0.55rem 0.5rem;
            border-top: 1px solid var(--table-zebra-bg);
          }
          .rh-sel-table td { display: block; border: none; padding: 0; }
          .rh-sel-table td[data-label]::before {
            content: attr(data-label);
            display: block;
            font-size: 0.6rem;
            font-weight: 800;
            color: var(--text-muted);
            margin-bottom: 2px;
          }
          .rh-sel-table .rh-c-idx { display: none; }
          .rh-sel-table .rh-c-name { grid-column: 1 / -1; padding-inline-end: 2.2rem; }
          .rh-sel-table .rh-c-del { position: absolute; top: 0.4rem; left: 0.4rem; }
          .rh-sel-table tfoot td.rh-c-del { display: none; }
          .rh-item-name { max-width: none; white-space: normal; }
        }
      `}</style>

      {/* 1. بطاقات المؤشرات السريعة للركوستات والتسليمات */}
      <div className="rh-kpi-grid no-print">
        <div className="rh-kpi-card">
          <small>إجمالي الركوستات والتسليمات</small>
          <strong style={{ color: 'var(--accent-ink)' }}>{s.totalCount}</strong>
          <span>
            ركوستات فحص (IR/WIR/MIR): {s.requestsCount} • محاضر تسليم: {s.handoversCount}
          </span>
        </div>
        <div className="rh-kpi-card">
          <small>معتمد بدون ملاحظات (Code A)</small>
          <strong style={{ color: 'var(--status-positive, #10b981)' }}>{s.approvedACount}</strong>
          <span>مستوفي للمواصفات والشوب دروينج وجاهز للمستخلص</span>
        </div>
        <div className="rh-kpi-card">
          <small>معتمد بملاحظات (Code B)</small>
          <strong style={{ color: 'var(--status-warning, #f59e0b)' }}>{s.approvedBCount}</strong>
          <span>يُسمح باستكمال المرحلة مع استيفاء الملاحظات</span>
        </div>
        <div className="rh-kpi-card">
          <small>تحت الفحص / مرفوض (Code C)</small>
          <strong style={{ color: s.rejectedCCount > 0 ? 'var(--status-negative, #f43f5e)' : '#38bdf8' }}>
            {s.pendingCount} فحص / {s.rejectedCCount} مرفوض
          </strong>
          <span>{(s.totalCount || 0) === 0 ? 'لا توجد طلبات مقيّمة بعد' : `نسبة الاعتماد الهندسي: ${s.firstTimeApprovalRate}%`}</span>
        </div>
      </div>

      {/* 2. شريط ملخص المشاريع السريع (يظهر في الصفحة العامة للتبديل بين الفلل بضغطة واحدة) */}
      {!lockedProjectId && d.projectStats.length > 0 && (
        <div className="rh-card no-print" style={{ padding: '0.9rem 1.1rem' }}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '0.5rem',
              marginBottom: '0.65rem',
            }}
          >
            <strong style={{ fontSize: 'var(--fs-sm)', color: 'var(--text-primary)' }}>
              المشاريع والفلل المربوطة بالركوستات والتسليمات (اضغط على الفيلا لعرض ركوستاتها وتسليماتها)
            </strong>
            {logic.selectedProjectId !== 'all' && (
              <button
                type="button"
                onClick={() => logic.setSelectedProjectId('all')}
                className="rh-btn"
                style={{ background: 'var(--surface-sunken)', color: 'var(--accent-ink)', padding: '0.35rem 0.8rem' }}
              >
                عرض جميع المشاريع ({d.allRecords.length})
              </button>
            )}
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
            {d.projectStats.map((ps: any) => {
              const active = String(logic.selectedProjectId) === String(ps.id);
              return (
                <button
                  key={ps.id}
                  type="button"
                  onClick={() => logic.setSelectedProjectId(active ? 'all' : ps.id)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.5rem',
                    padding: '0.5rem 0.9rem',
                    borderRadius: '12px',
                    border: active
                      ? '1.5px solid #ea580c'
                      : '1px solid var(--control-edge, rgba(148, 163, 184, 0.18))',
                    background: active ? 'var(--accent-soft-bg)' : 'var(--surface-sunken)',
                    color: active ? 'var(--accent-ink)' : 'var(--text-primary)',
                    fontWeight: 900,
                    fontSize: 'var(--fs-xs)',
                    cursor: 'pointer',
                  }}
                >
                  <Building2 size={14} />
                  <span>{ps.name}</span>
                  <span
                    style={{
                      background: 'var(--surface-card)',
                      padding: '1px 7px',
                      borderRadius: '999px',
                      fontSize: '0.68rem',
                      color: ps.total > 0 ? 'var(--status-positive, #10b981)' : 'var(--text-muted)',
                    }}
                  >
                    {ps.requests} ركوست • {ps.handovers} تسليم
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* 3. شريط الإجراءات والفلاتر */}
      <div className="rh-card no-print" style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
            <button
              type="button"
              className="rh-btn"
              onClick={() => openCreateModal('request')}
              style={{ background: '#0284c7', color: '#ffffff', boxShadow: '0 4px 12px rgba(2, 132, 199, 0.28)' }}
            >
              <Plus size={15} />
              <span>إضافة ركوست استلام أعمال / خامات (WIR / MIR / IR)</span>
            </button>
            <button
              type="button"
              className="rh-btn"
              onClick={() => openCreateModal('handover')}
              style={{ background: '#ea580c', color: '#ffffff', boxShadow: '0 4px 12px rgba(234, 88, 12, 0.28)' }}
            >
              <FileCheck2 size={15} />
              <span>إضافة محضر تسليم (بند / مقاول / تسليم عميل)</span>
            </button>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
            <button
              type="button"
              className="rh-btn"
              onClick={() => setIsRegisterPrintOpen(true)}
              style={{ background: 'var(--surface-sunken)', color: 'var(--text-primary)' }}
            >
              <Printer size={15} />
              <span>طباعة كشف الركوستات والتسليمات (PDF)</span>
            </button>
            <button
              type="button"
              className="rh-btn"
              onClick={exportToExcel}
              style={{ background: 'rgba(16, 185, 129, 0.15)', color: '#10b981' }}
            >
              <FileSpreadsheet size={15} />
              <span>تصدير Excel</span>
            </button>
            <button
              type="button"
              className="rh-btn"
              onClick={() => logic.refetch()}
              style={{ background: 'var(--surface-sunken)', color: 'var(--text-secondary)' }}
            >
              <RefreshCw size={14} />
            </button>
          </div>
        </div>

        {/* صف الفلترة والبحث */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(12rem, 1fr))',
            gap: '0.65rem',
            alignItems: 'end',
          }}
        >
          <div>
            <label className="rh-label">بحث برقم الركوست أو البند أو المقاول</label>
            <div style={{ position: 'relative' }}>
              <input
                type="text"
                className="rh-input"
                placeholder="مثال: WIR-2026 أو معجون أو فيلا 658..."
                value={logic.searchQuery}
                onChange={(e) => logic.setSearchQuery(e.target.value)}
              />
            </div>
          </div>

          {!lockedProjectId && (
            <div>
              <label className="rh-label">المشروع / الفيلا</label>
              <select
                className="rh-input"
                value={logic.selectedProjectId}
                onChange={(e) => logic.setSelectedProjectId(e.target.value)}
              >
                <option value="all">جميع المشاريع ({d.projects.length})</option>
                {d.projects.map((p: any) => (
                  <option key={p.id} value={p.id}>
                    {p.Property || p.project_name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="rh-label">نوع المستند</label>
            <select
              className="rh-input"
              value={logic.kindFilter}
              onChange={(e) => logic.setKindFilter(e.target.value as any)}
            >
              <option value="all">الكل (ركوستات + تسليمات)</option>
              <option value="request">ركوستات الفحص والاستلام (WIR / MIR / CPR / IR)</option>
              <option value="handover">محاضر التسليم والاستلام (Handovers)</option>
            </select>
          </div>

          <div>
            <label className="rh-label">القرار الهندسي (Approval Code)</label>
            <select
              className="rh-input"
              value={logic.decisionFilter}
              onChange={(e) => logic.setDecisionFilter(e.target.value as any)}
            >
              <option value="all">جميع الحالات</option>
              <option value="تحت الفحص">تحت الفحص والمعاينة</option>
              <option value="معتمد (Code A)">معتمد بدون ملاحظات (Code A)</option>
              <option value="معتمد بملاحظات (Code B)">معتمد بملاحظات (Code B)</option>
              <option value="مرفوض / إعادة تسليم (Code C)">مرفوض / إعادة تسليم (Code C)</option>
            </select>
          </div>
        </div>
      </div>

      {/* 4. جدول الركوستات والتسليمات الهندسية */}
      <div className="rh-card" style={{ overflowX: 'auto' }}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: '0.85rem',
            flexWrap: 'wrap',
            gap: '0.5rem',
          }}
        >
          <h3 style={{ margin: 0, fontSize: 'var(--fs-md)', fontWeight: 900, color: 'var(--text-primary)' }}>
            سجل الركوستات ومحاضر التسليمات الهندسية المربوطة بالمشاريع ({d.filteredRecords.length})
          </h3>
        </div>

        {d.filteredRecords.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '2.5rem 1rem', color: 'var(--text-muted)' }}>
            <ClipboardCheck size={38} style={{ opacity: 0.45, marginBottom: '0.5rem' }} />
            <div style={{ fontWeight: 900, fontSize: 'var(--fs-md)', color: 'var(--text-secondary)' }}>
              لا توجد ركوستات أو محاضر تسليم مسجلة ضمن هذا الفلتر حالياً
            </div>
            <div style={{ fontSize: 'var(--fs-xs)', marginTop: '0.3rem' }}>
              اضغط على «إضافة ركوست استلام أعمال» أو «إضافة محضر تسليم» لربط أول ركوست بالمشروع وبنود المقايسة
            </div>
          </div>
        ) : (
          <table className="rh-table">
            <thead>
              <tr>
                <th>رقم المستند</th>
                <th>النوع والتصنيف</th>
                {!lockedProjectId && <th>المشروع / الفيلا</th>}
                <th style={{ textAlign: 'right' }}>الموضوع وبند المقايسة (BOQ)</th>
                <th>أمر الشغل والمقاول</th>
                <th>الكمية والإنجاز</th>
                <th>فحص المطابقة</th>
                <th>مهندس الموقع / الاستشاري</th>
                <th>التاريخ</th>
                <th>القرار الهندسي (اعتماد سريع)</th>
                <th>مرفقات</th>
                <th>إجراءات</th>
              </tr>
            </thead>
            <tbody>
              {d.filteredRecords.map((rec) => {
                const decStyle = getDecisionStyle(rec.approvalCode);
                const passedChecks = rec.checklist.filter((c) => c.checked).length;
                return (
                  <tr key={rec.id}>
                    <td style={{ fontWeight: 900, color: 'var(--accent-ink)', whiteSpace: 'nowrap' }}>
                      <div>{rec.requestCode}</div>
                    </td>
                    <td>
                      <span
                        style={{
                          display: 'inline-block',
                          padding: '2px 8px',
                          borderRadius: '999px',
                          fontSize: '0.68rem',
                          fontWeight: 900,
                          background:
                            rec.recordKind === 'handover'
                              ? 'rgba(234, 88, 12, 0.14)'
                              : 'rgba(2, 132, 199, 0.14)',
                          color: rec.recordKind === 'handover' ? '#ea580c' : '#38bdf8',
                        }}
                      >
                        {rec.recordKind === 'handover' ? 'محضر تسليم' : 'ركوست استلام'}
                      </span>
                      <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)', marginTop: '2px' }}>
                        {rec.requestCategory}
                      </div>
                    </td>
                    {!lockedProjectId && (
                      <td style={{ fontWeight: 900 }}>
                        <div>{rec.project_name}</div>
                        <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>{rec.stage}</div>
                      </td>
                    )}
                    <td style={{ textAlign: 'right', maxWidth: '17rem' }}>
                      <div style={{ fontWeight: 900 }}>{rec.title}</div>
                      {rec.items.length > 1 ? (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '3px', marginTop: '3px' }}>
                          <span className="rh-chip rh-chip-count">{rec.items.length} بنود</span>
                          {rec.items.slice(0, 2).map((it) => (
                            <span key={it.key} className="rh-chip" title={it.name}>
                              {it.name}
                            </span>
                          ))}
                          {rec.items.length > 2 && (
                            <span className="rh-chip" title={rec.items.slice(2).map((it) => it.name).join(' | ')}>
                              +{rec.items.length - 2}
                            </span>
                          )}
                        </div>
                      ) : (
                        <div style={{ fontSize: '0.68rem', color: 'var(--accent-ink)' }}>
                          بند: {rec.boq_item_name}
                        </div>
                      )}
                      {rec.cleanNotes && (
                        <div
                          style={{
                            fontSize: '0.66rem',
                            color: 'var(--text-muted)',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {rec.cleanNotes}
                        </div>
                      )}
                    </td>
                    <td>
                      <div style={{ fontWeight: 800 }}>{rec.contractorName}</div>
                      {rec.jobOrderNumber !== '---' && (
                        <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>
                          أمر شغل: {rec.jobOrderNumber}
                        </div>
                      )}
                    </td>
                    <td>
                      <div style={{ fontWeight: 900 }}>
                        {rec.approvedQty} / {rec.requestedQty} {rec.unit}
                      </div>
                      <div style={{ fontSize: '0.68rem', color: 'var(--status-positive, #10b981)' }}>
                        إنجاز: {rec.completionPct}%
                      </div>
                    </td>
                    <td>
                      <span
                        style={{
                          padding: '2px 8px',
                          borderRadius: '8px',
                          background: 'var(--surface-sunken)',
                          fontWeight: 900,
                          fontSize: '0.7rem',
                          color:
                            rec.checklist.length > 0 && passedChecks === rec.checklist.length
                              ? '#10b981'
                              : 'var(--text-secondary)',
                        }}
                      >
                        {rec.checklist.length > 0 ? `${passedChecks}/${rec.checklist.length} مطابق` : '---'}
                      </span>
                    </td>
                    <td>
                      <div style={{ fontWeight: 800 }}>{rec.inspector_name}</div>
                      <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>
                        استشاري: {rec.consultantName}
                      </div>
                    </td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      <div>{rec.visit_date}</div>
                      {rec.handoverDate && rec.handoverDate !== rec.visit_date && (
                        <div style={{ fontSize: '0.66rem', color: 'var(--text-muted)' }}>
                          تسليم: {rec.handoverDate}
                        </div>
                      )}
                    </td>
                    <td>
                      <span
                        style={{
                          display: 'inline-block',
                          padding: '3px 9px',
                          borderRadius: '999px',
                          background: decStyle.bg,
                          color: decStyle.color,
                          fontWeight: 900,
                          fontSize: '0.7rem',
                          marginBottom: '4px',
                        }}
                      >
                        {decStyle.short}
                      </span>
                      <div style={{ display: 'flex', justifyContent: 'center', gap: '3px' }}>
                        {(
                          [
                            { code: 'معتمد (Code A)', label: 'A', col: '#10b981' },
                            { code: 'معتمد بملاحظات (Code B)', label: 'B', col: '#f59e0b' },
                            { code: 'مرفوض / إعادة تسليم (Code C)', label: 'C', col: '#f43f5e' },
                          ] as { code: ApprovalDecisionCode; label: string; col: string }[]
                        ).map((btn) => (
                          <button
                            key={btn.label}
                            type="button"
                            title={`تحويل سريع إلى ${btn.code}`}
                            disabled={logic.isSaving || rec.approvalCode === btn.code}
                            onClick={() => logic.quickUpdateDecision(rec, btn.code)}
                            style={{
                              width: '22px',
                              height: '20px',
                              borderRadius: '5px',
                              border: `1px solid ${btn.col}`,
                              background: rec.approvalCode === btn.code ? btn.col : 'transparent',
                              color: rec.approvalCode === btn.code ? '#fff' : btn.col,
                              fontWeight: 900,
                              fontSize: '0.65rem',
                              cursor: 'pointer',
                            }}
                          >
                            {btn.label}
                          </button>
                        ))}
                      </div>
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: '4px', justifyContent: 'center', flexWrap: 'wrap' }}>
                        {rec.attachmentUrl && <AttachmentViewButton url={rec.attachmentUrl} label="مرفق" />}
                        {rec.photo_before_url && <AttachmentViewButton url={rec.photo_before_url} label="قبل" />}
                        {rec.photo_after_url && <AttachmentViewButton url={rec.photo_after_url} label="بعد" />}
                        {!rec.attachmentUrl && !rec.photo_before_url && !rec.photo_after_url && (
                          <span style={{ color: 'var(--text-muted)', fontSize: '0.68rem' }}>---</span>
                        )}
                      </div>
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: '4px', justifyContent: 'center' }}>
                        <button
                          type="button"
                          title="طباعة نموذج الركوست / محضر التسليم الرسمي"
                          onClick={() => setSinglePrintRec(rec)}
                          style={{
                            padding: '5px 7px',
                            borderRadius: '8px',
                            border: 'none',
                            background: 'var(--accent-soft-bg)',
                            color: 'var(--accent-ink)',
                            cursor: 'pointer',
                          }}
                        >
                          <Printer size={14} />
                        </button>
                        <button
                          type="button"
                          title="تعديل"
                          onClick={() => openEditModal(rec)}
                          style={{
                            padding: '5px 7px',
                            borderRadius: '8px',
                            border: 'none',
                            background: 'var(--surface-sunken)',
                            color: 'var(--text-primary)',
                            cursor: 'pointer',
                          }}
                        >
                          <Pencil size={14} />
                        </button>
                        <button
                          type="button"
                          title="حذف"
                          onClick={() => {
                            if (window.confirm(`هل أنت متأكد من حذف (${rec.requestCode})؟`)) {
                              logic.deleteRecord(rec.id);
                            }
                          }}
                          style={{
                            padding: '5px 7px',
                            borderRadius: '8px',
                            border: 'none',
                            background: 'rgba(244, 63, 94, 0.14)',
                            color: '#f43f5e',
                            cursor: 'pointer',
                          }}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* 5. مودال إضافة / تعديل ركوست استلام أو محضر تسليم */}
      {isFormOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            onClick={() => setIsFormOpen(false)}
            style={{
              position: 'fixed',
              inset: 0,
              zIndex: 99999,
              background: 'rgba(15, 23, 42, 0.72)',
              backdropFilter: 'blur(8px)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '1rem',
              direction: 'rtl',
            }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              style={{
                background: 'var(--surface-card)',
                color: 'var(--text-primary)',
                borderRadius: '20px',
                width: '100%',
                maxWidth: '66rem',
                maxHeight: '94vh',
                display: 'flex',
                flexDirection: 'column',
                overflow: 'hidden',
                padding: 0,
                boxShadow: '0 25px 50px -12px rgba(0,0,0,0.5)',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexShrink: 0,
                  padding: '1.1rem 1.5rem 0.85rem',
                  borderBottom: '1px solid var(--table-zebra-bg)',
                }}
              >
                <div>
                  <h3 style={{ margin: 0, fontWeight: 900, fontSize: 'var(--fs-lg)' }}>
                    {editingId
                      ? `تعديل ${form.requestCode}`
                      : form.recordKind === 'handover'
                        ? 'إصدار محضر تسليم أعمال / مرحلة جديد (Handover Certificate)'
                        : 'إصدار ركوست فحص واستلام هندسي جديد (WIR / MIR / CPR / IR)'}
                  </h3>
                  <span style={{ fontSize: 'var(--fs-xs)', color: 'var(--text-muted)' }}>
                    اختر بنداً أو أكثر من مقايسة المشروع في مستند واحد، ثم راجع الكميات والقرار
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setIsFormOpen(false)}
                  style={{
                    background: 'var(--surface-sunken)',
                    border: 'none',
                    borderRadius: '10px',
                    padding: '6px',
                    color: 'var(--text-secondary)',
                    cursor: 'pointer',
                  }}
                >
                  <X size={18} />
                </button>
              </div>

              <form onSubmit={handleSubmitForm} style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
                <div className="rh-modal-body">
                <section className="rh-sec">
                  <div className="rh-sec-head">
                    <span className="rh-num">1</span>
                    <strong>بيانات المستند</strong>
                  </div>
                {/* تبديل نوع المستند */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.6rem' }}>
                  <button
                    type="button"
                    onClick={() => {
                      const cat = REQUEST_CATEGORIES[0];
                      setForm((prev) => ({
                        ...prev,
                        recordKind: 'request',
                        requestCategory: cat,
                        requestCode: editingId ? prev.requestCode : logic.generateNextCode('request', cat),
                      }));
                    }}
                    style={{
                      padding: '0.65rem',
                      borderRadius: '12px',
                      border: form.recordKind === 'request' ? '2px solid #0284c7' : '1px solid var(--control-edge)',
                      background: form.recordKind === 'request' ? 'rgba(2, 132, 199, 0.14)' : 'var(--surface-sunken)',
                      color: form.recordKind === 'request' ? '#38bdf8' : 'var(--text-secondary)',
                      fontWeight: 900,
                      cursor: 'pointer',
                    }}
                  >
                    ركوست فحص واستلام هندسي (WIR / MIR / CPR / IR)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const cat = HANDOVER_CATEGORIES[0];
                      setForm((prev) => ({
                        ...prev,
                        recordKind: 'handover',
                        requestCategory: cat,
                        requestCode: editingId ? prev.requestCode : logic.generateNextCode('handover', cat),
                      }));
                    }}
                    style={{
                      padding: '0.65rem',
                      borderRadius: '12px',
                      border: form.recordKind === 'handover' ? '2px solid #ea580c' : '1px solid var(--control-edge)',
                      background: form.recordKind === 'handover' ? 'rgba(234, 88, 12, 0.14)' : 'var(--surface-sunken)',
                      color: form.recordKind === 'handover' ? '#ea580c' : 'var(--text-secondary)',
                      fontWeight: 900,
                      cursor: 'pointer',
                    }}
                  >
                    محضر تسليم أعمال / تسليم عميل (Handover)
                  </button>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(13rem, 1fr))', gap: '0.75rem' }}>
                  <div>
                    <label className="rh-label">المشروع / الفيلا *</label>
                    <select
                      className="rh-input"
                      required
                      disabled={Boolean(lockedProjectId)}
                      value={form.project_id}
                      onChange={(e) => handleProjectChangeInForm(e.target.value)}
                    >
                      <option value="">-- اختر المشروع --</option>
                      {d.projects.map((p: any) => (
                        <option key={p.id} value={p.id}>
                          {p.Property || p.project_name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="rh-label">التصنيف الهندسي *</label>
                    <select
                      className="rh-input"
                      value={form.requestCategory}
                      onChange={(e) => {
                        const cat = e.target.value;
                        setForm((prev) => ({
                          ...prev,
                          requestCategory: cat,
                          requestCode: editingId ? prev.requestCode : logic.generateNextCode(prev.recordKind, cat),
                        }));
                      }}
                    >
                      {(form.recordKind === 'handover' ? HANDOVER_CATEGORIES : REQUEST_CATEGORIES).map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="rh-label">رقم الركوست / المحضر</label>
                    <input
                      type="text"
                      className="rh-input"
                      value={form.requestCode}
                      onChange={(e) => setForm({ ...form, requestCode: e.target.value })}
                    />
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr', gap: '0.75rem' }}>
                  <div>
                    <label className="rh-label">عنوان وموضوع الركوست / محضر التسليم *</label>
                    <input
                      type="text"
                      required
                      className="rh-input"
                      placeholder="مثال: استلام أعمال معجون ودهانات الحوائط الداخلية للدور الأرضي..."
                      value={form.title}
                      onChange={(e) => {
                        setTitleManual(e.target.value.trim() !== '');
                        setForm({ ...form, title: e.target.value });
                      }}
                    />
                  </div>
                  <div>
                    <label className="rh-label">المرحلة الهندسية</label>
                    <input
                      type="text"
                      className="rh-input"
                      placeholder="مثال: التشطيبات المعمارية"
                      value={form.stage}
                      onChange={(e) => setForm({ ...form, stage: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="rh-label">المخطط التنفيذي (Shop Drawing)</label>
                    <select
                      className="rh-input"
                      value={form.drawing_id}
                      onChange={(e) => setForm({ ...form, drawing_id: e.target.value })}
                    >
                      <option value="">-- بدون مخطط --</option>
                      {projectDrawings.map((dr: any) => (
                        <option key={dr.id} value={dr.id}>
                          {dr.title} ({dr.version})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                </section>

                <section className="rh-sec">
                  <div className="rh-sec-head">
                    <span className="rh-num">2</span>
                    <strong>{form.recordKind === 'handover' ? 'بنود التسليم' : 'بنود الفحص والاستلام'}</strong>
                    <span className="rh-count">
                      <Layers size={12} /> {form.items.length} {form.items.length === 1 ? 'بند' : 'بنود'}
                    </span>
                  </div>

                  {!form.project_id ? (
                    <div className="rh-empty">اختر المشروع أولاً لتظهر بنود المقايسة الخاصة به.</div>
                  ) : (
                    <div className="rh-items-grid">
                      <div className="rh-picker">
                        <div className="rh-picker-bar">
                          <div className="rh-search">
                            <Search size={14} />
                            <input
                              type="text"
                              placeholder="ابحث في بنود المقايسة..."
                              value={boqSearch}
                              onChange={(e) => setBoqSearch(e.target.value)}
                            />
                          </div>
                          <button
                            type="button"
                            className="rh-btn rh-btn-soft"
                            disabled={filteredBoqs.length === 0}
                            onClick={() => addBoqItems(filteredBoqs)}
                          >
                            <Check size={13} /> تحديد الكل ({filteredBoqs.length})
                          </button>
                        </div>
                        <div className="rh-picker-list">
                          {projectBoqs.length === 0 ? (
                            <div className="rh-empty">لا توجد بنود مقايسة لهذا المشروع. يمكنك إضافة بند يدوي.</div>
                          ) : filteredBoqs.length === 0 ? (
                            <div className="rh-empty">لا توجد بنود مطابقة للبحث.</div>
                          ) : (
                            filteredBoqs.map((b: any) => {
                              const on = selectedBoqIds.has(String(b.id));
                              return (
                                <label key={b.id} className={`rh-pick${on ? ' is-on' : ''}`}>
                                  <input type="checkbox" checked={on} onChange={() => toggleBoqItem(b)} />
                                  <span className="rh-pick-name">{b.work_item}</span>
                                  <span className="rh-pick-meta">
                                    {b.contract_quantity} {b.unit || ''}
                                  </span>
                                </label>
                              );
                            })
                          )}
                        </div>
                      </div>

                      <div className="rh-selected">
                        {form.items.length === 0 ? (
                          <div className="rh-empty">
                            لم تختر أي بند بعد. اختر بنداً أو أكثر من القائمة، أو أضف بنداً يدوياً.
                            <br />
                            لو تركتها فارغة يُسجَّل المستند عاماً للمشروع.
                          </div>
                        ) : (
                          <div className="rh-sel-wrap">
                            <table className="rh-sel-table">
                              <thead>
                                <tr>
                                  <th style={{ width: '2rem' }}>#</th>
                                  <th style={{ textAlign: 'right' }}>البند</th>
                                  <th style={{ width: '5.5rem' }}>الوحدة</th>
                                  <th style={{ width: '5.5rem' }}>المقدَّم</th>
                                  <th style={{ width: '5.5rem' }}>المعتمد</th>
                                  <th style={{ width: '5rem' }}>إنجاز %</th>
                                  <th style={{ width: '2rem' }} />
                                </tr>
                              </thead>
                              <tbody>
                                {form.items.map((it, idx) => (
                                  <tr key={it.key}>
                                    <td className="rh-c-idx">{idx + 1}</td>
                                    <td className="rh-c-name" style={{ textAlign: 'right' }}>
                                      {it.boqId ? (
                                        <span className="rh-item-name" title={it.name}>
                                          {it.name}
                                        </span>
                                      ) : (
                                        <input
                                          type="text"
                                          className="rh-cell"
                                          placeholder="اسم البند اليدوي"
                                          value={it.name}
                                          onChange={(e) => updateItem(it.key, { name: e.target.value })}
                                        />
                                      )}
                                    </td>
                                    <td data-label="الوحدة">
                                      <input
                                        type="text"
                                        className="rh-cell"
                                        value={it.unit}
                                        onChange={(e) => updateItem(it.key, { unit: e.target.value })}
                                      />
                                    </td>
                                    <td data-label="المقدَّم">
                                      <input
                                        type="number"
                                        step="any"
                                        min={0}
                                        className="rh-cell"
                                        value={it.requestedQty}
                                        onChange={(e) =>
                                          updateItem(it.key, { requestedQty: Math.max(0, Number(e.target.value) || 0) })
                                        }
                                      />
                                    </td>
                                    <td data-label="المعتمد">
                                      <input
                                        type="number"
                                        step="any"
                                        min={0}
                                        className={`rh-cell${it.approvedQty > it.requestedQty ? ' is-warn' : ''}`}
                                        title={
                                          it.approvedQty > it.requestedQty
                                            ? 'الكمية المعتمدة أكبر من المقدَّمة للفحص'
                                            : undefined
                                        }
                                        value={it.approvedQty}
                                        onChange={(e) =>
                                          updateItem(it.key, { approvedQty: Math.max(0, Number(e.target.value) || 0) })
                                        }
                                      />
                                    </td>
                                    <td data-label="إنجاز %">
                                      <input
                                        type="number"
                                        min={0}
                                        max={100}
                                        className="rh-cell"
                                        value={it.completionPct}
                                        onChange={(e) =>
                                          updateItem(it.key, {
                                            completionPct: Math.min(100, Math.max(0, Number(e.target.value) || 0)),
                                          })
                                        }
                                      />
                                    </td>
                                    <td className="rh-c-del">
                                      <button
                                        type="button"
                                        className="rh-icon-btn"
                                        title="حذف البند"
                                        onClick={() => removeItem(it.key)}
                                      >
                                        <Trash2 size={14} />
                                      </button>
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                              {itemsTotals && form.items.length > 1 && (
                                <tfoot>
                                  <tr>
                                    <td className="rh-c-name" colSpan={2} style={{ textAlign: 'right' }}>
                                      الإجمالي ({form.items.length} بنود)
                                    </td>
                                    <td data-label="الوحدة">{itemsTotals.unit}</td>
                                    <td data-label="المقدَّم">{itemsTotals.requestedQty}</td>
                                    <td data-label="المعتمد">{itemsTotals.approvedQty}</td>
                                    <td data-label="إنجاز %">{itemsTotals.completionPct}%</td>
                                    <td className="rh-c-del" />
                                  </tr>
                                </tfoot>
                              )}
                            </table>
                          </div>
                        )}
                        <div className="rh-sel-actions">
                          <button type="button" className="rh-btn rh-btn-soft" onClick={addManualItem}>
                            <Plus size={13} /> بند يدوي
                          </button>
                          {form.items.length > 0 && (
                            <>
                              <button
                                type="button"
                                className="rh-btn rh-btn-soft"
                                onClick={() => setForm((prev) => ({ ...prev, items: approveAllItems(prev.items) }))}
                              >
                                <CheckCircle2 size={13} /> اعتماد كل الكميات
                              </button>
                              <button
                                type="button"
                                className="rh-btn rh-btn-soft rh-btn-danger"
                                onClick={clearAllItems}
                              >
                                مسح الكل
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  )}

                  {form.project_id && (
                    <div className="rh-jo">
                      <div className="rh-jo-head">
                        <strong>أوامر الشغل المرتبطة</strong>
                        <span className="rh-count">
                          {form.jobOrderIds.length} من {projectJobOrders.length}
                        </span>
                        <small>بتتحدد تلقائياً مع البند المربوط بيها، ويمكنك تعديلها.</small>
                      </div>
                      {projectJobOrders.length === 0 ? (
                        <div className="rh-empty">لا توجد أوامر شغل لهذا المشروع.</div>
                      ) : (
                        <div className="rh-jo-list">
                          {projectJobOrders.map((j: any) => {
                            const on = form.jobOrderIds.includes(String(j.id));
                            const linkedBoq = j.boq_budget_id
                              ? (d.boqItems || []).find((b: any) => String(b.id) === String(j.boq_budget_id))
                              : null;
                            const contractor = j.contractor_id
                              ? (d.partners || []).find((p: any) => String(p.id) === String(j.contractor_id))
                              : null;
                            return (
                              <label key={j.id} className={`rh-pick rh-jo-pick${on ? ' is-on' : ''}`}>
                                <input type="checkbox" checked={on} onChange={() => toggleJobOrder(j)} />
                                <span className="rh-pick-name">
                                  <strong>{j.order_number}</strong>
                                  {linkedBoq?.work_item ? <em> — {linkedBoq.work_item}</em> : null}
                                  {contractor?.name ? <small> · {contractor.name}</small> : null}
                                </span>
                                <span className="rh-pick-meta">
                                  {j.assigned_qty} {j.unit || ''}
                                </span>
                              </label>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </section>

                <section className="rh-sec">
                  <div className="rh-sec-head">
                    <span className="rh-num">3</span>
                    <strong>الأطراف والقرار والتواريخ</strong>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(13rem, 1fr))', gap: '0.75rem', marginBottom: '0.75rem' }}>
                    <div>
                      <label className="rh-label">المقاول المنفذ / الجهة المسلمة</label>
                      <select
                        className="rh-input"
                        value={form.contractorId}
                        onChange={(e) => {
                          const cid = e.target.value;
                          const cObj = contractorsList.find((c: any) => String(c.id) === cid);
                          setForm({ ...form, contractorId: cid, contractorName: cObj?.name || 'تنفيذ ذاتي / الشركة' });
                        }}
                      >
                        <option value="">تنفيذ ذاتي / الشركة</option>
                        {contractorsList.map((c: any) => (
                          <option key={c.id} value={c.id}>
                            {c.name} ({c.partner_type})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="rh-label">القرار الهندسي (Approval)</label>
                      <select
                        className="rh-input"
                        value={form.approvalCode}
                        onChange={(e) => setForm({ ...form, approvalCode: e.target.value as ApprovalDecisionCode })}
                      >
                        <option value="تحت الفحص">تحت الفحص والمعاينة</option>
                        <option value="معتمد (Code A)">معتمد بدون ملاحظات (Code A)</option>
                        <option value="معتمد بملاحظات (Code B)">معتمد بملاحظات (Code B)</option>
                        <option value="مرفوض / إعادة تسليم (Code C)">مرفوض / إعادة تسليم (Code C)</option>
                      </select>
                    </div>
                  </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(11rem, 1fr))', gap: '0.75rem' }}>
                  <div>
                    <label className="rh-label">مهندس الموقع (مقدم الطلب)</label>
                    <input
                      type="text"
                      className="rh-input"
                      value={form.inspector_name}
                      onChange={(e) => setForm({ ...form, inspector_name: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="rh-label">المهندس الاستشاري المستلم</label>
                    <input
                      type="text"
                      className="rh-input"
                      value={form.consultantName}
                      onChange={(e) => setForm({ ...form, consultantName: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="rh-label">ممثل المالك / العميل</label>
                    <input
                      type="text"
                      className="rh-input"
                      value={form.clientRepName}
                      onChange={(e) => setForm({ ...form, clientRepName: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="rh-label">تاريخ تقديم الركوست</label>
                    <input
                      type="date"
                      className="rh-input"
                      value={form.visit_date}
                      onChange={(e) => setForm({ ...form, visit_date: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="rh-label">تاريخ الاستلام / التسليم</label>
                    <input
                      type="date"
                      className="rh-input"
                      value={form.handoverDate}
                      onChange={(e) => setForm({ ...form, handoverDate: e.target.value })}
                    />
                  </div>
                </div>

                </section>

                {/* قائمة فحص المطابقة الهندسية Checklist */}
                <section className="rh-sec">
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      flexWrap: 'wrap',
                      gap: '0.5rem',
                      marginBottom: '0.6rem',
                    }}
                  >
                    <div className="rh-sec-head" style={{ margin: 0 }}>
                      <span className="rh-num">4</span>
                      <strong>قائمة فحص المطابقة الهندسية والجودة (Inspection &amp; Handover Checklist)</strong>
                    </div>
                    <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                      {Object.keys(CHECKLIST_PRESETS).map((presetName) => (
                        <button
                          key={presetName}
                          type="button"
                          onClick={() =>
                            setForm((prev) => ({
                              ...prev,
                              checklist: CHECKLIST_PRESETS[presetName].map((label, i) => ({
                                id: `chk-${Date.now()}-${i}`,
                                label,
                                checked: true,
                              })),
                            }))
                          }
                          style={{
                            padding: '2px 8px',
                            borderRadius: '8px',
                            border: '1px solid var(--control-edge)',
                            background: 'var(--surface-card)',
                            color: 'var(--text-secondary)',
                            fontSize: '0.68rem',
                            fontWeight: 800,
                            cursor: 'pointer',
                          }}
                        >
                          قالب: {presetName}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', marginBottom: '0.5rem' }}>
                    {form.checklist.map((item, idx) => (
                      <div
                        key={item.id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '0.5rem',
                          background: 'var(--surface-card)',
                          padding: '0.35rem 0.65rem',
                          borderRadius: '8px',
                          fontSize: 'var(--fs-xs)',
                        }}
                      >
                        <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer', flex: 1 }}>
                          <input
                            type="checkbox"
                            checked={item.checked}
                            onChange={(e) => {
                              const next = [...form.checklist];
                              next[idx] = { ...item, checked: e.target.checked };
                              setForm({ ...form, checklist: next });
                            }}
                          />
                          <span style={{ fontWeight: 700 }}>{item.label}</span>
                        </label>
                        <button
                          type="button"
                          onClick={() =>
                            setForm({
                              ...form,
                              checklist: form.checklist.filter((_, i) => i !== idx),
                            })
                          }
                          style={{
                            background: 'transparent',
                            border: 'none',
                            color: '#f43f5e',
                            cursor: 'pointer',
                            fontSize: '0.75rem',
                          }}
                        >
                          حذف
                        </button>
                      </div>
                    ))}
                  </div>

                  <div style={{ display: 'flex', gap: '0.45rem' }}>
                    <input
                      type="text"
                      className="rh-input"
                      placeholder="أضف بند فحص جديد للقائمة..."
                      value={newCheckLabel}
                      onChange={(e) => setNewCheckLabel(e.target.value)}
                    />
                    <button
                      type="button"
                      className="rh-btn"
                      onClick={() => {
                        if (!newCheckLabel.trim()) return;
                        setForm({
                          ...form,
                          checklist: [
                            ...form.checklist,
                            { id: `chk-${Date.now()}`, label: newCheckLabel.trim(), checked: true },
                          ],
                        });
                        setNewCheckLabel('');
                      }}
                      style={{ background: 'var(--accent-soft-bg)', color: 'var(--accent-ink)' }}
                    >
                      + إضافة بند فحص
                    </button>
                  </div>
                </section>

                {/* المرفقات والصور */}
                <section className="rh-sec">
                <div className="rh-sec-head">
                  <span className="rh-num">5</span>
                  <strong>المرفقات والملاحظات</strong>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(14rem, 1fr))', gap: '0.75rem', marginBottom: '0.75rem' }}>
                  <div>
                    <TelegramAttachmentField
                      module="requests_handovers"
                      label="مرفق الركوست / محضر التسليم الموقع (PDF / صورة)"
                      value={form.attachmentUrl}
                      onChange={(url) => setForm({ ...form, attachmentUrl: url })}
                    />
                  </div>
                  <div>
                    <TelegramAttachmentField
                      module="requests_handovers"
                      label="صورة الأعمال قبل الفحص / التنفيذ"
                      value={form.photo_before_url}
                      onChange={(url) => setForm({ ...form, photo_before_url: url })}
                    />
                  </div>
                  <div>
                    <TelegramAttachmentField
                      module="requests_handovers"
                      label="صورة الأعمال بعد الاستلام والتسليم"
                      value={form.photo_after_url}
                      onChange={(url) => setForm({ ...form, photo_after_url: url })}
                    />
                  </div>
                </div>

                <div>
                  <label className="rh-label">ملاحظات الاستشاري وتوصيات الاستلام والتسليم</label>
                  <textarea
                    rows={3}
                    className="rh-input"
                    placeholder="سجّل أي ملاحظات فنية أو اشتراطات خاصة بالاستلام أو التسليم..."
                    value={form.cleanNotes}
                    onChange={(e) => setForm({ ...form, cleanNotes: e.target.value })}
                  />
                </div>

                <label
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.5rem',
                    fontSize: 'var(--fs-xs)',
                    fontWeight: 800,
                    color: 'var(--status-positive, #10b981)',
                    cursor: 'pointer',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={form.syncProjectAndBoqProgress}
                    onChange={(e) => setForm({ ...form, syncProjectAndBoqProgress: e.target.checked })}
                  />
                  <span>
                    تحديث نسبة إنجاز بنود المقايسة (كل بند بنسبته) ومرحلة المشروع وتاريخ التسليم تلقائياً عند الاعتماد
                  </span>
                </label>

                </section>
                </div>

                <div className="rh-modal-foot">
                  <div className="rh-foot-info">
                    {formError ? (
                      <span style={{ color: '#f43f5e', fontWeight: 800 }}>
                        <AlertTriangle size={13} style={{ verticalAlign: '-2px' }} /> {formError}
                      </span>
                    ) : (
                      <span>
                        {form.items.length > 0
                          ? `${form.items.length} ${form.items.length === 1 ? 'بند' : 'بنود'} في هذا المستند`
                          : 'مستند عام للمشروع بدون بنود محددة'}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    className="rh-btn"
                    onClick={() => setIsFormOpen(false)}
                    style={{ background: 'var(--surface-sunken)', color: 'var(--text-secondary)' }}
                  >
                    إلغاء
                  </button>
                  <button
                    type="submit"
                    disabled={logic.isSaving}
                    className="rh-btn"
                    style={{ background: '#ea580c', color: '#ffffff', padding: '0.65rem 1.5rem' }}
                  >
                    {logic.isSaving ? 'جاري الحفظ...' : editingId ? 'حفظ التعديلات' : 'حفظ واعتماد المستند'}
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}

      {/* 6. مودال الطباعة الرسمية لركوست منفرد أو محضر تسليم (بدون حدود وبألوان متدرجة) */}
      {singlePrintRec &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="print-modal-overlay"
            onClick={() => setSinglePrintRec(null)}
            dir="rtl"
            style={{
              position: 'fixed',
              inset: 0,
              zIndex: 999999,
              background: 'rgba(15, 23, 42, 0.78)',
              backdropFilter: 'blur(8px)',
              overflowY: 'auto',
              padding: '20px 14px 40px',
            }}
          >
            <div
              className="no-print"
              onClick={(e) => e.stopPropagation()}
              style={{
                maxWidth: '210mm',
                margin: '0 auto 12px',
                background: '#ffffff',
                borderRadius: '14px',
                padding: '10px 16px',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <strong style={{ color: '#0f172a', fontSize: '14px' }}>
                معاينة طباعة {singlePrintRec.requestCode} — {singlePrintRec.project_name}
              </strong>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button
                  type="button"
                  onClick={() =>
                    printWithDocumentTitle({
                      docType:
                        singlePrintRec.recordKind === 'handover'
                          ? 'محضر_تسليم_واستلام_أعمال'
                          : 'ركوست_فحص_واستلام_هندسي',
                      prefix: singlePrintRec.requestCode,
                      subject: singlePrintRec.project_name,
                    })
                  }
                  style={{
                    padding: '8px 16px',
                    borderRadius: '10px',
                    border: 'none',
                    background: '#ea580c',
                    color: '#fff',
                    fontWeight: 900,
                    cursor: 'pointer',
                  }}
                >
                  طباعة / حفظ PDF
                </button>
                <button
                  type="button"
                  onClick={() => setSinglePrintRec(null)}
                  style={{
                    padding: '8px 14px',
                    borderRadius: '10px',
                    border: 'none',
                    background: '#f1f5f9',
                    color: '#334155',
                    fontWeight: 800,
                    cursor: 'pointer',
                  }}
                >
                  إغلاق
                </button>
              </div>
            </div>

            <style>{PHI_DOC_CSS}</style>
            <div
              onClick={(e) => e.stopPropagation()}
              className="phi-doc phi-doc-page"
              style={{
                maxWidth: '210mm',
                margin: '0 auto',
                background: '#ffffff',
                color: '#0f172a',
                padding: '12mm 14mm',
                borderRadius: '14px',
              }}
            >
              <ReportOfficialHeader
                title={
                  singlePrintRec.recordKind === 'handover'
                    ? `محضر تسليم واستلام أعمال رسمي (${singlePrintRec.requestCode})`
                    : `ركوست فحص واستلام هندسي (${singlePrintRec.requestCode})`
                }
                subtitle={`${singlePrintRec.requestCategory} • مربوط بمشروع ${singlePrintRec.project_name}`}
                refPrefix={singlePrintRec.requestCode}
                projectName={singlePrintRec.project_name}
                unitType={singlePrintRec.unit_type}
                clientName={singlePrintRec.client_name}
                engineerName={singlePrintRec.inspector_name}
                issueDate={singlePrintRec.visit_date}
                details={[
                  { label: 'رقم المستند', value: singlePrintRec.requestCode, accent: true },
                  { label: 'المشروع / الفيلا', value: singlePrintRec.project_name, accent: true },
                  {
                    label: 'بند المقايسة (BOQ)',
                    value:
                      singlePrintRec.items.length > 1
                        ? `${singlePrintRec.items.length} بنود (التفصيل في القسم 1)`
                        : singlePrintRec.boq_item_name,
                  },
                  { label: 'أمر الشغل والمقاول', value: `${singlePrintRec.contractorName} (${singlePrintRec.jobOrderNumber})` },
                  { label: 'الكمية والإنجاز', value: `${singlePrintRec.approvedQty} / ${singlePrintRec.requestedQty} ${singlePrintRec.unit} (${singlePrintRec.completionPct}%)` },
                  { label: 'القرار الهندسي', value: singlePrintRec.approvalCode, accent: true },
                ]}
              />

              <DocStats
                items={[
                  { label: 'المرحلة الهندسية', value: singlePrintRec.stage },
                  { label: 'تاريخ التقديم', value: singlePrintRec.visit_date },
                  { label: 'تاريخ الاستلام / التسليم', value: singlePrintRec.handoverDate },
                  {
                    label: 'قرار الاعتماد الاستشاري',
                    value: singlePrintRec.approvalCode,
                    tone:
                      singlePrintRec.approvalCode === 'معتمد (Code A)'
                        ? 'positive'
                        : singlePrintRec.approvalCode === 'مرفوض / إعادة تسليم (Code C)'
                          ? 'discount'
                          : 'warn',
                  },
                ]}
              />

              <DocSection title="1. بيان الأعمال المقدمة للفحص والتسليم" en="Scope of Inspection & Handover" />
              <div
                style={{
                  background: 'linear-gradient(135deg, #f8fafc 0%, #f1f5f9 100%)',
                  borderRadius: '10px',
                  padding: '12px 14px',
                  marginBottom: '12px',
                  fontSize: '11px',
                  lineHeight: 1.7,
                }}
              >
                <div>
                  <b>موضوع الركوست / التسليم:</b> {singlePrintRec.title}
                </div>
                <div>
                  <b>بند المقايسة المرتبط:</b>{' '}
                  {singlePrintRec.items.length > 1
                    ? `${singlePrintRec.items.length} بنود (الجدول أدناه)`
                    : singlePrintRec.boq_item_name}{' '}
                  • <b>المخطط المرجعي:</b> {singlePrintRec.drawing_title}
                </div>
                <div>
                  <b>المقاول المنفذ:</b> {singlePrintRec.contractorName} • <b>مهندس الموقع:</b>{' '}
                  {singlePrintRec.inspector_name} • <b>المهندس الاستشاري:</b> {singlePrintRec.consultantName}
                </div>
              </div>

              {singlePrintRec.items.length > 0 && (
                <table className="phi-doc-table" style={{ width: '100%', marginBottom: '14px' }}>
                  <thead>
                    <tr>
                      <th style={{ width: '7%' }}>م</th>
                      <th className="is-start">البند</th>
                      <th style={{ width: '12%' }}>الوحدة</th>
                      <th style={{ width: '14%' }}>الكمية المقدمة</th>
                      <th style={{ width: '14%' }}>الكمية المعتمدة</th>
                      <th style={{ width: '12%' }}>الإنجاز</th>
                    </tr>
                  </thead>
                  <tbody>
                    {singlePrintRec.items.map((it, idx) => (
                      <tr key={it.key}>
                        <td>{idx + 1}</td>
                        <td className="is-start" style={{ fontWeight: 800 }}>{it.name}</td>
                        <td>{it.unit}</td>
                        <td>{it.requestedQty}</td>
                        <td>{it.approvedQty}</td>
                        <td>{Math.round(it.completionPct)}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}

              <DocSection title="2. قائمة فحص المطابقة الهندسية والجودة (QC Checklist)" en="Quality Inspection Checklist" />
              <table className="phi-doc-table" style={{ width: '100%', marginBottom: '14px' }}>
                <thead>
                  <tr>
                    <th style={{ width: '10%' }}>م</th>
                    <th className="is-start">بند الفحص والمطابقة القياسية</th>
                    <th style={{ width: '22%' }}>حالة المطابقة</th>
                  </tr>
                </thead>
                <tbody>
                  {singlePrintRec.checklist.map((c, idx) => (
                    <tr key={c.id}>
                      <td>{idx + 1}</td>
                      <td className="is-start" style={{ fontWeight: 800 }}>{c.label}</td>
                      <td style={{ color: c.checked ? '#15803d' : '#b91c1c', fontWeight: 900 }}>
                        {c.checked ? '✓ مطابق للمواصفات' : '✗ يحتاج استيفاء'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <DocNote title="ملاحظات وتوصيات المهندس الاستشاري / لجنة الاستلام">
                {singlePrintRec.cleanNotes ||
                  'تمت معاينة الأعمال المذكورة أعلاه ميدانياً ومراجعتها طبقاً للمخططات التنفيذية المعتمدة وأصول الصناعة.'}
              </DocNote>

              <DocSignatures
                slots={[
                  { title: `المقاول / مهندس التنفيذ (${singlePrintRec.inspector_name})`, en: 'Site / Contractor Engineer' },
                  { title: `المهندس الاستشاري (${singlePrintRec.consultantName})`, en: 'Consultant / QC Inspector' },
                  { title: `مدير المشروع / ممثل المالك (${singlePrintRec.clientRepName})`, en: 'Project Manager / Client Rep' },
                ]}
              />

              <ReportContactFooter layout="minimal" style={{ marginTop: '14px' }} />
            </div>
          </div>,
          document.body
        )}

      {/* 7. مودال طباعة السجل الشامل للركوستات والتسليمات A4 Landscape */}
      {isRegisterPrintOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="print-modal-overlay"
            onClick={() => setIsRegisterPrintOpen(false)}
            dir="rtl"
            style={{
              position: 'fixed',
              inset: 0,
              zIndex: 999999,
              background: 'rgba(15, 23, 42, 0.78)',
              backdropFilter: 'blur(8px)',
              overflowY: 'auto',
              padding: '20px 14px 40px',
            }}
          >
            <div
              className="no-print"
              onClick={(e) => e.stopPropagation()}
              style={{
                maxWidth: '277mm',
                margin: '0 auto 12px',
                background: '#ffffff',
                borderRadius: '14px',
                padding: '10px 16px',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <strong style={{ color: '#0f172a', fontSize: '14px' }}>
                سجل الركوستات ومحاضر التسليمات الهندسية ({d.filteredRecords.length} مستند)
              </strong>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button
                  type="button"
                  onClick={() =>
                    printWithDocumentTitle({
                      docType: 'سجل_الركوستات_والتسليمات_الهندسية',
                      prefix: 'WIR-LOG',
                      subject: lockedProjectName || 'جميع_المشاريع',
                    })
                  }
                  style={{
                    padding: '8px 16px',
                    borderRadius: '10px',
                    border: 'none',
                    background: '#ea580c',
                    color: '#fff',
                    fontWeight: 900,
                    cursor: 'pointer',
                  }}
                >
                  طباعة السجل (PDF)
                </button>
                <button
                  type="button"
                  onClick={() => setIsRegisterPrintOpen(false)}
                  style={{
                    padding: '8px 14px',
                    borderRadius: '10px',
                    border: 'none',
                    background: '#f1f5f9',
                    color: '#334155',
                    fontWeight: 800,
                    cursor: 'pointer',
                  }}
                >
                  إغلاق
                </button>
              </div>
            </div>

            <style>{PHI_DOC_CSS}</style>
            <div
              onClick={(e) => e.stopPropagation()}
              className="phi-doc phi-doc-page"
              style={{
                maxWidth: '277mm',
                margin: '0 auto',
                background: '#ffffff',
                color: '#0f172a',
                padding: '10mm 12mm',
                borderRadius: '14px',
              }}
            >
              <ReportOfficialHeader
                title="السجل الرسمي للركوستات ومحاضر التسليمات الهندسية (WIR / MIR / Handover Log)"
                subtitle="بيان رقابي معتمد لطلبات فحص الأعمال والخامات ومحاضر التسليم الابتدائي والنهائي للمشاريع"
                refPrefix="WIR-LOG"
                issueDate={todayStr}
                compact
                details={[
                  { label: 'إجمالي المستندات', value: `${s.totalCount} مستند`, accent: true },
                  { label: 'ركوستات استلام', value: `${s.requestsCount} ركوست` },
                  { label: 'محاضر تسليم', value: `${s.handoversCount} محضر` },
                  { label: 'نسبة الاعتماد الهندسي', value: (s.totalCount || 0) === 0 ? 'لا توجد طلبات مقيّمة بعد' : `${s.firstTimeApprovalRate}%`, accent: true },
                ]}
              />

              <DocStats
                items={[
                  { label: 'إجمالي الركوستات والتسليمات', value: `${s.totalCount}`, highlight: true },
                  { label: 'معتمد بدون ملاحظات (Code A)', value: `${s.approvedACount}`, tone: 'positive' },
                  { label: 'معتمد بملاحظات (Code B)', value: `${s.approvedBCount}`, tone: 'warn' },
                  { label: 'تحت الفحص / مرفوض (Code C)', value: `${s.pendingCount} / ${s.rejectedCCount}`, tone: 'tax' },
                ]}
              />

              <DocSection title="سجل الركوستات ومحاضر التسليمات التفصيلي" en="Requests & Handovers Register" />
              <table className="phi-doc-table" style={{ width: '100%', fontSize: '9.5px' }}>
                <thead>
                  <tr>
                    <th>رقم المستند</th>
                    <th>النوع والتصنيف</th>
                    <th>المشروع</th>
                    <th className="is-start">الموضوع وبند المقايسة</th>
                    <th>المقاول وأمر الشغل</th>
                    <th>الكمية والإنجاز</th>
                    <th>مهندس الموقع / الاستشاري</th>
                    <th>التاريخ</th>
                    <th>القرار الهندسي</th>
                  </tr>
                </thead>
                <tbody>
                  {d.filteredRecords.map((r) => (
                    <tr key={r.id}>
                      <td style={{ fontWeight: 900, color: '#c2410c' }}>{r.requestCode}</td>
                      <td>{r.requestCategory}</td>
                      <td style={{ fontWeight: 900 }}>{r.project_name}</td>
                      <td className="is-start">
                        <b>{r.title}</b>
                        <div style={{ fontSize: '8px', color: '#64748b' }}>بند: {r.boq_item_name}</div>
                      </td>
                      <td>
                        {r.contractorName}
                        {r.jobOrderNumber !== '---' ? ` (${r.jobOrderNumber})` : ''}
                      </td>
                      <td>
                        {r.approvedQty}/{r.requestedQty} {r.unit} ({r.completionPct}%)
                      </td>
                      <td>
                        {r.inspector_name} / {r.consultantName}
                      </td>
                      <td>{r.visit_date}</td>
                      <td
                        style={{
                          fontWeight: 900,
                          color:
                            r.approvalCode === 'معتمد (Code A)'
                              ? '#15803d'
                              : r.approvalCode === 'مرفوض / إعادة تسليم (Code C)'
                                ? '#b91c1c'
                                : '#b45309',
                        }}
                      >
                        {r.approvalCode}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <DocSignatures
                slots={[
                  { title: 'مهندس الجودة والاستلام (QC)', en: 'QC Engineer' },
                  { title: 'مدير إدارة المشروعات (PMO)', en: 'Projects Manager' },
                  { title: 'اعتماد الاستشاري / الإدارة العليا', en: 'Consultant / GM Approval' },
                ]}
              />
              <ReportContactFooter layout="minimal" style={{ marginTop: '12px' }} />
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
