// @vitest-environment node
import { beforeAll, beforeEach, afterEach, afterAll, describe, it, expect, vi } from 'vitest';
import * as fs from 'node:fs';
import { join, resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { policyReadKind, PROCESS_METHODS } from '../../conveyor/soak/policy-isolation.mjs';

const guard = vi.hoisted(() => ({ root: null, allowedWrites: null, writes: [], unexpected: [], gh: false, loading: false }));
vi.mock('node:fs', async original => {
  const real = await original();
  const pathOf = p => p instanceof URL ? fileURLToPath(p) : typeof p === 'number' ? null : resolve(String(p));
  const inside = (p, root) => p === root || p.startsWith(root + '/');
  const wrapped = { ...real };
  for (const method of ['writeFileSync', 'appendFileSync', 'renameSync', 'mkdirSync', 'unlinkSync', 'rmSync', 'openSync']) {
    wrapped[method] = (...args) => {
      const writing = method !== 'openSync' || args[1] !== 'r';
      if (guard.root && writing) {
        for (const arg of method === 'renameSync' ? args.slice(0, 2) : args.slice(0, 1)) {
          const path = pathOf(arg);
          if (path && !(guard.allowedWrites ?? [guard.root]).some(root => inside(path, root))) {
            guard.unexpected.push(`${method}: ${path}`); throw Error('fixture write refused: ' + path);
          }
          guard.writes.push({ method, path });
        }
      }
      return real[method](...args);
    };
  }
  wrapped.readFileSync = (path, ...args) => {
    if (guard.root && typeof path !== 'number' && !inside(pathOf(path), guard.root)) {
      const kind = policyReadKind(path, fileURLToPath(new URL('../../../', import.meta.url)));
      if (kind === 'configuration') return real.readFileSync(join(guard.root, 'policy.json'), ...args);
      // Cold imports fingerprint their own immutable module bytes; mutable repo/host reads still refuse.
      const importSource = guard.loading && relative(fileURLToPath(new URL('../../../', import.meta.url)), pathOf(path)).startsWith('scripts/') && /\.mjs$/.test(pathOf(path));
      if (kind !== 'source' && !importSource) { guard.unexpected.push('read: ' + pathOf(path)); throw Error('fixture read refused: ' + pathOf(path)); }
    }
    return real.readFileSync(path, ...args);
  };
  return { ...wrapped, default: wrapped };
});
vi.mock('node:child_process', async original => {
  const real = await original();
  const wrapped = { ...real };
  for (const method of PROCESS_METHODS) wrapped[method] = (...args) => {
    if (!guard.root) return real[method](...args);
    if (guard.gh && ['execFileSync', 'spawnSync'].includes(method) && args[0] === 'gh') {
      expect(args[2].env.PATH).toBe(join(guard.root, 'bin'));
      return real[method](join(guard.root, 'bin', 'gh'), args[1], args[2]);
    }
    guard.unexpected.push(`${method}: ${String(args[0])}`); throw Error('fixture process refused');
  };
  return { ...wrapped, default: wrapped };
});
vi.mock('node:os', async original => ({ ...await original(), hostname: () => 'fixture-host', homedir: () => guard.root ?? '/fixture/home' }));
vi.mock('../../lib/pid-alive.mjs', async original => ({ ...await original(),
  pidNamespace: () => 'fixture-namespace', pidStartTime: () => 'fixture-start', pidExistence: () => false }));
vi.mock('../../lib/github-app-identity.mjs', async original => ({ ...await original(), readBotLogins: () => ['fixture-bot'] }));

let api, drain, reviewJob, planner, labelIo, effects, dispatch, base, root, runsDir, env, cwd;
const H2 = 'b'.repeat(40), hour = 3_600_000, day = 24 * hour;
const REAL = {
  "v": 1,
  "id": "review-pr-pr7724-b1811bd4-16fd-4738-88ed-7b4db0e3aa97",
  "op": "review-pr",
  "input": {
    "pr": 7724,
    "repo": "web-everything/web-everything",
    "lens": "correctness",
    "actor": "agent (unattended review-loop)"
  },
  "cursor": 13,
  "pending": {
    "kind": "effect",
    "step": "record",
    "stepIndex": 13,
    "count": 3,
    "ownedBy": "we:skills-src/review/SKILL.md"
  },
  "findings": {
    "read": {
      "netBasis": {
        "base": "6ebfcf2aca83a400991d885dc85c618caee5f214",
        "rev": "1fc0d6dc33532efb37fb0c2c2454da393b71b02b",
        "revRef": "origin/lane/redteam-dead-run-settle",
        "scored": true
      }
    },
    "confirm": "accept"
  },
  "verdict": {
    "verdict": "accept"
  },
  "effects": [
    {
      "key": "review-pr-pr7724-b1811bd4-16fd-4738-88ed-7b4db0e3aa97#13#0",
      "stepIndex": 13,
      "step": "record",
      "index": 0,
      "type": "review.label-swap",
      "payload": {
        "pr": 7724,
        "repo": "web-everything/web-everything",
        "to": "accepted",
        "redTeamOwed": true,
        "actor": "agent (unattended review-loop)",
        "channel": "the declared `review-pr` operation (#3035)",
        "reviewedHead": "1fc0d6dc33532efb37fb0c2c2454da393b71b02b",
        "bodyFile": "web-everything-web-everything-7724-verdict.md",
        "addLabel": "review:accepted",
        "removeLabels": [
          "review:pending"
        ],
        "reason": "accepted \u2014 reviewer accepted; drain may merge"
      },
      "idempotent": false,
      "dispatch": false,
      "status": "pending",
      "result": null,
      "error": "review-set-label.mjs failed and its outcome is UNKNOWN: ENOENT: no such file or directory, stat '.operations/runs/review-pr-5530c65f-97b8-4bb1-be15-8baf4fd7b10e.json'",
      "attempts": 1,
      "autoAttempts": 0,
      "humanAttempts": 0,
      "unknownAttempts": 1,
      "lastAttemptAt": "2026-12-01T00:07:55.808Z",
      "lastAttemptBy": "unknown"
    }
  ]
};
// The unrelated findings are omitted; the three record-step effect entries retain their serialized values.
REAL.effects.push(...[{"key":"review-pr-pr7724-b1811bd4-16fd-4738-88ed-7b4db0e3aa97#13#1","stepIndex":13,"step":"record","index":1,"type":"verdict-ledger.append","payload":{"pr":7724,"repo":"web-everything/web-everything","to":"accepted","actor":"agent (unattended review-loop)","verdict":"accept","lens":"correctness, security, simplicity, codex-correctness, agy-correctness","lenses":["correctness","security","simplicity","codex-correctness","agy-correctness"],"lensVerdicts":{"correctness":"accept","security":"accept","simplicity":"accept","codex-correctness":"accept","agy-correctness":"accept"},"reason":"recorded by the review-pr operation (5 juror(s): correctness=accept, security=accept, simplicity=accept, codex-correctness=accept, agy-correctness=accept)","humanRequired":false,"findings":[{"summary":"The default-limit coverage card lacks named planned tests for its standards rule.","file":"backlog/xg4c8p1-require-default-limit-tests-beside-stall-overrides.md","failure_scenario":"Acceptance bullets 1 and 3 require detecting limit overrides and rejecting missing default coverage, but identify no test file or cases. The supplied default-cap settlement tests cover runtime behavior, not this proposed gate. Planned cases such as 'rejects override without adjacent default test' and 'accepts retry override beside default coverage' need a repository-qualified test file and assertions on gate failure/success. This mapping gap is certain; future gate regressions remain unverified. Mutation verification was unavailable in the read-only environment.","category":"correctness/COVERAGE","line":14,"verdict":"CONFIRMED","rootCause":"The prevention card specifies rule outcomes but leaves the identities and observable assertions of its own tests unspecified.","prevention":"Add a deterministic backlog validation gate requiring each Acceptance guarantee to reference a repository-qualified implemented or planned test case and observable assertion.","preventionCaptured":false,"impactIfUnfixed":"degraded","introduced":true,"worseThanBase":false,"parallelizable":true,"citationScope":"in-scope","disposition":"carve-out"},{"summary":"The changed-soak selection card lacks named planned tests for guaranteed execution and fail-closed selection.","file":"backlog/xh7s9q2-run-changed-soak-tests-on-every-pr.md","failure_scenario":"Acceptance bullets 1 and 2 promise every changed soak test runs, including empty-selection, outside-scope and unreadable-change-list cases, but provide no test files or case names. The discard replay exercises its fixture, not CI selection. Planned producer/workflow cases must assert inclusion and execution of changed wrappers, and failure rather than green skipping when changes cannot be read. Without that mapping, the planned selection guarantee remains unpinned. Mutation verification was unavailable in the read-only environment.","category":"correctness/COVERAGE","line":15,"verdict":"CONFIRMED","rootCause":"The card describes scenario categories as coverage without identifying executable cases or their selection and workflow assertions.","prevention":"Require repository-qualified named tests and observable assertions for each backlog Acceptance guarantee through a deterministic backlog validation gate.","preventionCaptured":false,"impactIfUnfixed":"degraded","introduced":true,"worseThanBase":false,"parallelizable":true,"citationScope":"in-scope","disposition":"carve-out"},{"summary":"The mutation-mapping card does not name planned tests for enforcement or diagnostic failures.","file":"backlog/xq6m2t9-map-testing-contract-guarantees-to-mutation-pins.md","failure_scenario":"Acceptance bullets 1 and 2 promise enforcement of guarantee mappings and rejection of missing mappings, nonexistent tests, missing mutations and prose-only references, but name no tests for those outcomes. The supplied settlement and growth mutation cases defend the underlying behavior, not the proposed mapping validator. Planned rejection cases need repository-qualified locations and assertions on nonzero results and actionable diagnostics. The missing mapping is certain; validator behavior cannot yet be verified. Mutation verification was unavailable in the read-only environment.","category":"correctness/COVERAGE","line":15,"verdict":"CONFIRMED","rootCause":"The proposed coverage validator's acceptance criteria apply the mapping requirement to contracts without specifying equivalent tests for the validator itself.","prevention":"Add deterministic validation that backlog Acceptance entries identify named implemented or planned tests, including negative cases for proposed enforcement rules.","preventionCaptured":false,"impactIfUnfixed":"degraded","introduced":true,"worseThanBase":false,"parallelizable":true,"citationScope":"in-scope","disposition":"carve-out"},{"summary":"The contract says settlement 'never dispatches or clears a label', but no named test checks the label half. The fixture's `gh` and `postCheckRun` both throw, and `recordRedTeamStatus` turns publication failures into `published:false`. No sweep test checks `published` or records label calls, so a label mutation added to the settle path would be swallowed silently.","file":"docs/agent/testing/red-team-dead-run-settle.md","failure_scenario":"A later edit makes `settleDeadRedTeamRun` or its `record` call sync or remove `red-team:pending` (for example through `syncRedTeamStatusLabels`). The fixture's throwing `gh` turns that into `published:false`, and every settle test stays green. In production the label gate on a settled head would change with no test catching it. Likelihood is low: nothing on the current path touches labels. Not verified by mutation: I edited no code, so I have no mutation result. The test that should redden is in `pr-stall-sweep-dead-red-team-run.test.mjs`: 'a dead speculative running status on a non-accepted head is settled to finished/not-owed (#7629 shape)', extended to inject a recording `gh` or label provider and assert it was never called. The dispatch half is effectively defended, because the fixture's `dispatchRestart` throws and that would turn the expected intent/did receipts into an error.","category":"security/test-coverage","line":6,"verdict":"PLAUSIBLE","rootCause":"The fixture makes every GitHub seam throw, to show the replay is hermetic. The real writer swallows publication errors, so 'no GitHub mutation' became indistinguishable from 'GitHub mutation attempted and failed'. The author read 'throws on access' as proof of absence.","prevention":"File a backlog item: fixtures for settle and restart paths inject a recording `gh` or label provider, not a throwing one, and assert zero mutating calls. Optionally add a `check:standards` rule that flags 'never <verb>' guarantees in `docs/agent/testing/*.md` that have no mapped test (extends `xq6m2t9`).","preventionCaptured":false,"impactIfUnfixed":"cosmetic","introduced":true,"worseThanBase":false,"parallelizable":true,"citationScope":"in-scope","disposition":"carve-out"},{"summary":"The default-limit coverage rule has acceptance criteria without named planned tests.","file":"backlog/xg4c8p1-require-default-limit-tests-beside-stall-overrides.md","failure_scenario":"When this task is implemented, override detection and its rejection/acceptance cases have no named test mapping. The supplied settlement tests cover default behavior, but not the proposed standards rule. Suggested test names are \u201crejects limit override without shipped-default coverage\u201d and \u201caccepts retry override beside shipped-default coverage\u201d; neither is supplied. Mutation verification was unavailable in the read-only environment.","category":"simplicity/COVERAGE","line":16,"verdict":"CONFIRMED","rootCause":"The prevention task describes test scenarios without assigning named tests to its acceptance guarantees.","prevention":"Add concrete planned test mappings and a deterministic backlog check requiring acceptance guarantees to reference named implemented or planned tests.","preventionCaptured":false,"impactIfUnfixed":"degraded","introduced":true,"worseThanBase":false,"parallelizable":true,"citationScope":"in-scope","disposition":"carve-out"},{"summary":"The changed-soak selection guarantees lack named producer and workflow tests.","file":"backlog/xh7s9q2-run-changed-soak-tests-on-every-pr.md","failure_scenario":"The future selection change could omit changed wrappers or silently accept an unreadable change list without violating any named acceptance test. The card lists scenarios but supplies no named producer/workflow tests; the discard replay only covers the fixture behavior. Tests such as \u201cchanged soak runs with empty normal selection\u201d and \u201cunreadable change list fails selection\u201d need explicit planned mappings. Mutation verification was unavailable in the read-only environment.","category":"simplicity/COVERAGE","line":17,"verdict":"CONFIRMED","rootCause":"Selection requirements were captured as scenario prose without identifying the tests and assertions that will enforce them.","prevention":"Require named planned tests for each selection failure mode through a deterministic acceptance-to-test mapping check.","preventionCaptured":false,"impactIfUnfixed":"degraded","introduced":true,"worseThanBase":false,"parallelizable":true,"citationScope":"in-scope","disposition":"carve-out"},{"summary":"The guarantee-mapping standards rule itself has no named acceptance tests.","file":"backlog/xq6m2t9-map-testing-contract-guarantees-to-mutation-pins.md","failure_scenario":"When the proposed rule is implemented, missing mappings, nonexistent tests, and missing mutation entries could be handled incompletely without a named acceptance test exposing it. The two settlement mutation pins are supplied, but tests for the rule's own rejection guarantees are not. Suggested names include \u201crejects nonexistent guarantee test\u201d and \u201crejects guarantee without mutation entry.\u201d Mutation verification was unavailable in the read-only environment.","category":"simplicity/COVERAGE","line":16,"verdict":"CONFIRMED","rootCause":"The card maps application guarantees to mutation checks but leaves its new enforcement mechanism's guarantees unmapped.","prevention":"Add named positive and negative rule tests, and enforce named planned-test mappings for backlog acceptance criteria.","preventionCaptured":false,"impactIfUnfixed":"degraded","introduced":true,"worseThanBase":false,"parallelizable":true,"citationScope":"in-scope","disposition":"carve-out"}],"netChangedFiles":["backlog/xg4c8p1-require-default-limit-tests-beside-stall-overrides.md","backlog/xh7s9q2-run-changed-soak-tests-on-every-pr.md","backlog/xq6m2t9-map-testing-contract-guarantees-to-mutation-pins.md","docs/agent/testing/red-team-dead-run-settle.md","scripts/conveyor/__tests__/pr-stall-live-safety.test.mjs","scripts/conveyor/__tests__/pr-stall-sweep-dead-red-team-run.test.mjs","scripts/conveyor/pr-stall-sweep.mjs","scripts/conveyor/soak/breaks/red-team-dead-speculative-run-never-settled.mjs","scripts/conveyor/soak/breaks/red-team-dead-speculative-run-never-settled.soak.test.mjs","scripts/conveyor/soak/breaks/red-team-missing-status-blocks-sweep.mjs","scripts/conveyor/soak/breaks/red-team-missing-status-blocks-sweep.soak.test.mjs","scripts/conveyor/soak/breaks/red-team-speculative-discard-undefined-head.mjs","scripts/conveyor/soak/breaks/red-team-speculative-discard-undefined-head.soak.test.mjs","scripts/lib/__fixtures__/import-mutant.mjs","scripts/lib/__tests__/red-team-dead-run-settle.test.mjs","scripts/lib/red-team-dead-run-settle.mjs","scripts/operations/__tests__/review-job-speculative-red-team.test.mjs","scripts/operations/review-job.mjs"],"netBasis":{"base":"6ebfcf2aca83a400991d885dc85c618caee5f214","rev":"1fc0d6dc33532efb37fb0c2c2454da393b71b02b","revRef":"origin/lane/redteam-dead-run-settle","scored":true},"degraded":false},"idempotent":false,"dispatch":false,"status":"declared","result":null,"error":null},{"key":"review-pr-pr7724-b1811bd4-16fd-4738-88ed-7b4db0e3aa97#13#2","stepIndex":13,"step":"record","index":2,"type":"review.notice","payload":{"pr":7724,"repo":"web-everything/web-everything","notice":"PR web-everything/web-everything#7724 \u2014 human review accepted by agent (unattended review-loop)."},"idempotent":true,"dispatch":false,"status":"declared","result":null,"error":null}]);
const H = REAL.effects[0].payload.reviewedHead;
const now = Date.parse(REAL.effects[0].lastAttemptAt) + 2 * hour;
const clone = () => structuredClone(REAL);
const live = head => JSON.stringify({ state: 'open', head: { sha: head } });
const updated = (pr = 7724) => ({ ok: true, status: 'updated', pr, afterHead: H2 });
const throwing = (result, extra = {}) => Object.assign(Error('operation exit'), { status: 1, stdout: JSON.stringify(result), ...extra });
function put(run = clone()) {
  const path = join(runsDir, run.id + '.json');
  fs.writeFileSync(path, JSON.stringify(run)); fs.utimesSync(path, new Date(now - hour), new Date(now - hour)); return run;
}
function another(pr, age = 2 * hour) {
  const run = clone(); run.id = `review-pr-pr${pr}-00000000-0000-0000-0000-000000000000`;
  run.input.pr = pr; run.effects[0].key = run.id + '#13#0'; run.effects[0].payload.pr = pr;
  run.effects[0].lastAttemptAt = new Date(now - age).toISOString(); return run;
}
function cli(argv = [], ports = {}) {
  const gh = vi.fn(ports.gh ?? (() => live(H))), run = vi.fn(ports.run ?? ((_file, args) => JSON.stringify(updated(Number(args.find(a => a.startsWith('--pr=')).slice(5))))));
  const write = vi.fn();
  const result = api.runStrandedSwapCli([`--runs-dir=${runsDir}`, ...argv], { env, now, root, ...ports, gh, run, write });
  return { ...result, gh, run, write };
}
beforeAll(async () => {
  // Mutable configuration and process destinations are redirected before importing the production graph.
  const real = await vi.importActual('node:fs');
  base = real.mkdtempSync(join(process.env.TMPDIR, 'stranded-swap-tests-'));
  guard.root = base;
  real.writeFileSync(join(base, 'policy.json'), '{}');
  for (const [key, value] of Object.entries({ HOME: join(base, 'home'), TMPDIR: join(base, 'tmp'),
    WE_SHARED_RUNS_DIR: join(base, 'runs'), OPERATION_RUNS_DIR: join(base, 'runs'),
    WE_GH_THROTTLE_LOCK_ROOT: join(base, 'throttle'), OPERATION_TELEMETRY_DIR: join(base, 'tmp', 'telemetry') })) vi.stubEnv(key, value);
  for (const dir of ['home', 'tmp', 'runs', 'throttle', 'bin']) real.mkdirSync(join(base, dir), { recursive: true });
  cwd = vi.spyOn(process, 'cwd').mockReturnValue(base);
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(now);
  guard.loading = true;
  api = await import('../stranded-swap-fresh-round.mjs');
  drain = await import('../../lib/drain-red-team-evidence.mjs');
  reviewJob = await import('../review-job.mjs');
  planner = await import('../../lib/review-red-team-on-skip.mjs');
  labelIo = await import('../review-pr-io.mjs');
  effects = await import('../effect-executor.mjs');
  dispatch = await import('../review-dispatch.mjs');
  guard.loading = false;
  expect(guard.unexpected).toEqual([]);
}, 60_000);
beforeEach(() => {
  root = fs.mkdtempSync(join(base, 'case-'));
  cwd = vi.spyOn(process, 'cwd').mockReturnValue(root);
  runsDir = join(root, 'runs'); fs.mkdirSync(runsDir);
  env = { HOME: join(base, 'home'), TMPDIR: join(base, 'tmp'), WE_SHARED_RUNS_DIR: runsDir, OPERATION_RUNS_DIR: runsDir,
    WE_GH_THROTTLE_LOCK_ROOT: join(base, 'throttle'), OPERATION_TELEMETRY_DIR: join(base, 'tmp', 'telemetry') };
  guard.writes = []; guard.unexpected = [];
});
afterEach(() => { guard.allowedWrites = null; guard.gh = false; vi.restoreAllMocks(); expect(guard.unexpected).toEqual([]); });
afterAll(async () => {
  guard.root = null; cwd?.mockRestore(); vi.useRealTimers(); vi.unstubAllEnvs();
  if (base) (await vi.importActual('node:fs')).rmSync(base, { recursive: true, force: true });
});

describe('stranded accepted swaps', () => {
  it('#7724 shape: a quiet stranded accepted swap on the live open head plans exactly one head-locked update-branch', () => {
    put(); expect(drain.verdictOf(REAL)).toBe('accept'); expect(api.verdictOf).toBe(drain.verdictOf);
    const dry = cli(); expect(dry.summary).toMatchObject({ candidates: 1, live: 1, acted: 0 });
    expect(dry.rows[0]).toMatchObject({ live: true, errorSummary: expect.stringContaining('ENOENT'), action: 'dry-run' });
    expect(dry.rows[0].command).toEqual([process.execPath, join(root, 'scripts/operations/run.mjs'), 'update-branch',
      '--pr=7724', '--repo=web-everything/web-everything', `--expected-head=${H}`,
      `--reason=stranded label swap ${REAL.id} ${REAL.effects[0].key}: fresh round`]);
    expect(dry.run).not.toHaveBeenCalled();
    const applied = cli(['--apply']); expect(applied.exitCode).toBe(0); expect(applied.run).toHaveBeenCalledOnce();
    const [file, args, opts] = applied.run.mock.calls[0];
    expect([file, ...args]).toEqual(dry.rows[0].command); expect(opts).toMatchObject({ timeout: 120_000, maxBuffer: 1024 * 1024 });
    expect(opts).not.toHaveProperty('shell'); expect(opts).not.toHaveProperty('env');
    expect(applied.gh.mock.calls[0]).toEqual(['gh', ['api', 'repos/web-everything/web-everything/pulls/7724', '--method', 'GET'],
      expect.objectContaining({ timeout: 60_000, maxBuffer: 1024 * 1024, env })]);
  });
  it('T2 groups duplicates by smallest run id and latest attempt', () => {
    const a = clone(), b = clone(); b.id += '-later'; b.effects[0].lastAttemptAt = new Date(now - hour).toISOString();
    const rows = api.findStrandedSwaps([b, a], { now, quietMs: hour });
    expect(rows).toHaveLength(1); expect(rows[0]).toMatchObject({ runId: a.id, lastAttemptAt: b.effects[0].lastAttemptAt });
    put(a); b.id = a.id.replace('b1811bd4', 'f1811bd4'); put(b);
    expect(cli(['--apply']).run).toHaveBeenCalledOnce();
  });
  it('T2b any active group member blocks the entire group', () => {
    const b = clone(); b.id += '-active'; b.effects[0].lastAttemptAt = new Date(now - hour + 1).toISOString();
    expect(api.findStrandedSwaps([clone(), b], { now, quietMs: hour })).toEqual([]);
  });
  it('T3 includes the exact quiet boundary and excludes one millisecond younger', () => {
    expect(api.findStrandedSwaps([clone()], { now, quietMs: 2 * hour })).toHaveLength(1);
    expect(api.findStrandedSwaps([clone()], { now: now - 1, quietMs: 2 * hour })).toEqual([]);
  });
  it('uses the loop timeout plus fifteen minutes when larger than abandoned age', () => {
    put(); expect(cli(['--apply'], { env: { ...env, WE_REVIEW_JOB_TIMEOUT_MS: String(2 * hour) } }).run).not.toHaveBeenCalled();
  });
  const invalid = [
    ['wrong operation', r => { r.op = 'update-branch'; }], ['resume', r => { r.resumeOf = 'old'; }], ['settled', r => { r.settled = {}; }],
    ['wrong step', r => { r.pending.step = 'read'; }], ['wrong pending kind', r => { r.pending.kind = 'judge'; }],
    ['missing verdict', r => { delete r.verdict; }], ['send-back verdict', r => { r.verdict = 'send-back'; }], ['reject verdict', r => { r.verdict = 'reject'; }],
    ['idempotent', r => { r.effects[0].idempotent = true; }], ['zero unknown attempts', r => { r.effects[0].unknownAttempts = 0; }],
    ['fractional attempts', r => { r.effects[0].unknownAttempts = 1.5; }], ['unsafe attempts', r => { r.effects[0].unknownAttempts = 2 ** 53; }],
    ['to changes', r => { r.effects[0].payload.to = 'changes'; }], ['two pending swaps', r => { r.effects.push({ ...r.effects[0], key: 'another' }); }],
    ['head mismatch', r => { r.effects[0].payload.reviewedHead = H2; }], ['nonhex head', r => { r.effects[0].payload.reviewedHead = 'x'.repeat(40); }],
    ['invalid repo', r => { r.effects[0].payload.repo = 'bad/../repo'; }], ['fractional pr', r => { r.effects[0].payload.pr = 1.5; }],
    ['failed swap', r => { r.effects[0].status = 'failed'; }], ['missing time', r => { delete r.effects[0].lastAttemptAt; }],
    ['garbage time', r => { r.effects[0].lastAttemptAt = 'garbage'; }], ['missing pending', r => { r.pending = null; }],
  ];
  it.each(invalid)('refuses %s with zero runner calls', (_name, mutate) => {
    const r = clone(); mutate(r); put(r); expect(api.findStrandedSwaps([r], { now, quietMs: hour })).toEqual([]);
    expect(cli(['--apply']).run).not.toHaveBeenCalled();
  });
  it.each([null, REAL.effects[0].error, '--body-file=gone.md is unreadable (ENOENT)'])('T4b recorded error never excludes a strand (%s)', error => {
    const r = clone(); r.effects[0].error = error; expect(api.findStrandedSwaps([r], { now, quietMs: hour })).toHaveLength(1);
  });
  it('T5 normalizes uppercase heads before comparing and building argv', () => {
    const r = clone(); r.effects[0].payload.reviewedHead = H.toUpperCase(); r.findings.read.netBasis.rev = H.toUpperCase(); put(r);
    const out = cli(['--apply']); expect(out.rows[0].live).toBe(true); expect(out.run.mock.calls[0][1]).toContain(`--expected-head=${H}`);
  });
  it('T6 uses the latest group time for the fourteen day window; --pr bypasses it', () => {
    const a = another(7724, 15 * day), b = another(7724, 13 * day); b.id = b.id.replace('00000000', '10000000'); put(a); put(b);
    expect(cli().gh).toHaveBeenCalledOnce(); fs.unlinkSync(join(runsDir, b.id + '.json'));
    expect(cli().gh).not.toHaveBeenCalled(); expect(cli(['--pr=7724']).gh).toHaveBeenCalledOnce();
    put(another(77)); expect(cli(['--pr=7724']).gh).toHaveBeenCalledOnce();
  });
  it.each([25, 26])('T6 bounds distinct live reads for %i PRs and reports the cap', count => {
    for (let pr = 1; pr <= count; pr++) put(another(pr));
    const out = cli(['--apply']); expect(out.gh).toHaveBeenCalledTimes(25); expect(out.summary.notRead).toBe(count - 25);
    if (count === 26) expect(out.rows.find(r => r.pr === 26)).toMatchObject({ live: 'not-read', reason: 'cap' });
    expect(out.run).toHaveBeenCalledTimes(3);
  });
  it('T6 live selection is newest first with repo then pr ties; apply is run-id ordered', () => {
    put(another(9, 3 * hour)); put(another(10)); put(another(2));
    const out = cli(['--apply']); expect(out.gh.mock.calls.map(c => c[1][1].split('/').at(-1))).toEqual(['2', '10', '9']);
    expect(out.run.mock.calls.map(c => c[1].find(x => x.startsWith('--pr=')))).toEqual(['--pr=10', '--pr=2', '--pr=9']);
  });
  it.each([
    ['closed', () => JSON.stringify({ state: 'closed', head: { sha: H } }), false, 0],
    ['moved', () => live(H2), false, 0], ['missing head', () => '{}', 'unknown', 1],
    ['malformed JSON', () => 'broken', 'unknown', 1], ['unreadable', () => { throw Error('read denied'); }, 'unknown', 1],
  ])('live %s refuses action', (_name, gh, state, code) => {
    put(); const out = cli(['--apply'], { gh }); expect(out.rows[0].live).toBe(state); expect(out.summary.acted).toBe(0); expect(out.exitCode).toBe(code);
  });
  it('T11 a no-longer-pending record is not listed', () => { const r = clone(); r.effects[0].status = 'applied'; put(r); expect(cli(['--apply']).rows).toEqual([]); });
  it('bounds discovery: oversized, malformed and nonregular records refuse without touching PRs', () => {
    put(); const bad = another(1); fs.writeFileSync(join(runsDir, bad.id + '.json'), '{"review.label-swap":"pending"');
    fs.mkdirSync(join(runsDir, another(2).id + '.json'));
    const fd = fs.openSync(join(runsDir, another(3).id + '.json'), 'w'); fs.ftruncateSync(fd, 8 * 1024 * 1024 + 1); fs.closeSync(fd);
    const out = cli(['--apply']); expect(out.summary.unreadable).toBe(3); expect(out.summary.acted).toBe(0); expect(out.exitCode).toBe(1);
    expect(out.rows.filter(r => r.live === 'unreadable')).toHaveLength(3); expect(out.run).not.toHaveBeenCalled();
  });
  it('missing runs directory refuses with an operator-visible reason', () => {
    const out = cli(['--apply'], { env: {}, write: vi.fn(), root, now, runsDir: join(root, 'absent') });
    // Explicit CLI runs-dir wins over injected defaults; exercise the absent path in argv.
    const missing = api.runStrandedSwapCli([`--runs-dir=${join(root, 'absent')}`, '--apply'], { env, now, root, write: vi.fn(), gh: out.gh, run: out.run });
    expect(missing.exitCode).toBe(1); expect(missing.summary.reason).toMatch(/discovery-incomplete/); expect(out.run).not.toHaveBeenCalled();
  });
  it.each(['--wat', '--pr=0', '--pr=bad', '--pr=1\n', '--apply=false', '--pr=1 --apply', '--pr=1', '--runs-dir='])('invalid or repeated CLI input refuses: %s', arg => {
    const argv = arg === '--pr=1' ? [arg, arg] : [arg];
    expect(api.runStrandedSwapCli(argv, { env, now, root, write: vi.fn() }).exitCode).toBe(1);
  });
});

describe('audit regressions', () => {
  it.each(['zero unknown attempts', 'no accepted swap', 'in-flight effect'])('an active same-head peer with %s holds the update', shape => {
    put();
    const peer = clone(); peer.id = peer.id.replace('b1811bd4', 'f1811bd4');
    if (shape === 'zero unknown attempts') peer.effects[0].unknownAttempts = 0;
    if (shape === 'no accepted swap') { peer.pending.step = 'judge'; peer.effects = []; peer.verdict = null; }
    if (shape === 'in-flight effect') { peer.pending = null; peer.effects[0].status = 'in-flight'; }
    put(peer);
    expect(api.findStrandedSwaps([clone(), peer], { now, quietMs: hour })).toEqual([]);
    const out = cli(['--apply']);
    expect(out.summary.acted).toBe(0); expect(out.run).not.toHaveBeenCalled();
  });
  it('a terminal peer does not hold an abandoned strand', () => {
    put(); const peer = clone(); peer.id = peer.id.replace('b1811bd4', 'f1811bd4');
    peer.pending = null; peer.effects = []; put(peer);
    expect(cli(['--apply']).run).toHaveBeenCalledOnce();
  });
  it.each(['head', 'repo', 'pr'])('an active peer on a different %s does not hold the strand', field => {
    put(); const peer = clone(); peer.id = peer.id.replace('b1811bd4', 'f1811bd4');
    peer.effects[0].unknownAttempts = 0;
    if (field === 'head') { peer.findings.read.netBasis.rev = H2; peer.effects[0].payload.reviewedHead = H2; }
    if (field === 'repo') { peer.input.repo = 'fixture/other'; peer.effects[0].payload.repo = peer.input.repo; }
    if (field === 'pr') { peer.input.pr = 9; peer.effects[0].payload.pr = 9; }
    put(peer); expect(cli(['--apply']).run).toHaveBeenCalledOnce();
  });
  it.each(['recent', 'malformed', 'null'])('a %s resume timestamp refuses abandonment despite an old attempt', shape => {
    const run = clone();
    run.resumedAt = shape === 'recent' ? new Date(now - hour + 1).toISOString() : shape === 'null' ? null : 'garbage';
    put(run);
    expect(api.findStrandedSwaps([run], { now, quietMs: hour })).toEqual([]);
    const out = cli(['--apply']); expect(out.summary.acted).toBe(0); expect(out.run).not.toHaveBeenCalled();
  });
  it('quietness starts at the later of resume and attempt, including the exact boundary', () => {
    const run = clone(); run.resumedAt = new Date(now - hour).toISOString();
    expect(api.findStrandedSwaps([run], { now, quietMs: hour })).toHaveLength(1);
    expect(api.findStrandedSwaps([run], { now: now - 1, quietMs: hour })).toEqual([]);
    run.resumedAt = new Date(now - 3 * hour).toISOString();
    expect(api.findStrandedSwaps([run], { now, quietMs: 2 * hour })).toHaveLength(1);
  });
  it('a later record write holds the update despite old attempt and resume timestamps', () => {
    const run = clone(); run.resumedAt = new Date(now - 3 * hour).toISOString(); put(run);
    fs.utimesSync(join(runsDir, run.id + '.json'), new Date(now - 1), new Date(now - 1));
    const out = cli(['--apply']); expect(out.summary.acted).toBe(0); expect(out.run).not.toHaveBeenCalled();
  });
  it.each(['truncated', 'empty', 'corrupt shape'])('a %s same-head record without prefilter tokens blocks apply', shape => {
    put(); const peer = clone(); peer.id = peer.id.replace('b1811bd4', 'f1811bd4');
    const prefix = JSON.stringify({ v: 1, id: peer.id, op: peer.op, input: peer.input, findings: peer.findings });
    fs.writeFileSync(join(runsDir, peer.id + '.json'), shape === 'empty' ? '' : shape === 'truncated' ? prefix.slice(0, -1) : prefix);
    const out = cli(['--apply']);
    expect(out.exitCode).toBe(1); expect(out.summary).toMatchObject({ unreadable: 1, acted: 0 });
    expect(out.summary.reason).toMatch(/discovery-incomplete/);
    expect(out.rows).toContainEqual(expect.objectContaining({ file: peer.id + '.json', live: 'unreadable', action: 'hold' }));
    expect(out.gh).not.toHaveBeenCalled(); expect(out.run).not.toHaveBeenCalled();
  });
  it.each(['repo', 'pr'])('an effect whose %s differs from run.input is refused', field => {
    const run = clone(); run.effects[0].payload[field] = field === 'repo' ? 'fixture/other' : 9; put(run);
    expect(api.findStrandedSwaps([run], { now, quietMs: hour })).toEqual([]);
    const out = cli(['--apply']); expect(out.summary.acted).toBe(0); expect(out.run).not.toHaveBeenCalled();
  });
});

// Serialized production result shapes from the prep's daemon-events.jsonl references.
const RESULTS = {
  updated: { ok: true, pr: 6949, actor: 'fixture-operator', reason: 'live proof of update-branch op: behind main by 2', beforeHead: 'f24b6d9812ca368b095554748707a4962d60a281', afterHead: 'ff384314b5bdfb148013544b2c35ebc6c85ee09a', behindBefore: 3, behindAfter: 0, status: 'updated' },
  current: { ok: true, pr: 6949, actor: 'fixture-operator', reason: 'live proof of update-branch op: behind main by 2', beforeHead: 'f24b6d9812ca368b095554748707a4962d60a281', afterHead: 'f24b6d9812ca368b095554748707a4962d60a281', behindBefore: 0, behindAfter: 0, status: 'already-up-to-date' },
  closed: { ok: false, pr: 1, actor: 'fixture-operator', reason: 'x', beforeHead: '2f9efc478ccb551687a2228bcc16895888275624', afterHead: '2f9efc478ccb551687a2228bcc16895888275624', behindBefore: null, behindAfter: null, refused: true, status: 'not-open' },
  conflict: {"ok":false,"pr":7160,"actor":"fixture-operator","reason":"babysit-1920: resolve conflict with main on stuck review:human PR","beforeHead":"f2bb46f4fbf6796b1a94e60496564c9115833105","afterHead":"f2bb46f4fbf6796b1a94e60496564c9115833105","behindBefore":92,"behindAfter":92,"refused":true,"status":"conflict","conflicts":[".github/workflows/ci-self.yml",".github/workflows/ci.yml","agent-memory-src/feedback-no-local-paths-committed.md","backlog/6080-shrink-the-host-local-path-baseline-to-zero.md","backlog/8597-lane-pool-2924-containment-probe-fails-inside-agent-shells-d.md","backlog/8598-lane-pool-auto-pick-keeps-choosing-lanes-with-unpushed-work.md","backlog/8599-operator-override-store-does-not-authenticate-the-writer.md","backlog/8600-fail-open-guard-code-in-ci-heal-reserve-dispatch-throttle-re.md","backlog/x48yat4-harden-ci-evidence-gates-left-from-pr-7160-audit-f1-f3-f7.md","docs/agent/settings-registry.md","docs/agent/testing.md","scripts/__tests__/fixtures/complete-check-read-fixture.mjs","scripts/__tests__/fixtures/merge-ai-prs-fake-ports.mjs","scripts/__tests__/gate-entrypoint-integration.test.mjs","scripts/__tests__/merge-ai-prs-check-read-fixture.test.mjs","scripts/__tests__/merge-ai-prs-merge-failure-isolation.test.mjs","scripts/__tests__/merge-ai-prs-merge-queue-hook-wiring.test.mjs","scripts/__tests__/merge-ai-prs-prestage.test.mjs","scripts/__tests__/merge-ai-prs-queue-blocked-relief.test.mjs","scripts/__tests__/merge-ai-prs-red-main-hold-wiring.test.mjs","scripts/__tests__/merge-ai-prs-stuck-unknown-mergeability.test.mjs","scripts/__tests__/merge-ai-prs.test.mjs","scripts/__tests__/review-set-label.clear-human-closes-confirm-runs.test.mjs","scripts/check-standards.mjs","scripts/ci/__tests__/ci-self-workflow.test.mjs","scripts/ci/test-timings.json","scripts/conveyor/__tests__/advisory-label-sweep.test.mjs","scripts/conveyor/__tests__/await-verify-pass-push-before-gate.test.mjs","scripts/conveyor/__tests__/ci-heal-escalation-mark.test.mjs","scripts/conveyor/__tests__/ci-heal-mark.test.mjs","scripts/conveyor/__tests__/ci-heal-verdict-recheck.test.mjs","scripts/conveyor/__tests__/decide.test.mjs","scripts/conveyor/__tests__/fix-takeover.test.mjs","scripts/conveyor/__tests__/fixtures/pr-ownership/pr-5157-before-ci-heal.json","scripts/conveyor/__tests__/fixtures/pr-ownership/pr-5157-ci-heal-escalated.json","scripts/conveyor/__tests__/fixtures/pr-ownership/pr-5172-unlabeled-red.json","scripts/conveyor/__tests__/gate-hold-advisory.test.mjs","scripts/conveyor/__tests__/helpers/fake-gh-shim.mjs","scripts/conveyor/__tests__/helpers/fake-gh.mjs","scripts/conveyor/__tests__/infra-blocked.test.mjs","scripts/conveyor/__tests__/main-red-incident-drill.test.mjs","scripts/conveyor/__tests__/mechanical-rebase-rounds.test.mjs","scripts/conveyor/__tests__/mechanical-round-cap.test.mjs","scripts/conveyor/__tests__/nightly-coroner-job.test.mjs","scripts/conveyor/__tests__/parked-pr-conflict-watch.test.mjs","scripts/conveyor/__tests__/planner-fact-cache.test.mjs","scripts/conveyor/__tests__/pr-file-test-helpers.mjs","scripts/conveyor/__tests__/pr-ownership-rules.test.mjs","scripts/conveyor/__tests__/pr-status-label.test.mjs","scripts/conveyor/__tests__/rearm-wake-round-cap.test.mjs","scripts/conveyor/__tests__/reconcile-core-exhaustion-notes.test.mjs","scripts/conveyor/__tests__/reconcile-core-push-rearms-review.test.mjs","scripts/conveyor/__tests__/reconcile-core.test.mjs","scripts/conveyor/__tests__/reconcile-pass-required-checks.test.mjs","scripts/conveyor/__tests__/reconcile-pass.test.mjs","scripts/conveyor/__tests__/reconcile-round-grants.test.mjs","scripts/conveyor/__tests__/referral-hold-auto-resolve.test.mjs","scripts/conveyor/__tests__/resource-sampler-job.test.mjs","scripts/conveyor/__tests__/review-churn.test.mjs","scripts/conveyor/__tests__/review-early-start.test.mjs","scripts/conveyor/__tests__/review-hold-ledger-shadow.test.mjs","scripts/conveyor/__tests__/review-referral-hold.test.mjs","scripts/conveyor/__tests__/review-resume-4271.test.mjs","scripts/conveyor/__tests__/review-timing-dispatch.test.mjs","scripts/conveyor/__tests__/scope-bloat.test.mjs","scripts/conveyor/__tests__/sim-environment.test.mjs","scripts/conveyor/__tests__/sim/environment.mjs","scripts/conveyor/__tests__/takeover-budget.test.mjs","scripts/conveyor/__tests__/takeover-review.test.mjs","scripts/conveyor/__tests__/verify-dispatch.test.mjs","scripts/conveyor/__tests__/verify-gate-job.test.mjs","scripts/conveyor/advisory-label-sweep.mjs","scripts/conveyor/ci-heal-escalation-mark.mjs","scripts/conveyor/ci-heal-verdict-recheck.mjs","scripts/conveyor/health-smells/__tests__/review-label-missing.test.mjs","scripts/conveyor/infra-blocked.mjs","scripts/conveyor/parked-pr-conflict-watch.mjs","scripts/conveyor/reconcile-core.mjs","scripts/conveyor/reconcile-pass.mjs","scripts/conveyor/soak/breaks/build-daemon-retry-blocks-tick-on-slow-ci-wait.mjs","scripts/conveyor/soak/breaks/fix-end-rearms-review.mjs","scripts/conveyor/soak/breaks/green-lane-pr-without-review-label-in-limbo.mjs","scripts/conveyor/soak/breaks/merge-gate-candidacy-hold-read-as-red-ci.mjs","scripts/conveyor/soak/breaks/needs-human-codeql-retirement.mjs","scripts/conveyor/soak/breaks/non-human-referral-hold-never-resumes.mjs","scripts/conveyor/soak/breaks/parked-watch-skips-draft-withdrawn.mjs","scripts/conveyor/soak/breaks/parked-watch-skips-draft-withdrawn.soak.test.mjs","scripts/conveyor/soak/breaks/rearm-wakes-exhaust-real-fix-cap.mjs","scripts/conveyor/soak/breaks/red-team-never-started-on-reviewed-head.mjs","scripts/conveyor/soak/breaks/red-team-writer-no-app-token-orphan-hold.mjs","scripts/conveyor/soak/breaks/red-team-writer-no-app-token-orphan-hold.soak.test.mjs","scripts/conveyor/soak/breaks/required-admission-gates-deadlock-review.mjs","scripts/conveyor/soak/breaks/review-churn-never-skips-changed-code.mjs","scripts/conveyor/soak/breaks/review-ci-ignores-incomplete-rows.mjs","scripts/conveyor/soak/breaks/review-ci-ignores-incomplete-rows.soak.test.mjs","scripts/conveyor/soak/breaks/review-fast-checks-strand-sibling-repos.mjs","scripts/conveyor/soak/breaks/review-held-pr-redispatched-by-advisory-fix-branch.mjs","scripts/conveyor/soak/breaks/review-hold-red-draft-deadlock.mjs","scripts/conveyor/soak/breaks/review-hold-strands-advisory-fixer.mjs","scripts/conveyor/soak/breaks/review-timing-optional-red-drops-reviewer-liveness.mjs"],"detail":"Conflict: candidate PR files only (first 100); inspect the full PR diff manually to resolve conflicts."},
  unconfirmed: { ok: false, pr: 7170, actor: 'fixture-operator', reason: 'babysit-1920: merge main into stuck review:human PR', beforeHead: '1670b08fc52d87ba88a84873cfac45c282b738ce', afterHead: null, behindBefore: 285, behindAfter: null, status: 'unconfirmed', detail: 'Accepted; if no new head is observed after two reads, inspect the PR before retrying.' },
};
describe('T7 bounded update-branch result handling', () => {
  const cases = [
    ['updated continues', RESULTS.updated, null, 0, true], ['up-to-date continues', RESULTS.current, null, 0, false],
    ['not-open thrown result continues', RESULTS.closed, {}, 0, false], ['conflict stops', RESULTS.conflict, {}, 1, false],
    ['unconfirmed stops', RESULTS.unconfirmed, {}, 1, false], ['updated without movement stops', { ...updated(), afterHead: H }, null, 1, false],
    ['invalid afterHead stops', { ...updated(), afterHead: 'bad' }, null, 1, false],
    ['exit one with ok true stops', updated(), {}, 1, false], ['exit zero with ok false stops', RESULTS.closed, null, 1, false],
    ['different pr stops', { ...updated(), pr: 7 }, null, 1, false], ['unexpected success stops', { ...updated(), status: 'other' }, null, 1, false],
    ['missing refusal stops', { ok: false, status: 'head-moved', pr: 7724 }, {}, 1, false],
    ['non-JSON last line stops', 'progress\nnot JSON', null, 1, false], ['empty stdout stops', '', null, 1, false],
    ['timeout stops', RESULTS.closed, { code: 'ETIMEDOUT' }, 1, false], ['signal stops', RESULTS.closed, { signal: 'SIGTERM' }, 1, false],
    ['spawn failure stops', RESULTS.closed, { status: undefined, code: 'ENOENT' }, 1, false],
    ['null result stops', 'null', null, 1, false], ['array result stops', '[]', null, 1, false],
  ];
  it.each(cases)('%s', (_name, result, error, exitCode, moved) => {
    const pr = _name === 'different pr stops' ? 7724 : result?.pr ?? 7724;
    const a = another(pr); a.id = 'review-pr-00000000-0000-0000-0000-000000000000'; put(a);
    const b = another(pr + 10000); b.id = 'review-pr-10000000-0000-0000-0000-000000000000'; put(b);
    let calls = 0;
    const run = vi.fn(() => { if (calls++ > 0) return JSON.stringify(updated(b.input.pr));
      const stdout = typeof result === 'string' ? result : 'progress\n' + JSON.stringify(result) + '\n\n';
      if (error !== null) throw Object.assign(Error('operation exit'), { status: 1, stdout }, error);
      return stdout;
    });
    const out = cli(['--apply'], { run }); expect(out.exitCode).toBe(exitCode);
    expect(run).toHaveBeenCalledTimes(exitCode === 1 ? 1 : 2); expect(out.rows[0].moved).toBe(moved);
    if (exitCode === 1) expect(out.rows[1]).toMatchObject({ action: 'hold', reason: 'operation-stopped' });
  });
  it('head-moved refusal from the real operation builder continues after exit one', async () => {
    const { runUpdateBranch } = await import('../update-branch.mjs');
    const result = await runUpdateBranch({ pr: 7724, repo: REAL.input.repo, reason: 'fixture', 'expected-head': H },
      { actor: () => 'fixture', readPr: () => ({ state: 'open', head: { sha: H2 }, base: { ref: 'main' } }), append: () => true });
    expect(result).toMatchObject({ ok: false, refused: true, status: 'head-moved' });
    put(); put(another(9)); const run = vi.fn().mockImplementationOnce(() => { throw throwing(result); }).mockImplementation(() => JSON.stringify(updated(9)));
    expect(cli(['--apply'], { run }).exitCode).toBe(0); expect(run).toHaveBeenCalledTimes(2);
  });
  it('T11 three up-to-date candidates report acted three and moved zero', () => {
    for (const pr of [1, 2, 3]) put(another(pr));
    const out = cli(['--apply'], { run: (_file, args) => JSON.stringify({ ok: true, pr: Number(args.find(a => a.startsWith('--pr=')).slice(5)), status: 'already-up-to-date' }) });
    expect(out.summary).toMatchObject({ acted: 3, moved: 0 }); expect(out.exitCode).toBe(0);
  });
  it('T11 three already-up-to-date invocations count actions but no moves', () => {
    put();
    for (let i = 0; i < 3; i++) {
      const out = cli(['--apply'], { run: () => JSON.stringify({ ok: true, pr: 7724, status: 'already-up-to-date' }) });
      expect(out.summary).toMatchObject({ acted: 1, moved: 0 }); expect(out.exitCode).toBe(0);
    }
  });
});

function evidence(head, run = clone()) {
  const probeDir = fs.mkdtempSync(join(root, 'gate-probe-'));
  const path = join(probeDir, run.id + '.json');
  fs.writeFileSync(path, JSON.stringify(run)); fs.utimesSync(path, new Date(now - hour), new Date(now - hour));
  return drain.readDrainRedTeamEvidence({ repo: REAL.input.repo, pr: 7724, head, runsDir: probeDir,
    env: { ...env, WE_SHARED_RUNS_DIR: probeDir, OPERATION_RUNS_DIR: probeDir }, now,
    readScorecards: () => [], isAlive: () => false, readPidStart: () => 'fixture-start', host: 'fixture-host', namespace: 'fixture-namespace' });
}
describe('existing gate, dispatch, carry and resume boundaries', () => {
  it('T8 only an accepted unfinished review stops holding when the live head moves', () => {
    expect(evidence(H)).toMatchObject({ ok: false, reason: 'review-unfinished' });
    expect(evidence(H2)).toEqual({ loopPayload: null, inFlight: false, scheduled: false, recorded: false,
      seatRecorded: false, completedRecorded: false, failedSeatCount: 0 });
    const rejected = clone(); rejected.verdict = { verdict: 'send-back' };
    expect(evidence(H2, rejected)).toMatchObject({ ok: false, reason: 'review-unfinished' });
  });
  it('T9a dispatch plans review on H2 with no result on H2 and a stranded H record', () => {
    put(); const read = () => evidence(H2);
    const rows = planner.planRedTeamOnSkip({ repo: REAL.input.repo, now, env, refusals: [{ kind: 'already-reviewed-head', prNumber: 7724 }],
      rawPrs: [{ number: 7724, headRefOid: H2, comments: [], labels: ['review:accepted'], reviews: [] }],
      readEvidence: read, readStatus: () => null, readSeal: null, readCarry: () => null,
      headNeverReviewed: key => planner.headNeverReviewedFromRuns({ ...key, env, runsDir }),
      readReviewRuns: () => [clone()], setting: { enabled: true, retryCooldownMin: 0 }, lastDispatch: new Map() });
    expect(rows).toEqual([expect.objectContaining({ action: 'review' })]);
  });
  it.each([false, true])('T9b/c run records alone never carry; trusted published accept=%s', published => {
    put(); vi.spyOn(dispatch, 'planReviewDispatch').mockReturnValue({ pr: 7724, repo: REAL.input.repo, laneRepo: root, sessionSlug: 'fixture-review' });
    const trusted = body => ({ author: { login: 'fixture-bot' }, body });
    const clear = `<!-- we:red-team-advisory pr=7724 rev=${H} -->\nRed team not required on this head: not owed (stored review)`;
    const { redTeamGateMarker, redTeamResultId, parseRedTeamComment } = plannerGate;
    const comments = published ? [trusted(`<!-- reviewed-sha: ${H} -->`), trusted(clear), trusted(redTeamGateMarker(7724, H, 'card-queued', redTeamResultId(parseRedTeamComment(clear))))] : [];
    const io = { root, now: () => now, claim: () => ({ ok: true }), unclaim: vi.fn(), report: vi.fn(), log: vi.fn(),
      readPrevCompletion: () => null, newActorId: () => 'fixture-actor', prepareLane: () => ({ head: H2 }),
      acquireLane: () => ({ lanePath: join(root, 'lane') }), updateRecord: vi.fn(), releaseLane: vi.fn(),
      liveHead: () => H2, carryAcrossRebaseSetting: () => ({ value: 'on', source: 'fixture' }),
      readCarryEvidence: () => ({ headSha: H2, comments, reviews: [], labels: ['review:accepted'] }),
      contributionPatchId: () => 'c'.repeat(40), restampVerdict: vi.fn(() => ({ ok: true })), postCarryComment: vi.fn(),
      publishCarriedCheck: () => ({ ok: true }), markCarriedCheckOwed: vi.fn(),
      runLoop: vi.fn(() => ({ status: 0, stdout: JSON.stringify({ stopped: 'complete', verdict: { verdict: 'accept', loop: { outcome: 'converged' } } }) })),
      runExtraSeats: vi.fn(), runRedTeam: vi.fn(), startSpeculativeRedTeam: vi.fn(), redTeamStatus: vi.fn() };
    const out = reviewJob.runReviewJob({ pr: 7724, repo: REAL.input.repo, expectedHead: H2, loopTimeoutMs: hour }, io);
    if (published) { expect(out).toMatchObject({ outcome: 'carried', fromSha: H, headSha: H2 }); expect(io.runLoop).not.toHaveBeenCalled(); expect(io.postCarryComment).toHaveBeenCalledOnce(); }
    else { expect(out.outcome).not.toBe('carried'); expect(io.runLoop).toHaveBeenCalledOnce(); expect(io.postCarryComment).not.toHaveBeenCalled(); }
  });
  it('T10 resume proof is false for the faithful UNKNOWN/ENOENT, false for null, true for a body-file refusal', () => {
    const sinks = labelIo.createReviewPrSinks({ root, cwd: root, env, tmpDir: join(base, 'tmp'), now: () => now, runStore: { read: () => clone() } });
    const proof = sinks['review.label-swap'].provablyNotApplied;
    expect(proof(REAL.effects[0])).toBe(false); expect(proof({ error: null })).toBe(false);
    expect(proof({ error: 'review-set-label.mjs failed and its outcome is UNKNOWN: --body-file=gone.md is unreadable (ENOENT: no such file)' })).toBe(true);
  });
  it.each([H2, null])('T10 a resumed label swap refuses moved or unreadable live head (%s)', async head => {
    const runner = vi.fn(() => { throw Error('publication forbidden'); });
    const sinks = labelIo.createReviewPrSinks({ root, cwd: root, env, tmpDir: join(base, 'tmp'), now: () => now,
      runStore: { read: () => clone() }, readPublishHead: () => head, publishGate: () => ({ allowed: true, headSha: head }), runNode: runner });
    await expect(sinks['review.label-swap'](REAL.effects[0].payload, { key: REAL.effects[0].key, runId: REAL.id }))
      .rejects.toThrow(/review void: (head moved|live head unreadable)/);
    expect(runner).not.toHaveBeenCalled();
  });
});
let plannerGate;
beforeAll(async () => { plannerGate = await import('../../lib/red-team-gate.mjs'); });

describe('protected state', () => {
  function snapshot(dir) {
    return fs.readdirSync(dir).sort().map(name => {
      const path = join(dir, name), bytes = fs.readFileSync(path);
      return [name, fs.statSync(path).size, createHash('sha256').update(bytes).digest('hex')];
    });
  }
  it.each([false, true])('real read-only throttle confines all writes, leaves runs byte-identical (apply=%s)', apply => {
    put(); const before = snapshot(runsDir);
    fs.writeFileSync(join(base, 'bin', 'gh'), '#!' + process.execPath + '\nprocess.stdout.write(' + JSON.stringify(live(H)) + ');\n', { mode: 0o755 });
    const executor = vi.spyOn(effects, 'applyPendingEffects'); const resolver = vi.spyOn(effects, 'resolveInFlight');
    const sinks = vi.spyOn(labelIo, 'createReviewPrSinks');
    const run = vi.fn(() => JSON.stringify(updated()));
    guard.allowedWrites = ['throttle', 'home', 'tmp'].map(name => join(base, name)); guard.writes = []; guard.gh = true;
    const out = api.runStrandedSwapCli([`--runs-dir=${runsDir}`, ...(apply ? ['--apply'] : [])],
      { env: { ...env, PATH: join(base, 'bin') }, now, root, run, write: vi.fn() });
    expect(out.exitCode).toBe(0); expect(out.summary.live).toBe(1); expect(run).toHaveBeenCalledTimes(apply ? 1 : 0);
    expect(guard.writes.some(w => w.path?.startsWith(join(base, 'throttle') + '/'))).toBe(true);
    expect(snapshot(runsDir)).toEqual(before); expect(sinks).not.toHaveBeenCalled(); expect(executor).not.toHaveBeenCalled(); expect(resolver).not.toHaveBeenCalled();
  });
  it('labels never influence a plan', () => {
    put(); const a = cli([], { gh: () => JSON.stringify({ state: 'open', head: { sha: H }, labels: [] }) });
    const b = cli([], { gh: () => JSON.stringify({ state: 'open', head: { sha: H }, labels: [{ name: 'review:accepted' }] }) });
    expect(a.rows).toEqual(b.rows);
  });
});
