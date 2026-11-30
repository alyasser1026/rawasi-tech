import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInThisContext } from 'node:vm';
import ts from 'typescript';

const server = { NextResponse: { json: Response.json } };
const userId = '11111111-1111-4111-8111-111111111111';
const otherId = '22222222-2222-4222-8222-222222222222';
const companyId = '33333333-3333-4333-8333-333333333333';
function load(path, imports = {}, env = { NEXT_PUBLIC_SUPABASE_URL: 'https://example.invalid', SUPABASE_SERVICE_ROLE_KEY: 'synthetic-test-key' }) {
  imports = { '@/lib/CompanyContext': {useOptionalCompany:()=>null}, '@/lib/api-rate-limit': { checkIpRateLimit: async () => ({ allowed: true, remaining: 20 }) }, '@/lib/company-permission-client': { companyScopedProfile: async profile => profile, companyProfileCacheKey: id => 'test-profile-'+id }, ...imports };
  const source = readFileSync(new URL(path, import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  });
  const exports = {};
  runInThisContext(`(function(exports,require,process,document){${outputText}\n})`)(exports, name => {
    assert.ok(Object.hasOwn(imports, name), `Unmocked import ${name}`);
    return imports[name];
  }, { env }, {body:{}});
  return exports;
}
const permissions = load('../lib/profile-permissions.ts');
const authorization = load('../lib/admin-authorization.ts', { 'next/server': server });
const request = (token) => new Request('https://example.invalid/test', token ? { headers: { Authorization: `Bearer ${token}` } } : {});

test('optional identity ignores caller IDs without a verified token, including expired sessions', async () => {
  assert.equal(await authorization.resolveOptionalRequestUserId(null, request(), otherId), null);
  for (const getUser of [
    async () => ({ data: { user: null } }),
    async () => ({ data: { user: { id: userId } }, error: new Error('expired') }),
    async () => { throw new Error('offline'); },
  ]) {
    assert.equal(await authorization.resolveOptionalRequestUserId({ auth: { getUser } }, request('invalid'), otherId), null);
  }
});

test('optional identity uses the verified token owner instead of the body UUID', async () => {
  const seen = [];
  const client = { auth: { async getUser(token) { seen.push(token); return { data: { user: { id: userId } } }; } } };
  assert.equal(await authorization.resolveOptionalRequestUserId(client, request('verified'), otherId), userId);
  assert.deepEqual(seen, ['verified']);
});

test('normalization retains unknown modules and legacy action grants while canonical flags take precedence', () => {
  const source = { projects: ['view', 'edit'], future_module: { view: true, export: true }, default_page: '/projects',
    boq_budget: { view: true, edit: true }, boqbudget: { edit: false }, cost_allocation: ['view'] };
  const normalized = permissions.normalizeProfilePermissions(source, { projects: { view: false, edit: false, create: false }, boqbudget: { view: false, edit: false } });
  assert.deepEqual(normalized.projects, { view: true, edit: true, create: false });
  assert.deepEqual(normalized.future_module, source.future_module);
  assert.equal(normalized.default_page, '/projects');
  assert.deepEqual(normalized.boqbudget, { view: true, edit: false });
  assert.deepEqual(normalized.costallocation, { view: true });
  assert.equal(Object.hasOwn(normalized, 'boq_budget'), false);
  assert.deepEqual(source.projects, ['view', 'edit']);
});

test('navigation and guards accept either historical module spelling without treating false or strings as grants', () => {
  for (const [canonical, alias] of [['boqbudget', 'boq_budget'], ['costallocation', 'cost_allocation']]) {
    for (const key of [canonical, alias]) {
      for (const queryKey of [canonical, alias]) {
        assert.equal(permissions.hasModulePermission({ [key]: ['view'] }, queryKey, 'view'), true);
      }
    }
    assert.equal(permissions.hasModulePermission({ [canonical]: { view: false }, [alias]: { view: true } }, canonical, 'view'), false);
    assert.equal(permissions.hasModulePermission({ [canonical]: { view: 'false' } }, alias, 'view'), false);
  }
  for (const module of ['website-admin', 'departments', 'bot-users']) {
    assert.equal(permissions.hasModulePermission({ settings: { view: true } }, module, 'view'), true);
    assert.equal(permissions.hasModulePermission({ [module]: { view: true } }, 'settings', 'view'), false);
  }
});

