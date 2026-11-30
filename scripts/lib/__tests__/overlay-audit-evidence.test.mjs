import { test as nodeTest } from 'node:test';
const test = process.env.VITEST ? (await import('vitest')).it : nodeTest;
import assert from 'node:assert/strict';
import { auditEvidenceFor, loadAuditEvidence, describeMissing, mainCovers } from '../overlay-audit-evidence.mjs';
import { QUESTION_HASH } from '../../operations/codex-audit.mjs';
import { loadRuledWeakened } from '../../operations/prototype-load-io.mjs';
import { readyEvidence, canonicalAuditEvidence } from '../../operations/prototype-load.mjs';
import { fileURLToPath } from 'node:url';
const ref = 'lane/fix';
const covers = () => true;
const valid = { questionHash: QUESTION_HASH, at: '2026-11-10T00:00:00Z', findings: [] };
const waiver = { ref, sha: 'a'.repeat(40), ruling: 'R12', findings: ['accepted'], actor: 'operator', quote: 'approved', at: '2026-11-10T00:00:00Z' };
const sha = 'a'.repeat(40), base = 'b'.repeat(40);
import { spawnSync } from 'node:child_process';

for (const layer of ['platform', 'tool']) {
  const shapes = [null, [], true, 7, 'settings', { ruledWeakened: null },
    { ruledWeakened: {} }, { ruledWeakened: 'waived' }, { ruledWeakened: [null] },
    { ruledWeakened: [{ ...waiver, findings: [] }] }];
  const failures = layer === 'platform' ? ['EACCES', 'EISDIR', 'ENOENT', 'invalid JSON', ...shapes] : shapes;
  for (const failure of failures) test(`${layer} invalid settings ${JSON.stringify(failure)} cannot fall through to stored waivers`, () => {
    const env = { HOME: '/fixture', WE_PLATFORM_PREFERENCES_FILE: '/fixture/prefs.json' };
    const weak = { ...valid, head: sha, base, verdict: 'WEAKENED', findings: ['accepted'] };
    const fs = { readFileSync(path) {
      const target = layer === 'platform' ? path === env.WE_PLATFORM_PREFERENCES_FILE
        : path.endsWith('/scripts/settings/prototype-load.json');
      if (target) {
        if (['EACCES', 'EISDIR', 'ENOENT'].includes(failure)) throw Object.assign(Error('unavailable'), { code: failure });
        if (failure === 'invalid JSON') return '{broken';
        return JSON.stringify(layer === 'platform' ? { prototypeLoad: failure } : failure);
      }
      if (path === env.WE_PLATFORM_PREFERENCES_FILE || path.endsWith('/scripts/settings/prototype-load.json')) return '{}';
      if (path.endsWith('/audits.jsonl')) return JSON.stringify(weak) + '\n';
      if (path.endsWith('/ruled-weakened.jsonl')) return JSON.stringify(waiver) + '\n';
      throw Object.assign(Error('absent'), { code: 'ENOENT' });
    } };
    const evidence = loadAuditEvidence({ env, fs });
    assert.deepEqual(evidence.waivers, []);
    assert.equal(auditEvidenceFor(sha, { ...evidence, ref, covers }).ok, false);
  });
}

test('a later valid platform layer cannot hide malformed earlier waiver settings', () => {
  const fs = { readFileSync(path) {
    if (path.endsWith('/delivery-priority-settings.json')) return JSON.stringify({ prototypeLoad: { ruledWeakened: {} } });
    if (path.endsWith('/delivery-platform-preferences.json')) return JSON.stringify({ prototypeLoad: { ruledWeakened: [waiver] } });
    if (path.endsWith('/ruled-weakened.jsonl')) return JSON.stringify(waiver) + '\n';
    throw Object.assign(Error('absent'), { code: 'ENOENT' });
  } };
  assert.deepEqual(loadAuditEvidence({ env: { HOME: '/fixture' }, fs }).waivers, []);
});

