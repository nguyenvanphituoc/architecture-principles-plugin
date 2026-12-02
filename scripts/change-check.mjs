#!/usr/bin/env node
// change-check: stack-independent checker for the CHG rules (DRAFT).
// Usage: node change-check.mjs <record.md> [--config <file>] [--base <git-ref>] [--root <dir>]
// Needs only Node (no packages) and git. Exit 0 = all checks pass, 1 = a check failed, 2 = bad usage.
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { resolve, join, relative, sep } from 'node:path';

const LABELS = [
  'Criteria',
  'Assumptions',
  'Not doing',
  'Plan',
  'Touches',
  'Evidence',
  'Noticed, not touched',
  'Approvals (CHG-03)',
];
const REQUIRED = LABELS.filter((l) => l !== 'Touches'); // Touches is optional

const DEFAULTS = {
  baseRef: 'HEAD',
  criteriaGlobs: ['docs/**/*.md', 'accept/**', '.maestro/**'],
  acceptanceDir: 'artifacts/acceptance',
  protectedPaths: [], // CHG-03: files that need an approval line
  unusedCheck: null, // CHG-06: { command: [..], baselineFile: '..' }
  recordDir: 'artifacts/changes',
};

// ---------- small helpers ----------
export function globToRegex(glob) {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*') {
      if (glob[i + 1] === '*') {
        i++;
        if (glob[i + 1] === '/') {
          i++;
          re += '(?:.*/)?';
        } else re += '.*';
      } else re += '[^/]*';
    } else if (c === '?') re += '[^/]';
    else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`);
}
const matchAny = (file, globs) => globs.some((g) => globToRegex(g).test(file));

export function parseRecord(text) {
  const sections = {};
  let current = null;
  for (const line of text.split(/\r?\n/)) {
    const hit = LABELS.find((l) => line.startsWith(`${l}:`));
    if (hit) {
      current = hit;
      sections[hit] = [line.slice(hit.length + 1).trim()];
    } else if (current && /^\s+\S/.test(line)) {
      sections[current].push(line.trim());
    } else if (current && line.trim() === '') {
      // blank line inside a section is allowed; keep section open
    } else if (!/^\s*(#|```)/.test(line) && line.trim() !== '') {
      current = null;
    }
  }
  const out = {};
  for (const [k, v] of Object.entries(sections)) out[k] = v.join('\n').trim();
  return out;
}

const isPlaceholder = (v) => !v || /^(\.\.\.|…|<.*>|tbd|todo|n\/a)$/i.test(v.replace(/\s+/g, ' ').trim());

function git(root, args) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

export function changedFiles(root, base) {
  const tracked = git(root, ['diff', '--name-only', base]).split('\n').filter(Boolean);
  const untracked = git(root, ['ls-files', '--others', '--exclude-standard']).split('\n').filter(Boolean);
  return [...new Set([...tracked, ...untracked])].sort();
}

function walk(dir, root, acc = []) {
  if (!existsSync(dir)) return acc;
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === '.git') continue;
    const p = join(dir, name);
    const s = statSync(p);
    if (s.isDirectory()) walk(p, root, acc);
    else acc.push(relative(root, p).split(sep).join('/'));
  }
  return acc;
}