test('active super admins are recognized without an is_admin flag; inactive administrators are rejected', () => {
  assert.equal(permissions.isActivePlatformAdmin({ role: 'super_admin', is_admin: false }), true);
  assert.equal(permissions.isActivePlatformAdmin({ role: 'super_admin', is_active: false }), false);
  assert.equal(permissions.isActivePlatformAdmin({ role: 'client', is_admin: false }), false);
});

test('the actual route guard uses the same aliases and accepts super_admin without is_admin', () => {
  for (const [profile, pathname, requiredRoles] of [
    [{ role: 'staff', permissions: { boqbudget: ['view'] } }, '/boqbudget'],
    [{ role: 'staff', permissions: { cost_allocation: { view: true } } }, '/costallocation'],
    [{ role: 'staff', permissions: { settings: { view: true } } }, '/departments'],
    [{ role: 'super_admin', is_admin: false, permissions: {} }, '/team', ['admin']],
  ]) {
    let stateIndex = 0;
    const provider = {};
    const states = [{ id: userId }, profile, false];
    const react = { useState: () => [states[stateIndex++], () => {}], useEffect() {},
      createContext: () => ({ Provider: provider }), useContext() {}, useMemo: fn => fn() };
    const jsx = (type, props) => ({ type, props });
    const guard = load('../components/authGuard.tsx', {
      react, 'react/jsx-runtime': { jsx, jsxs: jsx },
      'next/navigation': { useRouter: () => ({}), usePathname: () => pathname },
      '@/components/LoadingScreen': {}, '@/lib/supabase': {}, 'lucide-react': {}, '@/lib/notify': {},
      '@/components/QueryProvider': {}, '@/lib/profile-permissions': permissions,
    });
    const rendered = guard.default({ children: 'allowed', requiredRoles });
    assert.equal(rendered.type, provider, pathname);
    assert.equal(rendered.props.children, 'allowed');
  }
});

test('profile editor grants belong to selected company and do not inherit global permissions', () => {
  let slot=0, effects=[], effectSlot=0;
  const states=[],deps=[];
  const same=(a,b)=>a&&b&&a.length===b.length&&a.every((v,i)=>v===b[i]);
  const react={useState(initial){const i=slot++;if(!(i in states))states[i]=initial;return[states[i],next=>{states[i]=typeof next==='function'?next(states[i]):next}];},useEffect(fn,d){const i=effectSlot++;if(!same(deps[i],d)){deps[i]=d;effects.push(fn);}}};
  const jsx=(type,props)=>({type,props});
  const component=load('../app/team/profileeditormodal.tsx',{
    react,'react/jsx-runtime':{jsx,jsxs:jsx},'react-dom':{createPortal:n=>n},'@/lib/theme':load('../lib/theme.ts'),
    '@/lib/toast-context':{useToast:()=>({showToast(){}})},'@/components/SmartCombo':{},'@/lib/admin-api':{},'lucide-react':{},'@/lib/notify':{},'@/lib/roleRouter':load('../lib/roleRouter.ts'),'@/lib/profile-permissions':permissions,
  });
  const props={isOpen:true,record:{id:userId,permissions:{invoices:{post:true}}},companies:[{id:companyId,name:'TEST A'}],initialCompanyAssignments:[{company_id:companyId,role:'member',is_default:true,permissions:{projects:['view','edit'],custom_module:{view:true},boq_budget:{view:true}}}],onSave(){},onClose(){}};
  for(let i=0;i<6;i++){slot=0;effectSlot=0;effects=[];component.default(props);if(!effects.length)break;for(const effect of effects)effect();}
  const form=states.find(v=>v&&typeof v==='object'&&'full_name' in v);
  assert.equal(form.permissions.projects.view,true);assert.equal(form.permissions.projects.edit,true);
  assert.equal(form.permissions.custom_module.view,true);assert.equal(form.permissions.boqbudget.view,true);
  assert.equal(form.permissions.invoices.post,false,'global profile grants must not leak into company');
});

