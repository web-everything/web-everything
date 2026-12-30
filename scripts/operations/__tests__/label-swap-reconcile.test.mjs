import { restAccount } from '../../lib/__tests__/helpers/our-account-facts.mjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';

vi.mock('../../lib/settings-files.mjs', async importOriginal => ({
  ...await importOriginal(), readSettings: () => ({}),
  readDeclaredSettings: () => ({ settings: {}, errors: [], owners: {}, sources: [] }),
  readSettingsChecked: () => ({ settings: {}, errors: [], taint: [] }),
}));
vi.mock('../../lib/policy-cascade.mjs', async importOriginal => ({
  ...await importOriginal(), readPlatformPreferences: () => ({}),
}));
vi.mock('node:child_process', async importOriginal => {
  const refuse = () => { throw Error('unexpected host process'); };
  return { ...await importOriginal(), execFileSync: refuse, spawnSync: refuse, execSync: refuse, spawn: refuse };
});

import { classifyUnknownLabelSwap, reportUnknownLabelSwaps, runLabelSwapReconcileCli, readOnlyGhRequest } from '../label-swap-reconcile.mjs';
import { newRunRecord } from '../run-record.mjs';
import { buildVerdictComment, runReviewLabelCli } from '../../review-set-label.mjs';
import { resolveLoopTimeoutMs } from '../review-job.mjs';
import * as restReads from '../../lib/gh-rest-read.mjs';
import { GH_ARGV } from '../../lib/review-label-provider.mjs';

// Shared by the in-process and native-Node fakes: model gh's method inference and GitHub's contract.
function fakeGhReadRequest(args) {
  const methodIndex = args.indexOf('--method');
  const method = methodIndex < 0 ? (args.includes('-f') || args.includes('-F') ? 'POST' : 'GET') : args[methodIndex + 1];
  const path = args.find(a => a.startsWith('repos/')) ?? args[1];
  const query = args.find(a => a.startsWith('query='))?.slice(6);
  if (path === 'graphql') {
    if (method !== 'POST' || !/^\s*query\b/u.test(query ?? '')) throw Error('GraphQL reads require POST with a query');
  } else if (method !== 'GET') throw Error(`unexpected write: ${method}`);
  return { method, path };
}

const head = 'a'.repeat(40);
const attemptAt = Date.parse('2026-11-30T12:00:00Z');
const now = attemptAt + 4 * 60 * 60_000;
const timeoutMs = 45 * 60_000;
const writeUp = 'The entire staged review write-up identifies the precise evidence and records the resulting decision.';
const repo = 'fixture/project';
let dir;

function fixture({ to = 'accepted', body = writeUp, id = 'review-pr-fixture' } = {}) {
  const run = newRunRecord({ id, op: 'review-pr', input: { repo, pr: 7 } });
  run.pending = { kind: 'effect', step: 'record', stepIndex: 3 };
  const entry = {
    key: 'record:0', stepIndex: 3, step: 'record', index: 0, type: 'review.label-swap',
    payload: { pr: 7, repo, to, actor: 'fixture-reviewer', channel: 'review-pr', reviewedHead: head,
      bodyFile: 'staged.md', addLabel: to === 'changes' ? 'review:changes' : 'review:accepted',
      removeLabels: ['review:pending'], reason: '' },
    idempotent: false, dispatch: null, status: 'pending', result: null, error: null,
    attempts: 1, autoAttempts: 1, humanAttempts: 0, unknownAttempts: 1,
    lastAttemptAt: new Date(attemptAt).toISOString(), lastAttemptBy: 'fixture-reviewer',
  };
  run.effects = [{ ...entry, key: 'write:0', stepIndex: 2, step: 'write', type: 'review.write-up',
    status: 'applied', payload: { body } }, entry];
  return { run, entry, writeUp: body, pr: { head: { sha: head }, labels: [{ name: entry.payload.addLabel }] },
    comments: [comment({ to, body })], otherAttempts: [], timeoutMs, now };
}

function comment({ to = 'accepted', body = writeUp, at = attemptAt, id = 'IC_1' } = {}) {
  return { id, node_id: id, user: { login: 'web-everything', ...restAccount('web-everything') }, created_at: new Date(at).toISOString(),
    body: buildVerdictComment({ to, actor: 'fixture-reviewer', headSha: head, body }) };
}