test('real mainCovers refuses non-ancestor, missing main, invalid base and unknown Git state', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'overlay-ancestry-'));
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')));
  const git = args => {
    const result = spawnSync('git', ['-c', 'user.name=test', '-c', 'user.email=test@example.test', '-c', 'commit.gpgsign=false', ...args],
      { cwd, env, encoding: 'utf8', timeout: 15000, maxBuffer: 65536 });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  try {
    git(['init', '-q']); git(['commit', '--allow-empty', '-qm', 'base']);
    const ancestor = git(['rev-parse', 'HEAD']);
    git(['update-ref', 'refs/remotes/origin/main', ancestor]);
    assert.equal(mainCovers(ancestor, { cwd, env }), true);
    assert.equal(mainCovers('HEAD', { cwd, env }), false, 'resolvable non-40-hex input is refused');
    git(['commit', '--allow-empty', '-qm', 'outside main']);
    const outside = git(['rev-parse', 'HEAD']);
    const evidence = { auditRecords: [{ ...valid, head: sha, base: outside, verdict: 'NOT WEAKENED' }], covers: value => mainCovers(value, { cwd, env }) };
    assert.equal(mainCovers(outside, { cwd, env }), false);
    assert.equal(auditEvidenceFor(sha, evidence).ok, false);
    git(['update-ref', '-d', 'refs/remotes/origin/main']);
    assert.equal(mainCovers(ancestor, { cwd, env }), false);
    assert.equal(auditEvidenceFor(sha, { ...evidence, auditRecords: [{ ...valid, head: sha, base: ancestor, verdict: 'NOT WEAKENED' }] }).ok, false);
    assert.equal(mainCovers(ancestor, { cwd: join(cwd, 'missing'), env }), false, 'spawn error');
    assert.equal(mainCovers(ancestor, { cwd: {}, env }), false, 'thrown spawn error');
  } finally { rmSync(cwd, { recursive: true, force: true }); }
});

test('partly corrupt audit and waiver ledgers grant nothing', () => {
  const env = { HOME: '/fixture' };
  const pass = { ...valid, head: sha, base, verdict: 'NOT WEAKENED' };
  for (const layer of ['audit', 'store', 'unreadable-store']) {
    const fs = { readFileSync(path) {
      if (path.endsWith('/audits.jsonl')) return layer === 'audit' ? JSON.stringify(pass) + '\n{"verdict":"WEAKENED"' : '';
      if (path.endsWith('/ruled-weakened.jsonl')) {
        if (layer === 'unreadable-store') throw Object.assign(Error('denied'), { code: 'EACCES' });
        return JSON.stringify(waiver) + (layer === 'store' ? '\n{torn' : '\n');
      }
      throw Object.assign(Error('absent'), { code: 'ENOENT' });
    } };
    const result = loadAuditEvidence({ env, fs });
    if (layer === 'audit') assert.deepEqual(result.auditRecords, []);
    else assert.deepEqual(result.waivers, []);
    assert.equal(auditEvidenceFor(sha, { ...result, covers, ref }).ok, false, layer);
  }
});