function adminRoute({ rpcError = null } = {}) {
  const calls = [];
  const client = {
    from(table) {
      assert.equal(table, 'profiles', 'membership changes must use the transaction RPC');
      return { update(payload) { calls.push(['profile', payload]); return { async eq() { return { error: null }; } }; } };
    },
    async rpc(name, args) { calls.push(['rpc', name, args]); return { error: rpcError }; },
  };
  const routes = load('../app/api/admin/users/route.ts', {
    'next/server': server,
    '@/lib/profile-permissions': permissions,
    '@supabase/supabase-js': { createClient: () => client },
    '@/lib/profile-permissions': permissions,
    '@/lib/admin-authorization': { authorizeAdminRequest: async () => ({ client, error: null }) },
  });
  return { routes, calls };
}
const updateRequest = assignments => new Request('https://example.invalid/api/admin/users', {
  method: 'PUT', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ userId, full_name: 'Synthetic user', role: 'staff', permissions: {}, company_assignments: assignments }),
});

test('admin user save sends normalized memberships to one atomic RPC and never deletes them directly', async () => {
  const { routes, calls } = adminRoute();
  const response = await routes.PUT(updateRequest([
    { company_id: companyId, role: 'admin', is_default: false },
    { company_id: otherId, role: 'member', is_default: true },
    { company_id: companyId, role: 'member', is_default: true },
  ]));
  assert.equal(response.status, 200);
  assert.deepEqual(calls.filter(call => call[0] === 'rpc'), [['rpc', 'admin_replace_user_company_assignments', {
    p_user_id: userId, p_assignments: [
      { company_id: companyId, role: 'admin', is_default: false },
      { company_id: otherId, role: 'member', is_default: true },
    ],
  }]]);
});

test('membership RPC errors fail the save without an unsafe DELETE/INSERT fallback', async () => {
  const { routes, calls } = adminRoute({ rpcError: { code: '23503', message: 'synthetic invalid company' } });
  const response = await routes.PUT(updateRequest([{ company_id: companyId }]));
  assert.equal(response.status, 500);
  assert.match((await response.json()).error, /لم يتم تغيير عضويات المستخدم/);
  assert.equal(calls.filter(call => call[0] === 'rpc').length, 1);
});

test('missing assignments keep memberships unchanged, while an explicit empty list clears them atomically', async () => {
  for (const assignments of [undefined, []]) {
    const { routes, calls } = adminRoute();
    assert.equal((await routes.PUT(updateRequest(assignments))).status, 200);
    const rpcCalls = calls.filter(call => call[0] === 'rpc');
    assert.equal(rpcCalls.length, assignments ? 1 : 0);
    if (assignments) assert.deepEqual(rpcCalls[0][2].p_assignments, []);
  }
});

