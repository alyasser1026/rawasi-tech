"use client";

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowLeft,
  BellRing,
  CheckCircle2,
  ClipboardCheck,
  Clock3,
  Copy,
  GitBranch,
  Layers,
  Network,
  Palette,
  Printer,
  RefreshCw,
  Rocket,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Wrench,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useToast } from '@/lib/toast-context';
import {
  DEPARTMENTS,
  DEPARTMENT_HANDOFFS,
  PRE_LAUNCH_BLOCKERS,
  PROMPT_REGISTRY,
  ROADMAP_SKILLS,
  WEEKLY_SYNC_CHECKLIST,
  type DepartmentId,
  type ItemStatus,
  type LeadSlaSummary,
} from '@/lib/departments/registry';
import styles from './departments.module.css';

type TabId = 'map' | 'handoffs' | 'blockers' | 'roadmap' | 'prompts';

interface LiveStatusResponse {
  ok: boolean;
  checkedAt: string;
  leadSla: LeadSlaSummary;
  pendingTrainerProposals: number;
  checks: {
    siteUrlConfigured: boolean;
    siteHost: string | null;
    telegramConfigured: boolean;
    signupEmailRedirectPatched: boolean;
  };
}

const STORAGE_KEYS = {
  blockers: 'phi_dept_blockers_v1',
  roadmap: 'phi_dept_roadmap_v1',
  weekly: 'phi_dept_weekly_v1',
} as const;

const TABS: Array<{ id: TabId; label: string }> = [
  { id: 'map', label: '🗺️ خريطة الإدارات' },
  { id: 'handoffs', label: '🔗 الربط والبوابات (قسم 13)' },
  { id: 'blockers', label: '🚦 بلوكرات قبل الإطلاق' },
  { id: 'roadmap', label: '🚀 خارطة التطوير (قسم 11)' },
  { id: 'prompts', label: '📋 البرومبتات والمراجعة' },
];

const DEPT_LABELS: Record<DepartmentId, string> = {
  marketing: 'التسويق والنمو (1–8)',
  design: 'التصميم UI/UX (9)',
  engineering: 'الهندسة والسكيلز (10)',
  roadmap: 'التطوير المقترح (11)',
  integration: 'الربط والبوابات (13)',
};

function readStorageJson<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeStorageJson(key: string, value: unknown): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore storage quota errors
  }
}

function formatSlaLabel(minutes: number): string {
  if (minutes >= 1440) {
    const days = Math.round(minutes / 1440);
    return `${days} يوم`;
  }
  if (minutes >= 60 && minutes % 60 === 0) {
    return `${minutes / 60} ساعة`;
  }
  return `${minutes} دقيقة`;
}

function statusBadgeMeta(status: ItemStatus) {
  if (status === 'active') return { label: 'نشط', className: styles.badgeOk };
  if (status === 'in_progress') return { label: 'قيد التنفيذ', className: styles.badgeInfo };
  if (status === 'blocked') return { label: 'موقوف/محجوب', className: styles.badgeDanger };
  return { label: 'مخطط', className: styles.badgeWarn };
}

function priorityBadgeMeta(priority: 'critical' | 'high' | 'medium') {
  if (priority === 'critical') return { label: 'حرج', className: styles.badgeDanger };
  if (priority === 'high') return { label: 'عالي', className: styles.badgeWarn };
  return { label: 'متوسط', className: styles.badgeInfo };
}