test('mainCovers isolates ancestry from inherited repository and config overrides', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'overlay-git-env-'));
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')));
  const git = args => {
    const result = spawnSync('git', ['-c', 'user.name=test', '-c', 'user.email=test@example.test', '-c', 'commit.gpgsign=false', ...args],
      { cwd, env, encoding: 'utf8', timeout: 15000, maxBuffer: 65536 });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  try {
    git(['init', '-q']); git(['commit', '--allow-empty', '-qm', 'base']);
    const base = git(['rev-parse', 'HEAD']);
    git(['update-ref', 'refs/remotes/origin/main', base]);
    for (const override of [
      { GIT_DIR: join(cwd, 'missing') }, { GIT_COMMON_DIR: join(cwd, 'missing') },
      { GIT_OBJECT_DIRECTORY: join(cwd, 'missing') }, { GIT_SHALLOW_FILE: join(cwd, 'missing') },
      { GIT_CONFIG_PARAMETERS: "'core.repositoryformatversion=999'" },
      { GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'core.repositoryformatversion', GIT_CONFIG_VALUE_0: '999' },
    ]) assert.equal(mainCovers(base, { cwd, env: { ...env, ...override } }), true, JSON.stringify(override));
  } finally { rmSync(cwd, { recursive: true, force: true }); }
});
test('loads tool waivers from the running checkout in the DOM test environment, independent of the candidate cwd', () => {
  const toolPath = join(dirname(fileURLToPath(import.meta.url)), '../../settings/prototype-load.json');
  const reads = [];
  const entry = { ref, sha, ruling: 'R12', findings: ['accepted'] };
  const fs = { readFileSync(path) {
    reads.push(path);
    if (path === toolPath) return JSON.stringify({ ruledWeakened: [entry] });
    throw Object.assign(Error('missing fixture'), { code: 'ENOENT' });
  } };
  const result = loadAuditEvidence({ env: { HOME: '/fixture' }, cwd: '/candidate', fs });
  assert.ok(reads.includes(toolPath), 'reads settings from the running checkout');
  assert.deepEqual(result.waivers, [{ ...entry, layer: 'tool' }]);
});
for (const failure of ['invalid JSON', 'EACCES', 'EISDIR', 'ENOENT']) {
  test(`tool settings ${failure}: ${failure === 'ENOENT' ? 'admits' : 'refuses'} lower-precedence waiver evidence`, () => {
    const env = { HOME: '/fixture', WE_PLATFORM_PREFERENCES_FILE: '/fixture/prefs.json' };
    const entry = { ref, sha, ruling: 'R12', findings: ['accepted'] };
    const weak = { ...valid, head: sha, base, verdict: 'WEAKENED', findings: ['accepted'] };
    const fs = { readFileSync(path) {
      if (String(path).endsWith('/scripts/settings/prototype-load.json')) {
        if (failure === 'invalid JSON') return '{broken';
        throw Object.assign(Error('tool settings unavailable'), { code: failure });
      }
      if (path === env.WE_PLATFORM_PREFERENCES_FILE)
        return JSON.stringify({ prototypeLoad: { ruledWeakened: [entry] } });
      if (path.endsWith('/audits.jsonl')) return JSON.stringify(weak) + '\n';
      if (path.endsWith('/ruled-weakened.jsonl')) return JSON.stringify({ ...waiver, ruling: 'R13' }) + '\n';
      throw Object.assign(Error('missing fixture'), { code: 'ENOENT' });
    } };
    const warnings = [];
    const originalWarn = console.warn;
    console.warn = message => warnings.push(message);
    try {
      const evidence = loadAuditEvidence({ env, fs });
      const result = auditEvidenceFor(sha, { ...evidence, ref, covers });
      if (failure === 'ENOENT') {
        assert.equal(result.kind, 'waiver');
        assert.deepEqual(evidence.waivers, [{ ...entry, layer: 'platform' }, { ...waiver, ruling: 'R13' }]);
        assert.deepEqual(warnings, []);
      } else {
        assert.deepEqual(evidence.waivers, []);
        assert.equal(result.ok, false);
        assert.ok(warnings.some(message => /tool settings.*no waiver evidence/i.test(message)), 'warns about damaged tool settings');
      }
    } finally { console.warn = originalWarn; }
  });
}
test('tool and platform settings waivers survive prototype readiness and downstream admission', () => {
  const entry = { ref, sha: sha.toUpperCase(), ruling: 'R12', findings: ['accepted'] };
  const weak = { ...valid, head: sha, base, verdict: 'WEAKENED', findings: ['accepted'] };
  const ready = { ref, sha, tests: 'green', audit: 'WEAKENED', auditRuling: 'R12', auditDisclosed: ['accepted'] };
  for (const layer of ['tool', 'platform']) {
    const env = { HOME: '/fixture', WE_PLATFORM_PREFERENCES_FILE: '/fixture/prefs.json' };
    const files = new Map([
      ['/fixture/prefs.json', JSON.stringify({ prototypeLoad: { ruledWeakened: layer === 'platform' ? [entry] : [] } })],
      ['/fixture/workspace/.operations/coordination/audits.jsonl', JSON.stringify(weak) + '\n'],
    ]);
    let toolEntries = layer === 'tool' ? [entry] : [];
    const fs = { readFileSync(path) {
      if (String(path).endsWith('/scripts/settings/prototype-load.json')) return JSON.stringify({ ruledWeakened: toolEntries });
      if (files.has(path)) return files.get(path);
      throw Object.assign(Error('missing fixture'), { code: 'ENOENT' });
    } };
    const upstream = loadRuledWeakened({ [layer]: [entry], env, fs });
    const readiness = readyEvidence([ready], { branch: ref, sha }, upstream);
    assert.ok(readiness, `${layer}: upstream accepts readiness`);
    assert.equal(canonicalAuditEvidence([weak], sha, covers, null, { ruledWeakened: readiness }).ok, true);
    const check = () => auditEvidenceFor(sha, { ...loadAuditEvidence({ env, fs }), ref, covers });
    assert.equal(check().kind, 'waiver', `${layer}: downstream must preserve the supported ruling`);
    for (const patch of [{ ref: 'lane/other' }, { sha: base }, { ruling: 'bad' }, { findings: ['other'] }, { findings: [] }]) {
      const changed = { ...entry, ...patch };
      if (layer === 'tool') toolEntries = [changed];
      else files.set('/fixture/prefs.json', JSON.stringify({ prototypeLoad: { ruledWeakened: [changed] } }));
      assert.equal(check().ok, false, `${layer}: invalid or mismatched waiver`);
    }
    if (layer === 'tool') toolEntries = [entry];
    else files.set('/fixture/prefs.json', JSON.stringify({ prototypeLoad: { ruledWeakened: [entry] } }));
    const requests = '/fixture/workspace/.operations/handoff/waiver-requests.jsonl';
    for (const body of [JSON.stringify({ ref, sha, ruling: 'WITHDRAWN' }), '{broken']) {
      files.set(requests, body + '\n');
      assert.equal(check().ok, false, `${layer}: withdrawal or damaged log refuses admission`);
    }
    files.delete(requests);
    // A tool entry overrides the same platform/store key even when its findings do not match.
    files.set('/fixture/prefs.json', JSON.stringify({ prototypeLoad: { ruledWeakened: [entry] } }));
    files.set('/fixture/workspace/.operations/coordination/ruled-weakened.jsonl', JSON.stringify(waiver) + '\n');
    toolEntries = [{ ...entry, findings: ['different'] }];
    assert.equal(check().ok, false, 'tool precedence must not fall back to a matching lower-layer waiver');
  }
});
test('rejects absent evidence and invalid SHA types, including a trailing newline', () => {
  for (const value of [sha, null, [sha], sha.slice(1), sha + '\n'])
    assert.equal(auditEvidenceFor(value, { auditRecords: [], waivers: [] }).ok, false);
  assert.match(describeMissing(sha), /no NOT WEAKENED canonical audit record and no waiver in ruled-weakened.jsonl/);
});
test('latest record per base decides; another weakened base blocks; waiver covers it', () => {
  const pass = { ...valid, head: sha.toUpperCase(), base, verdict: 'NOT WEAKENED' };
  const weak = { ...valid, findings: ['accepted'], head: sha, base, verdict: 'WEAKENED' };
  const check = (auditRecords, waivers = []) => auditEvidenceFor(sha, { auditRecords, waivers, ref, covers });
  assert.equal(check([pass, weak]).ok, false);
  assert.equal(check([weak, pass]).kind, 'audit');
  assert.equal(check([pass, { ...weak, base: 'c'.repeat(40) }]).ok, false);
  assert.equal(check([weak], [waiver]).kind, 'waiver');
  assert.equal(check([{ ...pass, head: [sha] }]).ok, false);
});
test('missing HOME and missing files never throw or supply evidence', () => {
  assert.deepEqual(loadAuditEvidence({ env: {} }), { auditRecords: [], waivers: [] });
});