test('admin routes accept configured server URL/secret key and fail closed without either setting', async () => {
  for (const env of [
    { SUPABASE_URL: 'https://example.invalid', SUPABASE_SECRET_KEY: 'synthetic-secret' },
    { SUPABASE_URL: 'https://example.invalid' },
    { SUPABASE_SECRET_KEY: 'synthetic-secret' },
  ]) {
    const calls = [];
    const routes = load('../app/api/admin/users/route.ts', {
      'next/server': server,
    '@/lib/profile-permissions': permissions,
      '@supabase/supabase-js': { createClient(url, key) {
        calls.push({ url, key });
        return { from() { return { select() { return {
          eq() { return this; }, order() { return this; }, then(resolve) { resolve({ data: [], error: null }); },
        }; } }; } };
      } },
      '@/lib/admin-authorization': { authorizeAdminRequest: async (_request, getClient) => ({ client: getClient(), error: null }) },
    }, env);
    const response = await routes.GET(request('verified-admin'));
    const configured = Boolean(env.SUPABASE_URL && env.SUPABASE_SECRET_KEY);
    assert.equal(response.status, configured ? 200 : 503);
    assert.equal(calls.length, configured ? 1 : 0, 'missing configuration must not create a placeholder client');
    if (configured) assert.deepEqual(calls[0], { url: env.SUPABASE_URL, key: env.SUPABASE_SECRET_KEY });
  }
});

function storeRoute({ noConfig = false, saveError = null, savedId = 'saved-order', user = { id: userId } } = {}) {
  const calls = { writes: [], notifications: [], auth: [] };
  const client = {
    auth: { async getUser(token) { calls.auth.push(token); return { data: { user }, error: null }; } },
    from(table) {
      assert.equal(table, 'user_requests');
      return { insert(payload) {
        calls.writes.push(payload);
        return { select(columns) { assert.equal(columns, 'id'); return {
          async maybeSingle() { return { data: savedId ? { id: savedId } : null, error: saveError }; },
        }; } };
      } };
    },
  };
  const routes = load('../app/api/website-store/route.ts', {
    'next/server': server,
    '@/lib/profile-permissions': permissions,
    '@supabase/supabase-js': { createClient: () => client },
    '@/app/site/delivery-location': load('../app/site/delivery-location.ts'),
    '@/lib/store-order-telegram': { async sendStoreTelegramNotification(payload) { calls.notifications.push(payload); } },
    '@/lib/api-rate-limit': { checkIpRateLimit: () => ({ allowed: true }) },
    '@/lib/admin-authorization': authorization,
  }, noConfig ? {} : { SUPABASE_URL: 'https://example.invalid', SUPABASE_SECRET_KEY: 'synthetic-secret' });
  return { routes, calls };
}
const storeRequest = (token) => new Request('https://example.invalid/api/website-store', {
  method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  body: JSON.stringify({ customerName: 'Synthetic customer', customerPhone: '01012345678', userId: otherId, items: [] }),
});

test('store orders fail closed without a database and do not send a notification', async () => {
  const { routes, calls } = storeRoute({ noConfig: true });
  const response = await routes.POST(storeRequest());
  assert.equal(response.status, 503);
  assert.notEqual((await response.json()).ok, true);
  assert.deepEqual(calls.writes, []);
  assert.deepEqual(calls.notifications, []);
});

test('store orders require an actual saved row ID and never notify or report success on failed persistence', async () => {
  for (const options of [{ saveError: { code: '23503', message: 'synthetic SQL detail' } }, { savedId: null }]) {
    const { routes, calls } = storeRoute(options);
    const response = await routes.POST(storeRequest());
    const body = await response.json();
    assert.equal(response.status, 503);
    assert.notEqual(body.ok, true);
    assert.equal(body.id, undefined);
    assert.equal(body.refCode, undefined);
    assert.doesNotMatch(body.error, /23503|SQL/);
    assert.equal(calls.writes.length, 1);
    assert.deepEqual(calls.notifications, []);
  }
});

test('saved store orders return the database ID; signed-in identity is verified and guest IDs are ignored', async () => {
  for (const token of [undefined, 'verified-customer']) {
    const { routes, calls } = storeRoute();
    const response = await routes.POST(storeRequest(token));
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.ok, true);
    assert.equal(body.id, 'saved-order');
    assert.match(body.refCode, /^ORD-/);
    assert.equal(calls.writes[0].user_id, token ? userId : null);
    assert.equal(calls.notifications.length, 1);
    assert.equal(calls.notifications[0].refCode, body.refCode);
  }
});
