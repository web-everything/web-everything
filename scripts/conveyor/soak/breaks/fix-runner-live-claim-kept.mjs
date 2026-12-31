/** Replay the double launch and stale-lane infra refusals, using only scratch claims and our own child. */
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(import.meta.url), '../../../../..');
const CLAIMS = 'scripts/conveyor/fix-dispatch-claim.mjs';
const DISPATCH = 'scripts/conveyor/reconcile-fix-dispatch.mjs';
const RUNNER = 'scripts/operations/fix-run.mjs';

// Serialized into an isolated subprocess: the real modules, neutral settings, private HOME and cwd.
const REPLAY = `async function replay() {
  const { appendFileSync, readFileSync, writeFileSync } = await import('node:fs');
  const { once } = await import('node:events');
  const { hostname } = await import('node:os');
  const { join } = await import('node:path');
  const { pathToFileURL } = await import('node:url');
  const root = process.cwd();
  const imp = rel => import(pathToFileURL(join(root, rel)).href);
  const claims = await imp('scripts/conveyor/fix-dispatch-claim.mjs');
  const { dispatchFix } = await imp('scripts/conveyor/reconcile-fix-dispatch.mjs');
  const { runFixCli } = await imp('scripts/operations/fix-run.mjs');
  const { appendFixLoopRow } = await imp('scripts/conveyor/fix-loop-ledger.mjs');
  const { spawnKeepAlive } = await imp('scripts/lib/test-keepalive.mjs');
  const { lockDirFor } = await imp('scripts/readiness/file-locks.mjs');
  const { pidIdentity } = await imp('scripts/lib/pid-alive.mjs');
  const now = Date.parse('2026-12-02T23:12:52Z');
  const host = hostname();
  const owner = \`\${host}:\${process.pid}\`;
  const head = 'a'.repeat(40), moved = 'b'.repeat(40);
  const pr = 999001, session = \`fix-\${pr}\`, ref = 'lane/soak-repair';
  const lockRoot = join(process.env.WE_COORDINATION_ROOT, 'fix-dispatch-claims');
  const key = { repo: 'we', pr, kind: 'fix', lockRoot };
  const claimPath = join(lockDirFor(lockRoot, claims.fixDispatchResource(key)), 'lock.json');
  const bytes = () => readFileSync(claimPath, 'utf8');
  const violations = [], evidence = [];
  const require = (ok, reason) => { if (!ok) throw new Error(reason); };
  const check = (ok, reason) => { if (!ok) violations.push(reason); };
  const unexpected = name => () => { throw new Error(\`unexpected \${name}\`); };
  const child = spawnKeepAlive({ cwd: root, env: process.env, anchorPid: process.pid, maxLifetimeMs: 15_000 });
  try {
    await once(child, 'spawn');
    // Only probe the child this fixture owns. Identity IO is injected; no host ps/pgrep scan.
    const alive = pid => {
      require(pid === child.pid, 'liveness probe escaped the fixture runner');
      process.kill(pid, 0);
      return true;
    };
    const identity = pid => {
      require(pid === child.pid, 'identity probe escaped the fixture runner');
      return { alive: true };
    };
    alive(child.pid);
    const launches = [];
    const stamp = args => {
      require(claims.stampBorrowedRunnerPid({ ...args, lockRoot, nowIso: new Date(now).toISOString(),
        runnerStart: 'fixture-child-start', runnerArgv: 'fixture-child' }), 'runner stamp failed');
    };
    const io = {
      root, home: root, repo: 'we', claimRoot: lockRoot, claimOwner: owner,
      readFixClaim: () => null, readOwner: () => 'ours',
      // Old dispatchFix has no such seam; it exercises its original reentrant claim path.
      readLiveRunner: args => claims.readLiveFixRunner({ ...args, claimRoot: lockRoot,
        thisHost: host, alive, identity, nowMs: now }),
      acquireClaim: args => claims.acquireFixDispatchClaim({ ...args, pid: process.pid, host, nowMs: now }),
      readBrief: () => '{{PR_NUM}} {{LANE_REF}} {{LANE}} {{SCOPE}} {{SESSION_SLUG}}',
      checkoutExists: () => true, readPackageJson: () => ({ scripts: { verify: 'fixture-verify' } }),
      executorDecision: { executor: 'codex', mode: 'direct', policyRoute: { provider: 'codex' } },
      fixSettings: { strongerModelFromRound: 0 }, loadLadder: () => null, readHistoryInputs: () => null,
      readPushHold: () => null, postNotice: () => {}, stampExecutor: () => {}, wrapFix: false,
      spawnAgent: unexpected('Claude launch'),
      spawnBorrowed: () => { launches.push({ kind: 'fix', pr }); return \`pid:\${child.pid}\`; },
      stampRunner: stamp,
      writeBorrowedPrompt: () => {
        const file = join(root, 'brief.md');
        writeFileSync(file, 'Repair the fixture finding.');
        return file;
      },
    };
    const planned = { pr, itemNum: '580', lane: 91, laneRef: ref,
      scope: ['we:scripts/fixture.mjs'], headRefOid: head, labels: ['review:changes'] };
    const first = dispatchFix(planned, io);
    require(!first.held && launches.length === 1, 'initial dispatch did not launch exactly once');
    require(claims.readFixDispatchClaim(key)?.meta?.runnerPid === child.pid, 'initial dispatch did not stamp its runner');
    const before = bytes();
    const second = dispatchFix(planned, io);
    check(second.held === true && second.reason === 'fix-runner-live', 'live-runner-refusal: second dispatch was not held as fix-runner-live');
    check(launches.length === 1, 'one-launch: a second dispatch row appeared while the runner was alive');
    check(bytes() === before, 'live-claim-unchanged: second dispatch rewrote the live claim');
    evidence.push(\`live runner: second=\${second.reason ?? 'launched'}, dispatch rows=\${launches.length}\`);

    // Drive real settle and the DEFAULT release wrapper, including its pid/host stamp.
    // Keep the PR read at the old head while lane acquisition reports a newer head:
    // this reaches the original failed/infra refusal rather than the superseded exit.
    const lane = join(root, 'lane-91'), holder = 'soak-lane-holder';
    const control = join(root, 'control.jsonl');
    writeFileSync(control, JSON.stringify([{ pr: 999002, row: 9708 }, { pr: 999002, row: 9709 }]));
    const controlBefore = readFileSync(control, 'utf8');
    const rows = [], errors = [];
    for (const rowId of [9707, 9710, 9711]) {
      // Each historical refusal independently faces another live runner's claim.
      require(claims.acquireFixDispatchClaim({ ...key, owner, pid: process.pid, host, nowMs: now }).ok,
        'replay claim acquisition failed');
      stamp({ ...key, owner, pid: child.pid });
      const claimBefore = bytes();
      const run = (cmd, args, opts) => {
        require([root, lane].includes(opts?.cwd), 'external call escaped scratch cwd');
        if (cmd === 'gh' && args[0] === 'pr' && args[1] === 'view') {
          return JSON.stringify({ title: 'Fixture repair', body: 'Fixture', headRefOid: head });
        }
        if (cmd === 'node' && args.includes('acquire')) return JSON.stringify({ path: lane, holder });
        if (cmd === 'node' && args.includes('release')) return '';
        if (cmd === 'git' && args.includes('rev-parse')) return moved;
        if (cmd === 'git' && (args.includes('config') || args.includes('status'))) return '';
        throw new Error('unexpected external call in stale-lane replay');
      };
      const result = await runFixCli([\`--pr=\${pr}\`, \`--session=\${session}\`, \`--ref=\${ref}\`,
        \`--prompt-file=\${join(root, 'brief.md')}\`, '--provider=codex', '--claim-repo=we',
        '--repo=fixture/fixture'], {
        run, weRoot: root, readPrompt: () => 'Repair the fixture finding.', removePrompt: () => {},
        readPrText: async () => ({ title: 'Fixture repair', body: 'Fixture', comments: [] }),
        readComments: async () => [{ author: { login: 'web-everything', type: 'Bot', id: 332649731 }, body: '🔁 review — changes requested\\nRepair the fixture.' }],
        readNoCodeSnapshot: unexpected('no-code read'), loadFixItem: unexpected('item read'),
        timingPolicy: { pushAfterCi: false }, clock: () => now, sleep: unexpected('CI wait'),
        readRequired: unexpected('required check read'), readChecks: unexpected('check read'),
        createRunId: () => \`fixture-\${rowId}\`, heartbeatMs: 0,
        readLease: () => ({ holder }), renewLease: unexpected('lease renewal'),
        resolveProvider: unexpected('agent launch'),
        pendingRearm: { read: () => null, write: unexpected('pending rearm write'), clear: unexpected('pending rearm clear') },
        appendLoopRow: row => { rows.push(row); appendFixLoopRow(row, { now }); },
        recordOutcome: row => appendFileSync(join(root, 'outcomes.jsonl'), \`\${JSON.stringify(row)}\\n\`),
        recordRouted: () => ({}), recordPush: unexpected('push'),
        persistEvidence: unexpected('evidence write'), fileExists: () => false, readFile: () => null,
        write: () => {}, writeErr: message => errors.push(message),
      });
      require(result.code === 1, 'stale-lane replay did not refuse the run');
      const row = rows.at(-1);
      require(row?.outcome === 'failed' && row.infra === true && row.head === head
        && row.reason.includes(\`lane-91 at \${moved.slice(0, 9)}, not PR head \${head.slice(0, 9)}\`)
        && row.reason.includes('refusing to start the agent'), 'stale-lane failed/infra row was not reproduced');
      const kept = claims.readFixDispatchClaim(key)?.meta?.runnerPid === child.pid;
      check(kept && bytes() === claimBefore, \`claim-kept-\${rowId}: stale-head infra refusal released or rewrote another live runner's claim\`);
      evidence.push(\`stale-lane row \${rowId}: failed, infra=true, live claim \${kept ? 'kept' : 'released'}\`);
      alive(child.pid);
    }
    require(rows.length === 3 && errors.length === 3
      && errors.every(message => message.startsWith(\`fix-run: PR #\${pr} FAILED: fix-run: lane-91 at \`)
        && message.includes('refusing to start the agent')), 'stale-lane replay had missing rows or unexpected settlement errors');
    require(readFileSync(process.env.WE_FIX_LOOP_LEDGER, 'utf8').trim().split('\\n').length === 3, 'ledger did not persist all refusal rows');
    require(readFileSync(control, 'utf8') === controlBefore, 'unrelated control rows changed');

    // Failed best-effort stamps must not let a recycled PID hold both dispatch kinds forever.
    // Freeze a legacy claim's birth bound even when the first ps snapshot is unreadable.
    for (const kind of ['fix', 'ci-heal']) {
      const legacyKey = { ...key, pr: 999003, kind };
      require(claims.acquireFixDispatchClaim({ ...legacyKey, owner, pid: process.pid, host, nowMs: now }).ok,
        'legacy claim acquisition failed');
      require(claims.stampBorrowedRunnerPid({ ...legacyKey, owner, pid: child.pid,
        identityOf: () => null, nowIso: new Date(now).toISOString() }), 'legacy runner stamp failed');
      const path = join(lockDirFor(lockRoot, claims.fixDispatchResource(legacyKey)), 'lock.json');
      const legacy = JSON.parse(readFileSync(path, 'utf8'));
      delete legacy.meta.runnerStampedAt;
      writeFileSync(path, JSON.stringify(legacy));
      const sweepIo = { lockRoot, thisHost: host, alive, listAgentsAll: () => [],
        awaitingVerifyFor: null, hungInfoFor: () => null, idleRelease: { enabled: false },
        nowMs: now + 300_000, nowIso: () => new Date(now + 300_000).toISOString() };
      claims.refreshLiveFixDispatchClaims({ ...sweepIo, identity: () => ({ alive: null }) });
      const reused = (pid, expectations) => {
        require(pid === child.pid, 'recycled PID probe escaped the fixture runner');
        return pidIdentity(pid, { ...expectations,
          exec: () => 'S Wed Dec  2 23:15:52 2026 unrelated-process' });
      };
      const verdict = claims.readLiveFixRunner({ repo: 'we', pr: legacyKey.pr, claimRoot: lockRoot,
        thisHost: host, alive, identity: reused, nowMs: now + 300_000 });
      check(verdict.live === false, \`reused-\${kind}: unstamped recycled PID blocked redispatch\`);
      claims.refreshLiveFixDispatchClaims({ ...sweepIo, identity: reused });
      const released = claims.readFixDispatchClaim(legacyKey) === null;
      check(released, \`reused-\${kind}: sweep re-heartbeated the recycled PID\`);
      evidence.push(\`reused \${kind} PID: live=\${verdict.live}, released=\${released}\`);
    }
    return { violations, evidence };
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit');
      require(child.kill('SIGKILL'), 'fixture child could not be stopped by pid');
      let timer;
      try {
        await Promise.race([exited, new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error('fixture child exit timed out')), 2000);
        })]);
      } finally { clearTimeout(timer); }
    }
  }
}`;

