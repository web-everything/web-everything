import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { decideClearHumanGates, liveClearHumanGates, liveRedTeam as gateRedTeam } from '../clear-human-gates.mjs';
import { liveRedTeam, evaluateEligibility } from '../../conveyor/delegated-clear-human.mjs';
import { DECLARED_REQUIRED_STATUS_CHECKS } from '../required-status-checks.mjs';
import { checkCanonicalAuditForOpen } from '../../operations/canonical-audit-gate.mjs';
import { QUESTION_HASH } from '../../operations/codex-audit.mjs';
import { createGhProvider } from '../review-label-provider.mjs';
import { renderNetBasisLine, renderAdvisoryNote } from '../../operations/review-pr.mjs';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { scanClearHumanRefusalRemedies } from '../../check-standards-rules.mjs';

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-11-29T00:00:00Z')); });
afterEach(() => { vi.useRealTimers(); });

const repo = 'web-everything/web-everything', head = 'a'.repeat(40), base = 'b'.repeat(40);
const advisory = (sha = head, outcome = 'accept') => ({ author: { login: 'chalbert' },
  body: `**Verdict:** ${outcome}\n**Advisory outcome:** ${outcome}\nNet basis: \`${base}..${sha}\``, createdAt: '2026-11-29T00:00:00Z' });
const reviewed = sha => ({ author: { login: 'chalbert' }, body: `<!-- reviewed-sha: ${sha} -->` });
const required = [...DECLARED_REQUIRED_STATUS_CHECKS[repo]];
const rows = [...required, 'CodeQL'].map(name => ({ name, conclusion: 'SUCCESS' }));
const green = (extra = {}) => ({ repo, headSha: head, labels: ['review:human', 'review:accepted', 'advisory:accepted'],
  comments: [reviewed(head), advisory()], rollup: rows, requiredChecks: required, securityChecks: ['CodeQL'],
  codeScanning: [], redTeamClear: true, audit: { ok: true, record: { head } }, ...extra });
const refused = (extra, reason) => {
  const result = decideClearHumanGates(green(extra));
  expect(result.ok).toBe(false);
  expect(result.missing.join('; ')).toMatch(reason);
};