import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
// Ledger-only fixtures must not inherit the checkout's real tool/platform waivers.
const loadLedgerEvidence = ({ env }) => loadAuditEvidence({ env, fs: { readFileSync(path, encoding) {
  if (!String(path).startsWith(env.HOME + '/')) throw Object.assign(Error('outside fixture'), { code: 'ENOENT' });
  return readFileSync(path, encoding);
} } });
test('IO honours HOME, reads both shared ledgers and rejects corrupt evidence', () => {
  const home = mkdtempSync(join(tmpdir(), 'overlay-evidence-'));
  const dir = join(home, 'workspace/.operations/coordination');
  const env = { HOME: home };
  const waiver = { ref: 'lane/fix', sha, ruling: 'R12', findings: ['accepted'], actor: 'operator', quote: 'approved', at: '2026-11-10T00:00:00Z' };
  try {
    assert.deepEqual(loadLedgerEvidence({ env }), { auditRecords: [], waivers: [] });
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'audits.jsonl'), JSON.stringify({ ...valid, head: sha, base, verdict: 'NOT WEAKENED' }) + '\n');
    writeFileSync(join(dir, 'ruled-weakened.jsonl'), JSON.stringify(waiver) + '\n');
    assert.equal(auditEvidenceFor(sha, { ...loadLedgerEvidence({ env }), ref, covers }).kind, 'audit');
    writeFileSync(join(dir, 'audits.jsonl'), '{broken');
    assert.equal(auditEvidenceFor(sha, { ...loadLedgerEvidence({ env }), ref, covers }).ok, false);
    writeFileSync(join(dir, 'ruled-weakened.jsonl'), '{broken');
    assert.equal(auditEvidenceFor(sha, { ...loadLedgerEvidence({ env }), ref, covers }).ok, false);
  } finally { rmSync(home, { recursive: true, force: true }); }
});