function save(f = fixture()) {
  writeFileSync(join(dir, `${f.run.id}.json`), JSON.stringify(f.run));
  return f;
}

function scriptedGh({ comments = fixture().comments, pr = fixture().pr, count = comments.length,
  issueCount = count, pageError = false, metadataError = false } = {}) {
  const calls = [];
  const gh = args => {
    const { method, path } = fakeGhReadRequest(args);
    calls.push({ method, path });
    if (path === 'graphql') return { data: { repository: { pullRequest: { comments: { totalCount: count } } } } };
    if (path.includes('/comments?')) {
      if (pageError) throw Error('page timeout');
      const page = Number(new URL(`https://fixture.invalid/${path}`).searchParams.get('page'));
      return comments.slice((page - 1) * 100, page * 100);
    }
    if (metadataError) throw Error('metadata timeout');
    if (path.endsWith('/pulls/7')) return pr;
    if (path.endsWith('/issues/7')) return { comments: issueCount };
    throw Error(`unexpected gh path ${path}`);
  };
  return { gh, calls };
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'label-swap-reconcile-'));
  vi.spyOn(process, 'cwd').mockReturnValue(dir);
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(now);
  vi.stubEnv('CLAUDE_CODE_SESSION_ID', 'fixture-independent-session');
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllEnvs(); rmSync(dir, { recursive: true, force: true }); });

describe('gh read-only contract', () => {
  it('sends the shared comment count query as POST and REST metadata as GET', () => {
    const query = readOnlyGhRequest(GH_ARGV.readCommentsTotalCount(repo, 7));
    expect(query.method).toBe('POST');
    expect(fakeGhReadRequest(query.args)).toEqual({ method: 'POST', path: 'graphql' });
    const rest = readOnlyGhRequest(['api', `repos/${repo}/pulls/7`]);
    expect(rest.method).toBe('GET');
    expect(fakeGhReadRequest(rest.args)).toEqual({ method: 'GET', path: `repos/${repo}/pulls/7` });
  });
  it('the shared fake refuses GraphQL GET instead of fabricating a count proof', () => {
    expect(() => fakeGhReadRequest([...GH_ARGV.readCommentsTotalCount(repo, 7), '--method', 'GET']))
      .toThrow('GraphQL reads require POST');
  });
  it.each([
    ['pr', 'comment', '7'],
    ['api', 'graphql'],
    ['api', 'graphql', '-f', 'query=mutation{addComment{clientMutationId}}'],
    ['api', 'graphql', '-f', 'query= \nmutation Named{addComment{clientMutationId}}'],
    ['api', 'graphql', '-f', 'query=query{viewer{login}} mutation{addComment{clientMutationId}}'],
    ['api', 'graphql', '-f', 'query=query{viewer{login}}', '-f', 'query=mutation{addComment{clientMutationId}}'],
    ['api', 'graphql', '--input', 'payload.json'],
    ['api', `repos/${repo}/issues/7/comments`, '-f', 'body=write'],
    ...['--method', '-X'].map(flag => ['api', 'graphql', '-f', 'query=query{viewer{login}}', flag, 'POST']),
    ...['--method=POST', '-XPOST'].map(flag => ['api', 'graphql', '-f', 'query=query{viewer{login}}', flag]),
  ].map(args => [args]))('refuses mutation and method/payload overrides: %j', args => {
    expect(() => readOnlyGhRequest(args)).toThrow('read-only request refused');
  });
});