export default function DepartmentsOsPage() {
  const { showToast } = useToast();
  const [activeTab, setActiveTab] = useState<TabId>('map');
  const [liveStatus, setLiveStatus] = useState<LiveStatusResponse | null>(null);
  const [statusLoading, setStatusLoading] = useState(true);
  const [statusError, setStatusError] = useState('');
  const [sendingAlert, setSendingAlert] = useState(false);

  const [blockerChecks, setBlockerChecks] = useState<Record<string, boolean>>({});
  const [roadmapStatuses, setRoadmapStatuses] = useState<Record<string, ItemStatus>>(() =>
    Object.fromEntries(ROADMAP_SKILLS.map((r) => [r.id, r.defaultStatus]))
  );
  const [weeklyChecks, setWeeklyChecks] = useState<Record<string, boolean>>({});
  const [promptQuery, setPromptQuery] = useState('');
  const [promptDeptFilter, setPromptDeptFilter] = useState<'all' | DepartmentId>('all');

  useEffect(() => {
    setBlockerChecks(readStorageJson<Record<string, boolean>>(STORAGE_KEYS.blockers, {}));
    const savedRoadmap = readStorageJson<Record<string, ItemStatus>>(STORAGE_KEYS.roadmap, {});
    setRoadmapStatuses((prev) => ({ ...prev, ...savedRoadmap }));
    setWeeklyChecks(readStorageJson<Record<string, boolean>>(STORAGE_KEYS.weekly, {}));
  }, []);

  const fetchLiveStatus = useCallback(async () => {
    setStatusLoading(true);
    setStatusError('');
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const token = session?.access_token;
      if (!token) {
        setStatusError('سجّل الدخول بحساب مدير لتحميل المؤشرات الحية من الخادم.');
        return;
      }

      const res = await fetch('/api/departments/status', {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      const json = (await res.json().catch(() => ({}))) as Partial<LiveStatusResponse> & {
        error?: string;
      };
      if (!res.ok || !json.ok) {
        setStatusError(json.error || 'تعذر جلب المؤشرات الحية للإدارات.');
        return;
      }
      setLiveStatus(json as LiveStatusResponse);
    } catch {
      setStatusError('تعذر الاتصال بالخادم لفحص الحالة التشغيلية.');
    } finally {
      setStatusLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchLiveStatus();
  }, [fetchLiveStatus]);

  const handleCopyPrompt = async (title: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      showToast(`تم نسخ البرومبت: ${title}`, 'success');
    } catch {
      showToast('تعذر النسخ التلقائي — حدد النص وانسخه يدوياً.', 'warning');
    }
  };

  const toggleBlockerSignOff = (id: string) => {
    setBlockerChecks((prev) => {
      const next = { ...prev, [id]: !prev[id] };
      writeStorageJson(STORAGE_KEYS.blockers, next);
      return next;
    });
  };

  const updateRoadmapStatus = (id: string, nextStatus: ItemStatus) => {
    setRoadmapStatuses((prev) => {
      const next = { ...prev, [id]: nextStatus };
      writeStorageJson(STORAGE_KEYS.roadmap, next);
      return next;
    });
    showToast('تم تحديث حالة المبادرة محلياً.', 'info');
  };

  const toggleWeeklyItem = (id: string) => {
    setWeeklyChecks((prev) => {
      const next = { ...prev, [id]: !prev[id] };
      writeStorageJson(STORAGE_KEYS.weekly, next);
      return next;
    });
  };

  const sendSlaAlertToTelegram = async () => {
    setSendingAlert(true);
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const token = session?.access_token;
      if (!token) {
        showToast('يلزم تسجيل الدخول بحساب مدير.', 'warning');
        return;
      }

      const res = await fetch('/api/departments/status', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ action: 'send_sla_alert' }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        sent?: boolean;
        breachedCount?: number;
        message?: string;
        error?: string;
      };

      if (!res.ok || !json.ok) {
        showToast(json.error || 'تعذر إرسال تنبيه تيليجرام.', 'error');
        return;
      }

      if (json.sent) {
        showToast(`تم إرسال تنبيه تيليجرام لـ ${json.breachedCount ?? 0} طلبات متأخرة.`, 'success');
      } else {
        showToast(json.message || 'لا توجد طلبات متأخرة حالياً.', 'info');
      }
      void fetchLiveStatus();
    } catch {
      showToast('حدث خطأ أثناء إرسال تنبيه SLA.', 'error');
    } finally {
      setSendingAlert(false);
    }
  };

  const operationalDepartments = useMemo(
    () => DEPARTMENTS.filter((d) => d.kind === 'operational'),
    []
  );

  const activeRoadmapCount = useMemo(
    () => ROADMAP_SKILLS.filter((item) => roadmapStatuses[item.id] === 'active').length,
    [roadmapStatuses]
  );

  const filteredPrompts = useMemo(() => {
    const q = promptQuery.trim().toLowerCase();
    return PROMPT_REGISTRY.filter((p) => {
      if (promptDeptFilter !== 'all' && p.departmentId !== promptDeptFilter) return false;
      if (!q) return true;
      return (
        p.code.toLowerCase().includes(q) ||
        p.title.toLowerCase().includes(q) ||
        p.whenToUse.toLowerCase().includes(q) ||
        p.prompt.toLowerCase().includes(q)
      );
    });
  }, [promptDeptFilter, promptQuery]);

  const blockersResolvedCount = useMemo(() => {
    return PRE_LAUNCH_BLOCKERS.filter((blk) => {
      if (blockerChecks[blk.id]) return true;
      if (blk.autoCheckKey === 'signupEmailRedirectPatched') {
        return Boolean(liveStatus?.checks.signupEmailRedirectPatched);
      }
      if (blk.autoCheckKey === 'siteUrlConfigured') {
        return Boolean(liveStatus?.checks.siteUrlConfigured);
      }
      if (blk.autoCheckKey === 'telegramConfigured') {
        return Boolean(liveStatus?.checks.telegramConfigured);
      }
      if (blk.autoCheckKey === 'pendingTrainerProposals') {
        return liveStatus ? liveStatus.pendingTrainerProposals === 0 : false;
      }
      return blk.defaultStatus === 'resolved';
    }).length;
  }, [blockerChecks, liveStatus]);

  return (
    <div className={styles.root}>
      {/* Page Heading */}
      <header className="ent-page-heading">
        <div>
          <div className="ent-title-line">
            <Network size={24} aria-hidden="true" />
            <h1>مركز إدارة الإدارات والربط التشغيلي — فاي تك</h1>
          </div>
          <p>
            خريطة التشغيل الموحّدة بين التسويق والتصميم والهندسة والـ ERP — المنصورة • القاهرة • الرياض
          </p>
        </div>
        <div className="ent-heading-actions no-print">
          <button
            type="button"
            className={styles.actionBtn}
            onClick={() => void fetchLiveStatus()}
            disabled={statusLoading}
          >
            <RefreshCw size={16} aria-hidden="true" />
            <span>{statusLoading ? 'جاري التحديث...' : 'تحديث الحالة الحية'}</span>
          </button>
          <button
            type="button"
            className={styles.actionBtn}
            onClick={() => window.print()}
          >
            <Printer size={16} aria-hidden="true" />
            <span>طباعة التقرير</span>
          </button>
          <Link href="/website-admin" className={`${styles.actionBtn} ${styles.actionBtnPrimary}`}>
            <span>لوحة المتجر والكوبايلوت</span>
            <ArrowLeft size={16} aria-hidden="true" />
          </Link>
        </div>
      </header>

      {/* Top KPI Strip */}
      <section className={styles.kpiGrid} aria-label="ملخص مؤشرات الإدارات">
        <article className={styles.kpiCard}>
          <div className={styles.kpiTop}>
            <span className={styles.kpiLabel}>الإدارات والربط التشغيلي</span>
            <span className={styles.kpiIcon} aria-hidden="true">
              <Layers size={18} />
            </span>
          </div>
          <strong className={styles.kpiValue}>
            {operationalDepartments.length} إدارات + {DEPARTMENT_HANDOFFS.length} عقود ربط
          </strong>
          <span className={styles.kpiHint}>
            تسويق (1–8) · تصميم UI/UX (9) · هندسة 9 سكيلز (10) · ربط (13)
          </span>
        </article>

        <article className={styles.kpiCard}>
          <div className={styles.kpiTop}>
            <span className={styles.kpiLabel}>التزام SLA متابعة العملاء (60 د)</span>
            <span
              className={`${styles.kpiIcon} ${
                (liveStatus?.leadSla.breachedCount ?? 0) > 0 ? styles.kpiIconDanger : styles.kpiIconOk
              }`}
              aria-hidden="true"
            >
              <Clock3 size={18} />
            </span>
          </div>
          <strong className={styles.kpiValue}>
            {liveStatus
              ? `${liveStatus.leadSla.breachedCount} متأخر / ${liveStatus.leadSla.totalOpen} مفتوح`
              : statusLoading
                ? 'جاري الفحص...'
                : 'غير متاح'}
          </strong>
          <span className={styles.kpiHint}>
            {liveStatus
              ? `ضمن المهلة: ${liveStatus.leadSla.withinSla} | مراجعة كوبايلوت معلقة: ${liveStatus.pendingTrainerProposals}`
              : statusError || 'يفحص طلبات المتجر والصيانة والعقارات من قاعدة البيانات'}
          </span>
        </article>

        <article className={styles.kpiCard}>
          <div className={styles.kpiTop}>
            <span className={styles.kpiLabel}>جاهزية بلوكرات الإطلاق</span>
            <span
              className={`${styles.kpiIcon} ${
                blockersResolvedCount === PRE_LAUNCH_BLOCKERS.length ? styles.kpiIconOk : styles.kpiIconWarn
              }`}
              aria-hidden="true"
            >
              <ShieldCheck size={18} />
            </span>
          </div>
          <strong className={styles.kpiValue}>
            {blockersResolvedCount} / {PRE_LAUNCH_BLOCKERS.length} مكتمل
          </strong>
          <span className={styles.kpiHint}>
            {liveStatus?.checks.siteUrlConfigured
              ? `نطاق الإنتاج: ${liveStatus.checks.siteHost}`
              : 'مطلوب التحقق من NEXT_PUBLIC_SITE_URL في البيئة'}
          </span>
        </article>

        <article className={styles.kpiCard}>
          <div className={styles.kpiTop}>
            <span className={styles.kpiLabel}>تقدم خارطة التطوير (قسم 11)</span>
            <span className={styles.kpiIcon} aria-hidden="true">
              <Rocket size={18} />
            </span>
          </div>
          <strong className={styles.kpiValue}>
            {activeRoadmapCount} / {ROADMAP_SKILLS.length} نشط
          </strong>
          <span className={styles.kpiHint}>
            المكتمل ينتقل تلقائياً من قسم 11 إلى قسم 10
          </span>
        </article>
      </section>

      {/* Live Status Error Note (Non-blocking) */}
      {statusError && (
        <div className={styles.subcard} role="status">
          <div className={styles.rowBetween}>
            <span className={`${styles.badge} ${styles.badgeWarn}`}>
              <AlertTriangle size={14} aria-hidden="true" />
              تنبيه الحالة الحية
            </span>
            <button
              type="button"
              className={styles.actionBtn}
              onClick={() => void fetchLiveStatus()}
            >
              إعادة المحاولة
            </button>
          </div>
          <span className={styles.subUnitDesc}>{statusError}</span>
        </div>
      )}

      {/* Navigation Tabs */}
      <nav className={styles.tabsBar} aria-label="أقسام مركز الإدارات">
        {TABS.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              aria-pressed={isActive}
              onClick={() => setActiveTab(tab.id)}
              className={`${styles.tabBtn} ${isActive ? styles.tabBtnActive : ''}`}
            >
              {tab.label}
            </button>
          );
        })}
      </nav>

      {/* TAB 1: Department Map */}
      {activeTab === 'map' && (
        <section className={styles.panel} aria-label="خريطة الإدارات التشغيلية">
          <div className={styles.panelHeader}>
            <div className={styles.panelTitleWrap}>
              <h2 className={styles.panelTitle}>
                <Layers size={20} aria-hidden="true" />
                الإدارات التشغيلية الدائمة ومسؤولياتها
              </h2>
              <p className={styles.panelSub}>
                كل إدارة مرتبطة بملفاتها المرجعية داخل المستودع، ومؤشرات أدائها، وشاشاتها التنفيذية في النظام.
              </p>
            </div>
            <div className={styles.chipsRow}>
              <span className={styles.monoTag}>docs/departments-os.md</span>
              <span className={styles.monoTag}>skill-standard.md</span>
              <span className={styles.monoTag}>AGENTS.md</span>
            </div>
          </div>

          <div className={styles.cardsGridThree}>
            {operationalDepartments.map((dept) => {
              const Icon =
                dept.id === 'design' ? Palette : dept.id === 'engineering' ? Wrench : Sparkles;
              return (
                <article key={dept.id} className={styles.card}>
                  <div className={styles.rowBetween}>
                    <span className={`${styles.badge} ${styles.badgeAccent}`}>{dept.blueprintSections}</span>
                    <span className={styles.monoTag}>{dept.code}</span>
                  </div>

                  <div className={styles.panelTitleWrap}>
                    <h3 className={styles.panelTitle}>
                      <Icon size={18} aria-hidden="true" />
                      {dept.name}
                    </h3>
                    <span className={styles.subUnitDesc}>المسؤول: {dept.ownerRole}</span>
                  </div>

                  <ul className={styles.list}>
                    {dept.subUnits.map((unit) => {
                      const meta = statusBadgeMeta(unit.status);
                      return (
                        <li key={unit.id} className={styles.subUnitItem}>
                          <div className={styles.subUnitTitle}>
                            <span>{unit.title}</span>
                            <span className={`${styles.badge} ${meta.className}`}>{meta.label}</span>
                          </div>
                          <span className={styles.subUnitDesc}>{unit.summary}</span>
                        </li>
                      );
                    })}
                  </ul>

                  <div className={styles.subcard}>
                    <span className={styles.kvLabel}>مؤشرات القياس (KPIs)</span>
                    {dept.kpis.map((kpi) => (
                      <span key={kpi} className={styles.kvText}>
                        • {kpi}
                      </span>
                    ))}
                  </div>

                  <div className={styles.chipsRow}>
                    {dept.appRoutes.map((r) => (
                      <Link key={r.path} href={r.path} className={styles.chipLink}>
                        <span>{r.label}</span>
                        <ArrowLeft size={13} aria-hidden="true" />
                      </Link>
                    ))}
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}

      {/* TAB 2: Handoffs & Gates (Section 13) */}
      {activeTab === 'handoffs' && (
        <section className={styles.panel} aria-label="عقود الربط والبوابات">
          <div className={styles.panelHeader}>
            <div className={styles.panelTitleWrap}>
              <h2 className={styles.panelTitle}>
                <GitBranch size={20} aria-hidden="true" />
                الربط بين الإدارات وعقود التسليم (قسم 13)
              </h2>
              <p className={styles.panelSub}>
                كل نقطة تقاطع بين إدارتين محكومة بمدخل محدد، شرط قبول (Gate)، ومهلة استجابة (SLA).
              </p>
            </div>
          </div>

          <div className={styles.cardsGrid}>
            {DEPARTMENT_HANDOFFS.map((h) => (
              <article key={h.id} className={styles.card}>
                <div className={styles.rowBetween}>
                  <span className={`${styles.badge} ${h.blocking ? styles.badgeDanger : styles.badgeInfo}`}>
                    {h.blocking ? 'بوابة إلزامية Blocking' : 'تنظيم تشغيلي'}
                  </span>
                  <span className={`${styles.badge} ${styles.badgeAccent}`}>
                    SLA: {formatSlaLabel(h.slaMinutes)}
                  </span>
                </div>

                <div className={styles.panelTitleWrap}>
                  <h3 className={styles.panelTitle}>{h.title}</h3>
                  <span className={styles.subUnitDesc}>
                    من: {DEPT_LABELS[h.fromDepartment]} ← إلى: {DEPT_LABELS[h.toDepartment]} · المالك: {h.owner}
                  </span>
                </div>

                <div className={styles.kvGrid}>
                  <div className={styles.kvBox}>
                    <span className={styles.kvLabel}>المدخل (Input)</span>
                    <span className={styles.kvText}>{h.input}</span>
                  </div>
                  <div className={styles.kvBox}>
                    <span className={styles.kvLabel}>المخرج (Output)</span>
                    <span className={styles.kvText}>{h.output}</span>
                  </div>
                </div>

                <div className={styles.subcard}>
                  <span className={styles.kvLabel}>شرط القبول (Gate Rule)</span>
                  <span className={styles.kvText}>{h.gateRule}</span>
                </div>

                <div className={styles.rowBetween}>
                  <div className={styles.chipsRow}>
                    {h.docRefs.map((ref) => (
                      <span key={ref} className={styles.monoTag}>
                        {ref}
                      </span>
                    ))}
                  </div>
                  <Link href={h.appRoute} className={styles.chipLink}>
                    <span>فتح المسار</span>
                    <ArrowLeft size={13} aria-hidden="true" />
                  </Link>
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      {/* TAB 3: Pre-Launch Blockers & Live Lead SLA */}
      {activeTab === 'blockers' && (
        <section className={styles.panel} aria-label="بلوكرات ما قبل الإطلاق ومتابعة SLA">
          <div className={styles.panelHeader}>
            <div className={styles.panelTitleWrap}>
              <h2 className={styles.panelTitle}>
                <ShieldAlert size={20} aria-hidden="true" />
                بلوكرات ما قبل الإطلاق ومراقبة مهلة الرد (60 دقيقة)
              </h2>
              <p className={styles.panelSub}>
                فحص حي لجاهزية الإطلاق، ضبط روابط تأكيد الإيميل بدون localhost، ومراقبة الطلبات المتأخرة.
              </p>
            </div>
            <button
              type="button"
              className={`${styles.actionBtn} ${styles.actionBtnPrimary}`}
              onClick={() => void sendSlaAlertToTelegram()}
              disabled={sendingAlert}
            >
              <Send size={16} aria-hidden="true" />
              <span>{sendingAlert ? 'جاري الإرسال...' : 'إرسال تنبيه SLA لتيليجرام'}</span>
            </button>
          </div>

          {/* Live Lead SLA Details */}
          <div className={styles.subcard}>
            <div className={styles.rowBetween}>
              <h3 className={styles.panelTitle}>
                <BellRing size={17} aria-hidden="true" />
                مراقبة زمن استجابة الطلبات الحية (SLA 60 دقيقة)
              </h3>
              <span
                className={`${styles.badge} ${
                  (liveStatus?.leadSla.breachedCount ?? 0) > 0 ? styles.badgeDanger : styles.badgeOk
                }`}
              >
                {liveStatus
                  ? `${liveStatus.leadSla.breachedCount} متأخر من ${liveStatus.leadSla.totalOpen} مفتوح`
                  : 'بانتظار القراءة الحية'}
              </span>
            </div>

            {liveStatus && liveStatus.leadSla.breachedLeads.length > 0 ? (
              <div className={styles.slaList}>
                {liveStatus.leadSla.breachedLeads.map((lead) => (
                  <div key={lead.id} className={styles.slaRow}>
                    <div>
                      <strong>{lead.refCode}</strong> — {lead.customerName} ({lead.status})
                    </div>
                    <span className={`${styles.badge} ${styles.badgeDanger}`}>
                      متأخر {lead.ageMinutes} دقيقة
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <span className={styles.subUnitDesc}>
                لا توجد طلبات مفتوحة متأخرة عن مهلة 60 دقيقة حالياً.
              </span>
            )}
          </div>

          {/* Blockers Checklist */}
          <div className={styles.cardsGrid}>
            {PRE_LAUNCH_BLOCKERS.map((blk) => {
              let liveBadge = { label: 'مطلوب تحقق', className: styles.badgeWarn };
              if (blk.autoCheckKey === 'signupEmailRedirectPatched') {
                liveBadge = liveStatus?.checks.signupEmailRedirectPatched
                  ? { label: 'مُصلح بالكود', className: styles.badgeOk }
                  : { label: 'قيد الفحص', className: styles.badgeWarn };
              } else if (blk.autoCheckKey === 'siteUrlConfigured') {
                liveBadge = liveStatus?.checks.siteUrlConfigured
                  ? { label: `مضبوط (${liveStatus.checks.siteHost})`, className: styles.badgeOk }
                  : { label: 'اضبط NEXT_PUBLIC_SITE_URL', className: styles.badgeDanger };
              } else if (blk.autoCheckKey === 'telegramConfigured') {
                liveBadge = liveStatus?.checks.telegramConfigured
                  ? { label: 'متصل بالبيئة', className: styles.badgeOk }
                  : { label: 'ينقص توكن أو شات تيليجرام', className: styles.badgeWarn };
              } else if (blk.autoCheckKey === 'pendingTrainerProposals') {
                const pending = liveStatus?.pendingTrainerProposals ?? 0;
                liveBadge =
                  pending === 0
                    ? { label: 'لا توجد مسودات معلقة', className: styles.badgeOk }
                    : { label: `${pending} مسودة بانتظار المراجعة`, className: styles.badgeWarn };
              } else if (blk.defaultStatus === 'resolved') {
                liveBadge = { label: 'مطبّق في الواجهة', className: styles.badgeOk };
              }

              return (
                <article key={blk.id} className={styles.card}>
                  <div className={styles.rowBetween}>
                    <span className={`${styles.badge} ${liveBadge.className}`}>{liveBadge.label}</span>
                    <span className={styles.monoTag}>{blk.docRef}</span>
                  </div>
                  <h3 className={styles.panelTitle}>{blk.title}</h3>
                  <p className={styles.subUnitDesc}>{blk.verificationStep}</p>
                  <label className={styles.checkRow}>
                    <input
                      type="checkbox"
                      checked={Boolean(blockerChecks[blk.id])}
                      onChange={() => toggleBlockerSignOff(blk.id)}
                    />
                    <span className={styles.kvText}>اعتماد وتأكيد المدير على هذا البند قبل الإطلاق</span>
                  </label>
                </article>
              );
            })}
          </div>

          {/* Supabase Auth Dashboard Reminder */}
          <div className={styles.subcard}>
            <span className={`${styles.badge} ${styles.badgeInfo}`}>
              <CheckCircle2 size={14} aria-hidden="true" />
              تذكير إعداد لوحة Supabase Auth Dashboard
            </span>
            <span className={styles.kvText}>
              تم تحديث app/signup/page.tsx وapp/login/login_logic.ts لاستخدام resolvePublicAuthOrigin،
              لكن تأكد أيضاً داخل لوحة Supabase ← Authentication ← URL Configuration أن الحقل Site URL
              مضبوط على https://www.phi-tech.org مع إدراج /login و/signup في Redirect URLs.
            </span>
          </div>
        </section>
      )}

      {/* TAB 4: Roadmap (Section 11) */}
      {activeTab === 'roadmap' && (
        <section className={styles.panel} aria-label="خارطة التطوير المقترحة">
          <div className={styles.panelHeader}>
            <div className={styles.panelTitleWrap}>
              <h2 className={styles.panelTitle}>
                <Rocket size={20} aria-hidden="true" />
                خارطة التطوير والسكيلز المقترحة (قسم 11)
              </h2>
              <p className={styles.panelSub}>
                تتبع حالة الـ 8 مبادرات الهندسية المقترحة، وانسخ برومبت تنفيذ كل مبادرة بضغطة واحدة.
              </p>
            </div>
          </div>

          <div className={styles.cardsGrid}>
            {ROADMAP_SKILLS.map((skill) => {
              const currentStatus = roadmapStatuses[skill.id] || skill.defaultStatus;
              const statusMeta = statusBadgeMeta(currentStatus);
              const prioMeta = priorityBadgeMeta(skill.priority);
              return (
                <article key={skill.id} className={styles.card}>
                  <div className={styles.rowBetween}>
                    <div className={styles.chipsRow}>
                      <span className={`${styles.badge} ${prioMeta.className}`}>أولوية: {prioMeta.label}</span>
                      <span className={`${styles.badge} ${statusMeta.className}`}>{statusMeta.label}</span>
                    </div>
                    <span className={styles.monoTag}>{skill.standardSection}</span>
                  </div>

                  <div className={styles.panelTitleWrap}>
                    <h3 className={styles.panelTitle}>{skill.title}</h3>
                    <span className={styles.monoTag}>{skill.code}</span>
                  </div>

                  <div className={styles.chipsRow}>
                    {skill.targetFiles.map((tf) => (
                      <span key={tf} className={styles.monoTag}>
                        {tf}
                      </span>
                    ))}
                  </div>

                  <div className={styles.promptBox}>{skill.prompt}</div>

                  <div className={styles.rowBetween}>
                    <label className={styles.chipsRow}>
                      <span className={styles.kvLabel}>الحالة:</span>
                      <select
                        aria-label={`تغيير حالة ${skill.title}`}
                        className={styles.sunkenSelect}
                        value={currentStatus}
                        onChange={(e) => updateRoadmapStatus(skill.id, e.target.value as ItemStatus)}
                      >
                        <option value="planned">مخطط</option>
                        <option value="in_progress">قيد التنفيذ</option>
                        <option value="active">نشط (منقول لقسم 10)</option>
                        <option value="blocked">موقوف</option>
                      </select>
                    </label>

                    <button
                      type="button"
                      className={styles.actionBtn}
                      onClick={() => void handleCopyPrompt(skill.title, skill.prompt)}
                    >
                      <Copy size={15} aria-hidden="true" />
                      <span>نسخ البرومبت</span>
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}

      {/* TAB 5: Prompts & Weekly Sync */}
      {activeTab === 'prompts' && (
        <section className={styles.panel} aria-label="فهرس البرومبتات والمراجعة الأسبوعية">
          <div className={styles.panelHeader}>
            <div className={styles.panelTitleWrap}>
              <h2 className={styles.panelTitle}>
                <ClipboardCheck size={20} aria-hidden="true" />
                بلوكا البرومبتات (قسم 8 للتسويق + قسم 12 للهندسة) والمراجعة الأسبوعية
              </h2>
              <p className={styles.panelSub}>
                فصل واضح بين برومبتات المحتوى والإعلانات وبرومبتات التطوير والواجهة من skill-standard.md.
              </p>
            </div>
            <div className={styles.chipsRow}>
              <div style={{ position: 'relative', minWidth: '15rem' }}>
                <Search
                  size={15}
                  aria-hidden="true"
                  style={{ position: 'absolute', right: '0.75rem', top: '0.8rem', color: 'var(--text-muted)' }}
                />
                <input
                  type="search"
                  className={styles.sunkenInput}
                  style={{ paddingInlineStart: '2.2rem' }}
                  placeholder="ابحث في البرومبتات..."
                  value={promptQuery}
                  onChange={(e) => setPromptQuery(e.target.value)}
                />
              </div>
              <select
                aria-label="تصفية حسب الإدارة"
                className={styles.sunkenSelect}
                value={promptDeptFilter}
                onChange={(e) => setPromptDeptFilter(e.target.value as 'all' | DepartmentId)}
              >
                <option value="all">كل الإدارات</option>
                <option value="marketing">التسويق والنمو (1–8)</option>
                <option value="design">التصميم UI/UX (9)</option>
                <option value="engineering">الهندسة (10)</option>
                <option value="integration">الربط والإطلاق (13)</option>
                <option value="roadmap">التطوير والماستر (11)</option>
              </select>
            </div>
          </div>

          <div className={styles.cardsGrid}>
            {filteredPrompts.map((item) => (
              <article key={item.id} className={styles.card}>
                <div className={styles.rowBetween}>
                  <span className={`${styles.badge} ${styles.badgeAccent}`}>{item.code}</span>
                  <span className={styles.monoTag}>{DEPT_LABELS[item.departmentId]}</span>
                </div>
                <h3 className={styles.panelTitle}>{item.title}</h3>
                <span className={styles.subUnitDesc}>{item.whenToUse}</span>
                <div className={styles.promptBox}>{item.prompt}</div>
                <div className={styles.rowBetween}>
                  <span className={styles.kvLabel}>المرجع الكامل للتفاصيل: skill-standard.md</span>
                  <button
                    type="button"
                    className={`${styles.actionBtn} ${styles.actionBtnPrimary}`}
                    onClick={() => void handleCopyPrompt(item.code, item.prompt)}
                  >
                    <Copy size={15} aria-hidden="true" />
                    <span>نسخ البرومبت</span>
                  </button>
                </div>
              </article>
            ))}
          </div>

          <div className={styles.subcard}>
            <h3 className={styles.panelTitle}>
              <CheckCircle2 size={18} aria-hidden="true" />
              شيك ليست المزامنة الأسبوعية بين الإدارات
            </h3>
            <div className={styles.list}>
              {WEEKLY_SYNC_CHECKLIST.map((wk) => (
                <label key={wk.id} className={styles.checkRow}>
                  <input
                    type="checkbox"
                    checked={Boolean(weeklyChecks[wk.id])}
                    onChange={() => toggleWeeklyItem(wk.id)}
                  />
                  <span className={styles.kvText}>{wk.label}</span>
                </label>
              ))}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
