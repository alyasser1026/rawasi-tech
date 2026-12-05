import { normalizeComboText, tokenizeComboQuery } from './smartComboSearch.ts';

export interface LaborLogsFilterOptions {
  searchTerm?: string;
  filterStatus?: string;
  dateFrom?: string;
  dateTo?: string;
}

const SEARCHABLE_FIELDS = [
  'worker_name',
  'site_ref',
  'work_item',
  'skill_level',
  'sub_contractor',
  'production_desc',
  'notes',
  'work_date',
  'unit',
  'tareeha',
  'productivity',
  'daily_wage',
] as const;

function getWorkDateTimestamp(workDate: unknown): number {
  if (!workDate) return 0;
  const ts = new Date(String(workDate)).getTime();
  return Number.isFinite(ts) ? ts : 0;
}

function normalizeIsoDate(value: unknown): string {
  const raw = String(value ?? '').trim();
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(raw);
  return match ? match[1] : '';
}

function matchesSearchTokens(log: Record<string, any>, tokens: string[]): boolean {
  if (tokens.length === 0) return true;

  const normalizedFields = SEARCHABLE_FIELDS
    .map((field) => normalizeComboText(log?.[field]))
    .filter(Boolean);

  if (normalizedFields.length === 0) return false;
  return tokens.every((tok) => normalizedFields.some((fieldText) => fieldText.includes(tok)));
}

function matchesDateRange(log: Record<string, any>, dateFrom?: string, dateTo?: string): boolean {
  const fromStr = normalizeIsoDate(dateFrom);
  const toStr = normalizeIsoDate(dateTo);
  if (!fromStr && !toStr) return true;

  const logDateStr = normalizeIsoDate(log?.work_date);
  if (logDateStr) {
    if (fromStr && logDateStr < fromStr) return false;
    if (toStr && logDateStr > toStr) return false;
    return true;
  }

  const logTs = getWorkDateTimestamp(log?.work_date);
  if (!logTs) return false;
  if (fromStr && logTs < new Date(fromStr).getTime()) return false;
  if (toStr && logTs > new Date(toStr).getTime()) return false;
  return true;
}

/**
 * Deduplicates (prioritizing queued offline entries), sorts newest-first by `work_date`,
 * and filters labor daily logs with Arabic-normalized tokenized matching across all key columns.
 */
export function filterLaborLogs<T extends Record<string, any>>(
  logs: T[],
  options: LaborLogsFilterOptions = {}
): T[] {
  const uniqueLogsMap = new Map<string, T>();
  for (const item of logs || []) {
    if (item && item.id && !uniqueLogsMap.has(String(item.id))) {
      uniqueLogsMap.set(String(item.id), item);
    }
  }

  const sortedLogs = Array.from(uniqueLogsMap.values()).sort(
    (a, b) => getWorkDateTimestamp(b.work_date) - getWorkDateTimestamp(a.work_date)
  );

  const tokens = tokenizeComboQuery(options.searchTerm ?? '');
  const filterStatus = options.filterStatus || 'الكل';

  return sortedLogs.filter((log) => {
    if (!matchesSearchTokens(log, tokens)) return false;

    const matchesStatus =
      filterStatus === 'الكل' ||
      (filterStatus === 'معتمد' && log.is_posted === true) ||
      (filterStatus === 'معلق' && (log.is_posted === false || log.is_posted === null || log.is_posted === undefined));

    if (!matchesStatus) return false;
    return matchesDateRange(log, options.dateFrom, options.dateTo);
  });
}