test('canonical acceptance rejects missing/foreign hashes, contradictions, bad/future times, empty diff and uncovered bases', () => {
  const pass = { ...valid, head: sha, base, verdict: 'NOT WEAKENED' };
  for (const patch of [{ questionHash: undefined }, { questionHash: 'foreign' }, { findings: ['WEAKENED'] },
    { at: 'bad' }, { at: '2999-01-01T00:00:00Z' }, { base: sha }]) {
    assert.equal(auditEvidenceFor(sha, { auditRecords: [{ ...pass, ...patch }], covers }).ok, false, JSON.stringify(patch));
  }
  assert.equal(auditEvidenceFor(sha, { auditRecords: [pass], covers: () => false }).ok, false);
  assert.equal(auditEvidenceFor(sha, { auditRecords: [pass], covers: () => { throw Error('unreadable'); } }).ok, false);
});
test('waivers require valid exact ref, SHA and findings and cannot substitute for an audit', () => {
  const weak = { ...valid, head: sha, base, verdict: 'WEAKENED', findings: ['accepted'] };
  const check = (entry, auditRecords = [weak]) => auditEvidenceFor(sha, { ref, covers, auditRecords, waivers: [entry] });
  for (const patch of [{ ref: 'lane/other' }, { sha: base }, { findings: ['other'] }, { actor: '' }, { ruling: 'bad' }])
    assert.equal(check({ ...waiver, ...patch }).ok, false);
  assert.equal(check(waiver, []).ok, false);
  assert.equal(check(waiver).kind, 'waiver');
  assert.equal(check(waiver, [{ ...weak, base: sha }]).ok, false);
});
test('A4 maps every malformed and unusable audit obligation to a named test and assertion', () => {
  const root = join(dirname(fileURLToPath(import.meta.url)), '../../..');
  const card = readFileSync(join(root, 'backlog/xrs7490-overlay-audit-inventory-prevention-and-rs-7369-2-conditions.md'), 'utf8');
  const rows = card.split('\n').filter(line => line.startsWith('| A4.'))
    .map(line => line.split('|').slice(1, -1).map(cell => cell.trim()));
  assert.deepEqual(rows.map(row => row[0]).sort(), [
    'A4.binding', 'A4.evaluator-findings', 'A4.evaluator-negative', 'A4.inventory-findings',
    'A4.inventory-negative', 'A4.loader-findings', 'A4.loader-negative', 'A4.supersession',
  ], 'A4 must name tests for both consumers, malformed findings, unusable negatives and positive controls');
  for (const [obligation, file, name, assertion, status] of rows) {
    assert.match(file, /^we:scripts\/.*\.test\.mjs$/, `${obligation}: repository-qualified test file`);
    assert.ok(name.length > 20, `${obligation}: concrete test name`);
    assert.match(assertion, /ok:(false|true)/, `${obligation}: observable verdict assertion`);
    assert.ok(['implemented', 'extend in RS-7369-2', 'planned in RS-7369-2'].includes(status), `${obligation}: explicit implementation status`);
    const source = readFileSync(join(root, file.slice(3)), 'utf8');
    if (status !== 'planned in RS-7369-2')
      assert.ok(source.includes(`test('${name}'`) || source.includes(`it('${name}'`), `${obligation}: named existing test exists`);
  }
});