describe('clear-human exact-head five-gate decider', () => {
  it('admits all five gates', () => expect(decideClearHumanGates(green())).toEqual({ ok: true, missing: [] }));
  it('requires positive advisory acceptance rather than defaulting unknown legacy verdicts to accept', () => {
    const decide = body => decideClearHumanGates(green({ labels: ['advisory:accepted'],
      comments: [{ ...advisory(), body: `${body}\nNet basis: \`${base}..${head}\`` }] }));
    for (const verdict of ['inconclusive', 'unknown', '', 'not accept', 'acceptance unavailable']) {
      const result = decide(`**Verdict:** ${verdict}`);
      expect(result.ok, verdict).toBe(false);
      expect(result.missing.join('; ')).toMatch(/review: no full-head record/);
    }
    for (const outcome of ['inconclusive', '', '`accept', 'accept unavailable', 'accept\n**Advisory outcome:** inconclusive']) {
      const result = decide(`**Verdict:** accept\n**advisory outcome:** ${outcome}`);
      expect(result.ok, outcome).toBe(false);
      expect(result.missing.join('; ')).toMatch(/review: no full-head record/);
    }
    for (const body of ['**Verdict:** accept', '**Verdict:** ✅ pass — no blocking findings',
      '**Verdict:** 🚦 human review required\n**Advisory outcome:** `accept` — no blocking findings']) {
      expect(decide(body)).toEqual({ ok: true, missing: [] });
    }
  });
  it('normalizes an uppercase full head', () => expect(decideClearHumanGates(green({ headSha: head.toUpperCase() })).ok).toBe(true));
  it.each(['aaaaaaa', 'g'.repeat(40), '', null])('refuses invalid head %s', headSha => refused({ headSha }, /head/));
  it('refuses the #7451 shape with no review record', () => refused({ labels: ['review:pending'], comments: [] }, /review/));
  it.each([base, head.slice(0, 7), head.slice(0, 39)])('refuses reviewed-sha %s', sha =>
    refused({ labels: ['review:accepted'], comments: [reviewed(sha), advisory(head, 'changes')] }, /review: no full-head record/));
  it.each([base, head.slice(0, 7), head.slice(0, 39), `${head}a`, ''])('refuses advisory head %s', sha =>
    refused({ comments: [advisory(sha)] }, /review/));
  it('requires the advisory even with a reviewed-sha acceptance', () => refused({ comments: [reviewed(head)] }, /advisory/));
  it('accepts a reviewed-sha record with a current-head changes advisory', () =>
    expect(decideClearHumanGates(green({ comments: [reviewed(head), advisory(head, 'changes')] })).ok).toBe(true));
  it.each([null, {}, [{ body: 'text' }], [{ author: { login: 'chalbert' } }]])('refuses malformed comments %j', comments =>
    refused({ comments }, /comments/));
  it.each([reviewed(head), advisory()])('refuses forged records %j', comment =>
    refused({ comments: [{ ...comment, author: { login: 'attacker' } }] }, /review/));
  it('refuses a newer malformed trusted advisory beside an older accept', () =>
    refused({ comments: [advisory(), { ...advisory(), body: '**Verdict:** accept\nNet basis: corrupt' }] }, /malformed.*advisory/));
  it('dispatching a fresh exact-head advisory repairs an older malformed note', () => {
    const malformed = { ...advisory(), body: 'Net basis: corrupt' };
    refused({ comments: [malformed] }, /malformed.*dispatch an exact-head advisory review/);
    expect(decideClearHumanGates(green({ comments: [malformed, advisory()] })).ok).toBe(true);
  });
  it.each([[base, head], [null, head], [base, null], [null, null]])('accepts a fresh review after producer basis %s..%s', (baseSha, revSha) => {
    const read = { netBasis: { base: baseSha, rev: revSha }, netChangedFiles: [], repo, pr: 7, disposition: 'needs-human' };
    for (const body of [`**Verdict:** 🚦 human review required\n${renderNetBasisLine(read)}`,
      renderAdvisoryNote({ read, verdict: { verdict: 'accept', findings: [], lensVerdicts: { correctness: 'accept', security: 'accept' } } })]) {
      const alone = decideClearHumanGates(green({ comments: [reviewed(head), { ...advisory(), body }] }));
      expect(alone.missing.join('; ')).not.toContain('malformed');
      expect(alone.ok).toBe(baseSha !== null && revSha !== null);
      expect(decideClearHumanGates(green({ comments: [{ ...advisory(), body }, advisory()] }))).toEqual({ ok: true, missing: [] });
    }
  });
  it('explicitly ignores a producer degraded basis once a fresh advisory is posted', () => {
    const body = renderAdvisoryNote({ read: { repo, pr: 7, disposition: 'needs-human', degraded: true,
      degradedReason: 'ref-unresolved', netBasis: { base, rev: null }, netChangedFiles: [] },
      verdict: { verdict: 'needs-human', findings: [] } });
    const comments = [{ ...advisory(), body }];
    const alone = decideClearHumanGates(green({ comments }));
    expect(alone.ok).toBe(false); expect(alone.missing.join('; ')).toContain('unpinned');
    expect(alone.missing.join('; ')).not.toContain('malformed');
    expect(decideClearHumanGates(green({ comments: [...comments, advisory()] })).ok).toBe(true);
  });
  it('reads a blocking advisory at comment 101', () => refused({ labels: ['advisory:accepted'],
    comments: [advisory(), ...Array.from({ length: 99 }, () => ({ author: { login: 'attacker' }, body: 'noise' })), advisory(head, 'changes')] }, /review/));
  it.each([undefined, false, 'clear', { roundCapped: true }])('refuses red team %j', redTeamClear =>
    refused({ redTeamClear }, /red team.*record-red-team-ruling/));
  it.each(['PENDING', 'FAILURE', 'NEUTRAL', 'SKIPPED', ''])('requires SUCCESS for required and security rows: %s', conclusion => {
    for (const name of [required[0], 'CodeQL']) refused({ rollup: rows.map(r => r.name === name ? { ...r, conclusion } : r) }, /CI|security/);
  });
  it.each(['IN_PROGRESS', 'QUEUED'])('refuses non-completed checks despite SUCCESS: %s', status => {
    for (const name of [required[0], 'CodeQL', 'extra']) {
      const rollup = [...rows, { name: 'extra', conclusion: 'SUCCESS' }].map(row => row.name === name ? { ...row, status } : row);
      refused({ rollup }, /CI|security/);
    }
  });
  it('the non-completed SUCCESS cases kill removal of the status guard', () => {
    const moduleUrl = new URL('../clear-human-gates.mjs', import.meta.url).href;
    const source = readFileSync(new URL(moduleUrl), 'utf8');
    const condition = "(row.status !== undefined && row.status !== 'COMPLETED')\n        || ";
    expect(source).toContain(condition);
    // Mutate a memory-only module; the production source is never weakened.
    const mutant = source.replace(condition, '').replace(/from (['"])(\.[^'"]+)\1/g,
      (_match, _quote, specifier) => `from ${JSON.stringify(new URL(specifier, moduleUrl).href)}`);
    const fixtures = ['IN_PROGRESS', 'QUEUED'].map(status => green({ rollup: rows.map(row => ({ ...row, status })) }));
    const script = `const {decideClearHumanGates} = await import(${JSON.stringify('data:text/javascript;base64,' + Buffer.from(mutant).toString('base64'))});
      console.log(JSON.stringify(${JSON.stringify(fixtures)}.map(input => decideClearHumanGates(input).ok)));`;
    expect(JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', script],
      { encoding: 'utf8', timeout: 15000, maxBuffer: 1024 * 1024 }))).toEqual([true, true]);
    for (const input of fixtures) expect(decideClearHumanGates(input).ok).toBe(false);
  });
  it.each([[], null, {}, Array.from({ length: 100 }, () => rows[0])])('refuses missing or truncated rollup %j', rollup => refused({ rollup }, /CI/));
  it.each([required[0], 'CodeQL'])('refuses missing check %s', name => refused({ rollup: rows.filter(r => r.name !== name) }, /CI|security/));
  it('refuses a superseded failure beside a success', () => refused({ rollup: [...rows, { name: 'extra', conclusion: 'FAILURE' }, { name: 'extra', conclusion: 'SUCCESS' }] }, /CI/));
  it.each([[], null, {}, [''], ['review-gate']])('refuses invalid live required set %j', requiredChecks => refused({ requiredChecks }, /CI/));
  it('unions the live and declared sets', () => refused({ requiredChecks: [...required, 'new-required'] }, /new-required/));
  it('refuses undeclared repositories', () => refused({ repo: 'unknown/repo' }, /undeclared/));
  it.each([undefined, null, {}, [{ number: 1 }]])('refuses unreadable or open code-scanning %j', codeScanning => refused({ codeScanning }, /security/));
  it.each([undefined, [], ['']])('refuses undeclared or invalid security checks %j', securityChecks => refused({ securityChecks }, /security/));
  it.each([null, {}, { ok: false, reason: 'WEAKENED' }, { ok: true, record: { head: base } }])('refuses missing, weakened or carried audit %j', audit => refused({ audit }, /audit/));
  it('imports the delegated red-team reader without copying it', () => expect(gateRedTeam).toBe(liveRedTeam));
  it.each(['SUCCESS', 'NEUTRAL', 'SKIPPED'])('CI mirror through evaluateEligibility: %s', conclusion => {
    const rollup = rows.map(r => r.name === required[0] ? { ...r, conclusion } : r);
    const delegated = evaluateEligibility({ number: 7, headRefOid: head, labels: ['review:human', 'review:accepted', 'red-team:clear'], statusCheckRollup: rollup },
      { scoreNet: () => ({ scored: true, humanRequired: false }), redTeamClearAtHead: () => true, requiredChecks: required });
    expect(delegated.failed).toEqual([]);
    expect(decideClearHumanGates(green({ rollup })).ok).toBe(conclusion === 'SUCCESS');
  });
  it('the missing CodeQL fixture is intentionally stricter than delegated CI', () => {
    const rollup = rows.filter(r => r.name !== 'CodeQL');
    expect(evaluateEligibility({ headRefOid: head, labels: ['review:human', 'review:accepted', 'red-team:clear'], statusCheckRollup: rollup },
      { scoreNet: () => ({ scored: true, humanRequired: false }), redTeamClearAtHead: () => true, requiredChecks: required }).failed).toEqual([]);
    refused({ rollup }, /CodeQL/);
  });
});