describe('classify UNKNOWN label swaps', () => {
  it('a matching comment plus target labels and head reports landed', () => {
    expect(classifyUnknownLabelSwap(fixture())).toMatchObject({ outcome: 'landed', commentId: 'IC_1', maybeLive: false, ageMinutes: 240 });
  });
  it('complete reads with no matching comment report not-landed', () => {
    expect(classifyUnknownLabelSwap({ ...fixture(), comments: [] })).toMatchObject({ outcome: 'not-landed', note: expect.stringContaining('swap-first') });
  });
  it.each([
    ['one match with the target label missing reports partial', { head: { sha: head }, labels: [] }],
    ['one match on a moved head reports partial', { head: { sha: 'b'.repeat(40) }, labels: [{ name: 'review:accepted' }] }],
    ['a still-present removal label reports partial', { head: { sha: head }, labels: [{ name: 'review:accepted' }, { name: 'review:pending' }] }],
  ])('%s', (_name, pr) => expect(classifyUnknownLabelSwap({ ...fixture(), pr })).toMatchObject({ outcome: 'unknown', reason: 'partial' }));
  it('two matching comments report multiple-matches', () => {
    expect(classifyUnknownLabelSwap({ ...fixture(), comments: [comment(), comment({ id: 'IC_2' })] })).toMatchObject({ outcome: 'unknown', reason: 'multiple-matches' });
  });
  it.each([
    ['an untrusted author’s copy does not match', c => ({ ...c, user: { login: 'stranger' } })],
    ['a comment with a copied prefix but not the whole body does not match', c => ({ ...c, body: c.body.replace(writeUp, writeUp.slice(0, 50)) })],
    ['a wrong heading does not match', c => ({ ...c, body: c.body.replace('✅ review — accepted', 'Wrong heading') })],
    ['a wrong reviewed-sha does not match', c => ({ ...c, body: c.body.replace(head, 'b'.repeat(40)) })],
    ['the last reviewed-sha wins', c => ({ ...c, body: `${c.body}\n<!-- reviewed-sha: ${'b'.repeat(40)} -->` })],
  ])('%s', (_name, change) => expect(classifyUnknownLabelSwap({ ...fixture(), comments: [change(comment())] }).outcome).toBe('not-landed'));
  it.each(['short', '', null])('a body under 40 characters or missing reports no-write-up (%s)', body => {
    expect(classifyUnknownLabelSwap(fixture({ body }))).toMatchObject({ outcome: 'unknown', reason: 'no-write-up' });
  });
  it('normalizes whitespace on the whole staged body', () => {
    expect(classifyUnknownLabelSwap({ ...fixture(), writeUp: ` \n ${writeUp.replaceAll(' ', '\n\t')} ` }).outcome).toBe('landed');
  });
  it.each([
    [-5 * 60_000 - 1, 'not-landed'], [-5 * 60_000 + 1, 'landed'],
    [timeoutMs + 5 * 60_000 - 1, 'landed'], [timeoutMs + 5 * 60_000 + 1, 'not-landed'],
  ])('a comment at offset %s is inside/outside the attempt window', (offset, outcome) => {
    expect(classifyUnknownLabelSwap({ ...fixture(), comments: [comment({ at: attemptAt + offset })] }).outcome).toBe(outcome);
  });
  it.each([
    ['an earlier attempt whose window intersects reports overlap', -50, 'overlap'],
    ['a later intersecting attempt reports overlap', 50, 'overlap'],
    ['windows that only touch at an edge count as intersecting', 55, 'overlap'],
    ['non-intersecting attempts do not', 56, null],
  ])('%s', (_name, minutes, reason) => {
    const f = fixture();
    const other = fixture({ id: 'review-pr-other' });
    other.entry.lastAttemptAt = new Date(attemptAt + minutes * 60_000).toISOString();
    expect(classifyUnknownLabelSwap({ ...f, otherAttempts: [other] })).toMatchObject(reason ? { outcome: 'unknown', reason } : { outcome: 'landed' });
  });
  it('does not confuse another repository or PR with an overlap', () => {
    const other = fixture({ id: 'review-pr-other' });
    other.entry.payload.repo = 'fixture/elsewhere';
    expect(classifyUnknownLabelSwap({ ...fixture(), otherAttempts: [other] }).outcome).toBe('landed');
  });
  it('an ambiguous same-PR attempt holds overlap evidence', () => {
    const other = fixture({ id: 'review-pr-other' });
    delete other.entry.payload;
    expect(classifyUnknownLabelSwap({ ...fixture(), otherAttempts: [other] })).toMatchObject({ outcome: 'unknown', reason: 'overlap-evidence-unreadable' });
  });
  it('an attempt with no identifiable repository or PR cannot be dismissed as unrelated', () => {
    const other = fixture({ id: 'review-pr-other' });
    other.run.input = {}; delete other.entry.payload;
    expect(classifyUnknownLabelSwap({ ...fixture(), otherAttempts: [other] })).toMatchObject({ outcome: 'unknown', reason: 'overlap-evidence-unreadable' });
  });
  it('an attempt younger than timeout plus 15 minutes reports maybe-live with a raised timeout', () => {
    const raised = resolveLoopTimeoutMs({ WE_REVIEW_JOB_TIMEOUT_MS: String(240 * 60_000) });
    expect(classifyUnknownLabelSwap({ ...fixture(), timeoutMs: raised })).toMatchObject({ outcome: 'unknown', reason: 'maybe-live', maybeLive: true });
    expect(classifyUnknownLabelSwap({ ...fixture(), now: attemptAt + timeoutMs + 15 * 60_000 }).outcome).toBe('landed');
  });
  it.each([
    ['missing payload', e => { delete e.payload; }],
    ['bad lastAttemptAt', e => { e.lastAttemptAt = 'invalid'; }],
    ['non-array removeLabels', e => { e.payload.removeLabels = 'review:pending'; }],
    ['missing reviewed head', e => { delete e.payload.reviewedHead; }],
  ])('malformed entries (%s) report malformed-entry', (_name, change) => {
    const f = fixture(); change(f.entry);
    expect(classifyUnknownLabelSwap(f)).toMatchObject({ outcome: 'unknown', reason: 'malformed-entry' });
  });
  it.each([null, {}, { head: { sha: 'abc' }, labels: [] }, { head: { sha: head }, labels: ['review:accepted'] }])('invalid PR metadata reports read-invalid', pr => {
    expect(classifyUnknownLabelSwap({ ...fixture(), pr })).toMatchObject({ outcome: 'unknown', reason: 'read-invalid' });
  });
  it.each([
    { created_at: 'not a date' }, { created_at: null }, { user: null }, { body: null },
  ])('invalid comment fields report read-incomplete, never not-landed (%j)', fields => {
    expect(classifyUnknownLabelSwap({ ...fixture(), comments: [{ ...comment(), ...fields }] })).toMatchObject({ outcome: 'unknown', reason: 'read-incomplete' });
  });
});