test('malformed findings shapes refuse', () => {
  const pass = { ...valid, head: sha, base, verdict: 'NOT WEAKENED' };
  const weak = { ...valid, head: sha, base, verdict: 'WEAKENED' };
  for (const findings of ['WEAKENED', null, {}, 7, [null], [{}]]) {
    for (const negativeBase of [base, 'c'.repeat(40)]) {
      const negative = { ...weak, base: negativeBase, findings, at: '2026-11-11T00:00:00Z' };
      assert.equal(auditEvidenceFor(sha, { auditRecords: [pass, negative], ref, covers }).ok, false,
        `${JSON.stringify(findings)} on base ${negativeBase.slice(0, 1)}`);
    }
  }
});
test('later unusable negative record refuses a valid older pass', () => {
  const pass = { ...valid, head: sha, base, verdict: 'NOT WEAKENED' };
  const weak = { ...valid, head: sha, verdict: 'WEAKENED', findings: ['accepted'] };
  assert.equal(auditEvidenceFor(sha, { auditRecords: [pass], ref, covers }).kind, 'audit');
  // Another base: an unplaceable WEAKENED (bad timestamp) still vetoes. The same-base case is the RS-7369-2 gap named in the card.
  assert.equal(auditEvidenceFor(sha, { auditRecords: [pass, { ...weak, base: 'c'.repeat(40), at: 'bad' }], ref, covers }).ok, false);
});
test('future-dated stored waiver is refused', () => {
  const weak = { ...valid, head: sha, base, verdict: 'WEAKENED', findings: ['accepted'] };
  const check = entry => auditEvidenceFor(sha, { auditRecords: [weak], waivers: [entry], ref, covers });
  assert.equal(check(waiver).kind, 'waiver');
  for (const at of ['2999-01-01T00:00:00Z', '2999-01-01T00:00:00+05:00', '2999-01-01T00:00:00-05:00'])
    assert.equal(check({ ...waiver, at }).ok, false, at);
});
test('future-dated settings waiver is refused', () => {
  const weak = { ...valid, head: sha, base, verdict: 'WEAKENED', findings: ['accepted'] };
  const check = entry => auditEvidenceFor(sha, { auditRecords: [weak], waivers: [entry], ref, covers });
  for (const layer of ['tool', 'platform']) {
    assert.equal(check({ ...waiver, layer }).kind, 'waiver', `${layer} past-dated`);
    const { at, ...undated } = waiver;
    assert.equal(check({ ...undated, layer }).kind, 'waiver', `${layer} undated stays allowed`);
    for (const future of ['2999-01-01T00:00:00Z', '2999-01-01T00:00:00+05:00', '2999-01-01T00:00:00-05:00'])
      assert.equal(check({ ...waiver, layer, at: future }).ok, false, `${layer} ${future}`);
    // A present `at` that cannot be placed in time cannot be ordered against a withdrawal either.
    for (const unplaceable of ['bad', '+999999-01-01T00:00:00Z', 7, null, {}])
      assert.equal(check({ ...waiver, layer, at: unplaceable }).ok, false, `${layer} ${JSON.stringify(unplaceable)}`);
  }
});
test('withdrawals and unreadable revocation ledgers revoke stored waivers', () => {
  const home = mkdtempSync(join(tmpdir(), 'overlay-revocation-'));
  const dir = join(home, 'workspace/.operations');
  const env = { HOME: home };
  try {
    mkdirSync(join(dir, 'coordination'), { recursive: true });
    mkdirSync(join(dir, 'handoff'));
    writeFileSync(join(dir, 'coordination/ruled-weakened.jsonl'), JSON.stringify(waiver) + '\n');
    assert.deepEqual(loadLedgerEvidence({ env }).waivers, [waiver]);
    const ledger = join(dir, 'handoff/waiver-requests.jsonl');
    writeFileSync(ledger, JSON.stringify({ ref, sha, ruling: 'WITHDRAWN' }) + '\n');
    assert.deepEqual(loadLedgerEvidence({ env }).waivers, []);
    const withdrawal = JSON.stringify({ ref, sha, ruling: 'WITHDRAWN', reason: 'withdrawn\nby operator' });
    for (const damaged of [withdrawal.replace('\\n', '\n'), withdrawal.replace('\\n', '\r'), '{broken']) {
      writeFileSync(ledger, damaged + '\n');
      assert.deepEqual(loadLedgerEvidence({ env }).waivers, [], 'damaged revocations cannot restore a waiver');
    }
    writeFileSync(join(dir, 'coordination/audits.jsonl'), JSON.stringify({ ...valid, head: sha, base, verdict: 'NOT WEAKENED' }) + '\n');
    assert.equal(auditEvidenceFor(sha, { ...loadLedgerEvidence({ env }), ref, covers }).kind, 'audit', 'withdrawal damage blocks waivers, while independent passing audits still qualify');
    for (const reason of ['line\rreturn', 'line\u2028separator', '`quoted` "text"', '--withdraw ../path', '\u200bhidden', 'safe' + ' parts']) {
      writeFileSync(ledger, JSON.stringify({ ref, sha, ruling: 'WITHDRAWN', reason }) + '\n');
      assert.deepEqual(loadLedgerEvidence({ env }).waivers, []);
    }
    rmSync(ledger); mkdirSync(ledger);
    assert.deepEqual(loadLedgerEvidence({ env }).waivers, []);
  } finally { rmSync(home, { recursive: true, force: true }); }
});