// Each actionable refusal has a recovery case. check:standards checks these
// literal messages against the producer, so a new remedy needs coverage here.
const remedyCases = [
  ['review: newest trusted advisory is malformed; dispatch an exact-head advisory review',
    { comments: [{ ...advisory(), body: '**Verdict:** accept\nNet basis: corrupt' }] }],
  ['review: newest trusted advisory is unpinned; dispatch an exact-head advisory review',
    { comments: [{ ...advisory(), body: `**Verdict:** accept\nNet basis: \`${base}..?\`` }] }],
  ['review: newest trusted advisory must name the exact full head; dispatch an advisory review', { comments: [advisory(base)] }],
  ['red team: clear not proven at the head; round-capped breaks require record-red-team-ruling', { redTeamClear: false }],
  ['CI: rollup unreadable, empty or possibly truncated; obtain complete check evidence', { rollup: null }],
  ['security: open code-scanning alerts; resolve alerts before retrying', { codeScanning: [{ number: 1 }] }],
  ['audit: exact-head canonical audit missing, unreadable or WEAKENED; run codex-audit or record an exact-ref ruling', { audit: null }],
];
describe('clear-human refusal remedies', () => {
  it.each(remedyCases)('following the remedy turns the gate green: %s', (message, broken) => {
    const before = green(broken);
    expect(decideClearHumanGates(before).missing).toContain(message);
    const repaired = { ...before };
    // Only the evidence named by this case is repaired; historical comments stay.
    for (const field of Object.keys(broken)) repaired[field] = field === 'comments'
      ? [...broken.comments, advisory()] : green()[field];
    expect(decideClearHumanGates(repaired)).toEqual({ ok: true, missing: [] });
  });
  it('standards requires a recovery case for every actionable refusal', () => {
    const source = readFileSync(new URL('../clear-human-gates.mjs', import.meta.url), 'utf8');
    const testSource = readFileSync(new URL(import.meta.url), 'utf8');
    expect(scanClearHumanRefusalRemedies({ source, testSource })).toEqual([]);
    expect(scanClearHumanRefusalRemedies({ source, testSource: '' })).toHaveLength(remedyCases.length);
    expect(scanClearHumanRefusalRemedies({ source: source + "\nmissing.push('review: new evidence unavailable; dispatch another review');", testSource })).toHaveLength(1);
  });
});

