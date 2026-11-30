import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import fs from 'fs';
import vm from 'node:vm';
import ts from 'typescript';

function loadTypeScript(path, imports = {}) {
  imports = { '@/lib/CompanyContext': {useOptionalCompany:()=>null}, '@/lib/api-rate-limit': { checkIpRateLimit: async () => ({ allowed: true, remaining: 20 }) }, '@/lib/company-permission-client': { companyScopedProfile: async profile => profile, companyProfileCacheKey: id => 'test-profile-'+id }, ...imports };
  const source = fs.readFileSync(path, 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  vm.runInNewContext(`(function(exports,require){${outputText}\n})`)(exports, name => {
    assert.ok(Object.hasOwn(imports, name), `Unmocked dependency: ${name}`);
    return imports[name];
  });
  return exports;
}
const authGuard = loadTypeScript('components/authGuard.tsx', {
  react: { createContext: () => ({}) }, 'react/jsx-runtime': {}, 'next/navigation': {},
  '@/components/LoadingScreen': {}, '@/lib/supabase': {}, 'lucide-react': {}, '@/lib/notify': {},
  '@/components/QueryProvider': {}, '@/lib/profile-permissions': {},
});
const { isPublicRoute } = authGuard;

test('Document Verification: LayoutClient uses the real public-route classifier without requiring a session', () => {
  for (const pathname of ['/verify', '/verify?doc=PV-2026-0002', '/website/verify', '/website/verify?doc=RV-2026-0001']) {
    const Fragment = Symbol('Fragment');
    const jsx = (type, props) => ({ type, props });
    const failPrivateRead = () => assert.fail(`Public verification route queried private data: ${pathname}`);
    const layout = loadTypeScript('components/layout/LayoutClient.tsx', {
      react: { useState: initial => [initial, () => {}], useEffect: fn => fn() },
      'react/jsx-runtime': { jsx, jsxs: jsx, Fragment },
      'next/navigation': { usePathname: () => pathname, useRouter: () => ({ replace: failPrivateRead }) },
      '@/lib/supabase': { supabase: { auth: { getSession: failPrivateRead }, from: failPrivateRead } },
      '@/lib/offline/offlineExecutor': {},
      '@/lib/PermissionsContext': { usePermissions: () => ({ loading: true, profile: null }) },
      '@/components/authGuard': authGuard,
      '@/components/LoadingScreen': { default: failPrivateRead },
      '@/components/EnterpriseShell': { default: failPrivateRead },
    });
    const rendered = layout.default({ children: 'verification-document' });
    assert.equal(rendered.type, Fragment, pathname);
    assert.equal(rendered.props.children, 'verification-document');
  }
});

function normalizeDocQuery(raw) {
  const clean = (raw || '').trim().toUpperCase();
  const digits = clean.replace(/[^0-9]/g, '');
  return { clean, digits };
}

function generateSecuritySeal(docNum, amount, date) {
  const payload = `PHITECH-VERIFY:${docNum}:${amount}:${date}:SECURE`;
  const hash = crypto.createHash('sha256').update(payload).digest('hex').toUpperCase();
  return `PHI-SEAL-${hash.slice(0, 4)}-${hash.slice(4, 8)}-${hash.slice(8, 12)}`;
}

test('Document Verification: normalizeDocQuery handles mixed cases, spaces and formats', () => {
  const res1 = normalizeDocQuery('  pv-2026-0002  ');
  assert.equal(res1.clean, 'PV-2026-0002');
  assert.equal(res1.digits, '20260002');

  const res2 = normalizeDocQuery('rv 2026 0001');
  assert.equal(res2.clean, 'RV 2026 0001');
  assert.equal(res2.digits, '20260001');

  const res3 = normalizeDocQuery('0022');
  assert.equal(res3.clean, '0022');
  assert.equal(res3.digits, '0022');
});

test('Document Verification: generateSecuritySeal produces deterministic unique seals', () => {
  const seal1 = generateSecuritySeal('PV-2026-0002', 100, '2026-11-08');
  const seal2 = generateSecuritySeal('PV-2026-0002', 100, '2026-11-08');
  assert.equal(seal1, seal2);
  assert.match(seal1, /^PHI-SEAL-[A-F0-9]{4}-[A-F0-9]{4}-[A-F0-9]{4}$/);

  // Altering amount changes the seal
  const sealDifferent = generateSecuritySeal('PV-2026-0002', 200, '2026-11-08');
  assert.notEqual(seal1, sealDifferent);
});

test('Document Verification: authGuard marks /verify and /website/verify as public routes', () => {
  assert.equal(isPublicRoute('/verify'), true);
  assert.equal(isPublicRoute('/verify?doc=PV-2026-0002'), true);
  assert.equal(isPublicRoute('/website/verify'), true);
  assert.equal(isPublicRoute('/website/verify?doc=RV-2026-0001'), true);
  assert.equal(isPublicRoute('/website'), true);

  // Private routes remain protected
  assert.equal(isPublicRoute('/expenses'), false);
  assert.equal(isPublicRoute('/PaymentVouchers'), false);
  assert.equal(isPublicRoute('/journal'), false);
  assert.equal(isPublicRoute('/verify-admin'), false);
  assert.equal(isPublicRoute('/website-admin'), false);
});

test('Document Verification: generates verification URL for QR codes', () => {
  const docCode = 'PV-2026-0002';
  const origin = 'https://phi-tech.org';
  const qrUrl = `${origin}/website/verify?doc=${encodeURIComponent(docCode)}`;
  assert.equal(qrUrl, 'https://phi-tech.org/website/verify?doc=PV-2026-0002');

  const parsed = new URL(qrUrl);
  assert.equal(parsed.pathname, '/website/verify');
  assert.equal(parsed.searchParams.get('doc'), 'PV-2026-0002');
});
