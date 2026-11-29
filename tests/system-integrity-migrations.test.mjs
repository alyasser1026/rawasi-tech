import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';

const migrationsDir = new URL('../supabase/migrations/', import.meta.url);
const membershipMigration = '20261129180915_admin_atomic_company_assignments.sql';
const milestoneMigration = '20261129180939_project_milestone_company_integrity.sql';

test('active migrations contain unique versions and no rollback scripts', () => {
  const files = readdirSync(migrationsDir).filter((name) => name.endsWith('.sql'));
  assert.deepEqual(files.filter((name) => /rollback|_down\.sql$/i.test(name)), []);
  const versions = files.map((name) => /^(\d+)_/.exec(name)?.[1]).filter(Boolean);
  assert.equal(new Set(versions).size, versions.length);
});

test('membership replacement and company reference constraints pass real PostgreSQL regression fixtures', {
  skip: !process.env.PHI_TEST_DATABASE_URL,
}, async () => {
  const url = new URL(process.env.PHI_TEST_DATABASE_URL);
  assert(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname), 'Use a local disposable database');
  assert.equal(url.pathname, '/phi_integrity_test');
  const { default: postgres } = await import('postgres');
  const sql = postgres(url.href, { max: 1, onnotice() {} });
  try {
    await sql.unsafe(readFileSync(new URL('../supabase/tests/fixtures/system_integrity_schema.sql', import.meta.url), 'utf8'));
    await sql.unsafe(readFileSync(new URL('20261108224500_project_payment_milestones.sql', migrationsDir), 'utf8'));
    await sql.unsafe(readFileSync(new URL(membershipMigration, migrationsDir), 'utf8'));
    await sql.unsafe(readFileSync(new URL(milestoneMigration, migrationsDir), 'utf8'));
    await sql.unsafe(readFileSync(new URL('../supabase/tests/system_integrity_regression.sql', import.meta.url), 'utf8'));
    // Reapplying the guards must not create duplicate constraints or policies.
    await sql.unsafe(readFileSync(new URL(milestoneMigration, migrationsDir), 'utf8'));
  } finally {
    await sql.end();
  }
});