// Every IO dependency is injected; these readers never consult the checkout, HOME, git or GitHub.
function liveFixture(overrides = {}) {
  const state = { number: 7, headRefOid: head, headRefName: 'lane/fixture', labels: green().labels, statusCheckRollup: rows };
  const exec = vi.fn((bin, args, opts) => {
    expect(opts).toMatchObject({ cwd: '/fixture', timeout: 15000, killSignal: 'SIGKILL' });
    if (bin === 'gh' && args[0] === 'pr') return JSON.stringify(state);
    if (bin === 'gh' && args[0] === 'api') return '[]';
    if (bin === 'git' && args[0] === 'config') return `git@github.com:${repo}.git`;
    if (bin === 'git' && args[0] === 'fetch') return '';
    if (bin === 'git' && args[0] === 'rev-parse') return head;
    throw new Error(`unexpected ${bin} ${args}`);
  });
  const deps = { repo, pr: 7, headSha: head, cwd: '/fixture', env: {}, exec,
    provider: { readComments: vi.fn(() => green().comments) },
    readRequiredChecks: vi.fn(() => ({ checks: required })), readRedTeam: vi.fn(() => () => true),
    checkAudit: vi.fn(() => ({ ok: true, record: { head } })), ...overrides };
  return { state, deps, exec, run: () => liveClearHumanGates(deps) };
}
describe('live clear-human reader', () => {
  it('forces fresh GitHub evidence even when the caller has a tick memo', () => {
    const f = liveFixture({ env: { WE_GH_READ_MEMO_DIR: '/fixture-stale-memo' } });
    expect(f.run().ok).toBe(true);
    for (const [bin, , opts] of f.exec.mock.calls) if (bin === 'gh') {
      expect(opts.throttle.env).toBeTypeOf('object');
      expect(opts.throttle.env).not.toHaveProperty('WE_GH_READ_MEMO_DIR');
    }
  });
  it('reads all evidence and supplies the exact PR ref to the canonical audit', () => {
    const f = liveFixture(); expect(f.run()).toEqual({ ok: true, missing: [] });
    expect(f.deps.checkAudit).toHaveBeenCalledWith(expect.objectContaining({ repo: '/fixture', ref: 'lane/fixture', sha: head, refreshMain: true }));
    expect(f.deps.readRequiredChecks).toHaveBeenCalledWith(expect.objectContaining({ repo, readOnly: true }));
  });
  it('refuses a gate-read head race', () => {
    const f = liveFixture(); f.state.headRefOid = base;
    expect(() => f.run()).toThrow('live head differs from --expect-head');
    expect(f.deps.provider.readComments).not.toHaveBeenCalled();
  });
  it.each(['comments', 'required checks', 'partial checks', 'red team', 'audit'])('refuses unreadable %s', kind => {
    const f = liveFixture(); const error = Object.assign(new Error('read failed'), { partialChecks: required });
    const bad = () => { throw error; };
    if (kind === 'comments') f.deps.provider.readComments = bad;
    else if (kind.includes('checks')) f.deps.readRequiredChecks = bad;
    else if (kind === 'red team') f.deps.readRedTeam = bad;
    else f.deps.checkAudit = bad;
    expect(f.run().ok).toBe(false);
  });
  it('refuses a blank PR ref', () => { const f = liveFixture(); f.state.headRefName = ''; expect(f.run().missing.join(' ')).toMatch(/audit.*ref/); });
  it('refuses a nonlocal audit head', () => {
    const f = liveFixture(); const exec = f.deps.exec;
    f.deps.exec = (bin, args, opts) => { if (args[0] === 'rev-parse') throw Error('absent'); return exec(bin, args, opts); };
    expect(f.run().missing.join(' ')).toMatch(/audit: head commit not local/);
    expect(f.deps.checkAudit).not.toHaveBeenCalled();
  });
  it('refuses a foreign origin without fetching or auditing', () => {
    const f = liveFixture(); const exec = f.deps.exec;
    f.deps.exec = (bin, args, opts) => args[0] === 'config' ? 'git@github.com:other/repo.git' : exec(bin, args, opts);
    expect(f.run().ok).toBe(false); expect(f.deps.checkAudit).not.toHaveBeenCalled();
  });
  it('refuses ambiguous origin URLs instead of validating only the last configured URL', () => {
    const f = liveFixture(); const exec = f.deps.exec;
    f.deps.exec = (bin, args, opts) => {
      if (bin === 'git' && args[0] === 'config') return args.includes('--get-all')
        ? `https://github.com/other/repo.git\nhttps://github.com/${repo}.git`
        : `https://github.com/${repo}.git`;
      return exec(bin, args, opts);
    };
    expect(f.run().ok).toBe(false); expect(f.deps.checkAudit).not.toHaveBeenCalled();
  });
  it('refuses incomplete provider pagination', () => {
    const provider = createGhProvider({ exec: args => args.includes('graphql')
      ? JSON.stringify({ data: { repository: { pullRequest: { comments: { totalCount: 2 } } } } })
      : JSON.stringify({ ...advisory(), id: 'IC_one' }) });
    const f = liveFixture({ provider });
    expect(f.run().missing.join(' ')).toMatch(/comments/);
  });
  it('uses every paginated comment, including a trusted blocking advisory at 101', () => {
    const comments = [advisory(), ...Array.from({ length: 99 }, () => ({ author: { login: 'attacker' }, body: 'noise' })), advisory(head, 'changes')]
      .map((comment, index) => ({ ...comment, id: `IC_${index}` }));
    const provider = createGhProvider({ exec: args => args.includes('graphql')
      ? JSON.stringify({ data: { repository: { pullRequest: { comments: { totalCount: 101 } } } } })
      : comments.map(comment => JSON.stringify(comment)).join('\n') });
    const f = liveFixture({ provider }); f.state.labels = ['review:human', 'advisory:accepted'];
    expect(f.run().missing.join(' ')).toMatch(/review: no full-head record/);
  });
  it.each([null, {}, { checks: [] }, { checks: 'test' }])('refuses malformed required-check read %j', value => {
    const f = liveFixture({ readRequiredChecks: () => value }); expect(f.run().ok).toBe(false);
  });
  it.each(['pr', 'code-scanning', 'fetch', 'rev-parse'])('times out closed on %s', kind => {
    const f = liveFixture(); const exec = f.deps.exec;
    f.deps.exec = (bin, args, opts) => {
      if ((kind === 'pr' && bin === 'gh' && args[0] === 'pr') || (kind === 'code-scanning' && bin === 'gh' && args[0] === 'api') || args[0] === kind)
        throw Object.assign(Error('timed out'), { code: 'ETIMEDOUT' });
      return exec(bin, args, opts);
    };
    expect(f.run()).toEqual({ ok: false, missing: ['clear-human gates unreadable'] });
  });
  it.each(['NOT WEAKENED', 'WEAKENED'])('mirrors the canonical audit and its exact ref waiver: %s', verdict => {
    const record = { head, base, at: '2026-11-29T00:00:00Z', questionHash: QUESTION_HASH, verdict, findings: verdict === 'WEAKENED' ? ['guard'] : [] };
    for (const waiverRef of ['lane/fixture', 'lane/other', undefined]) {
      const audit = checkCanonicalAuditForOpen({ repo: '/fixture', ref: waiverRef, sha: head, refreshMain: true,
        env: { HOME: '/fixture-home', WE_PLATFORM_PREFERENCES_FILE: '/fixture-prefs' },
        readFile: path => {
          if (path.endsWith('prototype-load.json')) return JSON.stringify({ auditRecordPath: '~/audit.jsonl', ruledWeakened: [{ ref: 'lane/fixture', sha: head, ruling: 'R1035', findings: ['guard'] }] });
          if (path === '/fixture-prefs') return '{}';
          if (path === '/fixture-home/audit.jsonl') return JSON.stringify(record);
          throw Object.assign(Error('absent'), { code: 'ENOENT' });
        }, exec: () => head, fetchMain: () => {}, ancestor: () => true, liveFingerprint: () => null, warn: () => {} });
      expect(decideClearHumanGates(green({ audit })).ok).toBe(audit.ok);
      expect(audit.ok).toBe(verdict === 'NOT WEAKENED' || waiverRef === 'lane/fixture');
    }
  });
  it.each(['no record', 'WEAKENED', 'record file unreadable', 'record file malformed', 'main fetch failed'])('refuses canonical audit evidence: %s', failure => {
    const record = { head, base, at: '2026-11-29T00:00:00Z', questionHash: QUESTION_HASH,
      verdict: failure === 'WEAKENED' ? 'WEAKENED' : 'NOT WEAKENED', findings: failure === 'WEAKENED' ? ['guard'] : [] };
    const audit = checkCanonicalAuditForOpen({ repo: '/fixture', ref: 'lane/fixture', sha: head, refreshMain: true,
      env: { HOME: '/fixture-home', WE_PLATFORM_PREFERENCES_FILE: '/fixture-prefs' },
      readFile: path => {
        if (path.endsWith('prototype-load.json')) return JSON.stringify({ auditRecordPath: '~/audit.jsonl' });
        if (path === '/fixture-prefs') return '{}';
        if (path === '/fixture-home/audit.jsonl') {
          if (failure === 'record file unreadable') throw Error('unreadable');
          return failure === 'record file malformed' ? '{' : failure === 'no record' ? '' : JSON.stringify(record);
        }
        throw Object.assign(Error('absent'), { code: 'ENOENT' });
      }, exec: () => head, fetchMain: () => { if (failure === 'main fetch failed') throw Error('fetch failed'); },
      ancestor: () => true, liveFingerprint: () => null, warn: () => {} });
    expect(audit.ok).toBe(false); refused({ audit }, /audit/);
  });
});