describe('complete, read-only report', () => {
  const report = (options = {}, extra = {}) => {
    const io = scriptedGh(options);
    return { ...reportUnknownLabelSwaps({ runsDir: dir, now, timeoutMs, gh: io.gh, ...extra }), calls: io.calls };
  };
  it('a match on comment 501 is found', () => {
    save();
    const comments = Array.from({ length: 501 }, (_, i) => ({ ...comment({ id: `IC_${i}` }), body: 'unrelated' }));
    comments[500] = comment({ id: 'IC_500' });
    const r = report({ comments });
    expect(r.rows[0]).toMatchObject({ outcome: 'landed', commentId: 'IC_500' });
    expect(r.summary.ghCalls).toEqual({ GET: 8, POST: 1 });
  });
  it.each([
    ['count mismatch', { count: 2 }], ['duplicate id', { comments: [comment(), comment()] }],
    ['page error', { pageError: true }], ['metadata timeout', { metadataError: true }],
    ['issue count mismatch', { issueCount: 2 }], ['invalid issue count', { issueCount: null }],
    ['unparseable date', { comments: [{ ...comment(), created_at: 'invalid' }] }],
  ])('a reader throw or incomplete evidence (%s) reports read-incomplete', (_name, options) => {
    save(); expect(report(options).rows[0]).toMatchObject({ outcome: 'unknown', reason: 'read-incomplete' });
  });
  it('oversized comment threads hold with an operator fallback', () => {
    save();
    const r = report({ comments: Array.from({ length: 1001 }, (_, i) => comment({ id: `IC_${i}` })) });
    expect(r.rows[0]).toMatchObject({ outcome: 'unknown', reason: 'read-incomplete', detail: expect.stringContaining('page cap') });
    expect(r.rows[0].fallback).toMatch(/operator.*full thread/i);
    expect(r.calls.length).toBe(12);
  });
  it('one unreadable run record does not truncate the report and holds overlap evidence', () => {
    save(); save(fixture({ id: 'review-pr-second' }));
    writeFileSync(join(dir, 'review-pr-broken.json'), '{');
    const r = report();
    expect(r.rows.map(r => r.runId)).toEqual(['review-pr-fixture', 'review-pr-second']);
    expect(r.rows.every(r => r.reason === 'overlap-evidence-unreadable')).toBe(true);
    expect(r.summary.unreadableRecords).toEqual([{ file: 'review-pr-broken.json', reason: 'unreadable-record' }]);
  });
  it('discovers malformed candidates before payload validation and counts abandoned exclusions', () => {
    const f = fixture(); delete f.entry.payload; save(f);
    writeFileSync(join(dir, 'review-pr-old.abandoned.json'), '{}');
    const r = report();
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0].reason).toBe('malformed-entry');
    expect(r.summary.excludedAbandoned).toBe(1);
    expect(r.calls).toHaveLength(0);
  });
  it('reads overlap evidence from non-candidate runs and applied entries', () => {
    save(); const other = fixture({ id: 'review-pr-other' });
    other.run.pending = null; other.entry.status = 'applied'; save(other);
    expect(report().rows[0].reason).toBe('overlap');
  });
  it('the report uses REST GET and GraphQL query POST and caches reads per repository/PR', () => {
    save(); save(fixture({ id: 'review-pr-second' }));
    const r = report();
    expect(r.calls).toHaveLength(4);
    expect(r.calls.filter(c => c.method === 'POST')).toEqual([{ method: 'POST', path: 'graphql' }]);
    expect(r.calls.filter(c => c.method === 'GET')).toHaveLength(3);
    expect(r.summary.ghCalls).toEqual({ GET: 3, POST: 1 });
  });
  it('disables ETag cache reads and writes even when the caller enables a cache directory', () => {
    save();
    const read = vi.spyOn(restReads, 'ghRestGetJson');
    report({}, { env: { HOME: dir, WE_GH_ETAG_CACHE: '1', WE_GH_ETAG_DIR: join(dir, 'cache') } });
    expect(read).toHaveBeenCalledTimes(2);
    for (const [, options] of read.mock.calls) {
      expect(options.env).toMatchObject({ WE_GH_ETAG_CACHE: '0', WE_GH_ETAG_DIR: '' });
    }
    expect(existsSync(join(dir, 'cache'))).toBe(false);
  });
  it('refuses an unreadable or missing runs directory instead of reporting an empty census', () => {
    expect(() => report({}, { runsDir: join(dir, 'missing') })).toThrow(/discovery.*operator/i);
  });
  it('an oversized run discovery refuses with an operator fallback', () => {
    expect(() => report({}, { readDir: () => Array.from({ length: 10_001 }, (_, i) => `${i}.json`) }))
      .toThrow(/discovery-incomplete.*exceeds 10000.*operator/i);
  });
  it('an oversized record is named unreadable and holds other candidates', () => {
    save(); writeFileSync(join(dir, 'review-pr-large.json'), ' '.repeat(8 * 1024 * 1024 + 1));
    const r = report();
    expect(r.summary.unreadableRecords).toEqual([{ file: 'review-pr-large.json', reason: 'unreadable-record' }]);
    expect(r.rows[0]).toMatchObject({ outcome: 'unknown', reason: 'overlap-evidence-unreadable', fallback: expect.stringContaining('Operator') });
  });
  it('CLI filters PRs, emits JSON lines and refuses --apply and malformed flags', () => {
    save(); const emit = vi.fn(); const io = scriptedGh();
    expect(runLabelSwapReconcileCli({ argv: [`--runs-dir=${dir}`, '--pr=8', '--json'], env: {}, now, gh: io.gh, emit })).toBe(0);
    expect(JSON.parse(emit.mock.calls[0][0])).toMatchObject({ type: 'summary', candidates: 0 });
    for (const flag of ['--apply', '--pr=bad', '--runs-dir=']) {
      expect(() => runLabelSwapReconcileCli({ argv: [flag], env: {}, now, gh: io.gh, emit })).toThrow(/usage/);
    }
    expect(io.calls).toHaveLength(0);
  });
  it('malformed entry text cannot inject terminal controls or extra output lines', () => {
    const f = fixture(); f.entry.payload.repo = '\u001b[2Jfixture/project\nforged output'; save(f);
    const lines = [];
    expect(runLabelSwapReconcileCli({ argv: [`--runs-dir=${dir}`], env: {}, now,
      gh: () => { throw Error('malformed entries must not reach gh'); }, emit: line => lines.push(line) })).toBe(0);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain('malformed-entry');
    expect(lines[0]).not.toMatch(/[\u0000-\u001f\u007f]/u);
  });
});

