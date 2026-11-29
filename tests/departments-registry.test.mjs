import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const rootDir = new URL('..', import.meta.url);

function loadTsModule(relativePath) {
  const source = readFileSync(new URL(relativePath, import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const moduleExports = {};
  const evaluate = vm.runInThisContext(`(function (exports, require) { ${outputText} })`);
  evaluate(moduleExports, (name) => {
    throw new Error(`Unexpected dependency in pure module ${relativePath}: ${name}`);
  });
  return moduleExports;
}

const {
  DEPARTMENTS,
  DEPARTMENT_HANDOFFS,
  PRE_LAUNCH_BLOCKERS,
  ROADMAP_SKILLS,
  PROMPT_REGISTRY,
  WEEKLY_SYNC_CHECKLIST,
  evaluateLeadSla,
} = loadTsModule('../lib/departments/registry.ts');

test('all 5 department pillars exist and every docRef points to an existing file on disk', () => {
  const expectedIds = ['marketing', 'design', 'engineering', 'roadmap', 'integration'];
  assert.deepEqual(
    DEPARTMENTS.map((d) => d.id),
    expectedIds
  );

  const allDocRefs = [
    ...DEPARTMENTS.flatMap((d) => d.docRefs),
    ...DEPARTMENT_HANDOFFS.flatMap((h) => h.docRefs),
    ...PRE_LAUNCH_BLOCKERS.map((b) => b.docRef),
  ];

  for (const relPath of new Set(allDocRefs)) {
    const fileUrl = new URL(relPath, rootDir);
    assert.equal(existsSync(fileUrl), true, `Expected docRef path to exist on disk: ${relPath}`);
  }
});

test('all handoffs connect valid department IDs with positive SLA', () => {
  const validIds = new Set(DEPARTMENTS.map((d) => d.id));
  assert.equal(DEPARTMENT_HANDOFFS.length, 6);

  for (const handoff of DEPARTMENT_HANDOFFS) {
    assert.ok(validIds.has(handoff.fromDepartment), `Invalid fromDepartment: ${handoff.fromDepartment}`);
    assert.ok(validIds.has(handoff.toDepartment), `Invalid toDepartment: ${handoff.toDepartment}`);
    assert.ok(handoff.slaMinutes > 0, `SLA must be positive for ${handoff.id}`);
    assert.ok(handoff.gateRule.trim().length > 0);
  }
});

test('roadmap has 8 unique skills and prompt registry + weekly checklist are complete', () => {
  assert.equal(ROADMAP_SKILLS.length, 8);
  const codes = new Set(ROADMAP_SKILLS.map((r) => r.code));
  assert.equal(codes.size, 8);
  const agentsGov = ROADMAP_SKILLS.find((r) => r.code === 'workspace-agents-governance');
  assert.equal(agentsGov?.defaultStatus, 'active');

  assert.ok(PROMPT_REGISTRY.length >= 8);
  for (const item of PROMPT_REGISTRY) {
    assert.ok(item.code.startsWith('PROMPT-'), item.code);
    assert.ok(item.title.trim().length > 0, item.code);
    assert.ok(item.prompt.trim().length > 20, item.code);
  }

  assert.ok(WEEKLY_SYNC_CHECKLIST.length >= 5);
});

test('evaluateLeadSla detects open leads exceeding 60 minutes, ignores closed leads and invalid dates', () => {
  const now = Date.parse('2026-11-28T10:00:00Z');
  const summary = evaluateLeadSla(
    [
      { id: '1', refCode: 'ORD-1', type: 'store_order', customerName: 'أحمد', status: 'جديد', createdAt: '2026-11-28T08:00:00Z' }, // 120m -> breached
      { id: '2', refCode: 'PRP-2', type: 'property_inquiry', customerName: 'سارة', status: 'pending', createdAt: '2026-11-28T08:45:00Z' }, // 75m -> breached
      { id: '3', refCode: 'MNT-3', type: 'maintenance_request', customerName: 'كريم', status: 'جديد', createdAt: '2026-11-28T09:20:00Z' }, // 40m -> within SLA
      { id: '4', refCode: 'ORD-4', type: 'store_order', customerName: 'منى', status: 'تم التواصل', createdAt: '2026-11-27T08:00:00Z' }, // closed -> ignored
      { id: '5', refCode: 'ORD-5', type: 'store_order', customerName: 'طارق', status: 'جديد', createdAt: 'not-a-date' }, // invalid -> ignored
    ],
    now,
    60
  );

  assert.equal(summary.slaMinutes, 60);
  assert.equal(summary.totalOpen, 3);
  assert.equal(summary.withinSla, 1);
  assert.equal(summary.breachedCount, 2);
  assert.deepEqual(
    summary.breachedLeads.map((l) => [l.refCode, l.ageMinutes]),
    [
      ['ORD-1', 120],
      ['PRP-2', 75],
    ]
  );
});

test('signup and login confirmation redirect helpers guard against localhost links', () => {
  const signupSource = readFileSync(new URL('../app/signup/page.tsx', import.meta.url), 'utf8');
  assert.match(signupSource, /resolvePublicAuthOrigin/);
  assert.match(signupSource, /getAuthEmailRedirectTo/);
  assert.match(signupSource, /emailRedirectTo/);

  const loginLogicSource = readFileSync(new URL('../app/login/login_logic.ts', import.meta.url), 'utf8');
  assert.match(loginLogicSource, /resolvePublicAuthOrigin/);
  assert.match(loginLogicSource, /getAuthEmailRedirectTo/);
});
