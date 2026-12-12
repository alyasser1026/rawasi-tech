import { useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '@/lib/supabase';
import { useCompany } from '@/lib/CompanyContext';
import { PHI_REALTIME_TABLE_EVENT } from '@/lib/useRealtimeSync';

// Flag to prevent spamming 404 queries if daily_cash_closings table is not yet migrated
let hasDailyCashClosingsTable = true;

const AUDIT_FRESH_CACHE_MS = 10_000;
const AUDIT_POLL_INTERVAL_MS = 60_000;
const REALTIME_DEBOUNCE_MS = 400;

const WATCHED_AUDIT_TABLES = new Set([
  '*',
  'manual_journals',
  'journal_headers',
  'payment_vouchers',
  'receipt_vouchers',
  'invoices',
  'expenses',
  'material_issues',
  'daily_cash_closings',
]);

export interface AuditPendingCounts {
  manualJournals: number;
  paymentVouchers: number;
  receiptVouchers: number;
  salesInvoices: number;
  expenses: number;
  materialIssues: number;
  accountingAdjustments: number;
  fleetTrips: number;
  cashierShifts: number;
  totalPending: number;
}

const DEFAULT_COUNTS: AuditPendingCounts = {
  manualJournals: 0,
  paymentVouchers: 0,
  receiptVouchers: 0,
  salesInvoices: 0,
  expenses: 0,
  materialIssues: 0,
  accountingAdjustments: 0,
  fleetTrips: 0,
  cashierShifts: 0,
  totalPending: 0,
};

const cachedCountsByCompany = new Map<string, { counts: AuditPendingCounts; fetchedAt: number }>();
const inFlightByCompany = new Map<string, Promise<AuditPendingCounts>>();
const listenersByCompany = new Map<string, Set<(counts: AuditPendingCounts) => void>>();

function subscribeCompanyCounts(companyId: string, listener: (counts: AuditPendingCounts) => void): () => void {
  let set = listenersByCompany.get(companyId);
  if (!set) {
    set = new Set();
    listenersByCompany.set(companyId, set);
  }
  set.add(listener);
  return () => {
    const current = listenersByCompany.get(companyId);
    if (!current) return;
    current.delete(listener);
    if (current.size === 0) {
      listenersByCompany.delete(companyId);
    }
  };
}

function notifyCompanyListeners(companyId: string, counts: AuditPendingCounts): void {
  const listeners = listenersByCompany.get(companyId);
  if (!listeners) return;
  for (const listener of listeners) {
    listener(counts);
  }
}

async function queryAuditPendingCounts(companyId: string): Promise<AuditPendingCounts> {
  // 1. Manual journals (or journal headers)
  const mjPromise = supabase
    .from('manual_journals')
    .select('id', { count: 'exact', head: true })
    .eq('company_id', companyId)
    .neq('status', 'معتمد');

  // 2. Payment vouchers (is_posted = false)
  const pvPromise = supabase
    .from('payment_vouchers')
    .select('id', { count: 'exact', head: true })
    .eq('company_id', companyId)
    .eq('is_posted', false);

  // 3. Receipt vouchers (status != 'معتمد')
  const rvPromise = supabase
    .from('receipt_vouchers')
    .select('id', { count: 'exact', head: true })
    .eq('company_id', companyId)
    .neq('status', 'معتمد');

  // 4. Sales invoices (status != 'معتمد')
  const invPromise = supabase
    .from('invoices')
    .select('id', { count: 'exact', head: true })
    .eq('company_id', companyId)
    .neq('status', 'معتمد');

  // 5. Expenses (is_posted = false)
  const expPromise = supabase
    .from('expenses')
    .select('id', { count: 'exact', head: true })
    .eq('company_id', companyId)
    .eq('is_posted', false);

  // 6. Material issues (is_posted = false)
  const miPromise = supabase
    .from('material_issues')
    .select('id', { count: 'exact', head: true })
    .eq('company_id', companyId)
    .eq('is_posted', false);

  // 7. Accounting adjustments (daily cash closings pending if table exists)
  const ccPromise = hasDailyCashClosingsTable
    ? (async () => {
        try {
          const res = await supabase
            .from('daily_cash_closings')
            .select('id', { count: 'exact', head: true })
            .eq('company_id', companyId)
            .eq('status', 'pending');
          if (
            res.error &&
            (res.error.code === '42P01' ||
              res.error.code === 'PGRST205' ||
              res.error.code === 'PGRST204' ||
              (res.error as any).status === 404 ||
              String(res.error.message).includes('404'))
          ) {
            hasDailyCashClosingsTable = false;
            return { count: 0, error: null };
          }
          return res;
        } catch {
          hasDailyCashClosingsTable = false;
          return { count: 0, error: null };
        }
      })()
    : Promise.resolve({ count: 0, error: null });

  const [mjRes, pvRes, rvRes, invRes, expRes, miRes, ccRes] = await Promise.all([
    mjPromise,
    pvPromise,
    rvPromise,
    invPromise,
    expPromise,
    miPromise,
    ccPromise,
  ]);

  const mj = Math.max(0, mjRes.count || 0);
  const pv = Math.max(0, pvRes.count || 0);
  const rv = Math.max(0, rvRes.count || 0);
  const inv = Math.max(0, invRes.count || 0);
  const exp = Math.max(0, expRes.count || 0);
  const mi = Math.max(0, miRes.count || 0);
  const cc = Math.max(0, ccRes.count || 0);
  const trips = 0;
  const shifts = 0;

  return {
    manualJournals: mj,
    paymentVouchers: pv,
    receiptVouchers: rv,
    salesInvoices: inv,
    expenses: exp,
    materialIssues: mi,
    accountingAdjustments: cc,
    fleetTrips: trips,
    cashierShifts: shifts,
    totalPending: mj + pv + rv + inv + exp + mi + cc + trips + shifts,
  };
}

export function useAuditPendingCounts() {
  const { activeCompanyId } = useCompany();
  const [counts, setCounts] = useState<AuditPendingCounts>(() =>
    activeCompanyId ? cachedCountsByCompany.get(activeCompanyId)?.counts ?? DEFAULT_COUNTS : DEFAULT_COUNTS
  );
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const isMounted = useRef(true);

  const fetchCounts = useCallback(
    async (options: boolean | { forceNetwork?: boolean; isManualRefresh?: boolean } = false) => {
      const isManualRefresh =
        typeof options === 'boolean' ? options : Boolean(options.isManualRefresh);
      const forceNetwork =
        typeof options === 'boolean' ? options : Boolean(options.forceNetwork || options.isManualRefresh);

      if (!activeCompanyId) {
        if (isMounted.current) {
          setCounts(DEFAULT_COUNTS);
          setIsLoading(false);
          setIsRefreshing(false);
        }
        return;
      }

      if (!isManualRefresh) {
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
          if (isMounted.current) setIsLoading(false);
          return;
        }
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          if (isMounted.current) setIsLoading(false);
          return;
        }
      }

      const cached = cachedCountsByCompany.get(activeCompanyId);
      if (!forceNetwork && cached && Date.now() - cached.fetchedAt < AUDIT_FRESH_CACHE_MS) {
        if (isMounted.current) {
          setCounts(cached.counts);
          setIsLoading(false);
        }
        return;
      }

      if (isManualRefresh && isMounted.current) {
        setIsRefreshing(true);
      }

      try {
        let pending = inFlightByCompany.get(activeCompanyId);
        if (!pending) {
          pending = queryAuditPendingCounts(activeCompanyId)
            .then((nextCounts) => {
              cachedCountsByCompany.set(activeCompanyId, {
                counts: nextCounts,
                fetchedAt: Date.now(),
              });
              notifyCompanyListeners(activeCompanyId, nextCounts);
              return nextCounts;
            })
            .finally(() => {
              if (inFlightByCompany.get(activeCompanyId) === pending) {
                inFlightByCompany.delete(activeCompanyId);
              }
            });
          inFlightByCompany.set(activeCompanyId, pending);
        }

        const nextCounts = await pending;
        if (isMounted.current) {
          setCounts(nextCounts);
        }
      } catch (err) {
        console.warn('Could not fetch audit pending counts:', err);
      } finally {
        if (isMounted.current) {
          setIsLoading(false);
          setIsRefreshing(false);
        }
      }
    },
    [activeCompanyId]
  );

  useEffect(() => {
    isMounted.current = true;

    if (!activeCompanyId) {
      setCounts(DEFAULT_COUNTS);
      setIsLoading(false);
      return () => {
        isMounted.current = false;
      };
    }

    const cached = cachedCountsByCompany.get(activeCompanyId);
    if (cached) {
      setCounts(cached.counts);
      setIsLoading(false);
    }

    const unsubscribe = subscribeCompanyCounts(activeCompanyId, (nextCounts) => {
      if (isMounted.current) {
        setCounts(nextCounts);
        setIsLoading(false);
      }
    });

    void fetchCounts(false);

    const interval = setInterval(() => {
      if (
        (typeof document === 'undefined' || document.visibilityState !== 'hidden') &&
        (typeof navigator === 'undefined' || navigator.onLine !== false)
      ) {
        void fetchCounts(false);
      }
    }, AUDIT_POLL_INTERVAL_MS);

    let realtimeTimer: ReturnType<typeof setTimeout> | null = null;
    const onRealtimeUpdate = (ev: Event) => {
      const detail = (ev as CustomEvent<{ table?: string; companyId?: string }>).detail;
      if (detail?.companyId && detail.companyId !== activeCompanyId) return;
      if (detail?.table && !WATCHED_AUDIT_TABLES.has(detail.table)) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (realtimeTimer) clearTimeout(realtimeTimer);
      realtimeTimer = setTimeout(() => {
        realtimeTimer = null;
        void fetchCounts({ forceNetwork: true, isManualRefresh: false });
      }, REALTIME_DEBOUNCE_MS);
    };

    const onVisibilityChange = () => {
      if (
        document.visibilityState === 'visible' &&
        (typeof navigator === 'undefined' || navigator.onLine !== false)
      ) {
        void fetchCounts(false);
      }
    };

    if (typeof window !== 'undefined') {
      window.addEventListener(PHI_REALTIME_TABLE_EVENT, onRealtimeUpdate);
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibilityChange);
    }

    return () => {
      isMounted.current = false;
      unsubscribe();
      clearInterval(interval);
      if (realtimeTimer) clearTimeout(realtimeTimer);
      if (typeof window !== 'undefined') {
        window.removeEventListener(PHI_REALTIME_TABLE_EVENT, onRealtimeUpdate);
      }
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibilityChange);
      }
    };
  }, [activeCompanyId, fetchCounts]);

  const refresh = useCallback(() => {
    return fetchCounts(true);
  }, [fetchCounts]);

  return {
    counts,
    isLoading,
    isRefreshing,
    refresh,
  };
}