// RS-7369-1-F2: a revoked or unplaceable higher-priority waiver shadows, never unlocks, the lower store waiver.
// Timestamps: higher-layer at <= WITHDRAWN at < store at, so the store entry itself is not revoked.
const shadowAt = { tool: '2026-11-10T00:00:00Z', withdrawn: '2026-11-11T00:00:00Z', store: '2026-11-12T00:00:00Z' };
const shadowFixture = ({ tool, platform, store = [], withdrawn = [], audit = true } = {}) => {
  const env = { HOME: '/fixture', WE_PLATFORM_PREFERENCES_FILE: '/fixture/prefs.json' };
  const weak = { ...valid, head: sha, base, verdict: 'WEAKENED', findings: ['accepted'] };
  const lines = rows => rows.map(row => JSON.stringify(row)).join('\n') + '\n';
  const fs = { readFileSync(path) {
    if (String(path).endsWith('/scripts/settings/prototype-load.json')) {
      if (tool === undefined) throw Object.assign(Error('absent'), { code: 'ENOENT' });
      return JSON.stringify(typeof tool === 'string' ? tool : { ruledWeakened: tool });
    }
    if (path === env.WE_PLATFORM_PREFERENCES_FILE) return JSON.stringify(platform === undefined ? {} : { prototypeLoad: { ruledWeakened: platform } });
    if (path.endsWith('/audits.jsonl') && audit) return JSON.stringify(weak) + '\n';
    if (path.endsWith('/ruled-weakened.jsonl')) return lines(store);
    if (path.endsWith('/waiver-requests.jsonl')) return lines(withdrawn);
    throw Object.assign(Error('absent'), { code: 'ENOENT' });
  } };
  const originalWarn = console.warn;
  console.warn = () => {};
  try {
    const evidence = loadAuditEvidence({ env, fs });
    return { evidence, verdict: auditEvidenceFor(sha, { ...evidence, ref, covers }) };
  } finally { console.warn = originalWarn; }
};
const storeWaiver = (extra = {}) => ({ ...waiver, at: shadowAt.store, ...extra });
const higher = (extra = {}) => ({ ref, sha, ruling: 'R12', findings: ['accepted'], at: shadowAt.tool, ...extra });
const withdrawal = { ref, sha, ruling: 'WITHDRAWN', at: shadowAt.withdrawn };