describe('production render drift pins', () => {
  function renderThroughCli(to, body) {
    let liveLabels = ['review:pending']; const posted = [];
    const provider = {
      readPrState: () => ({ headRefOid: head, headRefName: '', baseRefName: 'main', state: 'OPEN',
        labels: liveLabels.map(name => ({ name })), comments: [], body: '', title: '', createdAt: '2020-01-01T00:00:00Z' }),
      readComments: () => [], readLabels: () => liveLabels.map(name => ({ name })),
      postComment: (_repo, _pr, text) => posted.push(text),
      setLabels: (_repo, _pr, spec) => { liveLabels = [...liveLabels.filter(n => !spec.remove.includes(n)), spec.add]; },
    };
    const exited = code => Object.assign(Error('CLI exited'), { exitCode: code });
    vi.spyOn(process, 'exit').mockImplementation(code => { throw exited(code); });
    let exitCode;
    try { runReviewLabelCli({ argv: ['7', `--repo=${repo}`, `--to=${to}`, '--actor=fixture-reviewer'],
      defaultActor: 'fixture-reviewer', provider, verdictBody: body, emit: () => {},
      buildComment: args => buildVerdictComment({ ...args, body }),
      successResult: args => ({ ok: true, ...args }), refusalResult: ({ decision }) => ({ error: decision.reason }),
      readHumanOnlyHold: () => false, referralOptions: { readRuns: () => [], env: {} },
      appendLedgerVerdict: () => ({ ok: true }), signalFix: () => {}, closeConfirmRuns: () => {},
      readTrialStore: () => ({ records: [] }), readGrantScope: () => null,
    }); } catch (e) { if (!Number.isInteger(e.exitCode)) throw e; exitCode = e.exitCode; }
    expect(exitCode).toBe(0);
    expect(posted).toHaveLength(1);
    return posted[0];
  }
  it.each(['accepted', 'changes'])('drift pin: the matcher finds the comment the real CLI renders (%s)', to => {
    const f = fixture({ to });
    f.comments[0].body = renderThroughCli(to, writeUp);
    expect(classifyUnknownLabelSwap(f).outcome).toBe('landed');
  });
  it.each(['accepted', 'changes'])('a verdict whose write-up quotes an HTML comment marker still reports landed (%s)', to => {
    const body = `${writeUp}\nQuoted evidence: <!-- reviewed-sha: ${'c'.repeat(40)} -->`;
    const f = fixture({ to, body });
    f.comments[0].body = renderThroughCli(to, body);
    expect(f.comments[0].body).toContain('&lt;!--');
    expect(classifyUnknownLabelSwap(f).outcome).toBe('landed');
  });
});

