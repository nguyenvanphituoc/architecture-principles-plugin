import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const CLI = join(dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'change-check.mjs');
const sh = (cwd, ...a) => execFileSync(a[0], a.slice(1), { cwd, stdio: 'ignore' });
const put = (root, p, text) => {
  mkdirSync(dirname(join(root, p)), { recursive: true });
  writeFileSync(join(root, p), text);
};

function repo() {
  const root = mkdtempSync(join(tmpdir(), 'cc-'));
  sh(root, 'git', 'init', '-q');
  sh(root, 'git', 'config', 'user.email', 't@t');
  sh(root, 'git', 'config', 'user.name', 't');
  put(root, 'docs/criteria.md', '# AC-01 create note\n# AC-02 list notes\n');
  put(root, 'package.json', '{}\n');
  put(root, 'artifacts/acceptance/run1/report.md', 'x');
  put(root, 'artifacts/acceptance/run2/report.md', 'x');
  put(root, 'change-check.config.json', JSON.stringify({ protectedPaths: ['package.json'] }));
  sh(root, 'git', 'add', '-A');
  sh(root, 'git', 'commit', '-qm', 'base');
  return root;
}

const GOOD = `# c1 — add note title
Criteria: AC-01
Assumptions: titles are at most 80 characters
Not doing: editing notes
Plan:
  1. add title to domain -> verify: npm test
  2. show title -> verify: accept AC-01
Touches: src/notes
Evidence: failing run run1, passing run run2
Noticed, not touched: none
Approvals (CHG-03): none needed
`;

const run = (root, rec) => {
  put(root, 'artifacts/changes/c1.md', rec);
  const r = spawnSync('node', [CLI, join(root, 'artifacts/changes/c1.md'), '--root', root], { encoding: 'utf8' });
  return { code: r.status, out: r.stdout + r.stderr };
};

test('a complete record passes', () => {
  const root = repo();
  put(root, 'src/notes/a.ts', 'x');
  const r = run(root, GOOD);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /PASS CHG-09/);
});

test('missing section fails CHG-09', () => {
  const root = repo();
  const r = run(root, GOOD.replace(/Noticed, not touched:.*\n/, ''));
  assert.equal(r.code, 1);
  assert.match(r.out, /FAIL CHG-09.*Noticed, not touched/);
});

test('unknown AC code fails CHG-01', () => {
  const root = repo();
  const r = run(root, GOOD.replace('AC-01', 'AC-99'));
  assert.equal(r.code, 1);
  assert.match(r.out, /FAIL CHG-01.*AC-99/);
});

test('placeholder assumptions fail CHG-02', () => {
  const root = repo();
  const r = run(root, GOOD.replace('titles are at most 80 characters', '...'));
  assert.equal(r.code, 1);
  assert.match(r.out, /FAIL CHG-02/);
});

test('same run id for failing and passing fails CHG-07', () => {
  const root = repo();
  const r = run(root, GOOD.replace('passing run run2', 'passing run run1'));
  assert.equal(r.code, 1);
  assert.match(r.out, /FAIL CHG-07.*same/);
});

test('run id that does not exist fails CHG-07', () => {
  const root = repo();
  const r = run(root, GOOD.replace('run2', 'nope'));
  assert.equal(r.code, 1);
  assert.match(r.out, /FAIL CHG-07.*nope/);
});

test('plan step without verify fails CHG-07', () => {
  const root = repo();
  const r = run(root, GOOD.replace(' -> verify: npm test', ''));
  assert.equal(r.code, 1);
  assert.match(r.out, /FAIL CHG-07.*verify/);
});

test('protected file without approval fails CHG-03; with approval passes', () => {
  const root = repo();
  put(root, 'package.json', '{"a":1}\n');
  let r = run(root, GOOD);
  assert.equal(r.code, 1);
  assert.match(r.out, /FAIL CHG-03.*package.json/);
  r = run(root, GOOD.replace('none needed', 'add zod, approved by user 2026-11-22'));
  assert.equal(r.code, 0, r.out);
});

test('CHG-10 reports files outside Touches but does not fail', () => {
  const root = repo();
  put(root, 'src/other/x.ts', 'x');
  const r = run(root, GOOD);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /INFO CHG-10.*src\/other\/x.ts/);
});

test('CHG-06 flags a new unused item against baseline', () => {
  const root = repo();
  put(root, 'unused-baseline.txt', 'old.ts: foo\n');
  put(root, 'fake-unused.sh', 'echo "old.ts: foo"\necho "new.ts: bar"\n');
  put(root, 'change-check.config.json', JSON.stringify({ unusedCheck: { command: ['sh', 'fake-unused.sh'], baselineFile: 'unused-baseline.txt' } }));
  const r = run(root, GOOD);
  assert.equal(r.code, 1);
  assert.match(r.out, /FAIL CHG-06.*new.ts: bar/);
});
