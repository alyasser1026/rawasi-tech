import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

test('QueryProvider uses stale-while-revalidate defaults so persisted IDB cache never blocks fresh fetches online', () => {
  const src = read('components/QueryProvider.tsx');
  assert.match(src, /staleTime:\s*0\b/);
  assert.match(src, /refetchOnWindowFocus:\s*true\b/);
  assert.match(src, /refetchOnReconnect:\s*true\b/);
  assert.match(src, /refetchOnMount:\s*true\b/);
  assert.match(src, /buster:\s*`\$\{companyBuster\}:v4`/);
});

test('useRealtimeSync invalidates cross-module job orders, BOQ budgets, and projects on labor/expense/BOQ updates and tab resume', () => {
  const src = read('lib/useRealtimeSync.tsx');
  assert.ok(src.includes("'boq_budget'"), 'REALTIME_TABLES must include boq_budget');
  assert.ok(src.includes("'material_issue_lines'"), 'REALTIME_TABLES must include material_issue_lines');
  assert.ok(src.includes("'partners_phones_lookup'"), 'partners must still invalidate partners_phones_lookup');
  assert.ok(src.includes("refetchType: 'active'"), 'visibility/online resume must refresh active queries');
  const laborBlock = src.slice(src.indexOf('labor_daily_logs:'), src.indexOf('expenses:'));
  assert.ok(laborBlock.includes("'labor_logs'"));
  assert.ok(laborBlock.includes("'job_orders'"));
  assert.ok(laborBlock.includes("'job_order_performance'"));
  assert.ok(laborBlock.includes("'projects'"));
});

test('labor_logs and expenses do not lock React Query with 5-minute staleTime', () => {
  const laborSrc = read('app/labor_logs/labor_logs_logic.ts');
  assert.doesNotMatch(laborSrc, /staleTime:\s*1000\s*\*\s*60\s*\*\s*5/);
  assert.match(laborSrc, /staleTime:\s*0\b/);

  const expSrc = read('app/expenses/expenses_logic.ts');
  assert.doesNotMatch(expSrc, /staleTime:\s*1000\s*\*\s*60\s*\*\s*5/);
  assert.match(expSrc, /staleTime:\s*0\b/);
});
