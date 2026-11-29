/**
 * app/requests-handovers/progress_sync.ts
 * منطق مزامنة التسليم مع حالة بند المقايسة ومرحلة المشروع (دوال نقية بلا React أو Supabase).
 *
 * حالات البند الفعلية في شاشة المقايسة (boq_budget.execution_status):
 *   لم يتم البدئ ← تحت التنفيذ ← قيد التسليم ← انتهى
 */

export const BOQ_STATUS = {
  notStarted: 'لم يتم البدئ',
  running: 'تحت التنفيذ',
  handing: 'قيد التسليم',
  done: 'انتهى',
} as const;

export type BoqStatusUpdate = {
  status: string;
  /** null = بلا تغيير في نسبة الإنجاز */
  completionPct: number | null;
};

const APPROVED_A = 'معتمد (Code A)';
const APPROVED_B = 'معتمد بملاحظات (Code B)';
const PENDING = 'تحت الفحص';

function clampPct(v: unknown): number {
  const n = Number(v);
  return Math.min(100, Math.max(0, Number.isFinite(n) ? n : 0));
}

/**
 * ماذا يحدث لحالة بند المقايسة بعد حفظ مستند عليه؟ null = لا تغيير.
 * - تسليم معتمد (A/B): البند "انتهى" وإنجازه 100%
 * - تسليم لسه تحت الفحص: "قيد التسليم" (إلا لو البند أصلاً "انتهى")
 * - ركوست فحص واستلام معتمد: "انتهى" لو الإنجاز 100%، وإلا "تحت التنفيذ" (بنسبة الإنجاز المدخلة)
 * - المرفوض (Code C) وأي حالة تانية: لا تغيير
 */
export function boqStatusAfterRecord(args: {
  kind: 'request' | 'handover';
  decision: string;
  completionPct: number;
  currentStatus?: string | null;
}): BoqStatusUpdate | null {
  const approved = args.decision === APPROVED_A || args.decision === APPROVED_B;
  if (args.kind === 'handover') {
    if (approved) return { status: BOQ_STATUS.done, completionPct: 100 };
    if (args.decision === PENDING && args.currentStatus !== BOQ_STATUS.done) {
      return { status: BOQ_STATUS.handing, completionPct: null };
    }
    return null;
  }
  if (!approved) return null;
  const pct = clampPct(args.completionPct);
  return { status: pct >= 100 ? BOQ_STATUS.done : BOQ_STATUS.running, completionPct: pct };
}

export interface BoqRowLite {
  id?: string;
  work_item?: string | null;
  item_type?: string | null;
  execution_status?: string | null;
  start_date?: string | null;
  created_at?: string | null;
}

/** اسم قصير للبند يصلح كمرحلة (الجزء العربي قبل " / " أو " - " الإنجليزي) */
export function stageNameFromItem(name: string | null | undefined): string {
  const raw = String(name || '').trim();
  const cut = raw.split(/\s+\/\s+|\s+-\s+(?=[A-Za-z])/)[0].trim() || raw;
  return cut.slice(0, 100);
}

function sortKey(r: BoqRowLite): string {
  return `${r.start_date || ''}|${r.created_at || ''}`;
}

function lastOf(rows: BoqRowLite[]): BoqRowLite | null {
  if (!rows.length) return null;
  return [...rows].sort((a, b) => (sortKey(a) < sortKey(b) ? -1 : sortKey(a) > sortKey(b) ? 1 : 0))[rows.length - 1];
}

/**
 * مرحلة المشروع وحالته بعد التسليم، حسب بنود المقايسة (بعد تحديث حالات البنود):
 * - مرحلة المشروع = آخر بند "تحت التنفيذ" (وإلا آخر بند "قيد التسليم")
 * - مفيش بند شغال: "تم الانتهاء من <آخر بند منتهي>"، أو "تم الانتهاء من جميع الأعمال" لو كله خلص
 * - حالة المشروع بتتحول من "قيد الدراسة" إلى "قيد التنفيذ" لو فيه بند اتبدأ (مفيش تغيير في غير كده)
 * بنود العناوين الرئيسية (item_type = رئيسي) مش بتتحسب.
 * stage = null لو مفيش بيانات تكفي (فنسيب مرحلة المشروع زي ما هي).
 */
export function computeProjectProgress(
  rows: BoqRowLite[],
  currentProjectStatus?: string | null
): { stage: string | null; status: string | null } {
  const leaves = rows.filter((r) => String(r.item_type || '').trim() !== 'رئيسي');
  const by = (s: string) => leaves.filter((r) => String(r.execution_status || '').trim() === s);

  let stage: string | null = null;
  const active = lastOf(by(BOQ_STATUS.running)) || lastOf(by(BOQ_STATUS.handing));
  if (active) {
    stage = stageNameFromItem(active.work_item) || null;
  } else {
    const done = by(BOQ_STATUS.done);
    if (done.length > 0) {
      stage =
        done.length === leaves.length
          ? 'تم الانتهاء من جميع الأعمال'
          : `تم الانتهاء من ${stageNameFromItem(lastOf(done)?.work_item)}`.slice(0, 100);
    }
  }

  const started = leaves.some((r) => {
    const s = String(r.execution_status || '').trim();
    return s !== '' && s !== BOQ_STATUS.notStarted;
  });
  const status = currentProjectStatus === 'قيد الدراسة' && started ? 'قيد التنفيذ' : null;
  return { stage, status };
}