it('the CLI leaves the entire HOME tree and the resolver’s actual legacy runs folder byte-identical, with a migration positive control', async () => {
  save();
  const legacy = join(dir, 'clone', '.operations', 'runs'); mkdirSync(legacy, { recursive: true });
  writeFileSync(join(legacy, 'review-pr-legacy.json'), JSON.stringify(fixture({ id: 'review-pr-legacy' }).run));
  const hash = folder => Object.fromEntries(readdirSync(folder, { withFileTypes: true }).map(entry =>
    [entry.name, entry.isDirectory() ? hash(join(folder, entry.name))
      : createHash('sha256').update(readFileSync(join(folder, entry.name))).digest('hex')]));
  // The child invokes the real CLI parser with injected network + clock. Settings are fixture data too.
  const loader = join(dir, 'loader.mjs');
  writeFileSync(loader, `export async function load(url, context, next) {
    const result = await next(url, context);
    if (url.endsWith('/settings-files.mjs')) return { ...result, source: String(result.source)
      + '\\nreadSettings = () => ({}); readDeclaredSettings = () => ({settings:{},errors:[],owners:{},sources:[]});' };
    if (url.endsWith('/run-store.mjs')) {
      const original = "export const RUNS_ROOT = resolve(HERE, '..', '..');";
      if (!String(result.source).includes(original)) throw Error('legacy-root injection no longer matches');
      return { ...result, source: String(result.source).replace(original,
        'export const RUNS_ROOT = ' + ${JSON.stringify(JSON.stringify(join(dir, 'clone')))} + ';') };
    }
    return result;
  }`);
  const runner = join(dir, 'runner.mjs');
  writeFileSync(runner, `import os from 'node:os'; import cp from 'node:child_process'; import {syncBuiltinESMExports} from 'node:module';
    const unexpected = [];
    const refuse = (...args) => { unexpected.push(args); throw Error('unexpected host subprocess'); };
    cp.execFileSync = refuse; cp.spawnSync = refuse; cp.execSync = refuse; cp.spawn = refuse;
    os.homedir = () => process.env.HOME; os.hostname = () => 'fixture-host';
    os.userInfo = () => ({uid:1,gid:1,username:'fixture',homedir:process.env.HOME,shell:''});
    syncBuiltinESMExports();
    if (process.argv.includes('--migration-control')) {
      const {resolveRunsDir, runsDir} = await import(${JSON.stringify(pathToFileURL(join(dirname(fileURLToPath(import.meta.url)), '..', 'run-store.mjs')).href)});
      console.log(JSON.stringify({legacy:runsDir(), shared:resolveRunsDir()}));
      process.exit(0);
    }
    const {runLabelSwapReconcileCli} = await import(${JSON.stringify(pathToFileURL(join(dirname(fileURLToPath(import.meta.url)), '..', 'label-swap-reconcile.mjs')).href)});
    const fakeGhReadRequest = ${fakeGhReadRequest.toString()};
    const gh = args => {
      fakeGhReadRequest(args);
      if (args.includes('graphql')) return {data:{repository:{pullRequest:{comments:{totalCount:0}}}}};
      const path = args.find(a => a.startsWith('repos/'));
      if (path.includes('/comments?')) return [];
      if (path.includes('/pulls/')) return {head:{sha:${JSON.stringify(head)}},labels:[]};
      if (path.includes('/issues/')) return {comments:0};
      throw Error('unexpected child request');
    };
    process.exitCode = runLabelSwapReconcileCli({argv:process.argv.slice(2), now:${now}, gh});
    if (unexpected.length) throw Error('unexpected host subprocess: ' + JSON.stringify(unexpected));`);
  const { execFileSync } = await vi.importActual('node:child_process');
  const env = { PATH: '', HOME: dir, TMPDIR: dir, WE_SHARED_RUNS_DIR: dir, WE_PLATFORM_PREFERENCES_FILE: join(dir, 'clone', 'preferences.json') };
  writeFileSync(env.WE_PLATFORM_PREFERENCES_FILE, '{}');
  const before = hash(dir);
  for (const args of [[`--runs-dir=${dir}`, '--json'], ['--json']]) {
    const stdout = execFileSync(process.execPath, ['--no-warnings', '--experimental-loader', pathToFileURL(loader).href, runner, ...args],
      { cwd: join(dir, 'clone'), env, encoding: 'utf8', timeout: 20_000, maxBuffer: 1024 * 1024 });
    const lines = stdout.trim().split('\n').map(s => JSON.parse(s));
    expect(lines[0]).toMatchObject({ runId: 'review-pr-fixture', outcome: 'not-landed' });
    expect(lines.at(-1)).toMatchObject({ type: 'summary', candidates: 1, ghCalls: { GET: 3, POST: 1 } });
    expect(hash(dir)).toEqual(before);
    expect(existsSync(join(dir, '.claude', 'conveyor', 'gh-etag'))).toBe(false);
  }
  const control = execFileSync(process.execPath, ['--no-warnings', '--experimental-loader', pathToFileURL(loader).href, runner, '--migration-control'],
    { cwd: join(dir, 'clone'), env, encoding: 'utf8', timeout: 20_000, maxBuffer: 1024 * 1024 });
  expect(JSON.parse(control)).toEqual({ legacy, shared: dir });
  expect(existsSync(join(legacy, 'review-pr-legacy.json'))).toBe(false);
  expect(readFileSync(join(dir, 'review-pr-legacy.json'), 'utf8')).toBe(JSON.stringify(fixture({ id: 'review-pr-legacy' }).run));
  expect(hash(dir)).not.toEqual(before);
});