export default {
  id: 'fix-runner-live-claim-kept',
  title: 'a live fix runner blocks redispatch and keeps its claim through stale-head infra refusals',
  card: '580 FIX-DAEMON-DOUBLE-DISPATCH (S1)',
  fixedBy: { sha: 'HEAD', where: 'lane/fix-daemon-double-dispatch-s1', paths: [CLAIMS, DISPATCH, RUNNER] },
  fixPresent(root) {
    try { return /export\s+function\s+runnerVerdict\s*\(/.test(readFileSync(join(root, CLAIMS), 'utf8')); }
    catch { return false; }
  },
  async run({ sourceRoot = ROOT, log } = {}) {
    const root = mkdtempSync(join(tmpdir(), 'soak-live-fix-'));
    try {
      // Copy executable source, never the caller's settings or coordination state.
      cpSync(join(sourceRoot, 'scripts'), join(root, 'scripts'), { recursive: true,
        filter: path => !['__tests__', 'soak', 'settings', 'node_modules'].some(part => path.split(sep).includes(part))
          && !path.endsWith(`${sep}dispatch-settings.json`) });
      cpSync(join(sourceRoot, 'skills-src'), join(root, 'skills-src'), { recursive: true });
      cpSync(join(sourceRoot, 'schemas'), join(root, 'schemas'), { recursive: true });
      mkdirSync(join(root, 'scripts/settings'), { recursive: true });
      writeFileSync(join(root, 'scripts/settings/provider-capacity.json'), '{"providerCapacity":{"providers":[]}}');
      writeFileSync(join(root, 'scripts/dispatch-settings.json'), '{}');
      writeFileSync(join(root, 'package.json'), '{"type":"module"}');
      writeFileSync(join(root, 'platform.json'), '{}');
      writeFileSync(join(root, 'replay.mjs'), `process.stdout.write(JSON.stringify(await (${REPLAY})()));`);
      symlinkSync(join(sourceRoot, 'node_modules'), join(root, 'node_modules'), 'dir');
      const env = { PATH: '', HOME: root, TMPDIR: root, WE_PLATFORM_PREFERENCES_FILE: join(root, 'platform.json'),
        WE_COORDINATION_ROOT: join(root, 'coordination'), WE_FIX_LOOP_LEDGER: join(root, 'fix-loop.jsonl') };
      const output = execFileSync(process.execPath, [join(root, 'replay.mjs')], {
        cwd: root, env, encoding: 'utf8', timeout: 30_000, maxBuffer: 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'],
      });
      const report = JSON.parse(output);
      for (const line of report.evidence) log?.(`${line}\n`);
      return report;
    } finally { rmSync(root, { recursive: true, force: true }); }
  },
  judge: report => report.violations,
};
