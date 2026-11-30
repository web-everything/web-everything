import { test as nodeTest } from 'node:test';
const test = process.env.VITEST ? (await import('vitest')).it : nodeTest;
import assert from 'node:assert/strict';
import { auditEvidenceFor, loadAuditEvidence, describeMissing } from '../overlay-audit-evidence.mjs';
import { QUESTION_HASH } from '../../operations/codex-audit.mjs';
import { loadRuledWeakened } from '../../operations/prototype-load-io.mjs';
import { readyEvidence, canonicalAuditEvidence } from '../../operations/prototype-load.mjs';
import { checkOverlays } from '../../daemon-overlay-audit-check.mjs';
import { fileURLToPath } from 'node:url';
const ref = 'lane/fix';
const covers = () => true;
const valid = { questionHash: QUESTION_HASH, at: '2026-11-10T00:00:00Z', findings: [] };
const waiver = { ref, sha: 'a'.repeat(40), ruling: 'R12', findings: ['accepted'], actor: 'operator', quote: 'approved', at: '2026-11-10T00:00:00Z' };
const sha = 'a'.repeat(40), base = 'b'.repeat(40);
test('loads tool waivers from the running checkout in the DOM test environment, independent of the candidate cwd', () => {
  const toolPath = join(dirname(fileURLToPath(import.meta.url)), '../../settings/prototype-load.json');
  const reads = [];
  const entry = { ...waiver };
  const fs = { readFileSync(path) {
    reads.push(path);
    if (path === toolPath) return JSON.stringify({ ruledWeakened: [entry] });
    throw Object.assign(Error('missing fixture'), { code: 'ENOENT' });
  } };
  const result = loadAuditEvidence({ env: { HOME: '/fixture' }, cwd: '/candidate', fs });
  assert.ok(reads.includes(toolPath), 'reads settings from the running checkout');
  assert.deepEqual(result.waivers, [{ ...entry, layer: 'tool' }]);
});
test('tool and platform settings waivers survive prototype readiness and downstream admission', () => {
  const entry = { ...waiver, sha: sha.toUpperCase() };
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
  for (const value of [sha, null, [sha], { toString: null }, sha.slice(1), sha + '\n'])
    assert.equal(auditEvidenceFor(value, { auditRecords: [], waivers: [] }).ok, false);
  assert.match(describeMissing(sha), /no NOT WEAKENED canonical audit record and no waiver in ruled-weakened.jsonl/);
});

test('settings waivers require the ledger actor, quote and bounded timestamp in every layer', () => {
  const weak = { ...valid, head: sha, base, verdict: 'WEAKENED', findings: waiver.findings };
  for (const layer of ['tool', 'platform']) {
    for (const patch of [{ actor: undefined }, { actor: '' }, { quote: undefined }, { quote: '' }, { at: undefined }, { at: 'bad' }, { at: '2099-01-01T00:00:00Z' }]) {
      assert.equal(auditEvidenceFor(sha, { ref, covers, auditRecords: [weak], waivers: [{ ...waiver, layer, ...patch }] }).ok, false, `${layer}: ${JSON.stringify(patch)}`);
    }
    assert.equal(auditEvidenceFor(sha, { ref, covers, auditRecords: [weak], waivers: [{ ...waiver, layer }] }).ok, true);
  }
});

