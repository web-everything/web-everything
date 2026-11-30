import { afterEach, describe, it, expect, vi } from 'vitest';
import { mkdtempSync, writeFileSync, mkdirSync, readFileSync, rmSync, renameSync, appendFileSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { writeWaiverLog, waiverLogRepairOperation } from '../waiver-log-repair.mjs';
import { resolveOperation } from '../run.mjs';
import { parseOperationArgv } from '../cli-adapter.mjs';
import { runPlan, runCli } from '../rewaive-plan.mjs';
import { QUESTION_HASH } from '../codex-audit.mjs';
import { loadRuledWeakened } from '../prototype-load-io.mjs';
import { withdrawnRevocations } from '../ruled-weakened-store.mjs';
import { AUDIT_SETTINGS_PATH } from '../codex-audit-io.mjs';

const loaderProbe = vi.hoisted(() => ({ warning: null }));
vi.mock('../prototype-load-io.mjs', async importOriginal => {
  const actual = await importOriginal();
  return { ...actual, loadRuledWeakened: options => {
    if (loaderProbe.warning !== null) options.warnOther(loaderProbe.warning);
    return actual.loadRuledWeakened(options);
  } };
});
const fixtures = new Map(), readErrors = new Map();
const exec = (command, args, options) => {
    const cwd = args[0] === '-C' ? args[1] : options.cwd;
    const fixture = fixtures.get(cwd);
    if (command !== 'git' || !fixture) throw Error('unexpected process or cwd');
    const { work, shas } = fixture;
    if (args[0] === '-C' && args.slice(2).join(' ') === 'rev-parse --absolute-git-dir') return join(work, '.git');
    if (args.join(' ') === `ls-remote origin refs/heads/${fixture.ref}`) return `${shas[3]}\trefs/heads/${fixture.ref}\n`;
    if (args[0] === 'fetch') return ''; // injected remote response; no process, network or write
    if (args.join(' ') === `rev-parse --verify --end-of-options ${shas[3]}^{commit}`) return shas[3];
    if (args.join(' ') === `rev-list --first-parent --max-count=9 ${shas[3]}`) return [...shas].reverse().join('\n');
    if (args.join(' ') === `rev-list --merges ${shas[1]}..${shas[3]}`) return '';
    if (args[0] === 'diff' && args.at(-1) === `${shas[1]}..${shas[3]}`) return 'f2.txt\nf3.txt\n';
    throw Error(`unexpected fixture git query: ${args.join(' ')}`);
};

const REF = 'lane/x';
const OTHER = 'lane/other';
const FINDINGS = ['a.mjs:10 weak'];
const roots = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
  fixtures.clear();
  readErrors.clear();
  loaderProbe.warning = null;
});

/** Injected four-commit Git evidence and temp files for the real planner/loader/store path. */
function mk(requestLines) {
  const root = mkdtempSync(join(tmpdir(), 'rewaive-mal-'));
  roots.push(root);
  const work = join(root, 'work');
  mkdirSync(work);
  const shas = ['1', '2', '3', '4'].map(c => c.repeat(40));
  const home = join(root, 'home');
  mkdirSync(join(home, 'workspace/.operations/coordination'), { recursive: true });
  mkdirSync(join(home, 'workspace/.operations/handoff'), { recursive: true });
  mkdirSync(join(home, '.plateau'), { recursive: true });
  writeFileSync(join(home, '.plateau/platform-preferences.json'), '{}\n');
  const settings = join(root, 'audit-settings.json');
  writeFileSync(settings, '{}\n');
  const entry = { ref: REF, sha: shas[1], ruling: 'R1085', findings: FINDINGS, actor: 'o', quote: 'q', at: '2026-11-24T10:00:00Z' };
  writeFileSync(join(home, 'workspace/.operations/coordination/ruled-weakened.jsonl'), `${JSON.stringify(entry)}\n`);
  writeFileSync(join(home, 'workspace/.operations/handoff/waiver-requests.jsonl'), requestLines.join('\n') + '\n');
  const fixture = { work, home, shas, ref: REF, exec, readFile: (path, encoding) => {
    if (path === AUDIT_SETTINGS_PATH) path = settings;
    if (!path.startsWith(`${root}/`)) throw Error('unexpected read outside fixture');
    if (readErrors.has(path)) throw readErrors.get(path);
    return readFileSync(path, encoding);
  } };
  fixtures.set(work, fixture);
  return fixture;
}
const fixtureEnv = r => ({ HOME: r.home, WE_PLATFORM_PREFERENCES_FILE: join(r.home, '.plateau/platform-preferences.json') });
const rec = head => ({ head, base: 'b'.repeat(40), questionHash: QUESTION_HASH, at: '2026-11-24T10:00:00Z', verdict: 'WEAKENED', findings: FINDINGS });
const run = (r, options = {}) => runPlan({ repo: r.work, ref: r.ref, env: fixtureEnv(r),
  exec: r.exec, readFile: r.readFile, loadRecords: () => [rec(r.shas[1])], baseOk: () => true, ...options });