test('an invalid or revoked higher-priority waiver shadows, never unlocks, the lower store waiver', () => {
  const a = shadowFixture({ tool: [higher()], store: [storeWaiver()], withdrawn: [withdrawal] });
  assert.deepEqual(a.evidence.waivers, [], '(a) revoked tool waiver');
  assert.equal(a.verdict.ok, false);
  const b = shadowFixture({ platform: [higher()], store: [storeWaiver()], withdrawn: [withdrawal] });
  assert.deepEqual(b.evidence.waivers, [], '(b) revoked platform waiver');
  assert.equal(b.verdict.ok, false);
  const c = shadowFixture({ tool: [higher()], store: [storeWaiver()] });
  assert.deepEqual(c.evidence.waivers, [{ ...higher(), layer: 'tool' }], '(c) control: one tool waiver, store shadowed');
  assert.equal(c.verdict.kind, 'waiver');
});

test('(d) a revoked tool waiver for R12 does not shadow a store waiver for a different ruling that is not revoked', () => {
  const later = { ...withdrawal, at: shadowAt.tool };
  const d = shadowFixture({ tool: [higher()], store: [storeWaiver({ ruling: 'R13' })], withdrawn: [later] });
  assert.deepEqual(d.evidence.waivers, [storeWaiver({ ruling: 'R13' })]);
  assert.equal(d.verdict.kind, 'waiver');
});

for (const [label, at] of [['(e) an invalid-timestamp', 'not-a-date'], ['(f) a future-timestamp', '2999-01-01T00:00:00Z']]) {
  test(`${label} tool waiver stays loaded and shadows the store entry, and evaluation refuses`, () => {
    const control = shadowFixture({ tool: [higher()], store: [storeWaiver()] });
    assert.equal(control.verdict.ok, true);
    assert.equal(control.verdict.kind, 'waiver');
    const { evidence, verdict } = shadowFixture({ tool: [higher({ at })], store: [storeWaiver()] });
    assert.deepEqual(evidence.waivers, [{ ...higher({ at }), layer: 'tool' }]);
    assert.equal(verdict.ok, false);
  });
}

test('(g) malformed platform or tool settings still yield no waivers', () => {
  assert.deepEqual(shadowFixture({ tool: '{broken', store: [storeWaiver()] }).evidence.waivers, []);
  assert.deepEqual(shadowFixture({ tool: { x: 1 }, store: [storeWaiver()] }).evidence.waivers, []);
  assert.deepEqual(shadowFixture({ platform: {}, store: [storeWaiver()] }).evidence.waivers, []);
});

for (const layer of ['tool', 'platform']) {
  for (const badSha of [7, null, {}, [], true]) {
    test(`(h) ${layer} settings with sha ${JSON.stringify(badSha)} refuse every waiver without throwing`, () => {
      const { evidence, verdict } = shadowFixture({ [layer]: [higher({ sha: badSha })], store: [storeWaiver()] });
      assert.deepEqual(evidence.waivers, []);
      assert.equal(verdict.ok, false);
    });
  }
}