test('waiver store read errors block otherwise valid settings waivers from every layer', () => {
  for (const layer of ['tool', 'platform']) {
    const fs = { readFileSync(path) {
      if (String(path).endsWith('/ruled-weakened.jsonl')) throw Object.assign(Error('denied'), { code: 'EACCES' });
      if (String(path).endsWith('/scripts/settings/prototype-load.json')) return JSON.stringify({ ruledWeakened: layer === 'tool' ? [waiver] : [] });
      if (path === '/fixture/prefs.json') return JSON.stringify({ prototypeLoad: { ruledWeakened: layer === 'platform' ? [waiver] : [] } });
      throw Object.assign(Error('missing'), { code: 'ENOENT' });
    } };
    const evidence = loadAuditEvidence({ env: { HOME: '/fixture', WE_PLATFORM_PREFERENCES_FILE: '/fixture/prefs.json' }, fs });
    assert.deepEqual(evidence.waivers, [], layer);
    assert.equal(evidence.waiverError, true, layer);
    assert.equal(auditEvidenceFor(sha, { ...evidence, ref, covers }).kind, 'damaged', layer);
  }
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


test('strict parsing rejects malformed audit shapes and malformed negative evidence vetoes', () => {
  const pass = { ...valid, head: sha, base, verdict: 'NOT WEAKENED' };
  for (const record of [null, 'WEAKENED', [], { ...pass, findings: 'WEAKENED' },
    { ...pass, verdict: ['NOT WEAKENED'] }, { ...pass, at: [valid.at] },
    { ...pass, head: [sha] }, { ...pass, base: [base] }]) {
    assert.equal(auditEvidenceFor(sha, { auditRecords: [record], covers }).ok, false);
  }
  assert.equal(auditEvidenceFor(sha, { auditRecords: [pass, { ...pass, verdict: 'WEAKENED', findings: 'WEAKENED' }], covers }).ok, false);
});

test('later unusable WEAKENED vetoes an older usable pass on the same base', () => {
  const pass = { ...valid, head: sha, base, verdict: 'NOT WEAKENED' };
  for (const patch of [{ at: 'invalid' }, { at: '2026-11-11T00:00:00Z', findings: ['NOT WEAKENED'] }]) {
    assert.equal(auditEvidenceFor(sha, { covers, auditRecords: [pass,
      { ...pass, verdict: 'WEAKENED', findings: ['accepted'], ...patch }] }).ok, false);
  }
});

test('platform read errors block tool and store waivers', () => {
  for (const failure of ['{broken', 'unreadable']) {
    const fs = { readFileSync(path) {
      if (path === '/fixture/prefs.json') {
        if (failure === 'unreadable') throw Object.assign(Error('denied'), { code: 'EACCES' });
        return failure;
      }
      if (String(path).endsWith('/scripts/settings/prototype-load.json')) return JSON.stringify({ ruledWeakened: [{ ref, sha, ruling: 'R12', findings: ['accepted'] }] });
      if (String(path).endsWith('/ruled-weakened.jsonl')) return JSON.stringify(waiver) + '\n';
      throw Object.assign(Error('missing'), { code: 'ENOENT' });
    } };
    assert.deepEqual(loadAuditEvidence({ env: { HOME: '/fixture', WE_PLATFORM_PREFERENCES_FILE: '/fixture/prefs.json' }, fs }).waivers, []);
  }
});

for (const [layer, lower, failFirstRead] of [
  ['tool', 'store', false], ['tool', 'platform', false], ['platform', 'store', false],
  ['tool', 'store', true], ['tool', 'platform', true],
]) {
  for (const failure of ['malformed JSON', 'EACCES']) {
    test(`${layer} settings ${failure} cannot unlock a shadowed ${lower} waiver (${failFirstRead ? 'all reads' : 'waiver read'})`, () => {
      const now = Date.parse('2026-11-12T00:00:00Z');
      const weak = { ...valid, head: sha, base, verdict: 'WEAKENED', findings: ['accepted'] };
      const shadow = { ...waiver, findings: ['different finding'] };
      let state = 'absent';
      let toolReads = 0;
      const fs = { readFileSync(path) {
        const settingsLayer = String(path).endsWith('/scripts/settings/prototype-load.json') ? 'tool'
          : path === '/fixture/prefs.json' ? 'platform' : null;
        if (settingsLayer) {
          if (settingsLayer === 'tool') toolReads++;
          if (settingsLayer === layer && state === 'damaged' && (layer !== 'tool' || failFirstRead || toolReads > 1)) {
            if (failure === 'EACCES') throw Object.assign(Error('denied'), { code: 'EACCES' });
            return '{broken';
          }
          if (settingsLayer === layer && state === 'absent') throw Object.assign(Error('missing'), { code: 'ENOENT' });
          const entries = settingsLayer === layer ? [shadow] : settingsLayer === lower ? [waiver] : [];
          return JSON.stringify(settingsLayer === 'tool' ? { ruledWeakened: entries }
            : { prototypeLoad: { ruledWeakened: entries } });
        }
        if (String(path).endsWith('/audits.jsonl')) return JSON.stringify(weak) + '\n';
        if (String(path).endsWith('/ruled-weakened.jsonl')) return lower === 'store' ? JSON.stringify(waiver) + '\n' : '';
        throw Object.assign(Error('missing'), { code: 'ENOENT' });
      } };
      const load = () => {
        toolReads = 0;
        return loadAuditEvidence({ env: { HOME: '/fixture', WE_PLATFORM_PREFERENCES_FILE: '/fixture/prefs.json' }, fs, now });
      };
      const check = evidence => auditEvidenceFor(sha, { ...evidence, ref, covers, now });
      assert.equal(check(load()).kind, 'waiver', 'ENOENT permits the valid lower-priority waiver');
      state = 'healthy';
      assert.equal(check(load()).ok, false, 'the higher-priority entry shadows the matching lower waiver');
      state = 'damaged';
      const evidence = load();
      assert.equal(check(evidence).ok, false, 'settings damage must not restore the shadowed waiver');
      assert.equal(evidence.waiverError, true);
      assert.deepEqual(evidence.waivers, []);
      assert.equal(checkOverlays({ states: [{ clone: '/candidate', overlays: [{ ref, sha }] }],
        evidence, resolveSha: () => sha, covers, now })[0].ok, false, 'inventory refuses the same damaged evidence');
      assert.equal(Boolean(evidence.auditError), failFirstRead, 'only damage on the audit-settings read invalidates audit evidence');
      if (!failFirstRead) {
        assert.deepEqual(evidence.auditRecords, [weak], 'waiver failure preserves the loaded audit');
        assert.equal(check({ ...evidence, auditRecords: [{ ...weak, verdict: 'NOT WEAKENED', findings: [] }] }).kind,
          'audit', 'independent passing audits remain usable');
      }
    });
  }
}

test('an invalid or revoked higher-priority waiver shadows, never unlocks, the lower store waiver', () => {
  const now = Date.parse('2026-11-12T00:00:00Z');
  const toolWaiver = patch => ({ ref, sha, ruling: 'R12', findings: ['accepted'], ...patch });
  const load = (tool, extra = {}) => loadAuditEvidence({ env: { HOME: '/fixture' }, now, fs: { readFileSync(path) {
    if (String(path).endsWith('/scripts/settings/prototype-load.json')) return JSON.stringify({ ruledWeakened: [tool] });
    if (String(path).endsWith('/ruled-weakened.jsonl')) return JSON.stringify(waiver) + '\n';
    if (extra.revoke && String(path).endsWith('/waiver-requests.jsonl')) return JSON.stringify({ ref, sha, ruling: 'WITHDRAWN', at: '2026-11-11T00:00:00Z' }) + '\n';
    throw Object.assign(Error('missing'), { code: 'ENOENT' });
  } } });
  // Control: a valid tool waiver for the same key is admitted and the store entry is shadowed by it.
  assert.equal(load(toolWaiver({ at: '2026-11-10T00:00:00Z' })).waivers.filter(w => w.ruling === 'R12').length, 1);
  // Invalid timestamp on the tool waiver: no waiver at all, the valid store waiver stays shadowed.
  assert.deepEqual(load(toolWaiver({ at: 'invalid' })).waivers, []);
  // Future timestamp is just as invalid.
  assert.deepEqual(load(toolWaiver({ at: '2026-11-12T00:05:01Z' })).waivers, []);
});

test('waiver times are bounded by injectable now before evaluation and revocation', () => {
  const now = Date.parse('2026-11-12T00:00:00Z');
  const weak = { ...valid, head: sha, base, verdict: 'WEAKENED', findings: waiver.findings };
  for (const at of ['invalid', '2026-11-12T00:05:01Z']) {
    assert.equal(auditEvidenceFor(sha, { auditRecords: [weak], waivers: [{ ...waiver, at }], ref, covers, now }).ok, false);
    const fs = { readFileSync(path) {
      if (String(path).endsWith('/ruled-weakened.jsonl')) return JSON.stringify({ ...waiver, at }) + '\n';
      if (String(path).endsWith('/waiver-requests.jsonl')) return JSON.stringify({ ref, sha, ruling: 'WITHDRAWN', at: '2026-11-11T00:00:00Z' }) + '\n';
      throw Object.assign(Error('missing'), { code: 'ENOENT' });
    } };
    assert.deepEqual(loadAuditEvidence({ env: { HOME: '/fixture' }, fs, now }).waivers, []);
  }
  assert.equal(auditEvidenceFor(sha, { auditRecords: [weak], waivers: [{ ...waiver, at: '2026-11-12T00:05:00Z' }], ref, covers, now }).ok, true);
});

// A settings layer that reads and parses but cannot be understood is as damaged as an unreadable one:
// it may hide the entry that shadows a lower-priority waiver.
const loadLayers = ({ toolDoc = {}, prefs = {} }) => {
  const now = Date.parse('2026-11-12T00:00:00Z');
  const weak = { ...valid, head: sha, base, verdict: 'WEAKENED', findings: waiver.findings };
  const evidence = loadAuditEvidence({ env: { HOME: '/fixture', WE_PLATFORM_PREFERENCES_FILE: '/fixture/prefs.json' }, now,
    fs: { readFileSync(path) {
      if (String(path).endsWith('/scripts/settings/prototype-load.json')) return JSON.stringify(toolDoc);
      if (path === '/fixture/prefs.json') return JSON.stringify(prefs);
      if (String(path).endsWith('/audits.jsonl')) return JSON.stringify(weak) + '\n';
      if (String(path).endsWith('/ruled-weakened.jsonl')) return JSON.stringify(waiver) + '\n';
      throw Object.assign(Error('missing'), { code: 'ENOENT' });
    } } });
  return { evidence, result: auditEvidenceFor(sha, { ...evidence, ref, covers, now }) };
};

test('control: absent or empty settings layers leave the store waiver usable', () => {
  for (const layers of [{}, { toolDoc: { ruledWeakened: [] } },
    { prefs: { prototypeLoad: { ruledWeakened: [] } } }, { prefs: { prototypeLoad: {} } }]) {
    assert.equal(loadLayers(layers).result.kind, 'waiver', JSON.stringify(layers));
  }
});

for (const [name, layers] of [
  ['tool root null', { toolDoc: null }],
  ['tool root array', { toolDoc: [] }],
  ['tool root string', { toolDoc: 'x' }],
  ['tool ruledWeakened object', { toolDoc: { ruledWeakened: { ...waiver, findings: ['different'] } } }],
  ['tool ruledWeakened string', { toolDoc: { ruledWeakened: 'x' } }],
  ['platform ruledWeakened object', { prefs: { prototypeLoad: { ruledWeakened: { ...waiver, findings: ['different'] } } } }],
  ['platform prototypeLoad string', { prefs: { prototypeLoad: 'x' } }],
  ['platform prototypeLoad array', { prefs: { prototypeLoad: [] } }],
]) {
  test(`wrong-shaped settings cannot unlock a lower-priority waiver: ${name}`, () => {
    const { evidence, result } = loadLayers(layers);
    assert.equal(result.ok, false);
    assert.equal(result.kind, 'damaged');
    assert.equal(evidence.waiverError, true);
    assert.deepEqual(evidence.waivers, []);
  });
}

for (const [name, patch] of [
  ['empty findings', { findings: [] }],
  ['no findings', { findings: undefined }],
]) {
  test(`a malformed platform entry still shadows the matching store waiver: ${name}`, () => {
    const { result } = loadLayers({ prefs: { prototypeLoad: { ruledWeakened: [{ ...waiver, ...patch }] } } });
    assert.equal(result.ok, false);
  });
}

// An entry whose ref, SHA or ruling cannot be read exactly cannot say which lower waiver it shadows.
for (const layer of ['tool', 'platform']) {
  for (const [name, list] of [
    ['null list', null],
    ['null item', [null]],
    ['string item', [JSON.stringify(waiver)]],
    ['nested array item', [[waiver]]],
    ['no ref or sha', [{ ruling: waiver.ruling, findings: ['x'] }]],
    ['no sha', [{ ...waiver, sha: undefined }]],
    ['padded sha', [{ ...waiver, sha: `${sha} ` }]],
    ['padded ref', [{ ...waiver, ref: `${ref} ` }]],
    ['invisible character in ref', [{ ...waiver, ref: ref + String.fromCodePoint(0x200b) }]],
    ['padded ruling', [{ ...waiver, ruling: `${waiver.ruling} ` }]],
    ['no ruling', [{ ...waiver, ruling: undefined }]],
  ]) {
    test(`an unidentifiable ${layer} entry cannot unlock a lower-priority waiver: ${name}`, () => {
      const { evidence, result } = loadLayers(layer === 'tool' ? { toolDoc: { ruledWeakened: list } }
        : { prefs: { prototypeLoad: { ruledWeakened: list } } });
      assert.equal(result.kind, 'damaged');
      assert.deepEqual(evidence.waivers, []);
    });
  }
}