const valid = JSON.stringify({ ref: OTHER, sha: 'a'.repeat(40), ruling: 'R1085', findings: ['x'] });

// Exercise the same loader as the planner, including scoped attribution.
function damageWarnings(line, scopeRef) {
  const blocking = [], unrelated = [];
  const fs = { readFileSync: path => String(path).endsWith('waiver-requests.jsonl') ? `${line}\n` : '' };
  loadRuledWeakened({ fs, env: { HOME: '/fixture' }, scopeRef,
    warn: message => blocking.push(message), warnOther: message => unrelated.push(message) });
  return { blocking, unrelated };
}

describe('rewaive-plan: a malformed waiver-log line', () => {
  const suspectRequests = [
    ['withdraw key', { withdraw: true }],
    ['revoked key', { revoked: true }],
    ['capitalized Withdrawn key', { Withdrawn: true }],
    ['revoke action', { action: 'revoke' }],
    ['null ruling', { ruling: null }],
    ['missing ruling', {}],
    ['empty ruling', { ruling: '' }],
    ['non-string ruling', { ruling: 42 }],
    ['lowercase withdrawal with missing sha', { ruling: 'withdrawn', sha: undefined }],
    ['padded withdrawal with bad sha', { ruling: 'WITHDRAWN ', sha: 'abc' }],
    ['invalid sha', { ruling: 'R1085', sha: 'abc' }],
    ['missing sha', { ruling: 'R1085', sha: undefined }],
    ['sha with a trailing newline', { ruling: 'R1085', sha: 'a'.repeat(40) + '\n' }],
    ['whitespace-only ruling', { ruling: '\r\n\u2028' }],
    ['withdraw key alongside a valid request', { ruling: 'R1085', withdraw: true }],
    ['revoked key alongside a valid request', { ruling: 'R1085', revoked: true }],
    ['capitalized key alongside a valid request', { ruling: 'R1085', Withdrawn: true }],
    ['revoke action alongside a valid request', { ruling: 'R1085', action: 'revoke' }],
    ['fullwidth withdrawal', { ruling: 'ＷＩＴＨＤＲＡＷＮ' }],
    ['invisible withdrawal key', { ruling: 'R1085', 'with\u200bdrawn': true }],
    ['hyphenated withdrawal', { ruling: 'with-drawn' }],
    ['padded revocation action', { ruling: 'R1085', action: ' REVOKE\r\n' }],
    ['normalized action key', { ruling: 'R1085', 'Ａｃ\u200btion': 're\u2028voke' }],
  ];
  it.each(suspectRequests)('marker-less damaged request blocks its ref without revoking other refs: %s', (_name, fields) => {
    const line = JSON.stringify({ ref: `refs/heads/${REF}`, sha: 'a'.repeat(40), ...fields });
    expect(damageWarnings(line, REF).blocking).toHaveLength(1);
    expect(damageWarnings(line, OTHER)).toMatchObject({ blocking: [], unrelated: [expect.stringMatching(/line 1.*class C/)] });
    const warnings = [];
    const revoked = withdrawnRevocations({ fs: { readFileSync: () => line }, env: { HOME: '/fixture' },
      warn: message => warnings.push(message) });
    expect(warnings).toHaveLength(1);
    expect(revoked({ ref: REF, sha: 'b'.repeat(40), at: '2099-01-01T00:00:00Z' })).toBe(true);
    expect(revoked({ ref: OTHER, sha: 'a'.repeat(40) })).toBe(false);
    expect(run(mk([valid, line]))).toMatchObject({ state: 'refuse', detail: expect.stringMatching(/line 2.*class C/) });
  });
  it('escaped revocation key and ref block through the JSON CLI surface', () => {
    const r = mk(['{"\\u0072ef":"lane\\u002fx","sha":"abc","\\u0072evoked":true}']);
    let stdout = '';
    const out = runCli({ argv: [`--ref=${REF}`, '--json'], repo: r.work, env: fixtureEnv(r),
      exec: r.exec, readFile: r.readFile, loadRecords: () => [rec(r.shas[1])], baseOk: () => true,
      stdout: text => { stdout += text; } });
    expect(out.code).not.toBe(0);
    expect(JSON.parse(stdout)).toMatchObject({ state: 'refuse', detail: expect.stringMatching(/line 1.*class C/) });
  });
  it.each([undefined, 'PR 7079'])('marker-less revocation without an attributable ref blocks every scope: %s', ref => {
    const line = JSON.stringify({ ref, sha: 'a'.repeat(40), revoked: true });
    expect(damageWarnings(line, REF).blocking).toHaveLength(1);
    expect(damageWarnings(line, OTHER).blocking).toHaveLength(1);
  });
  it('non-exact-withdrawal-blocks-only-its-ref', () => {
    const line = JSON.stringify({ ref: OTHER, sha: 'trunc', ruling: 'WITHDRAWN' });
    expect(run(mk([valid, line, valid]))).toMatchObject({ state: 'audit-needed', malformed: [2] });
    expect(run(mk([valid, line.replace(OTHER, REF), valid]))).toMatchObject({ state: 'refuse', detail: expect.stringMatching(/line 2.*class C/) });
  });
  it.each([
    '{"ref":"lane/x","ref":"lane/other","sha":null,"ruling":"WITHDRAWN"}',
    '{"ref":"lane/x","\\u0072ef":"lane/other","sha":null,"ruling":"WITHDRAWN"}',
    `{"ref":"lane/other","sha":"${'a'.repeat(40)}","ruling":"WEAKENED","meta":{"x":1,"\\u0078":2}}`,
    `{"ref":"lane/other","sha":"${'a'.repeat(40)}","ruling":"WEAKENED","meta":[{"x":1,"x":2}]}`,
  ])('duplicate keys refuse at every depth, after decoding: %s', line => {
    expect(run(mk([valid, line, valid]))).toMatchObject({ state: 'refuse', detail: expect.stringMatching(/line 2/) });
  });
  it.each([
    'lane/x\u0000', 'PR 7079', 'lane/other\t', 'lane/other\u007f', 'lane/othér',
    'lane/oth~er', 'lane/oth^er', 'lane/oth:er', 'lane/oth?er', 'lane/oth*er', 'lane/oth[er', 'lane/oth\\er',
    'lane/oth..er', 'lane/oth@{er', 'lane//other', 'lane/.other', 'lane/other.lock', 'lane/other.lock/child',
    '/lane/other', 'lane/other/', 'lane/other.',
  ])('invalid git ref is unattributable: %j', ref => {
    const line = JSON.stringify({ ref, sha: null, withdrawn: false });
    expect(run(mk([valid, line, valid]))).toMatchObject({ state: 'refuse', detail: expect.stringMatching(/line 2/) });
  });
  it.each(['WITHDRAWM', 'WITHDR', 'ＷＩＴＨＤＲＡＷＮ', 'with-drawn', 'WITHDRAWAL'])('near-miss withdrawal ruling blocks only its attributed ref: %s', ruling => {
    const line = JSON.stringify({ ref: OTHER, sha: 'a'.repeat(40), ruling });
    expect(run(mk([valid, line, valid]))).toMatchObject({ state: 'audit-needed', malformed: [2] });
    expect(run(mk([valid, line.replace(OTHER, REF)]))).toMatchObject({ state: 'refuse' });
  });
  it.each(['WEAKENED', 'APPROVED', 'R1085', 'free-form ruling', 'WITDRAW', 'WIHDRAWN'])('a complete request without a withdrawal hint grants nothing: %s', ruling => {
    const line = JSON.stringify({ ref: REF, sha: 'a'.repeat(40), ruling });
    expect(damageWarnings(line, REF)).toEqual({ blocking: [], unrelated: [] });
    const r = mk([line]);
    writeFileSync(join(r.home, 'workspace/.operations/coordination/ruled-weakened.jsonl'), '');
    expect(run(r)).toMatchObject({ state: 'refuse', reason: 'basis-not-waived' });
  });
  it('withdrawn:true + ruling R1085 revokes', () => {
    const line = JSON.stringify({ ref: REF, sha: '2'.repeat(40), withdrawn: true, ruling: 'R1085' });
    expect(run(mk([valid, line, valid]))).toMatchObject({ state: 'refuse', reason: 'basis-not-waived' });
  });
  it.each([false, null, 'true'])('a withdrawn key with an invalid value blocks only that ref: %j', withdrawn => {
    const line = JSON.stringify({ ref: OTHER, sha: 'a'.repeat(40), withdrawn, ruling: 'WEAKENED' });
    expect(run(mk([valid, line, valid]))).toMatchObject({ state: 'audit-needed', malformed: [2] });
  });
  it('ordinary valid requests ignore the ref because they revoke nothing', () => {
    const line = JSON.stringify({ ref: 'PR 7079', sha: 'a'.repeat(40), ruling: 'WEAKENED' });
    expect(run(mk([valid, line, valid])).state).toBe('audit-needed');
  });
  it('a damaged planned ref refuses even when its valid sha differs from the basis', () => {
    const line = JSON.stringify({ ref: REF, sha: 'a'.repeat(40), ruling: null, withdrawn: false });
    expect(run(mk([valid, line, valid]))).toMatchObject({ state: 'refuse', detail: expect.stringMatching(/line 2/) });
  });
  it.each(['broken log record', JSON.stringify({ ref: REF, sha: null, withdrawn: false })])('unscoped reader revokes on damage: %s', line => {
    const r = mk([valid, line, valid]);
    const warnings = [];
    const isRevoked = withdrawnRevocations({ fs: { readFileSync: r.readFile }, env: fixtureEnv(r), warn: m => warnings.push(m) });
    expect(warnings).toHaveLength(1);
    expect(isRevoked({ ref: REF, sha: r.shas[1], at: '2099-01-01T00:00:00Z' })).toBe(true);
  });
  it('attributed damage blocks every sha of its ref without a timestamp escape', () => {
    const r = mk([valid, JSON.stringify({ ref: OTHER, sha: 'a'.repeat(40), ruling: null, withdrawn: false }), valid]);
    const read = () => withdrawnRevocations({ fs: { readFileSync: r.readFile }, env: fixtureEnv(r), warn: () => {} });
    expect(read()({ ref: OTHER, sha: 'a'.repeat(40), at: '2099-01-01T00:00:00Z' })).toBe(true);
    expect(read()({ ref: OTHER, sha: 'b'.repeat(40) })).toBe(true);
    expect(read()({ ref: REF, sha: 'a'.repeat(40) })).toBe(false);
    writeFileSync(join(r.home, 'workspace/.operations/handoff/waiver-requests.jsonl'), JSON.stringify({ ref: OTHER, sha: null, withdrawn: false }));
    expect(read()({ ref: `refs/heads/${OTHER}`, sha: 'b'.repeat(40) })).toBe(true);
    expect(read()({ ref: REF, sha: 'a'.repeat(40) })).toBe(false);
  });
  it('a truncated line naming an unrelated ref refuses the plan', () => {
    const line = '{"ref":"lane/unrelated","sha":';
    const out = run(mk([valid, line, valid]));
    expect(out.state).toBe('refuse');
    expect(out.detail).toMatch(/line 2/);
    const warnings = damageWarnings(line, REF);
    expect(warnings.blocking).toHaveLength(1);
    expect(warnings.unrelated).toEqual([]);
  });
  it.each([
    '{"ref":"lane/other","ref":"lane/unrelated","sha":',
    '{"ref":"lane/oth\ufffd er","sha":',
  ])('incomplete duplicate-key or corrupted-ref evidence refuses: %s', line => {
    const warnings = damageWarnings(line, REF);
    expect(warnings.blocking).toHaveLength(1);
    expect(warnings.unrelated).toEqual([]);
    expect(run(mk([valid, line, valid]))).toMatchObject({ state: 'refuse', detail: expect.stringMatching(/line 2/) });
  });
  it('unsupported legacy withdrawal shape refuses', () => {
    const line = JSON.stringify({ withdrawn: 'yes', ref: REF, sha: 'a'.repeat(40) });
    expect(run(mk([valid, line]))).toMatchObject({ state: 'refuse', detail: expect.stringMatching(/line 2/) });
  });
  it('unreadable request log refuses', () => {
    const r = mk([valid]);
    readErrors.set(join(r.home, 'workspace/.operations/handoff/waiver-requests.jsonl'),
      Object.assign(Error('fixture access denied'), { code: 'EACCES' }));
    expect(run(r)).toMatchObject({ state: 'refuse', detail: expect.stringMatching(/unreadable/) });
  });
  it.each(['refs/heads/', ' (description)', 'lane/other\nref'])('an incomplete normalized ref blocks: %j', ref => {
    const line = JSON.stringify({ ref, sha: null, withdrawn: false });
    const warnings = damageWarnings(line, REF);
    expect(warnings.blocking).toHaveLength(1);
    expect(warnings.unrelated).toEqual([]);
    expect(run(mk([valid, line]))).toMatchObject({ state: 'refuse', detail: expect.stringMatching(/line 2/) });
  });
  it.each([
    '{"ref":"', '{"ref":', '{"re', '{',
    '{"ruling":"WITHDRAWM","sha":', '{"action":"???","sha":', 'broken log record',
    '{"ref":"lane/other","ref":', '{"metadata":{"ref":"lane/other"},"sha":',
    '[{"ref":"lane/other"},', '{"ref":"lane/other","re', '{"ref":"refs/heads/","sha":',
    '{"ref":"lane/other","sha":"truncated', '{"ref":null,"sha":',
    '{"ref":"lane/other","ref":"lane/x","sha":',
    '{"ref":"lane/other","\\u0072ef":', '{"ref":"lane/other"\u2028,"sha":',
    "{'ref':'lane/other','sha':", '{"ref":"lane/other","sha":`',
    '{"ref":"lane/other","sha":--x', '{"ref":"lane/other","sha":..',
    '{"ref":"lane/other","\u200bref":"lane/x","sha":',
  ])('unattributable damaged withdrawal cannot preserve an earlier waiver: %s', line => {
    const out = run(mk([valid, line, valid]));
    expect(out.state).toBe('refuse');
    expect(out.detail).toMatch(/waiver evidence warnings:.*line 2/);
  });
  it.each([
    '{"ref":"lane/', '{"ref":"refs/heads/lane/', '{"ref":"lane\\u002f', '{"ref":"l', '{"ref":"refs/hea',
    '{"ref":"lane\\u00', '{"ref":"lane\\', '{"ref":"lane/\r', '{"ref":"lane/\u2028',
  ])('ref-prefix-truncated evidence refuses the plan: %s', (line) => {
    const out = run(mk([valid, line, valid]));
    expect(out.state).toBe('refuse');
    expect(out.detail).toMatch(/waiver evidence warnings:.*line 2/);
  });
  it.each([
    [REF, REF], [`refs/heads/${REF}`, REF], [REF, `refs/heads/${REF}`], [`refs/heads/${REF}`, `refs/heads/${REF}`],
  ])('malformed bare-ref evidence refuses an equivalent scoped plan: scope=%s evidence=%s', (scope, evidence) => {
    const out = damageWarnings(`{"ref":"${evidence}","sha":`, scope);
    expect(out.blocking).toHaveLength(1);
    expect(out.unrelated).toEqual([]);
  });
  it.each([
    [REF, `refs/heads/${REF}`], [`refs/heads/${REF}`, REF],
  ])('parsed invalid evidence also refuses equivalent ref spellings: scope=%s evidence=%s', (scope, evidence) => {
    expect(damageWarnings(JSON.stringify({ ref: evidence, sha: null, withdrawn: false }), scope).blocking).toHaveLength(1);
  });
  it.each([REF, `refs/heads/${REF}`])('valid withdrawals revoke either ref spelling: %s', evidence => {
    const fs = { readFileSync: () => JSON.stringify({ ref: evidence, sha: 'a'.repeat(40), ruling: 'WITHDRAWN' }) };
    const revoked = withdrawnRevocations({ fs, env: { HOME: '/fixture' }, warn: message => { throw Error(message); } });
    expect(revoked({ ref: REF, sha: 'a'.repeat(40) })).toBe(true);
    expect(revoked({ ref: `refs/heads/${REF}`, sha: 'a'.repeat(40) })).toBe(true);
    expect(revoked({ ref: OTHER, sha: 'a'.repeat(40) })).toBe(false);
  });
  it.each([REF, `refs/heads/${REF}`])('an unrelated completed ref is reported under either scope spelling: %s', scope => {
    const out = damageWarnings('{"ref":"lane/unrelated","sha":null,"withdrawn":false}', scope);
    expect(out.blocking).toEqual([]);
    expect(out.unrelated).toHaveLength(1);
  });
  it.each(['lane\\/other', 'lane\\u002fother', 'refs\\/heads\\/lane\\/other'])('a complete unrelated JSON ref is decoded for attribution: %s', ref => {
    const out = damageWarnings(`{"ref":"${ref}","sha":null,"withdrawn":false}`, REF);
    expect(out.blocking).toEqual([]);
    expect(out.unrelated).toHaveLength(1);
  });
  it('an escaped top-level ref key is decoded for attribution', () => {
    expect(damageWarnings('{"\\u0072ef":"lane/other","sha":null,"withdrawn":false}', REF).unrelated).toHaveLength(1);
  });
  it('scoped and unscoped callers refuse unattributable malformed evidence', () => {
    expect(damageWarnings('broken log record', REF).blocking).toHaveLength(1);
    expect(damageWarnings('broken log record', undefined).blocking).toHaveLength(1);
    expect(damageWarnings('broken log record', REF).unrelated).toEqual([]);
    const r = mk([valid, 'broken log record', valid]);
    const warnings = [];
    const out = run(r, { loadWaivers: () => loadRuledWeakened({ fs: { readFileSync: r.readFile }, env: fixtureEnv(r),
      warn: m => warnings.push(m) }) });
    expect(warnings).toHaveLength(1);
    expect(out).toMatchObject({ state: 'refuse', reason: 'basis-not-waived' });
  });
  it('unrelated malformed evidence preserves an eligible request', () => {
    const r = mk([valid, '{"ref":"lane/unrelated","sha":null,"withdrawn":false}', valid]);
    const headFindings = ['f3.txt:1 new finding'];
    let stdout = '';
    const out = runCli({ argv: [`--ref=${REF}`, '--json'], repo: r.work, env: fixtureEnv(r),
      exec: r.exec, readFile: r.readFile,
      loadRecords: () => [rec(r.shas[1]), { ...rec(r.shas[3]), findings: headFindings }], baseOk: () => true,
      stdout: text => { stdout += text; } });
    expect(out.code).toBe(0);
    expect(JSON.parse(stdout)).toMatchObject({ state: 'request', basis: r.shas[1], malformed: [2],
      request: { ref: REF, sha: r.shas[3], ruling: 'R1085', findings: headFindings } });
  });
  it('an unrelated malformed line is reported by line number, grants nothing, and does not refuse the ref', () => {
    const r = mk([valid, '{"ref":"lane/unrelated","sha":null,"withdrawn":false}', valid]);
    const out = run(r);
    expect(out.state).toBe('audit-needed');
    expect(out.malformed).toEqual([2]);
  });
  it('a malformed line that could be a revocation refuses the ref (fail closed)', () => {
    const r = mk([valid, '{"revoked":true,"sha":', valid]);
    const out = run(r);
    expect(out.state).toBe('refuse');
  });
  it('a line truncated inside "WITHDRAWN" refuses without naming the ref', () => {
    expect(run(mk([valid, '{"ruling":"WITH']))).toMatchObject({ state: 'refuse' });
  });
  it('a withdrawal hint refuses without naming the ref', () => {
    expect(run(mk([valid, '{"ruling":"WITHDRAWN","sha":'])).state).toBe('refuse');
  });
  it.each(['lane\\/x', 'lane\\u002fx', '\\u006cane/x'])('an escaped malformed ref refuses without a revocation hint: %s', ref => {
    expect(run(mk([valid, `{"ref":"${ref}","sha":`])).state).toBe('refuse');
  });
  it('a unicode-escaped withdrawal hint refuses without naming the ref', () => {
    expect(run(mk([valid, '{"ruling":"\\u0057ITHDRAWN","sha":'])).state).toBe('refuse');
  });
  it('a malformed line naming the planned ref refuses', () => {
    const r = mk([valid, `{"ref":"${REF}","sha":`]);
    expect(run(r).state).toBe('refuse');
  });
  it('an all-valid log behaves as before: no malformed key', () => {
    const r = mk([valid]);
    const out = run(r);
    expect(out.state).toBe('audit-needed');
    expect(out.malformed).toBeUndefined();
  });
  it('warnOther-without-a-line-number-refuses', () => {
    loaderProbe.warning = 'unattributed diagnostic';
    expect(run(mk([valid]))).toMatchObject({ state: 'refuse' });
  });
  it('marker-less legacy requests with invalid sha or ruling are damage', () => {
    expect(run(mk(['{"ref":"PR 7079","sha":null,"ruling":"WEAKENED"}']))).toMatchObject({ state: 'refuse', detail: expect.stringMatching(/class D/) });
    for (const ruling of [null, '', 'free-form ruling', 'WITXDRAXX']) {
      expect(run(mk([JSON.stringify({ ref: REF, sha: null, ruling })]))).toMatchObject({ state: 'refuse', detail: expect.stringMatching(/class C/) });
    }
  });
  it('refusal-names-line-never-contents', () => {
    const out = run(mk([valid, '{"secret":"PRIVATE_PAYLOAD","ref":"lane/private","sha":']));
    expect(out).toMatchObject({ state: 'refuse', detail: expect.stringMatching(/line 2.*class D.*waiver-log-repair/) });
    expect(JSON.stringify(out)).not.toMatch(/PRIVATE_PAYLOAD|lane\/private/);
  });
  const logPath = r => join(r.home, 'workspace/.operations/handoff/waiver-requests.jsonl');
  const digest = text => createHash('sha256').update(text).digest('hex');
  const repairOptions = r => ({ env: fixtureEnv(r), now: () => '2026-11-25T10:00:00Z',
    lockOptions: { dir: r.work, clock: () => 0, pidAlive: () => { throw Error('no host probe'); },
      sleep: () => { throw Error('no wait'); }, random: () => 0, waitMs: 0 } });
  it.each([
    { withdrawn: false },
    { sha: 'a'.repeat(40), ruling: 'R1085', revoked: true },
  ])('repair-lifts-block-and-is-revoke-only: %j', async fields => {
    const line = JSON.stringify({ ref: REF, ...fields });
    const r = mk([line]);
    expect(run(r).state).toBe('refuse');
    writeWaiverLog({ line: 1, 'expect-sha256': digest(line) }, repairOptions(r));
    expect(run(r)).toMatchObject({ state: 'refuse', reason: 'basis-not-waived' });
    const store = join(r.home, 'workspace/.operations/coordination/ruled-weakened.jsonl');
    const approval = JSON.parse(readFileSync(store, 'utf8'));
    writeFileSync(store, JSON.stringify({ ...approval, at: '2026-11-26T10:00:00Z' }) + '\n');
    expect(run(r).state).toBe('audit-needed');
    const rows = readFileSync(logPath(r), 'utf8').trimEnd().split('\n');
    expect(JSON.parse(rows[1])).toEqual({ ruling: 'WITHDRAWN', ref: REF, sha: '*',
      repair: { line: 1, sha256: digest(line) }, at: '2026-11-25T10:00:00.000Z' });
  });
  it('repair-with-stale-hash-keeps-the-block', async () => {
    const line = JSON.stringify({ ref: REF, withdrawn: false });
    const r = mk([line]);
    const before = readFileSync(logPath(r));
    expect(() => writeWaiverLog({ line: 1, 'expect-sha256': digest('stale') }, repairOptions(r))).toThrow(/hash|sha256/);
    expect(readFileSync(logPath(r))).toEqual(before);
    writeFileSync(logPath(r), `${line}\n${JSON.stringify({ ruling: 'WITHDRAWN', ref: REF, sha: '*',
      repair: { line: 1, sha256: digest('stale') }, at: '2026-11-25T10:00:00Z' })}\n`);
    expect(run(r)).toMatchObject({ state: 'refuse', detail: expect.stringMatching(/line 1.*class C/) });
  });
  it.each([
    ['C', JSON.stringify({ ref: REF, withdrawn: false }), REF],
    ['D', '{"secret":"PRIVATE_PAYLOAD","sha":', '*'],
  ])('class %s repair preserves historical bytes and appends the exact revoke-only marker', (classification, line, ref) => {
    const r = mk([]);
    const historical = Buffer.from(`${valid}\r\n${line}\n${valid}\r\n`);
    writeFileSync(logPath(r), historical);
    const marker = { ruling: 'WITHDRAWN', ref, sha: '*',
      repair: { line: 2, sha256: digest(line) }, at: '2026-11-25T10:00:00.000Z' };
    expect(writeWaiverLog({ line: 2, 'expect-sha256': digest(line) }, repairOptions(r))).toEqual(marker);
    expect(readFileSync(logPath(r))).toEqual(Buffer.concat([
      historical, Buffer.from(JSON.stringify(marker) + '\n'),
    ]));
  });
  it.each([
    ['ordinary request', valid, 1],
    ['valid withdrawal', JSON.stringify({ ref: REF, sha: 'a'.repeat(40), ruling: 'WITHDRAWN' }), 1],
    ['missing target', valid, 2],
    ['continuation instead of span first line', '{"ref":"lane/other","reason":"a\nb","ruling":"WITHDRAWN"}', 2],
  ])('repair refuses an invalid target (%s) without appending or changing historical bytes', (_name, line, target) => {
    const r = mk([line]);
    const before = readFileSync(logPath(r));
    const append = vi.fn();
    expect(() => writeWaiverLog({ line: target, 'expect-sha256': digest(line) }, {
      ...repairOptions(r), io: { realpathSync, readFileSync, appendFileSync: append },
    })).toThrow(/unrepaired class C\/D span first line/);
    expect(append).not.toHaveBeenCalled();
    expect(readFileSync(logPath(r))).toEqual(before);
  });
  it('repair refuses an already-repaired target without appending or changing historical bytes', () => {
    const line = JSON.stringify({ ref: REF, withdrawn: false });
    const r = mk([line]);
    const input = { line: 1, 'expect-sha256': digest(line) };
    writeWaiverLog(input, repairOptions(r));
    const before = readFileSync(logPath(r));
    const append = vi.fn();
    expect(() => writeWaiverLog(input, {
      ...repairOptions(r), io: { realpathSync, readFileSync, appendFileSync: append },
    })).toThrow(/unrepaired class C\/D span first line/);
    expect(append).not.toHaveBeenCalled();
    expect(readFileSync(logPath(r))).toEqual(before);
  });
  it('repair refuses a stale hash without appending or changing historical bytes', () => {
    const line = JSON.stringify({ ref: REF, withdrawn: false });
    const r = mk([line]);
    const before = readFileSync(logPath(r));
    const append = vi.fn();
    expect(() => writeWaiverLog({ line: 1, 'expect-sha256': digest('stale') }, {
      ...repairOptions(r), io: { realpathSync, readFileSync, appendFileSync: append },
    })).toThrow(/stale sha256/);
    expect(append).not.toHaveBeenCalled();
    expect(readFileSync(logPath(r))).toEqual(before);
  });
  it('withdraw-writer-refuses-non-exact-form', async () => {
    expect(waiverLogRepairOperation().name).toBe('waiver-log-repair');
    const r = mk([valid]), before = readFileSync(logPath(r));
    for (const input of [
      { withdraw: true, ref: REF, sha: 'trunc' },
      { withdraw: true, ref: REF, sha: 'a'.repeat(40) + '\n' },
      { withdraw: true, ref: REF, sha: 'a'.repeat(40), ruling: 'WITHDRAWM' },
      { withdraw: true, ref: REF + ' (description)', sha: 'a'.repeat(40) },
      { withdraw: false, ref: REF, sha: 'a'.repeat(40) },
      { withdraw: true, ref: REF, sha: '*' },
    ]) expect(() => writeWaiverLog(input, repairOptions(r))).toThrow();
    expect(readFileSync(logPath(r))).toEqual(before);
  });

  it('repair-of-truncated-tail-revokes-all-and-preserves-every-existing-byte', async () => {
    const line = '{"secret":"PRIVATE_PAYLOAD","sha":';
    const r = mk([valid]);
    appendFileSync(logPath(r), line);
    const before = readFileSync(logPath(r));
    expect(run(r)).toMatchObject({ state: 'refuse', detail: expect.stringMatching(/line 2.*class D/) });
    writeWaiverLog({ line: 2, 'expect-sha256': digest(line) }, repairOptions(r));
    expect(readFileSync(logPath(r)).subarray(0, before.length)).toEqual(before);
    expect(run(r)).toMatchObject({ state: 'refuse', reason: 'basis-not-waived' });
    const warnings = [];
    const isRevoked = withdrawnRevocations({ env: fixtureEnv(r), fs: { readFileSync: r.readFile }, warn: m => warnings.push(m) });
    expect(warnings).toEqual([]);
    for (const ref of [REF, OTHER]) {
      expect(isRevoked({ ref, sha: 'a'.repeat(40), at: '2026-11-25T10:00:00Z' })).toBe(true);
      expect(isRevoked({ ref, sha: 'a'.repeat(40), at: '2026-11-25T10:00:01Z' })).toBe(false);
      expect(isRevoked({ ref, sha: 'a'.repeat(40) })).toBe(true);
    }
  });
  it('repair-hashes-the-exact-CRLF-span-and-other-ref-damage-still-plans', async () => {
    const line = '{"ref":"lane/other","reason":"a\r\nb","ruling":"WITHDRAWN"}';
    const r = mk([]);
    writeFileSync(logPath(r), line + '\r\n');
    expect(run(r)).toMatchObject({ state: 'audit-needed', malformed: [1] });
    writeWaiverLog({ line: 1, 'expect-sha256': digest(line) }, repairOptions(r));
    expect(run(r)).toMatchObject({ state: 'audit-needed' });
    const isRevoked = withdrawnRevocations({ env: fixtureEnv(r), fs: { readFileSync: r.readFile }, warn: () => {} });
    expect(isRevoked({ ref: OTHER, sha: 'b'.repeat(40), at: '2026-11-24T10:00:00Z' })).toBe(true);
    expect(isRevoked({ ref: REF, sha: 'b'.repeat(40), at: '2026-11-24T10:00:00Z' })).toBe(false);
  });
  it('repair-rechecks-live-bytes-inside-the-ledger-lock', async () => {
    const line = JSON.stringify({ ref: REF, withdrawn: false });
    const changed = JSON.stringify({ ref: REF, withdrawn: null }) + '\n';
    const r = mk([line]), options = repairOptions(r);
    options.lockOptions.io = { renameSync: (from, to) => {
      renameSync(from, to);
      writeFileSync(logPath(r), changed);
    } };
    expect(() => writeWaiverLog({ line: 1, 'expect-sha256': digest(line) }, options)).toThrow(/stale sha256/);
    expect(readFileSync(logPath(r), 'utf8')).toBe(changed);
  });
  it('withdraw-operation-is-registered-and-writes-only-the-exact-marker', async () => {
    const { declaration } = resolveOperation('waiver-log-repair', { cli: true });
    const r = mk([valid]);
    const parsed = parseOperationArgv(declaration, ['--withdraw', `--ref=${REF}`, `--sha=${r.shas[1]}`]);
    expect(parsed.ok).toBe(true);
    expect(parseOperationArgv(declaration, ['--withdraw', '--ruling=WITHDRAWM']).ok).toBe(false);
    writeWaiverLog(parsed.input, repairOptions(r));
    expect(JSON.parse(readFileSync(logPath(r), 'utf8').trimEnd().split('\n')[1])).toEqual({
      ruling: 'WITHDRAWN', ref: REF, sha: r.shas[1], at: '2026-11-25T10:00:00.000Z' });
    expect(run(r)).toMatchObject({ state: 'refuse', reason: 'basis-not-waived' });
  });
  it('repair-refuses-missing-unreadable-oversized-or-unwritable-log', async () => {
    const r = mk([valid]), options = repairOptions(r);
    const input = { withdraw: true, ref: REF, sha: r.shas[1] };
    for (const code of ['ENOENT', 'EACCES']) {
      const append = vi.fn();
      expect(() => writeWaiverLog(input, { ...options, io: { realpathSync,
        readFileSync: () => { throw Object.assign(Error('log read refused'), { code }); }, appendFileSync: append } })).toThrow(/log read refused/);
      expect(append).not.toHaveBeenCalled();
    }
    const append = vi.fn();
    expect(() => writeWaiverLog(input, { ...options, io: { realpathSync,
      readFileSync: () => ' '.repeat(16 * 1024 * 1024 + 1), appendFileSync: append } })).toThrow(/16 MiB/);
    expect(append).not.toHaveBeenCalled();
    expect(() => writeWaiverLog(input, { ...options, io: { realpathSync, readFileSync,
      appendFileSync: () => { throw Error('append refused'); } } })).toThrow(/append refused/);
    expect(readFileSync(logPath(r), 'utf8')).toBe(valid + '\n');
  });

  it('withdrawal-sha-with-trailing-newline-is-class-C-and-blocks-every-sha', () => {
    const line = JSON.stringify({ ref: REF, sha: 'a'.repeat(40) + '\n', ruling: 'WITHDRAWN' });
    expect(run(mk([line]))).toMatchObject({ state: 'refuse', detail: expect.stringMatching(/line 1.*class C/) });
  });

});