// ---------- checks ----------
export function runChecks({ record, root, config, files }) {
  const results = [];
  const add = (rule, status, msg) => results.push({ rule, status, msg });

  // CHG-09: record complete
  const missing = REQUIRED.filter((l) => !(l in record));
  if (missing.length) add('CHG-09', 'FAIL', `record is missing section(s): ${missing.join(', ')}`);
  else add('CHG-09', 'PASS', 'all required sections present');

  // CHG-01: criteria named and real
  const acs = [...new Set((record.Criteria || '').match(/\bAC-\d+\b/g) || [])];
  if (!acs.length) add('CHG-01', 'FAIL', 'no AC-xx code in Criteria');
  else {
    const all = walk(root, root).filter((f) => matchAny(f, config.criteriaGlobs));
    if (!all.length) add('CHG-01', 'SKIP', `named ${acs.join(', ')}, but no criteria file matches criteriaGlobs`);
    else {
      const text = all.map((f) => readFileSync(join(root, f), 'utf8')).join('\n');
      const unknown = acs.filter((a) => !text.includes(a));
      if (unknown.length) add('CHG-01', 'FAIL', `criteria not found in ${all.length} criteria file(s): ${unknown.join(', ')}`);
      else add('CHG-01', 'PASS', `${acs.join(', ')} exist`);
    }
  }

  // CHG-02: assumptions stated before code
  if (isPlaceholder(record.Assumptions)) add('CHG-02', 'FAIL', 'Assumptions is empty or a placeholder (write "none" only if truly none, with a reason)');
  else if (isPlaceholder(record['Not doing'])) add('CHG-02', 'FAIL', '"Not doing" is empty or a placeholder');
  else add('CHG-02', 'PASS', 'assumptions and exclusions stated');

  // Plan: every step has a verify
  const steps = (record.Plan || '').split('\n').filter((l) => /^\d+[.)]/.test(l.trim()));
  if (!steps.length) add('CHG-07', 'FAIL', 'Plan has no numbered steps');
  else {
    const bad = steps.filter((s) => !/verify:/i.test(s));
    if (bad.length) add('CHG-07', 'FAIL', `${bad.length} plan step(s) without "verify:"`);
    else add('CHG-07', 'PASS', `${steps.length} plan step(s), each with a verify`);
  }

  // CHG-07: evidence run ids
  const ev = record.Evidence || '';
  const pair =
    ev.match(/failing run\s+([\w-]+)[\s\S]*?passing run\s+([\w-]+)/i) ||
    ev.match(/before run\s+([\w-]+)[\s\S]*?after run\s+([\w-]+)/i);
  if (!pair) add('CHG-07', 'FAIL', 'Evidence needs "failing run <id>, passing run <id>" (or "before run <id>, after run <id>" for a refactor)');
  else {
    const dir = join(root, config.acceptanceDir);
    const absent = [pair[1], pair[2]].filter((id) => existsSync(dir) && !existsSync(join(dir, id)));
    if (existsSync(dir) && absent.length) add('CHG-07', 'FAIL', `run id(s) not found under ${config.acceptanceDir}: ${absent.join(', ')}`);
    else if (pair[1] === pair[2]) add('CHG-07', 'FAIL', 'failing and passing run ids are the same');
    else add('CHG-07', 'PASS', `evidence ${pair[1]} -> ${pair[2]}${existsSync(dir) ? '' : ' (run folder not checked: ' + config.acceptanceDir + ' absent)'}`);
  }

  // CHG-03: protected files need an approval
  const hits = files.filter((f) => matchAny(f, config.protectedPaths));
  if (hits.length) {
    const ap = record['Approvals (CHG-03)'];
    if (isPlaceholder(ap) || /^none( needed)?\b/i.test(ap)) add('CHG-03', 'FAIL', `protected file(s) changed without an approval line: ${hits.join(', ')}`);
    else add('CHG-03', 'PASS', `protected file(s) changed with approval recorded: ${hits.join(', ')}`);
  } else add('CHG-03', 'PASS', 'no protected file changed');

  // CHG-06: new unused items versus baseline (stack supplies the command)
  const u = config.unusedCheck;
  if (!u) add('CHG-06', 'SKIP', 'no unusedCheck configured for this stack');
  else {
    try {
      const out = execFileSync(u.command[0], u.command.slice(1), { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
      var current = out.split('\n').map((s) => s.trim()).filter(Boolean);
    } catch (e) {
      var current = `${e.stdout || ''}`.split('\n').map((s) => s.trim()).filter(Boolean);
    }
    const bf = join(root, u.baselineFile);
    if (!existsSync(bf)) add('CHG-06', 'FAIL', `baseline file ${u.baselineFile} not found; record it before the change`);
    else {
      const base = new Set(readFileSync(bf, 'utf8').split('\n').map((s) => s.trim()).filter(Boolean));
      const fresh = current.filter((l) => !base.has(l));
      if (fresh.length) add('CHG-06', 'FAIL', `${fresh.length} new unused item(s): ${fresh.slice(0, 5).join(' | ')}`);
      else add('CHG-06', 'PASS', 'no new unused items versus baseline');
    }
  }

  // CHG-10: report only
  const touches = (record.Touches || '').split(/[\n,]/).map((s) => s.replace(/^[-*\s]+/, '').replace(/^AC-\d+\s*[:=>-]+\s*/, '').trim()).filter(Boolean);
  const uncovered = touches.length ? files.filter((f) => f !== record.__file).filter((f) => !touches.some((t) => f === t || f.startsWith(t.replace(/\/?$/, '/')) || matchAny(f, [t]))) : [];
  const recordFile = record.__file;
  const reportable = files.filter((f) => f !== recordFile);
  if (!touches.length) add('CHG-10', 'INFO', `${reportable.length} changed file(s); no Touches section, so none mapped to a criterion`);
  else if (uncovered.length) add('CHG-10', 'INFO', `${uncovered.length} of ${reportable.length} changed file(s) not under Touches: ${uncovered.slice(0, 8).join(', ')}`);
  else add('CHG-10', 'INFO', `${reportable.length} changed file(s), all under Touches`);

  return results;
}

// ---------- CLI ----------
function main(argv) {
  const args = argv.slice(2);
  const opt = {};
  const pos = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i].startsWith('--')) opt[args[i].slice(2)] = args[++i];
    else pos.push(args[i]);
  }
  if (!pos[0]) {
    console.error('usage: change-check.mjs <record.md> [--config file] [--base git-ref] [--root dir]');
    return 2;
  }
  const root = resolve(opt.root || '.');
  const recFile = resolve(pos[0]);
  if (!existsSync(recFile)) {
    console.error(`record not found: ${pos[0]}`);
    return 2;
  }
  let config = { ...DEFAULTS };
  const cfgPath = opt.config ? resolve(opt.config) : join(root, 'change-check.config.json');
  if (existsSync(cfgPath)) config = { ...config, ...JSON.parse(readFileSync(cfgPath, 'utf8')) };
  else if (opt.config) {
    console.error(`config not found: ${opt.config}`);
    return 2;
  }
  const record = parseRecord(readFileSync(recFile, 'utf8'));
  record.__file = relative(root, recFile).split(sep).join('/');
  let files;
  try {
    files = changedFiles(root, opt.base || config.baseRef);
  } catch (e) {
    console.error(`git failed (is ${root} a git repo and is "${opt.base || config.baseRef}" a valid ref?): ${String(e.stderr || e.message).trim()}`);
    return 2;
  }
  const results = runChecks({ record, root, config, files });
  for (const r of results) console.log(`${r.status.padEnd(4)} ${r.rule}  ${r.msg}`);
  const failed = results.filter((r) => r.status === 'FAIL').length;
  console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
  return failed ? 1 : 0;
}

if (import.meta.url === `file://${process.argv[1]}`) process.exit(main(process.argv));
