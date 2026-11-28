import { afterEach, describe, it, expect, vi } from 'vitest';
import { mkdtempSync, writeFileSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { planRewaive, runPlan, runCli } from '../rewaive-plan.mjs';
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
const diagnostic = (line, ref, blocking = false, kind = 'invalid-record', endLine = line) =>
  ({ source: 'waiver-requests', line, endLine, kind, ref, blocking });

// Exercise the same loader as the planner, including scoped attribution.
function damageWarnings(line, scopeRef) {
  const blocking = [], unrelated = [];
  const fs = { readFileSync: path => String(path).endsWith('waiver-requests.jsonl') ? `${line}\n` : '' };
  loadRuledWeakened({ fs, env: { HOME: '/fixture' }, scopeRef,
    warn: message => blocking.push(message), warnOther: message => unrelated.push(message) });
  return { blocking, unrelated };
}

describe('rewaive-plan: a malformed waiver-log line', () => {
  it('an empty log cannot make a nested heads ref plannable: bad-ref before any IO', () => {
    const r = mk([]), ref = 'refs/heads/refs/heads/x';
    const exec = vi.fn(() => { throw Error('unexpected process'); });
    const readFile = vi.fn(() => { throw Error('unexpected file read'); });
    const stdout = vi.fn(), spawn = vi.fn(() => { throw Error('unexpected write'); });
    expect(planRewaive({ ref, tip: r.shas[3], chain: [...r.shas].reverse(), merges: [],
      records: [rec(r.shas[1])], waivers: [], baseOk: () => true }))
      .toMatchObject({ state: 'refuse', reason: 'bad-ref' });
    const out = runCli({ argv: [`--ref=${ref}`, '--json', '--file-request'], repo: r.work,
      env: fixtureEnv(r), exec, readFile, stdout, spawn });
    expect(out).toMatchObject({ code: 1, plan: { state: 'refuse', reason: 'bad-ref', malformed: [] } });
    expect(JSON.parse(stdout.mock.calls[0][0])).toEqual(out.plan);
    expect(exec).not.toHaveBeenCalled();
    expect(readFile).not.toHaveBeenCalled();
    expect(spawn).not.toHaveBeenCalled();
  });
  it('non-exact-withdrawal-blocks-only-its-ref', () => {
    const line = JSON.stringify({ ref: OTHER, sha: 'trunc', ruling: 'WITHDRAWN' });
    expect(run(mk([valid, line, valid]))).toMatchObject({ state: 'audit-needed', malformed: [diagnostic(2, OTHER)] });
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
  it.each(['WITHDRAWM', 'WITHDR', 'ＷＩＴＨＤＲＡＷＮ', 'with-drawn', 'WITDRAW', 'WIHDRAWN', 'WITHDRAWAL'])('near-miss-ruling-is-a-request-not-a-withdrawal: %s', ruling => {
    const line = JSON.stringify({ ref: OTHER, sha: 'a'.repeat(40), ruling });
    expect(run(mk([valid, line, valid]))).toMatchObject({ state: 'audit-needed' });
  });
  it('withdrawn:true + ruling R1085 revokes', () => {
    const line = JSON.stringify({ ref: REF, sha: '2'.repeat(40), withdrawn: true, ruling: 'R1085' });
    expect(run(mk([valid, line, valid]))).toMatchObject({ state: 'refuse', reason: 'basis-not-waived' });
  });
  it.each([false, null, 'true'])('a withdrawn key with an invalid value blocks only that ref: %j', withdrawn => {
    const line = JSON.stringify({ ref: OTHER, sha: 'a'.repeat(40), withdrawn, ruling: 'WEAKENED' });
    expect(run(mk([valid, line, valid]))).toMatchObject({ state: 'audit-needed', malformed: [diagnostic(2, OTHER)] });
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
    expect(JSON.parse(stdout)).toMatchObject({ state: 'request', basis: r.shas[1], malformed: [diagnostic(2, 'lane/unrelated')],
      request: { ref: REF, sha: r.shas[3], ruling: 'R1085', findings: headFindings } });
  });
  it('an unrelated malformed line is reported by line number, grants nothing, and does not refuse the ref', () => {
    const r = mk([valid, '{"ref":"lane/unrelated","sha":null,"withdrawn":false}', valid]);
    const out = run(r);
    expect(out.state).toBe('audit-needed');
    expect(out.malformed).toEqual([diagnostic(2, 'lane/unrelated')]);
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
  it('an all-valid log preserves its plan with an empty diagnostic array', () => {
    const r = mk([valid]);
    const out = run(r);
    expect(out.state).toBe('audit-needed');
    expect(out.malformed).toEqual([]);
  });
  it('warnOther-without-a-line-number-refuses', () => {
    loaderProbe.warning = 'unattributed diagnostic';
    expect(run(mk([valid]))).toMatchObject({ state: 'refuse' });
  });
  it('marker-less-legacy-request-with-invalid-ref-is-ignored', () => {
    expect(run(mk(['{"ref":"PR 7079","sha":null,"ruling":"WEAKENED"}']))).toMatchObject({ state: 'audit-needed' });
    for (const ruling of [null, '', 'free-form ruling', 'WITXDRAXX']) {
      expect(run(mk([JSON.stringify({ ref: REF, sha: 'a'.repeat(40), ruling })]))).toMatchObject({ state: 'audit-needed' });
    }
  });
  it('refusal-names-line-never-contents', () => {
    const out = run(mk([valid, '{"secret":"PRIVATE_PAYLOAD","ref":"lane/private","sha":']));
    expect(out).toMatchObject({ state: 'refuse', detail: expect.stringMatching(/line 2.*class D/) });
    expect(JSON.stringify(out)).not.toMatch(/PRIVATE_PAYLOAD|lane\/private/);
  });
  it('withdrawal-sha-with-trailing-newline-is-class-C-and-blocks-every-sha', () => {
    const line = JSON.stringify({ ref: REF, sha: 'a'.repeat(40) + '\n', ruling: 'WITHDRAWN' });
    expect(run(mk([line]))).toMatchObject({ state: 'refuse', detail: expect.stringMatching(/line 1.*class C/) });
  });

  it.each([' (description)', ' ', 'refs/heads/'])('empty-normalized-ref-refuses: %j', ref => {
    const out = run(mk([valid, JSON.stringify({ ref, sha: null, ruling: null })]));
    expect(out).toMatchObject({ state: 'refuse', malformed: [diagnostic(2, null, true)] });
  });
  it('diagnostics-survive-refusal-and-json-exit', () => {
    const r = mk([valid, JSON.stringify({ ref: OTHER, sha: null }), 'broken log record']);
    let stdout = '';
    const out = runCli({ argv: [`--ref=${REF}`, '--json'], repo: r.work, env: fixtureEnv(r),
      exec: r.exec, readFile: r.readFile, loadRecords: () => [rec(r.shas[1])], baseOk: () => true,
      stdout: text => { stdout += text; } });
    expect(out.code).toBe(1);
    expect(JSON.parse(stdout)).toMatchObject({ state: 'refuse', malformed: [
      diagnostic(2, OTHER), diagnostic(3, null, true, 'syntax'),
    ] });
  });
  it('split-record-attribution-only preserves physical spans and class C blocking', () => {
    const line = JSON.stringify({ ref: OTHER, sha: 'a'.repeat(40), ruling: 'WITHDRAWN', reason: 'a\nb' }).replace('\\n', '\n');
    const r = mk(['', line, valid]);
    expect(run(r)).toMatchObject({ state: 'audit-needed', malformed: [diagnostic(2, OTHER, false, 'split-record', 3)] });
    const isRevoked = withdrawnRevocations({ fs: { readFileSync: r.readFile }, env: fixtureEnv(r), warn: () => {} });
    expect(isRevoked({ ref: OTHER, sha: 'b'.repeat(40), at: '2099-01-01T00:00:00Z' })).toBe(true);
    expect(isRevoked({ ref: REF, sha: r.shas[1] })).toBe(false);
  });
  it.each(['\u001b[31m', '\u0000', '\u007f', '\u0085', '\u009b'])('hostile-ref-text-output: %j', control => {
    // A marker keeps damaged hostile refs in class D, with attribution deliberately unknown.
    const r = mk([JSON.stringify({ ref: `${OTHER}${control}`, sha: null, withdrawn: false })]);
    let stdout = '';
    const out = runCli({ argv: [`--ref=${REF}`], repo: r.work, env: fixtureEnv(r),
      exec: r.exec, readFile: r.readFile, loadRecords: () => [rec(r.shas[1])], baseOk: () => true,
      stdout: text => { stdout += text; } });
    expect(out.code).toBe(1);
    expect(out.plan.malformed).toEqual([diagnostic(1, null, true)]);
    expect(stdout).toContain('invalid-record');
    expect(stdout).toContain('blocking');
    expect(stdout).not.toMatch(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/);
  });

});
