// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { resolveAdmissionPolicy, admissionLockRoot, appendVerifyRemoteReport, heartbeatOwnedSlot } from '../readiness/heavy-admission.mjs';
import { DEFAULT_REMOTE_HOSTS } from '../readiness/remote-target.mjs';
import { checkRemoteHealth, remoteHealthFile } from '../readiness/forge-remote-health.mjs';
import { easternTimestamp } from '../readiness/forge-exec-run.mjs';
import { keepAliveScript } from '../lib/test-keepalive.mjs';
import { localPhaseReason, phaseAdmissionPlan, shouldConfirmRemoteRed, readRemoteReport, remoteInfrastructureFailure, phaseRunLocation, overallRunLocation, decidePhaseRemote } from '../lib/verify-remote-routing.mjs';
import { runInNewContext } from 'node:vm';
import { fstatSync, readSync } from 'node:fs';

vi.mock('node:fs', async importOriginal => {
  const fs = await importOriginal();
  return { ...fs, fstatSync: vi.fn(fs.fstatSync), readSync: vi.fn(fs.readSync) };
});

describe('timeout preservation', () => {
  it.each([
    '--testTimeout=15000 --hookTimeout=30000',
    '--hookTimeout=30000 --testTimeout=15000 --passWithNoTests',
    '--testTimeout=5000 --hookTimeout=10000',
    '--passWithNoTests',
    '--testTimeout=4999',
    '--passWithNoTests scripts/other.test.mjs',
    '--testTimeout=15000 --reporter=dot',
  ])('hands the nested wrapper every gate option under remote policy: %s', flags => {
    const command = `npx vitest run 'scripts/changed test.test.mjs' ${flags}`;
    expect(phaseAdmissionPlan({ command, decision: { remote: true } }))
      .toEqual({ command: `npm run test:unit -- 'scripts/changed test.test.mjs' ${flags}`, takeLocalSlot: false, setHeld: false });
  });
  it.each([
    "'--testTimeout=15000' --hookTimeout='30000'",
    "--test'Timeout'=15000",
    '--testTimeout 15000 --hookTimeout 30000',
    '--testTimeout=abc',
    '--testTimeout=3600001',
    '--reporter=x',
  ])('keeps unsupported gate options intact under remote policy: %s', flags => {
    const command = `npx vitest run 'scripts/changed test.test.mjs' ${flags}`;
    expect(phaseAdmissionPlan({ command, decision: { remote: true } }))
      .toEqual({ command, takeLocalSlot: true, setHeld: true });
  });

  it.each([false, true])('a Forge-dispatched phase that falls back locally still runs with its original timeouts (phase=%s)', async phaseAdmission => {
    const source = readFileSync(resolve(repo, 'scripts/verify-lane.mjs'), 'utf8');
    const admissionStart = source.indexOf('async function acquireAdmission(');
    const admissionEnd = source.indexOf('const admission = await acquireAdmission(', admissionStart);
    const runStart = source.indexOf('async function timedRunGate(');
    const runEnd = source.indexOf('// runVitestOnBase', runStart);
    expect(admissionStart).toBeGreaterThan(-1);
    expect(admissionEnd).toBeGreaterThan(admissionStart);
    expect(runStart).toBeGreaterThan(-1);
    expect(runEnd).toBeGreaterThan(runStart);
    const command = 'npx vitest run scripts/changed.test.mjs --testTimeout=15000 --hookTimeout=30000';
    const acquireSlotBlocking = vi.fn(async () => ({ ok: true, slot: 0, waitedMs: 0 }));
    const decidePhaseRemote = vi.fn(async () => ({ remote: true }));
    // Simulate Forge becoming unavailable: the child runs locally and needs the requested
    // timeout for a six-second edited test. A stripped command produces the original red.
    const runGate = vi.fn(async (childCommand, _args, { forgeDispatch }) => ({
      exitCode: childCommand.includes('--testTimeout=15000') && childCommand.includes('--hookTimeout=30000') ? 0 : 1,
      remoteAttempt: forgeDispatch, ranOn: { location: 'local' },
    }));
    const context = {
      FORCE_LOCAL: false, phaseAdmission, localPhaseReason, phaseAdmissionPlan, decidePhaseRemote, acquireSlotBlocking,
      phaseAdmissionKind: () => ({ kind: 'files' }), classifyCommandKind: () => 'selected',
      admissionPhases: {}, laneMatch: null, GATE: command, ADMISSION_TIMEOUT_MS: 1000,
      shouldConfirmRemoteRed, remoteInfrastructureFailure, mergeRunLocation: (a, b) => a === b ? a : 'mixed',
      runGate, recordOutcome: vi.fn(), buildPhaseOutcome: value => value,
      ranOnPhases: {}, phaseMs: {}, remoteUnconfirmed: false, phaseTimeout: null, vitestAdmittedLocally: false,
      resolvedGate: { decision: { changedFiles: ['scripts/changed.test.mjs'] } },
      slotHeartbeat: null, setInterval: vi.fn(() => ({ unref() {} })), clearInterval: vi.fn(),
      heartbeatOwnedSlot: vi.fn(), releaseOwnedSlot: vi.fn(),
      ADMISSION_LOCK_ROOT: '', ADMISSION_CAP: 1, REPO: repo, SLOT_HEARTBEAT_MS: 1000,
      PHASE_TIMEOUT_MS: 60000, PHASE_TIMEOUT_SOURCE: 'file', PHASE_BUDGET: null, MARKER_NONCE_SUFFIX: '', performance,
      process: { env: {}, stderr: { write: vi.fn() } },
    };
    const acquireAdmission = runInNewContext(`${source.slice(admissionStart, admissionEnd)}; acquireAdmission`, context);
    context.admission = await acquireAdmission('vitest', command);
    context.firstPhaseAdmission = context.admission;
    context.currentAdmission = context.admission;
    const timedRunGate = runInNewContext(`${source.slice(runStart, runEnd)}; timedRunGate`, context);
    const result = await timedRunGate('vitestMs', command);
    expect(result.exitCode).toBe(0);
    expect(runGate).toHaveBeenCalledTimes(1);
    expect(runGate).toHaveBeenCalledWith('npm run test:unit -- scripts/changed.test.mjs --testTimeout=15000 --hookTimeout=30000',
      undefined, { forgeDispatch: true, timeout: { ms: 60000, source: 'file', workers: null } });
    expect(acquireSlotBlocking).not.toHaveBeenCalled();
    expect(decidePhaseRemote).toHaveBeenCalledTimes(1);
    expect(context.vitestAdmittedLocally).toBe(true);
  });
});

describe('proven local fallback verdict', () => {
  it('retains a local red after a receiptless remote completion', () => {
    const root = mkdtempSync(join(tmpdir(), 'receiptless-chain-'));
    const report = join(root, 'report.jsonl');
    try {
      appendVerifyRemoteReport({ WE_VERIFY_REMOTE_REPORT: report }, { location: 'remote', exitCode: 0 });
      appendVerifyRemoteReport({ WE_VERIFY_REMOTE_REPORT: report }, { location: 'local-fallback', exitCode: 1 });
      const ranOn = phaseRunLocation(readRemoteReport(report), { remoteAttempt: true });
      expect(shouldConfirmRemoteRed({ plan: { takeLocalSlot: false }, exitCode: 1, ranOn })).toBe(false);
      expect(ranOn).toMatchObject({ location: 'mixed', failureLocation: 'local' });
    } finally { rmSync(root, { recursive: true, force: true }); }
  });

  it.each([
    [['local-fallback', 0]],
    [['remote', 0], ['local-fallback', 0]],
    [['local-fallback', 0], ['remote', 0]],
  ])('successful prefix cannot confirm termination of a later segment: %j', (...segments) => {
    const reports = segments.map(([location, exitCode]) => ({ location, exitCode }));
    const ranOn = phaseRunLocation(reports, { remoteAttempt: true });
    expect(remoteInfrastructureFailure({ exitCode: 124, remoteAttempt: true, ranOn }))
      .toMatchObject({ reason: 'remote-termination-unconfirmed' });
  });

  it.each([1, 2, 75, 124])('never confirms an already local failure (exit %i)', exitCode => {
    const ranOn = phaseRunLocation(readRemoteReport('report', () => JSON.stringify({ location: 'local-fallback', exitCode })));
    expect(shouldConfirmRemoteRed({ plan: { takeLocalSlot: false }, exitCode, ranOn })).toBe(false);
  });

  it('preserves confirmation for a proven remote failure', () => {
    expect(shouldConfirmRemoteRed({ plan: { takeLocalSlot: false }, exitCode: 1,
      ranOn: phaseRunLocation([{ location: 'remote', exitCode: 1 }]) })).toBe(true);
  });

  it.each(['remote', 'unknown', undefined])('requires failure evidence before confirmation: %s', location => {
    expect(shouldConfirmRemoteRed({ plan: { takeLocalSlot: false }, exitCode: 1,
      ...(location ? { ranOn: { location } } : {}) })).toBe(false);
  });

  it.each(['{', '', JSON.stringify({ location: 'remote', receiptId: 'bad receipt', exitCode: 0 })])(
    'an invalid sibling report cannot authorize retrying away a local failure: %s', invalid => {
      const reports = readRemoteReport('report', () => `${invalid}\n${JSON.stringify({ location: 'local-fallback', exitCode: 1 })}`);
      expect(shouldConfirmRemoteRed({ plan: { takeLocalSlot: false }, exitCode: 1,
        ranOn: phaseRunLocation(reports, { remoteAttempt: true }) })).toBe(false);
    });

  it.each([
    [{ location: 'local-fallback', exitCode: 124 }],
    [{ location: 'remote', exitCode: 0 }, { location: 'local-fallback', exitCode: 124 }],
  ])('a terminal local exit 124 remains a test verdict: %j', (...reports) => {
    expect(remoteInfrastructureFailure({ exitCode: 124, remoteAttempt: true,
      ranOn: phaseRunLocation(reports, { remoteAttempt: true }) })).toBeNull();
  });

  it('inconsistent reports do not prove a terminal local exit 124', () => {
    const reports = [{ location: 'local-fallback', exitCode: 1 }, { location: 'local-fallback', exitCode: 124 }];
    expect(remoteInfrastructureFailure({ exitCode: 124, remoteAttempt: true,
      ranOn: phaseRunLocation(reports, { remoteAttempt: true }) }))
      .toMatchObject({ reason: 'remote-termination-unconfirmed' });
  });

  it.each([
    { segments: [['remote', 0], ['local-fallback', 1]], confirm: false },
    { segments: [['local-fallback', 0], ['remote', 1]], confirm: true },
    { segments: [['remote', 0], ['local-fallback', 0], ['local-fallback', 1]], confirm: false },
    { segments: [['remote', 0], ['local-fallback', 0], ['remote', 1]], confirm: true },
    // Inconsistent reports must never permit a retry to erase a reported local red.
    { segments: [['local-fallback', 1], ['remote', 1]], confirm: false },
    { segments: [['remote', 1], ['local-fallback', 1]], confirm: false },
    { segments: [['local-fallback', 0], ['remote', 0]], confirm: false },
  ])('confirms a mixed chain only when its failure is remote: $segments', ({ segments, confirm }) => {
    const reports = readRemoteReport('report', () => segments.map(([location, exitCode]) =>
      JSON.stringify({ location, exitCode, ...(location === 'remote' ? { receiptId: 'run-123456' } : {}) })).join('\n'));
    const ranOn = phaseRunLocation(reports, { remoteAttempt: true });
    expect(ranOn.location).toBe('mixed');
    expect(shouldConfirmRemoteRed({ plan: { takeLocalSlot: false }, exitCode: 1, ranOn })).toBe(confirm);
  });

  it('retains an ambiguous mixed verdict without failure evidence', () => {
    expect(shouldConfirmRemoteRed({ plan: { takeLocalSlot: false }, exitCode: 1,
      ranOn: { location: 'mixed' } })).toBe(false);
  });

  // Execute the production orchestration with admission and child IO injected. No fixture Git writes.
  // A second (passing) child is deliberately available to expose an unconditional retry into green.
  it.each([false, true].flatMap(phaseAdmission => [false, true].flatMap(withReceipt => [
    ['vitestMs', 'npx vitest run scripts/changed.test.mjs', ['local-fallback']],
    ['standardsMs', 'npm run check:standards', ['local-fallback']],
    ['vitestMs', 'npx vitest run a.test.mjs --passWithNoTests --testTimeout=15000 --hookTimeout=30000 && npx vitest run scripts/changed.test.mjs --passWithNoTests --testTimeout=15000 --hookTimeout=30000', ['remote', 'local-fallback']],
    ['vitestMs', 'npx vitest run a.test.mjs --testTimeout=15000 && npx vitest run scripts/changed.test.mjs --testTimeout=15000', ['local-fallback', 'remote']],
    ['vitestMs', 'npx vitest run a.test.mjs && npx vitest run b.test.mjs && npx vitest run scripts/changed.test.mjs', ['remote', 'local-fallback', 'remote']],
    ['vitestMs', 'npx vitest run a.test.mjs --passWithNoTests && npx vitest run b.test.mjs --passWithNoTests', ['local-fallback', 'unconfirmed']],
    ['vitestMs', 'npx vitest run a.test.mjs && npx vitest run b.test.mjs && npx vitest run c.test.mjs', ['remote', 'local-fallback', 'unconfirmed']],
  ].flatMap(([phase, command, locations]) => {
    const confirm = locations.length > 1 && locations.at(-1) === 'remote';
    return (confirm ? [0, 1] : [0]).flatMap(confirmationExitCode =>
      (confirm ? ['remote', 'mixed', 'local'] : ['remote']).map(confirmationLocation =>
        ({ phaseAdmission, phase, command, locations, confirm, confirmationExitCode, confirmationLocation, withReceipt })));
  }))))(
    'preserves local reds and confirms remote reds: $phase, $locations, phaseAdmission=$phaseAdmission, confirmation=$confirmationExitCode on $confirmationLocation, receipt=$withReceipt', async ({ phaseAdmission, phase, command, locations, confirm, confirmationExitCode, confirmationLocation, withReceipt }) => {
      const source = readFileSync(resolve(repo, 'scripts/verify-lane.mjs'), 'utf8');
      const start = source.indexOf('async function timedRunGate(');
      const end = source.indexOf('// runVitestOnBase', start);
      expect(start).toBeGreaterThan(-1);
      expect(end).toBeGreaterThan(start);
      const unconfirmed = locations.at(-1) === 'unconfirmed';
      const failure = { exitCode: unconfirmed ? 124 : 1, remoteAttempt: true,
        ranOn: phaseRunLocation(readRemoteReport('report', () => locations.filter(location => location !== 'unconfirmed').map((location, i) => JSON.stringify({
          location, exitCode: i === locations.length - 1 ? 1 : 0,
          ...(location === 'remote' && withReceipt ? { receiptId: 'run-123456' } : {}),
        })).join('\n'))),
        failureDetails: { summary: 'local failure in scripts/changed.test.mjs' },
        output: { stdout: '', stderr: 'FAIL scripts/changed.test.mjs' } };
      const runGate = vi.fn().mockResolvedValueOnce(failure).mockResolvedValue({ exitCode: confirmationExitCode,
        remoteAttempt: true, failureDetails: { summary: 'second Forge job evidence' },
        ranOn: { location: confirmationLocation, receiptId: 'run-654321', ...(confirmationLocation === 'local' ? { localExitCode: confirmationExitCode } : {}) } });
      const acquireAdmission = vi.fn(async () => ({ ok: true }));
      const recordOutcome = vi.fn();
      const context = {
        phaseAdmission, firstPhaseAdmission: { remote: true }, admission: { remote: true }, currentAdmission: null,
        phaseAdmissionPlan, shouldConfirmRemoteRed, remoteInfrastructureFailure, mergeRunLocation: (a, b) => a === b ? a : 'mixed',
        runGate, acquireAdmission, recordOutcome, buildPhaseOutcome: value => value,
        ranOnPhases: {}, phaseMs: {}, remoteUnconfirmed: false, phaseTimeout: null, vitestAdmittedLocally: false,
        resolvedGate: { decision: { changedFiles: ['scripts/changed.test.mjs'] } },
        slotHeartbeat: null, setInterval: vi.fn(() => ({ unref() {} })), clearInterval: vi.fn(),
        heartbeatOwnedSlot: vi.fn(), releaseOwnedSlot: vi.fn(),
        ADMISSION_LOCK_ROOT: '', ADMISSION_CAP: 1, REPO: repo, SLOT_HEARTBEAT_MS: 1000,
        PHASE_TIMEOUT_MS: 10000, PHASE_TIMEOUT_SOURCE: 'file', PHASE_BUDGET: null, MARKER_NONCE_SUFFIX: '', performance,
        process: { stderr: { write: vi.fn() } },
      };
      const timedRunGate = runInNewContext(`${source.slice(start, end)}; timedRunGate`, context);
      const result = await timedRunGate(phase, command);
      if (confirm) {
        expect(runGate).toHaveBeenCalledTimes(2);
        expect(runGate).toHaveBeenNthCalledWith(1, phaseAdmissionPlan({ command, decision: { remote: true } }).command,
          undefined, { forgeDispatch: true, timeout: { ms: 10000, source: 'file', workers: null } });
        expect(runGate).toHaveBeenNthCalledWith(2, phaseAdmissionPlan({ command, decision: { remote: true } }).command,
          undefined, { forgeDispatch: true, timeout: { ms: 10000, source: 'file', workers: null } });
        expect(acquireAdmission).not.toHaveBeenCalled();
        expect(result.exitCode).toBe(confirmationExitCode);
        expect(result.ranOn).toEqual({ location: confirmationLocation, receiptId: 'run-654321',
          ...(confirmationLocation === 'local' ? { localExitCode: confirmationExitCode } : {}),
          remoteRedConfirmed: confirmationLocation === 'local' ? 'forge-unreachable' : 'forge' });
        expect(result.ranOn).not.toHaveProperty('remoteRedConfirmedLocally');
        expect(result.failureDetails).toEqual({ summary: 'second Forge job evidence' });
        expect(recordOutcome).toHaveBeenCalledWith('vitest', expect.objectContaining({ exitCode: confirmationExitCode,
          failureDetails: result.failureDetails }));
        expect(context.vitestAdmittedLocally).toBe(confirmationLocation === 'local');
        expect(context.currentAdmission).toEqual({ remote: true });
        expect(context.setInterval).not.toHaveBeenCalled();
        expect(context.heartbeatOwnedSlot).not.toHaveBeenCalled();
        expect(context.slotHeartbeat).toBeNull();
        const stderr = context.process.stderr.write.mock.calls.flat().join('');
        expect(stderr).toContain('verify-lane: remote phase red (exit 1) - confirming on Forge');
        expect(stderr.includes('verify-lane: Forge unreachable for the confirm run - confirmed on the Mac')).toBe(confirmationLocation === 'local');
        expect(stderr).not.toContain('remote-red-confirm');
        expect(context.ranOnPhases.vitest).toEqual(result.ranOn);
        expect(context.releaseOwnedSlot).not.toHaveBeenCalled();
        return;
      }
      expect(result).toBe(failure);
      expect(runGate).toHaveBeenCalledTimes(1);
      expect(runGate).toHaveBeenCalledWith(phaseAdmissionPlan({ command, decision: { remote: true } }).command,
        undefined, { forgeDispatch: true, timeout: { ms: 10000, source: 'file', workers: null } });
      expect(acquireAdmission).not.toHaveBeenCalled();
      expect(recordOutcome).toHaveBeenCalledWith(phase.replace(/Ms$/, ''), expect.objectContaining({ exitCode: failure.exitCode,
        failureDetails: failure.failureDetails }));
      expect(context.remoteUnconfirmed).toBe(unconfirmed);
      if (unconfirmed) expect(recordOutcome).toHaveBeenCalledWith('vitest', expect.objectContaining({
        reason: 'remote-termination-unconfirmed', infrastructure: expect.objectContaining({ reason: 'remote-termination-unconfirmed' }),
      }));
      expect(context.ranOnPhases[phase.replace(/Ms$/, '')]).toEqual(failure.ranOn);
      expect(context.process.stderr.write).not.toHaveBeenCalled();
    });
});

describe('verify remote routing', () => {
  it('pins heavy-admission wrappers for the npm scripts accepted by wrappedNpmScript', () => {
    const { scripts } = JSON.parse(readFileSync(resolve(repo, 'package.json'), 'utf8'));
    for (const name of ['test:unit', 'check:standards']) {
      expect(scripts[name]).toMatch(/^node scripts\/readiness\/heavy-admission\.mjs run --/);
    }
  });
  it.each([
    ['remote green never reruns', false, 0, false],
    ['remote red confirms on Forge', false, 1, true],
    ['remote nested deferral confirms on Forge', false, 75, true],
    ['remote termination unconfirmed never reruns', false, 124, false],
    ['local-planned red never reruns', true, 1, false],
    ['unknown plan never reruns', undefined, 1, false],
    ['missing exit code never reruns', false, undefined, false],
    ['unreadable exit code never reruns', false, '1', false],
  ])('%s', (_name, takeLocalSlot, exitCode, expected) => {
    expect(shouldConfirmRemoteRed({ plan: { takeLocalSlot }, exitCode,
      ranOn: { location: 'remote', failureLocation: 'remote' } })).toBe(expected);
    if (exitCode === 124) expect(remoteInfrastructureFailure({ exitCode, remoteAttempt: !takeLocalSlot })).toMatchObject({ reason: 'remote-termination-unconfirmed' });
  });
  it.each([
    ['watchdog timeout without a signal', { exitCode: 2, timedOut: true }],
    ['watchdog timeout with SIGKILL', { exitCode: 2, signal: 'SIGKILL', timedOut: true }],
    ['signal normalized to exit 2', { exitCode: 2, signal: 'SIGTERM' }],
    ['shell-inferred signal', { exitCode: 143 }],
  ])('remote infrastructure failure never confirms on Forge: %s', (_name, result) => {
    expect(shouldConfirmRemoteRed({ plan: { takeLocalSlot: false }, ...result,
      ranOn: { location: 'remote', failureLocation: 'remote' } })).toBe(false);
  });
  it.each([
    'npm run test:unit',
    "npm run test:unit -- 'path with spaces.test.mjs' --reporter=dot",
    'npm run check:standards -- --scope=x',
    "npm run check:standards -- --local --files='src/one file.mjs,src/two.mjs'",
    'node scripts/readiness/heavy-admission.mjs run -- vitest run',
    'node ./scripts/readiness/heavy-admission.mjs run --wait-ms=540000 -- npx vitest run one.test.mjs',
  ])('skips local admission only for eligible wrapper: %s', command => {
    expect(phaseAdmissionPlan({ command, decision: { remote: true } })).toEqual({ command, takeLocalSlot: false, setHeld: false });
    expect(phaseAdmissionPlan({ command, decision: { remote: false } })).toEqual({ command, takeLocalSlot: true, setHeld: true });
  });
  it('resolves direct wrappers against the target checkout, including quoted absolute paths', () => {
    const cwd = '/tmp/target-checkout';
    for (const path of ['scripts/readiness/heavy-admission.mjs', './scripts/readiness/heavy-admission.mjs',
      "'/tmp/target-checkout/scripts/readiness/heavy-admission.mjs'"]) {
      expect(phaseAdmissionPlan({ cwd, command: `node ${path} run -- vitest run`, decision: { remote: true } }).takeLocalSlot).toBe(false);
    }
    expect(phaseAdmissionPlan({ cwd, command: `node ${resolve(repo, 'scripts/readiness/heavy-admission.mjs')} run -- vitest run`,
      decision: { remote: true } }).takeLocalSlot).toBe(true);
    expect(phaseAdmissionPlan({ cwd, command: 'node', decision: { remote: true } }).takeLocalSlot).toBe(true);
  });
  it.each([
    'npm run test:unit',
    'npm run check:standards',
    'node scripts/readiness/heavy-admission.mjs run -- vitest run',
  ].flatMap(wrapper => [
    `${wrapper} && node scan.mjs`,
    `${wrapper} || node scan.mjs`,
    `${wrapper}; node scan.mjs`,
    `${wrapper} | node scan.mjs`,
    `${wrapper} & node scan.mjs`,
    `${wrapper}\nnode scan.mjs`,
    `${wrapper}\rnode scan.mjs`,
    `${wrapper} > output`,
    `${wrapper} $(node scan.mjs)`,
    `${wrapper} \`node scan.mjs\``,
    `node scan.mjs && ${wrapper}`,
    `echo ${wrapper}`,
  ]))('compound wrappers and unsupported shell syntax retain local admission for the entire command: %s', command => {
    expect(phaseAdmissionPlan({ command, decision: { remote: true } }))
      .toEqual({ command, takeLocalSlot: true, setHeld: true });
  });
  it.each(['npm run test:unit --prefix=other', 'node other/heavy-admission.mjs run -- vitest run',
    'node /tmp/foreign/scripts/readiness/heavy-admission.mjs run -- vitest run',
    "node 'other/scripts/readiness/heavy-admission.mjs' run -- vitest run",
    'node ../other/scripts/readiness/heavy-admission.mjs run -- vitest run'])(
    'unsupported wrapper forms retain local admission: %s', command => {
      expect(phaseAdmissionPlan({ command, decision: { remote: true } }))
        .toEqual({ command, takeLocalSlot: true, setHeld: true });
    });
  it.each([
    "'scripts/one.test.mjs' 'scripts/two.test.mjs'",
    ...['default', 'dot', 'verbose', 'basic', 'tap'].map(reporter => `scripts/one.test.mjs --reporter=${reporter}`),
  ])('remote selected Vitest run uses the wrapper without a slot or HELD: %s', args => {
    expect(phaseAdmissionPlan({ command: `npx vitest run ${args}`, decision: { remote: true } })).toEqual({
      command: `npm run test:unit -- ${args}`, takeLocalSlot: false, setHeld: false,
    });
  });
  it.each([
    '--passWithNoTests --testTimeout=15000 --hookTimeout=30000',
    '--testTimeout=15000 --hookTimeout=30000 --passWithNoTests',
    '--passWithNoTests',
    '--testTimeout=15000',
    '--hookTimeout=30000',
    '--testTimeout=5000 --hookTimeout=10000',
    '--reporter=dot --passWithNoTests --testTimeout=15000 --hookTimeout=30000',
  ])('selected Vitest run with trailing gate flags goes to the wrapper with every flag intact: %s', flags => {
    const files = "'scripts/path with spaces.test.mjs' 'scripts/two.test.mjs'";
    expect(phaseAdmissionPlan({ command: `npx vitest run ${files} ${flags}`, decision: { remote: true } })).toEqual({
      command: `npm run test:unit -- ${files} ${flags}`, takeLocalSlot: false, setHeld: false,
    });
  });
  it('the daemon selected-tests gate chain is remote-eligible segment by segment', () => {
    const one = "npx vitest run 'a.test.mjs' --passWithNoTests --testTimeout=15000 --hookTimeout=30000";
    const two = "TZ=UTC npx vitest run 'b.test.mjs' --testTimeout=15000 --hookTimeout=30000";
    expect(phaseAdmissionPlan({ command: `${one} && ${two}`, decision: { remote: true } })).toEqual({
      command: "npm run test:unit -- 'a.test.mjs' --passWithNoTests --testTimeout=15000 --hookTimeout=30000"
        + " && TZ=UTC npm run test:unit -- 'b.test.mjs' --testTimeout=15000 --hookTimeout=30000",
      takeLocalSlot: false, setHeld: false,
    });
    expect(phaseAdmissionPlan({ command: `${one} && ${two}`, decision: { remote: false } }))
      .toEqual({ command: `${one} && ${two}`, takeLocalSlot: true, setHeld: true });
  });
  it.each([
    [`npx vitest run a.test.mjs && VERIFY_SCAN_FILES='["x.mjs","src/y.ts"]' npx vitest run 'scan.test.mjs' --testTimeout=15000`,
      `npm run test:unit -- a.test.mjs && VERIFY_SCAN_FILES='["x.mjs","src/y.ts"]' npm run test:unit -- 'scan.test.mjs' --testTimeout=15000`],
    ['VERIFY_SCAN_FILES=x.mjs npx vitest run scan.test.mjs', 'VERIFY_SCAN_FILES=x.mjs npm run test:unit -- scan.test.mjs'],
    ["VERIFY_SCAN_FILES='[]' npx vitest run scan.test.mjs --passWithNoTests", "VERIFY_SCAN_FILES='[]' npm run test:unit -- scan.test.mjs --passWithNoTests"],
  ])('a scan segment carrying a safe VERIFY_SCAN_FILES goes to the wrapper with its list (R309): %s', (command, expected) => {
    expect(phaseAdmissionPlan({ command, decision: { remote: true } })).toEqual({ command: expected, takeLocalSlot: false, setHeld: false });
  });
  it.each([
    // Forge refuses an unsafe scan list, so the scoped scanner stays local.
    `npx vitest run a.test.mjs && VERIFY_SCAN_FILES='["/etc/passwd"]' npx vitest run scan.test.mjs --testTimeout=15000`,
    "VERIFY_SCAN_FILES='/etc/passwd' npx vitest run scan.test.mjs",
    'VERIFY_SCAN_FILES=../x npx vitest run scan.test.mjs',
    "VERIFY_SCAN_FILES='a;rm' npx vitest run scan.test.mjs",
    'VERIFY_SCAN_FILES=$(id) npx vitest run scan.test.mjs',
    'WE_VITEST_MAX_WORKERS=0 npx vitest run a.test.mjs',
    // CI bypasses the nested wrapper's admission; with no outer slot it would run unslotted.
    'CI=true npx vitest run a.test.mjs --testTimeout=15000',
    'npx vitest run a.test.mjs && CI=1 npx vitest run b.test.mjs',
    'NODE_ENV=test npx vitest run a.test.mjs',
    'WE_VITEST_MAX_WORKERS=2 npx vitest run a.test.mjs',
    'DIFF_COVERAGE_BASE=origin/main npx vitest run a.test.mjs',
    "'TZ'=UTC npx vitest run a.test.mjs",
    'npx vitest related a.mjs',
    'npx vitest run a.test.mjs && npx vitest related b.mjs --passWithNoTests',
    'npx vitest run a.test.mjs && npx vitest run b.test.mjs --unknown',
    'npx vitest run a.test.mjs && npx vitest run',
    'npx vitest run a.test.mjs &&  npx vitest run b.test.mjs',
    'npx vitest run a.test.mjs --testTimeout=abc',
    'npx vitest run a.test.mjs --reporter=x',
  ])('a chain or env segment Forge cannot run as written keeps the whole command local: %s', command => {
    expect(phaseAdmissionPlan({ command, decision: { remote: true } })).toEqual({ command, takeLocalSlot: true, setHeld: true });
  });
  it('a `vitest related --run` phase is planned for the remote path through the heavy-admission wrapper', () => {
    const cmd = "TZ=UTC npx vitest related 'scripts/a.mjs' --run --passWithNoTests";
    expect(phaseAdmissionPlan({ command: cmd, decision: { remote: true } })).toEqual({
      command: "TZ=UTC node scripts/readiness/heavy-admission.mjs run -- npx vitest related 'scripts/a.mjs' --run --passWithNoTests",
      takeLocalSlot: false, setHeld: false });
    expect(phaseAdmissionPlan({ command: cmd, decision: { remote: false } })).toEqual({ command: cmd, takeLocalSlot: true, setHeld: true });
  });
  it('local selected Vitest run retains its command, slot and HELD', () => {
    const command = "npx vitest run 'scripts/one.test.mjs' --testTimeout=15000 --hookTimeout=30000 --passWithNoTests";
    expect(phaseAdmissionPlan({ command, decision: { remote: false } })).toEqual({ command, takeLocalSlot: true, setHeld: true });
    expect(phaseAdmissionPlan({ command })).toEqual({ command, takeLocalSlot: true, setHeld: true });
  });
  it.each([
    'node scan.mjs',
    "VERIFY_SCAN_FILES='../one.mjs' npx vitest run scan.test.mjs",
    'npx vitest run guard.test.mjs --reporter=default --reporter=json --outputFile.json=report.json',
    "npx vitest run guard.test.mjs --reporter json --outputFile 'report.json'",
    'npx vitest run guard.test.mjs --outputFile.json=report.json',
    'npx vitest run --maxWorkers=1 --minWorkers=1 --no-file-parallelism retry.test.mjs',
    'npx vitest run retry.test.mjs --maxWorkers 1',
    'npx vitest related source.mjs --passWithNoTests',
    'npx vitest run',
  ])('guard, retry, scan and unknown commands stay local and unchanged: %s', command => {
    expect(phaseAdmissionPlan({ command, decision: { remote: true } })).toEqual({ command, takeLocalSlot: true, setHeld: true });
  });
  it.each([
    '--unknown --passWithNoTests --testTimeout=15000 --hookTimeout=30000',
    '--reporter=json --passWithNoTests --testTimeout=15000 --hookTimeout=30000',
    '--testTimeout=fast --passWithNoTests',
    '--testTimeout=0',
    '--testTimeout=3600001 --hookTimeout=30000 --passWithNoTests',
    '--hookTimeout=030000',
    '--hookTimeout=30000ms --passWithNoTests',
    '--passWithNoTests=true --testTimeout=15000',
  ])('unknown or non-trailing local flags keep the original command and local admission: %s', flags => {
    const command = `npx vitest run scripts/one.test.mjs ${flags}`;
    expect(phaseAdmissionPlan({ command, decision: { remote: true } })).toEqual({ command, takeLocalSlot: true, setHeld: true });
  });
  it.each([
    'one.test.mjs && node scripts/readiness/heavy-admission.mjs run -- vitest run two.test.mjs',
    'one.test.mjs | tee output',
    'one.test.mjs; echo done',
    'one.test.mjs > output',
    '$(echo one.test.mjs)',
    '`echo one.test.mjs`',
    '$TEST_FILE',
    '*.test.mjs',
    '"one.test.mjs"',
    "'unclosed.test.mjs",
    "'one.test.mjs'\necho done",
    "'one.test.mjs'\n",
    "'one.test.mjs' # comment",
  ])('unsupported shell arguments fail closed to the original local command: %s', args => {
    const command = `npx vitest run ${args}`;
    expect(phaseAdmissionPlan({ command, decision: { remote: true } })).toEqual({ command, takeLocalSlot: true, setHeld: true });
  });
  it('claims remote only with a completed remote report and preserves the receipt', () => {
    expect(phaseRunLocation([{ location: 'remote', receiptId: 'run-123456', exitCode: 0 }])).toEqual({ location: 'remote', receiptId: 'run-123456' });
    expect(phaseRunLocation([{ location: 'local-fallback', exitCode: 0 }])).toEqual({ location: 'local', localExitCode: 0 });
    expect(overallRunLocation({ vitest: { location: 'remote' }, scan: { location: 'local' } }).location).toBe('mixed');
  });
  it('an unknown phase location makes the overall location unknown, never mixed or local', () => {
    expect(overallRunLocation({ vitest: { location: 'unknown' }, scan: { location: 'local' } }).location).toBe('unknown');
    expect(overallRunLocation({ vitest: { location: 'mixed' }, scan: { location: 'unknown' } }).location).toBe('unknown');
    expect(overallRunLocation({ vitest: { location: 'local' }, scan: { location: 'local' } }).location).toBe('local');
    expect(overallRunLocation({ vitest: { location: 'mixed' }, scan: { location: 'local' } }).location).toBe('mixed');
    expect(overallRunLocation({}).location).toBe('local');
  });
  it('unreadable, malformed and oversized reports of a dispatched attempt fail closed to unknown, never local', () => {
    for (const read of [() => { throw Error('unreadable'); }, () => '{', () => 'x'.repeat(65537)]) {
      expect(phaseRunLocation(readRemoteReport('report', read), { remoteAttempt: true })).toEqual({ location: 'unknown' });
      // A caller that does not say whether it dispatched is treated as dispatched.
      expect(phaseRunLocation(readRemoteReport('report', read))).toEqual({ location: 'unknown' });
    }
  });
  it('an attempt never dispatched to the remote wrapper is local without a report', () => {
    expect(phaseRunLocation([], { remoteAttempt: false })).toEqual({ location: 'local' });
  });
  it('the default report reader accepts only a bounded regular file: never a symlink, FIFO or directory', () => {
    const root = mkdtempSync(join(tmpdir(), 'verify-report-reader-'));
    try {
      const report = JSON.stringify({ location: 'remote', receiptId: 'run-123456', exitCode: 0 });
      const file = join(root, 'report.jsonl');
      writeFileSync(file, report + '\n');
      vi.mocked(readSync).mockClear();
      expect(readRemoteReport(file)).toEqual([JSON.parse(report)]);
      expect(readSync).toHaveBeenCalledTimes(1);
      expect(readSync).toHaveBeenLastCalledWith(expect.any(Number), expect.any(Buffer), 0, 65537, 0);
      symlinkSync(file, join(root, 'link.jsonl'));
      expect(readRemoteReport(join(root, 'link.jsonl'))).toEqual([]);
      execFileSync('mkfifo', [join(root, 'fifo.jsonl')]);
      expect(readRemoteReport(join(root, 'fifo.jsonl'))).toEqual([]);
      mkdirSync(join(root, 'dir.jsonl'));
      expect(readRemoteReport(join(root, 'dir.jsonl'))).toEqual([]);
      writeFileSync(join(root, 'big.jsonl'), report + '\n' + ' '.repeat(65536));
      vi.mocked(readSync).mockClear();
      expect(readRemoteReport(join(root, 'big.jsonl'))).toEqual([]);
      expect(readSync).not.toHaveBeenCalled();
      // Grow a valid file after the size check: no unbounded read may follow fstat.
      const actualFstat = vi.mocked(fstatSync).getMockImplementation();
      vi.mocked(fstatSync).mockImplementationOnce(fd => {
        const stat = actualFstat(fd);
        writeFileSync(file, report + '\n' + ' '.repeat(131072));
        return stat;
      });
      expect(readRemoteReport(file)).toEqual([]);
      expect(readSync).toHaveBeenCalledTimes(1);
      expect(readSync).toHaveBeenLastCalledWith(expect.any(Number), expect.any(Buffer), 0, 65537, 0);
    } finally { rmSync(root, { recursive: true, force: true }); }
  });
  it.each([
    ...['', ' ', null, 123].map(receiptId => ({ location: 'remote', receiptId, exitCode: 0 })),
    ...[undefined, null, '0', 0.5, -1, 255].map(exitCode => ({ location: 'remote', receiptId: 'run-123456', exitCode })),
  ])('incomplete remote report fails closed to unknown: %j', report => {
    const reports = readRemoteReport('report', () => JSON.stringify(report));
    expect(reports).toEqual([]);
    expect(phaseRunLocation(reports, { remoteAttempt: true })).toEqual({ location: 'unknown' });
  });
  it.each([undefined, 'run-123456'])('accepts a completed remote report with integer exit code and optional receipt: %s', receiptId => {
    const report = { location: 'remote', ...(receiptId ? { receiptId } : {}), exitCode: 0 };
    expect(phaseRunLocation(readRemoteReport('report', () => JSON.stringify(report))))
      .toEqual({ location: 'remote', ...(receiptId ? { receiptId } : {}) });
  });
  it('exit 124 is infrastructure/unconfirmed rather than a test verdict', () => {
    expect(remoteInfrastructureFailure({ exitCode: 124, remoteAttempt: true, ranOn: { location: 'unknown' } })).toMatchObject({ reason: 'remote-termination-unconfirmed' });
    expect(remoteInfrastructureFailure({ exitCode: 124, remoteAttempt: true, ranOn: { location: 'remote' } })).toMatchObject({ reason: 'remote-termination-unconfirmed' });
    expect(remoteInfrastructureFailure({ exitCode: 124, remoteAttempt: true })).toMatchObject({ reason: 'remote-termination-unconfirmed' });
    expect(remoteInfrastructureFailure({ exitCode: 1, remoteAttempt: true })).toBeNull();
  });
  it('a local exit 124 (never dispatched or a Forge-unreachable confirmation fallback) is not remote-unconfirmed', () => {
    expect(remoteInfrastructureFailure({ exitCode: 124 })).toBeNull();
    expect(remoteInfrastructureFailure({ exitCode: 124, remoteAttempt: true, ranOn: { location: 'local', localExitCode: 124, remoteRedConfirmed: 'forge-unreachable' } })).toBeNull();
    expect(remoteInfrastructureFailure({ exitCode: 124, remoteAttempt: true,
      ranOn: phaseRunLocation([{ location: 'local-fallback', exitCode: 124 }]) })).toBeNull();
  });
  it('report writes are best effort and heartbeat of a non-owned slot is harmless', () => {
    const root = mkdtempSync(join(tmpdir(), 'verify-report-'));
    try {
      expect(() => appendVerifyRemoteReport({ WE_VERIFY_REMOTE_REPORT: join(root, 'missing/report') }, { location: 'remote', exitCode: 0 })).not.toThrow();
      expect(heartbeatOwnedSlot({ lockRoot: root, cap: 1, fastSlots: 0, owner: 'unowned' })).toBeNull();
    } finally { rmSync(root, { recursive:true, force:true }); }
  });
  it('health doubt or throw keeps the phase local', async () => {
    const policy = { settings: { remote: { enabled: true, mode: 'always', clientPath: null } }, sources: {} };
    const env = { LANE_POOL_ROOT: tmpdir() };
    for (const checkHealth of [async () => ({ ok: false }), async () => { throw Error('unknown'); }]) {
      expect((await decidePhaseRemote({ policy, cwd: '.', env, checkHealth })).remote).toBe(false);
    }
    const checkHealth = vi.fn(async () => ({ ok: true }));
    expect((await decidePhaseRemote({ policy, cwd: '.', env, checkHealth })).remote).toBe(true);
  });

  describe('preflight remote hosts', () => {
    const decision = { remote: true, reason: 'remote.enabled=true (standard); mode=always' };
    const hosts = ['a', 'b'].map(alias => ({ alias, root: '/srv/forge-exec' }));
    const now = Date.parse('2026-11-29T17:00:00-05:00');
    async function fixture(run, { remote = {}, env: extraEnv = {} } = {}) {
      const root = mkdtempSync(join(tmpdir(), 'verify-preflight-'));
      const cwd = join(root, 'checkout'), pool = join(root, 'pool'), home = join(root, 'home');
      for (const path of [cwd, pool, home]) mkdirSync(path);
      // decideRemote's git-needs classifier defaults its cwd independently of the preflight.
      const cwdSpy = vi.spyOn(process, 'cwd').mockReturnValue(cwd);
      const clockSpy = vi.spyOn(Date, 'now').mockReturnValue(now);
      const policy = { settings: { remote: { enabled: true, mode: 'always', clientPath: null, ...remote } }, sources: {} };
      const env = { LANE_POOL_ROOT: pool, HOME: home, ...extraEnv };
      try { await run({ cwd, env, policy, root: join(pool, '.admission', 'remote'), loadPerCore: () => 10 }); }
      finally {
        clockSpy.mockRestore();
        cwdSpy.mockRestore();
        rmSync(root, { recursive: true, force: true });
      }
    }
    const calledHosts = checkHealth => checkHealth.mock.calls.map(([args]) => args.host);

    it('preflight health keys the resolved default host, never the retired forge alias', async () => {
      await fixture(async args => {
        const checkHealth = vi.fn(async () => ({ ok: true }));
        expect(await decidePhaseRemote({ ...args, checkHealth })).toEqual(decision);
        expect(checkHealth.mock.calls).toEqual([[{
          root: args.root, settings: args.policy.settings.remote, host: DEFAULT_REMOTE_HOSTS[0].alias,
        }]]);
        expect(calledHosts(checkHealth)).not.toContain(undefined);
        expect(calledHosts(checkHealth)).not.toContain('forge');
      });
    });

    it('preflight health keys the resolved default host, never the retired forge alias (real health state)', async () => {
      await fixture(async args => {
        const readTelemetry = vi.fn(async () => ({ sampledAtET: easternTimestamp(now), cores: 8,
          loadPerCore: 0.12, memFreePct: 96, activeRuns: 0, recent: [] }));
        const ping = vi.fn(async () => true), clock = () => now;
        const checkHealth = vi.fn(args => checkRemoteHealth({ ...args, readTelemetry, ping, clock }));
        expect(await decidePhaseRemote({ ...args, checkHealth })).toEqual(decision);
        expect(calledHosts(checkHealth)).toEqual([DEFAULT_REMOTE_HOSTS[0].alias]);
        expect(existsSync(remoteHealthFile(args.root, 'mesa-01'))).toBe(true);
        expect(existsSync(join(args.root, 'health-g2.json'))).toBe(false);
        expect(readTelemetry.mock.calls).toEqual([[{ host: 'mesa-01' }]]);
        expect(ping).not.toHaveBeenCalled();
      }, { remote: { backoffMs: 120000, maxLoadPerCore: 0.8, minFreeRamPct: 15 } });
    });

    it.each([false, true])('configured remote.hosts are checked in list order; the first healthy one wins (first healthy=%s)', async firstHealthy => {
      await fixture(async args => {
        const checkHealth = vi.fn(async ({ host }) => host === 'a' && !firstHealthy
          ? { ok: false, reason: 'backoff-x' } : { ok: true });
        expect(await decidePhaseRemote({ ...args, checkHealth })).toEqual(decision);
        expect(calledHosts(checkHealth)).toEqual(firstHealthy ? ['a'] : ['a', 'b']);
      }, { remote: { hosts } });
    });

    it.each([
      ['empty', []], ['invalid alias', [{ alias: 'bad host', root: '/srv/forge-exec' }]],
      ['invalid root', [{ alias: 'mesa-01', root: '/tmp' }]], ['non-array', 'mesa-01'],
      ['oversized', Array.from({ length: 33 }, (_, i) => ({ alias: `host-${i}`, root: '/srv/forge-exec' }))],
    ])('an invalid remote.hosts stays local with zero health reads: %s', async (_name, hosts) => {
      await fixture(async args => {
        const checkHealth = vi.fn(async () => ({ ok: true }));
        expect(await decidePhaseRemote({ ...args, checkHealth })).toEqual({ remote: false, reason: 'invalid-remote-hosts' });
        expect(checkHealth).not.toHaveBeenCalled();
      }, { remote: { hosts } });
    });

    it.each([['absent', {}], ['undefined', { hosts: undefined }], ['null', { hosts: null }]])(
      'an absent or null remote.hosts uses the standard default: %s', async (_name, remote) => {
        await fixture(async args => {
          const checkHealth = vi.fn(async () => ({ ok: true }));
          expect(await decidePhaseRemote({ ...args, checkHealth })).toEqual(decision);
          expect(calledHosts(checkHealth)).toEqual(['mesa-01']);
        }, { remote });
      });

    it.each([
      ['throw', () => { throw Error('unreadable'); }, 'remote-health-unreadable'],
      ['null', () => null, 'remote-health-unreadable'],
      ['undefined', () => undefined, 'remote-health-unreadable'],
      ['no reason', () => ({ ok: false }), 'remote-health-unreadable'],
      ['non-boolean ok', () => ({ ok: 'yes' }), 'remote-health-unreadable'],
      ['false', () => false, 'remote-health-unreadable'],
      ['string', () => 'ok', 'remote-health-unreadable'],
      ['number', () => 1, 'remote-health-unreadable'],
      ['empty reason', () => ({ ok: false, reason: '' }), 'remote-health-unreadable'],
      ['non-string reason', () => ({ ok: false, reason: 42 }), 'remote-health-unreadable'],
      ['named refusal', () => ({ ok: false, reason: 'backoff-x' }), 'backoff-x'],
    ])("a refusal on every host stays local with the first host's reason: %s", async (name, first, reason) => {
      await fixture(async args => {
        const checkHealth = vi.fn(async ({ host }) => {
          if (host === 'a') return first();
          if (name === 'non-boolean ok') throw Error('unreadable second host');
          return { ok: false, reason: 'backoff-y' };
        });
        expect(await decidePhaseRemote({ ...args, checkHealth })).toEqual({ remote: false, reason });
        expect(calledHosts(checkHealth)).toEqual(['a', 'b']);
      }, { remote: { hosts } });
    });

    it.each([['throw', () => { throw Error('unreadable'); }], ['null', () => null]])(
      'a throwing or null first host does not stop the loop: %s', async (_name, first) => {
        await fixture(async args => {
          const checkHealth = vi.fn(async ({ host }) => host === 'a' ? first() : { ok: true });
          expect(await decidePhaseRemote({ ...args, checkHealth })).toEqual(decision);
          expect(calledHosts(checkHealth)).toEqual(['a', 'b']);
        }, { remote: { hosts } });
      });

    it('a local routing decision makes zero health reads', async () => {
      await fixture(async args => {
        const checkHealth = vi.fn(async () => ({ ok: true }));
        expect(await decidePhaseRemote({ ...args, loadPerCore: () => 0, checkHealth })).toEqual({
          remote: false, reason: 'remote.enabled=true (standard); loadPerCore=0 <= 0.6',
        });
        expect(checkHealth).not.toHaveBeenCalled();
      }, { remote: { mode: 'above-threshold', loadPerCoreThreshold: 0.6, hosts: [] } });
    });

    it('admission bypass makes zero health reads', async () => {
      await fixture(async args => {
        const checkHealth = vi.fn(async () => ({ ok: true }));
        expect(await decidePhaseRemote({ ...args, checkHealth })).toEqual({ remote: false, reason: 'admission-bypass' });
        expect(checkHealth).not.toHaveBeenCalled();
      }, { env: { CI: '1' }, remote: { hosts: [] } });
    });

    it.each([['valid', hosts], ['invalid', []]])('an unusable remote client makes zero health reads (%s hosts)', async (_name, hosts) => {
      await fixture(async args => {
        const checkHealth = vi.fn(async () => ({ ok: true }));
        expect(await decidePhaseRemote({ ...args, checkHealth })).toEqual({ remote: false, reason: 'remote-client-unusable' });
        expect(checkHealth).not.toHaveBeenCalled();
      }, { remote: { clientPath: 'relative/remote-exec.mjs', hosts } });
    });
  });
});

// Native child-process fixture: only admission IO and the nested npm wrapper are faked.
import { mkdtempSync, writeFileSync, readFileSync, rmSync, mkdirSync, symlinkSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, resolve, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execFileSync, spawnSync } from 'node:child_process';
const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
describe('verify-lane remote phase spawn', () => {
  const cases = [
    ['remote', 0, 'remote', false],
    ['local', 0, 'local', true],
    ['local-fallback', 0, 'local', false],
    ['unconfirmed', 124, 'unknown', false],
    ['unreadable', 0, 'unknown', false],
    ['raw', 0, 'local', true],
    ['raw', 0, 'local', true, 'npm run test:unit && node raw.cjs'],
    ['remote', 0, 'remote', false, "npx vitest run 'one.test.mjs' 'path with spaces.test.mjs' --reporter=dot --passWithNoTests --testTimeout=15000 --hookTimeout=30000",
      ['run', 'test:unit', '--', 'one.test.mjs', 'path with spaces.test.mjs', '--reporter=dot', '--passWithNoTests', '--testTimeout=15000', '--hookTimeout=30000']],
    ['remote', 0, 'remote', false, "npx vitest run 'one.test.mjs' 'path with spaces.test.mjs' --reporter=dot",
      ['run', 'test:unit', '--', 'one.test.mjs', 'path with spaces.test.mjs', '--reporter=dot']],
    ['raw', 0, 'local', true, 'npx vitest run one.test.mjs --unknown --passWithNoTests --testTimeout=15000 --hookTimeout=30000',
      ['vitest', 'run', 'one.test.mjs', '--unknown', '--passWithNoTests', '--testTimeout=15000', '--hookTimeout=30000']],
    ['local', 0, 'local', true, "npx vitest run 'one.test.mjs'", ['vitest', 'run', 'one.test.mjs']],
    ['local-fallback', 0, 'local', false, "npx vitest run 'one.test.mjs'", ['run', 'test:unit', '--', 'one.test.mjs']],
    ['raw', 0, 'local', true, 'npx vitest run guard.test.mjs --reporter=json --outputFile.json=report.json',
      ['vitest', 'run', 'guard.test.mjs', '--reporter=json', '--outputFile.json=report.json']],
    ['raw', 0, 'local', true, 'npx vitest run --maxWorkers=1 --minWorkers=1 --no-file-parallelism retry.test.mjs',
      ['vitest', 'run', '--maxWorkers=1', '--minWorkers=1', '--no-file-parallelism', 'retry.test.mjs']],
    ['raw', 0, 'local', true, "VERIFY_SCAN_FILES='../one.mjs' npx vitest run scan.test.mjs", ['vitest', 'run', 'scan.test.mjs']],
    ...[false, true].map(phaseAdmission => ['remote', 0, 'remote', false,
      "npx vitest run 'one.test.mjs'",
      ['run', 'test:unit', '--', 'one.test.mjs'], phaseAdmission]),
    // Admission deferral has no failing-test output; exit 75 with failures is pinned below.
    ['remote', 0, 'local', false, 'npm run check:standards', undefined, undefined, 75, 0, undefined, '', false],
    ['remote', 0, 'local', false, 'npm run test:unit', undefined, undefined, 1],
    ['local', 1, 'local', true, 'npm run test:unit', undefined, undefined, 0, 1],
    ...[false, true].flatMap(phaseAdmission => [0, 1].map(localExit => ['remote', localExit, 'local', false,
      "npx vitest run 'one.test.mjs'",
      ['run', 'test:unit', '--', 'one.test.mjs'], phaseAdmission, 1, localExit])),
    ['remote', 1, 'local', false, "npx vitest run 'one.test.mjs'", ['run', 'test:unit', '--', 'one.test.mjs'], true, 1, 1, 0],
    ...[false, true].map(phaseAdmission => ['remote', 1, 'local', false, "npx vitest run 'one.test.mjs'", ['run', 'test:unit', '--', 'one.test.mjs'], phaseAdmission, 1, 1, 1]),
  ];
  function verifyRemotePhase(mode, code, location, held, gateCommand, expectedArgs, phaseAdmission, remoteExit = 0, localExit = 0, retryExit, localBehavior = '', remoteFailure = true, confirmFallback = retryExit !== undefined) {
    const root = mkdtempSync(join(tmpdir(), 'verify-routing-'));
    try {
      execFileSync('git', ['init', '-q'], { cwd: root });
      execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '--allow-empty', '-qm', 'fixture'], { cwd: root });
      const events = join(root, 'events.jsonl');
      const heavy = pathToFileURL(resolve(repo, 'scripts/readiness/heavy-admission.mjs')).href;
      const routing = pathToFileURL(resolve(repo, 'scripts/lib/verify-remote-routing.mjs')).href;
      const gate = pathToFileURL(resolve(repo, 'scripts/lib/verify-lane-gate.mjs')).href;
      const laterPhases = phaseAdmission !== undefined;
      const confirmed = mode === 'remote' && remoteExit !== 0 && remoteExit !== 124
        && !(remoteExit === 75 && remoteFailure);
      // A red that survives the isolated retry is compared with origin/main; that unheld spawn needs its own slot.
      // Standards stays green there, since only a Vitest-only red is compared with the base.
      const baseCompared = retryExit !== undefined && retryExit !== 0;
      const watchdogKill = mode === 'watchdog' || localBehavior === 'watchdog';
      const signalKill = mode === 'signal' || localBehavior === 'signal';
      // Exit 124 from a proven wrapper fallback is local; the initial remote 124 never confirms.
      const infrastructureReason = watchdogKill ? 'verify-timeout' : signalKill ? 'verify-signal'
        : code === 124 && !confirmed ? 'remote-termination-unconfirmed' : null;
      const phasePlan = { command: `${gateCommand} && npm run check:standards`, testCommand: gateCommand,
        standardsCommand: 'npm run check:standards', scanCommands: [], gateReasons: [],
        decision: { mode: 'shrink', reasons: [], settingsSource: { standards: 'fixture' }, changedFiles: ['one.test.mjs'], targets: ['one.test.mjs'],
          referencedTests: [], relatedFiles: ['one.test.mjs'], standards: { run: true, scoped: false, policy: 'always' } } };
      const loader = join(root, 'loader.mjs');
      writeFileSync(loader, `export async function load(url, context, next) {
        if (url === ${JSON.stringify(pathToFileURL(resolve(repo, 'scripts/lib/host-load.mjs')).href)}) return {format:'module',shortCircuit:true,source:
          'export * from ' + JSON.stringify(url+'?actual') + '; export function hostLoadAdmission() { return {admitted:true}; }'};
        if (url === ${JSON.stringify(gate)} && process.env.ROUTING_PHASES === '1') return {format:'module',shortCircuit:true,source:
          'export * from ' + JSON.stringify(url+'?actual') + ';' +
          'export function resolveDefaultGate() { return ' + ${JSON.stringify(JSON.stringify(phasePlan))} + '; }'};
        if (url === ${JSON.stringify(heavy)} && process.env.ROUTING_NESTED !== '1') return {format:'module',shortCircuit:true,source:
          'export * from ' + JSON.stringify(url+'?actual') + ';' +
          "import {appendFileSync} from 'node:fs';" +
          "export async function acquireSlotBlocking({kind}) { appendFileSync(process.env.ROUTING_EVENTS, JSON.stringify({event:'acquire',kind})+'\\\\n'); return {ok:true,slot:0,waitedMs:0}; }" +
          "export function releaseOwnedSlot() { appendFileSync(process.env.ROUTING_EVENTS, JSON.stringify({event:'release'})+'\\\\n'); } export function heartbeatOwnedSlot() { appendFileSync(process.env.ROUTING_EVENTS, JSON.stringify({event:'heartbeat'})+'\\\\n'); }"};
        if (url === ${JSON.stringify(routing)}) return {format:'module',shortCircuit:true,source:
          'export * from ' + JSON.stringify(url+'?actual') + ';' +
          "export async function decidePhaseRemote() { return {remote:process.env.ROUTING_MODE !== 'local',reason:'fixture policy'}; }"};
        return next(url,context);
      }`);
      const preload = join(root, 'preload.mjs');
      writeFileSync(preload, `import {register} from 'node:module'; register(${JSON.stringify(pathToFileURL(loader).href)}, import.meta.url);`);
      const bin = join(root, 'bin'); mkdirSync(bin);
      const wrapper = `#!${process.execPath}
const fs=require('node:fs');
const originalMode=process.env.ROUTING_MODE;
const previous=fs.existsSync(process.env.ROUTING_EVENTS) ? fs.readFileSync(process.env.ROUTING_EVENTS,'utf8').trim().split('\\n').filter(Boolean).map(JSON.parse) : [];
const confirmation=originalMode==='remote' && previous.some(e=>e.event==='spawn' && !e.held && JSON.stringify(e.args)===JSON.stringify(process.argv.slice(2)));
const mode=confirmation && ${JSON.stringify(confirmFallback)} ? 'local-fallback' : originalMode;
const held=process.env.WE_HEAVY_ADMISSION_HELD === '1';
const retry=process.argv.includes('--maxWorkers=1');
const localBehavior=held || confirmation ? process.env.ROUTING_LOCAL_BEHAVIOR : '';
const exitCode=process.env.ROUTING_STANDARDS_EXIT && process.argv.includes('check:standards') ? Number(process.env.ROUTING_STANDARDS_EXIT)
  : held || confirmation ? (retry ? Number(process.env.ROUTING_RETRY_EXIT) : Number(process.env.ROUTING_LOCAL_EXIT)) : Number(process.env.ROUTING_REMOTE_EXIT);
fs.appendFileSync(process.env.ROUTING_EVENTS,JSON.stringify({event:'spawn',held, env:{WE_HEAVY_ADMISSION_HELD:process.env.WE_HEAVY_ADMISSION_HELD,WE_FORGE_GATE_DISPATCH:process.env.WE_FORGE_GATE_DISPATCH}, report:!!process.env.WE_VERIFY_REMOTE_REPORT, executable:require('node:path').basename(process.argv[1]), args:process.argv.slice(2)})+'\\n');
if(mode==='nested-local') {
  const child = require('node:child_process').spawnSync(process.execPath, ['--import', ${JSON.stringify(preload)}, ${JSON.stringify(resolve(repo, 'scripts/readiness/heavy-admission.mjs'))}, 'run', '--repo='+process.cwd(), '--', process.execPath, 'nested-child.cjs'], {
    stdio:'inherit', env:{...process.env, ROUTING_NESTED:'1', LANE_POOL_ROOT:${JSON.stringify(join(root, 'pool'))}, WE_PLATFORM_PREFERENCES:${JSON.stringify(join(root, 'preferences.json'))}, CI:'', WE_HEAVY_ADMISSION:'on'}
  });
  process.exit(child.status ?? 3);
}
if(mode==='local-fallback') {
  if(held && !retry) throw Error('double local admission');
  if(!held) fs.appendFileSync(process.env.ROUTING_EVENTS,JSON.stringify({event:'nested-acquire'})+'\\n');
}
if(['remote','local-fallback'].includes(mode) && !held)fs.appendFileSync(process.env.WE_VERIFY_REMOTE_REPORT,JSON.stringify({location:mode,receiptId:confirmation?'run-654321':'run-123456',exitCode})+'\\n');
if(mode==='unreadable')fs.writeFileSync(process.env.WE_VERIFY_REMOTE_REPORT,'{');
if(exitCode && (held || confirmation || mode !== 'remote' || process.env.ROUTING_REMOTE_FAILURE === '1')) {
  const local=held || confirmation || mode==='local-fallback';
  const file=local ? (process.env.ROUTING_RETRY_EXIT ? 'local.test.mjs' : 'one.test.mjs') : 'remote.test.mjs';
  fs.writeSync(2,' FAIL  '+file+' > '+(local?'local':'remote')+' failure\\nAssertionError: fixture failure\\n');
  fs.writeSync(1,' Test Files  1 failed (1)\\n Tests  1 failed (1)\\n Duration  1s\\n');
}
if((mode === 'watchdog' && !held) || localBehavior === 'watchdog') { ${keepAliveScript({ maxLifetimeMs: 15000 })} }
else if(mode === 'signal' && !held) process.kill(process.pid, 'SIGTERM');
else if(localBehavior === 'signal') setTimeout(() => process.kill(process.pid, 'SIGTERM'), 1200);
else if(mode === 'remote' && (!held || process.env.ROUTING_LOCAL_DELAY === '1')) setTimeout(() => process.exit(exitCode), 1200);
else process.exit(mode==='unconfirmed'?124:exitCode);
`;
      writeFileSync(join(bin, 'npm'), wrapper, { mode: 0o755 });
      writeFileSync(join(bin, 'npx'), wrapper, { mode: 0o755 });
      writeFileSync(join(root, 'raw.cjs'), wrapper.replace(/^#!.*\n/, ''));
      const foreignWrapper = join(root, 'foreign/scripts/readiness/heavy-admission.mjs');
      mkdirSync(resolve(foreignWrapper, '..'), { recursive: true });
      writeFileSync(foreignWrapper, "import {createRequire} from 'node:module'; const require=createRequire(import.meta.url);\n" + wrapper.replace(/^#!.*\n/, ''));
      // PR #6769 — remote rewrites need the checkout's own admission wrapper; this fixture is a WE-shaped checkout.
      const ownWrapper = join(root, 'scripts/readiness/heavy-admission.mjs');
      mkdirSync(resolve(ownWrapper, '..'), { recursive: true });
      writeFileSync(ownWrapper, "import {createRequire} from 'node:module'; const require=createRequire(import.meta.url);\n" + wrapper.replace(/^#!.*\n/, ''));
      // PR #6772 — `npm run test:unit` is named only where the checkout's own script wraps itself: WE's real scripts.
      const { scripts: weScripts } = JSON.parse(readFileSync(resolve(repo, 'package.json'), 'utf8'));
      writeFileSync(join(root, 'package.json'), JSON.stringify({ scripts: { 'test:unit': weScripts['test:unit'], 'check:standards': weScripts['check:standards'] } }));
      mkdirSync(join(root, 'pool'));
      writeFileSync(join(root, 'preferences.json'), JSON.stringify({ heavyAdmission: { remote: { enabled: false } } }));
      writeFileSync(join(root, 'nested-child.cjs'), `const fs=require('node:fs');
const events=fs.readFileSync(process.env.ROUTING_EVENTS,'utf8');
const again=events.includes('nested-child');
fs.appendFileSync(process.env.ROUTING_EVENTS,JSON.stringify({event:'nested-child',held:process.env.WE_HEAVY_ADMISSION_HELD==='1'})+'\\n');
if(!again)process.stderr.write(' FAIL  one.test.mjs > first local failure\\nAssertionError: first local failure\\n');
process.exit(again?0:1);`);
      if (retryExit !== undefined) {
        writeFileSync(join(root, 'local.test.mjs'), '// untouched fixture\n');
        execFileSync('git', ['add', 'local.test.mjs'], { cwd: root });
        execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'untouched test'], { cwd: root });
        execFileSync('git', ['branch', 'origin/main'], { cwd: root });
      }
      const command = gateCommand ?? (mode === 'raw' ? 'node raw.cjs' : 'npm run test:unit');
      const result = spawnSync(process.execPath, ['--import', preload, resolve(repo, 'scripts/verify-lane.mjs'),
        ...(laterPhases ? [] : ['--gate=' + command]), '--json'], {
        cwd: root, encoding: 'utf8', timeout: 30000,
        env: { ...process.env, LANE_POOL_ROOT: join(root, 'pool'), PATH: bin + ':' + process.env.PATH, ROUTING_MODE: mode, ROUTING_EVENTS: events,
          ROUTING_REMOTE_EXIT: String(remoteExit), ROUTING_LOCAL_EXIT: String(localExit),
          ROUTING_REMOTE_FAILURE: remoteFailure ? '1' : '0',
          ROUTING_LOCAL_DELAY: confirmed && !laterPhases ? '1' : '0',
          ROUTING_RETRY_EXIT: retryExit === undefined ? '' : String(retryExit), WE_VERIFY_ISOLATED_RETRY: 'untouched', WE_VERIFY_RETRY_FAILED: '0',
          ROUTING_STANDARDS_EXIT: baseCompared || (mode === 'local-fallback' && retryExit !== undefined) ? '0' : '',
          WE_VERIFY_RUN_ALL_PHASES: '1', WE_FORGE_GATE_DISPATCH: '1',
          ...(watchdogKill ? { WE_VERIFY_PHASE_TIMEOUT_MS: '2000' } : {}), ROUTING_LOCAL_BEHAVIOR: localBehavior,
          ROUTING_PHASES: laterPhases ? '1' : '0',
          // phasePlan above supplies the complete fixture plan without named guards.
          ...(laterPhases ? { WE_VERIFY_PHASE_ADMISSION: phaseAdmission ? '1' : '0' } : {}),
          WE_BUILD_FINAL_GATE: 'related', WE_BUILD_FINAL_GATE_STANDARDS: 'selected', WE_VERIFY_SLOT_HEARTBEAT_MS: '1000' },
      });
      expect(result.error, result.stderr).toBeUndefined();
      const expectedStatus = infrastructureReason ? 3 : code === 0 ? 0 : 2;
      expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(expectedStatus);
      const marker = JSON.parse(readFileSync(join(root, '.git/.lane-verify'), 'utf8'));
      const observed = readFileSync(events, 'utf8').trim().split('\n').map(JSON.parse);
      const confirmedRanOn = confirmFallback
        ? { location: 'local', ...(localExit > 0 ? { failureLocation: 'local' } : {}),
          localExitCode: localExit, remoteRedConfirmed: 'forge-unreachable' }
        : { location: 'remote', receiptId: 'run-654321',
          ...(localExit > 0 ? { failureLocation: 'remote' } : {}), remoteRedConfirmed: 'forge' };
      const finalLocation = confirmed ? confirmedRanOn.location : location;
      const confirmationCount = confirmed ? (laterPhases && !baseCompared ? 2 : 1) : 0;
      expect(observed.filter(e => e.event === 'acquire')).toHaveLength((held ? 1 : 0) + (retryExit !== undefined ? 1 : 0) + (baseCompared ? 1 : 0));
      expect(observed.filter(e => e.event === 'release')).toHaveLength(observed.filter(e => e.event === 'acquire').length);
      expect(observed.find(e => e.event === 'spawn')).toMatchObject({held,report:true});
      for (const spawn of observed.filter(e => e.event === 'spawn')) {
        expect(spawn.env).toEqual(spawn.held
          ? { WE_HEAVY_ADMISSION_HELD: '1' }
          : { WE_FORGE_GATE_DISPATCH: '1' });
      }
      if (expectedArgs) expect(observed.find(e => e.event === 'spawn')).toMatchObject({
        executable: held ? 'npx' : 'npm', args: expectedArgs,
      });
      if (command === 'npm run test:unit && node raw.cjs') {
        expect(observed.filter(e => e.event === 'spawn').map(e => ({ executable: e.executable, args: e.args, held: e.held })))
          .toEqual([
            { executable: 'npm', args: ['run', 'test:unit'], held: true },
            { executable: 'raw.cjs', args: [], held: true },
          ]);
      }
      if (laterPhases) {
        expect(marker.phases.admissionMode).toBe(phaseAdmission ? 'phase' : 'gate');
        // Shared gate admission must never replay the first phase's rewritten Vitest command.
        expect(observed.filter(e => e.event === 'spawn').map(e => ({ executable: e.executable, args: e.args })))
          .toEqual([
            { executable: 'npm', args: expectedArgs },
            ...(confirmed ? [{ executable: 'npm', args: expectedArgs }] : []),
            ...(retryExit !== undefined ? [{ executable: 'npx', args: ['vitest', 'run', '--maxWorkers=1', '--minWorkers=1', '--no-file-parallelism', './local.test.mjs'] }] : []),
            { executable: 'npm', args: ['run', 'check:standards'] },
            ...(baseCompared ? [{ executable: 'npx', args: ['vitest', 'run', '--maxWorkers=1', '--minWorkers=1', '--no-file-parallelism', './local.test.mjs'] }] : []),
            ...(confirmed && !baseCompared ? [{ executable: 'npm', args: ['run', 'check:standards'] }] : []),
          ]);
        expect(marker.ranOn.phases.standards).toEqual(confirmed && !baseCompared
          ? confirmedRanOn
          : mode === 'local-fallback' ? { location: 'local', localExitCode: 0 } : { location: 'remote', receiptId: 'run-123456' });
        if (confirmed) expect(observed.filter(e => e.event === 'acquire').map(e => e.kind)).toEqual(
          baseCompared ? (phaseAdmission ? ['files', 'files'] : ['selected', 'selected'])
            : retryExit !== undefined ? [phaseAdmission ? 'files' : 'selected'] : []);
      }
      expect(observed.filter(e => e.event === 'nested-acquire')).toHaveLength(mode === 'local-fallback' ? (laterPhases ? 2 : 1) : confirmFallback ? confirmationCount : 0);
      const phase = laterPhases || command.startsWith('npm run test:unit') ? 'vitest' : command.startsWith('npm run check:standards') ? 'standards' : 'gate';
      // The base-compare case keeps standards remote and green, so the gate as a whole ran mixed.
      expect(marker.ranOn).toMatchObject({ location: baseCompared ? 'mixed' : finalLocation, phases: { [phase]: { location: finalLocation } } });
      if (confirmed) {
        expect(marker.ranOn.phases[phase]).toEqual(confirmedRanOn);
        expect(result.stderr.split(`verify-lane: remote phase red (exit ${remoteExit}) - confirming on Forge`)).toHaveLength(confirmationCount + 1);
        expect(observed.filter(e => e.event === 'spawn' && e.held)).toHaveLength(retryExit !== undefined ? 1 : 0);
        if (!laterPhases) {
          expect(observed.filter(e => e.event === 'spawn')).toHaveLength(2);
          expect(observed.filter(e => e.event === 'heartbeat')).toHaveLength(0);
          expect(observed.filter(e => e.event === 'spawn')[1]).toMatchObject({
            held: false, env: { WE_FORGE_GATE_DISPATCH: '1' }, executable: 'npm',
            args: observed.find(e => e.event === 'spawn').args,
          });
        }
      } else {
        expect(result.stderr).not.toContain('confirming on Forge');
        if (!laterPhases && retryExit === undefined && command !== 'npm run test:unit && node raw.cjs') expect(observed.filter(e => e.event === 'spawn')).toHaveLength(1);
      }
      const fallbackLog = join(admissionLockRoot(root, { ...process.env, LANE_POOL_ROOT: join(root, 'pool') }), 'remote-fallbacks.jsonl');
      const fallbackRows = existsSync(fallbackLog) ? readFileSync(fallbackLog, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) : [];
      expect(fallbackRows.filter(row => row.reason === 'remote-red-confirm')).toEqual([]);
      expect(result.stderr).not.toContain('remote-red-confirm');
      expect(result.stderr.includes('verify-lane: Forge unreachable for the confirm run - confirmed on the Mac')).toBe(confirmed && confirmFallback);
      expect(marker.ranOn.phases[phase]).not.toHaveProperty('remoteRedConfirmedLocally');
      if (mode === 'nested-local') {
        expect(observed.filter(e => e.event === 'nested-child')).toEqual([{event:'nested-child',held:true}]);
        expect(result.stderr).toContain('heavy-admission: local (remote.enabled=false');
        expect(result.stderr).not.toContain('heavy-admission: remote');
        expect(marker.failureDetails.summary).toContain('first local failure');
        expect(marker.ranOn.phases[phase]).not.toHaveProperty('remoteRedConfirmed');
      }
      if (mode === 'remote' && !confirmed) {
        expect(marker.ranOn.phases[phase].receiptId).toBe('run-123456');
        expect(observed.filter(e => e.event === 'heartbeat')).toHaveLength(0);
      }
      if (infrastructureReason) {
        expect(marker.status).toBe('infrastructure-failure');
        expect(marker.infrastructure.reason).toBe(infrastructureReason);
        if (confirmed) expect(marker.ranOn.phases[phase]).toEqual(confirmedRanOn);
        else expect(marker.ranOn.phases[phase]).not.toHaveProperty('remoteRedConfirmed');
        if (code === 124) expect(marker.exitCode).toBe(124);
        if (watchdogKill) {
          expect(result.stderr).toContain('phase exceeded phaseTimeoutMs=2000');
          expect(marker.infrastructure).toMatchObject({ signal: 'SIGKILL', phase: 'gate', ceilingMs: 2000 });
        }
        if (signalKill) expect(marker.infrastructure.signal).toBe('SIGTERM');
      } else expect(marker.status).toBe(code === 0 ? 'green' : 'red');
      if (confirmed && code === 124) {
        expect(marker).not.toHaveProperty('infrastructure');
        expect(marker.exitCode).toBe(124);
      }
      if (code !== 0 && !infrastructureReason) {
        const retainedRemoteFailure = mode === 'remote' && !confirmed;
        expect(marker.failureDetails.summary).toContain(retainedRemoteFailure ? 'remote failure' : 'local failure');
        expect(marker.failureDetails.summary).not.toContain(retainedRemoteFailure ? 'local failure' : 'remote failure');
        if (retainedRemoteFailure) {
          expect(marker.exitCode).toBe(75);
          expect(marker.failureDetails.tests).toEqual([{ file: 'remote.test.mjs', name: 'remote failure' }]);
          expect(marker).not.toHaveProperty('infrastructure');
        }
      }
      if (baseCompared) {
        const baseSpawn = observed.findLastIndex(e => e.event === 'spawn');
        expect(observed[baseSpawn]).toMatchObject({ held: false, executable: 'npx' });
        expect(observed[baseSpawn - 1]).toMatchObject({ event: 'acquire', kind: phaseAdmission ? 'files' : 'selected' });
        expect(observed.slice(baseSpawn + 1).filter(e => e.event !== 'heartbeat')).toEqual([{ event: 'release' }]);
      } else if (retryExit !== undefined) {
        expect(marker.isolatedRetry).toBe('flaky-outside-diff');
        expect(marker.retriedFailures).toEqual([{ file: 'local.test.mjs', kind: 'assertion' }]);
      }
    } finally { rmSync(root, { recursive:true,force:true }); }
  }
  it.each(cases)('%s phase (exit %i, %s, held=%s): %s preserves admission and terminal evidence (argv=%j, phaseAdmission=%s, remoteExit=%s, localExit=%s, retryExit=%s)', verifyRemotePhase);
  it.each(['npm run test:unit', 'npm run check:standards'])('remote exit 75 with recorded failures stays red without confirmation: %s', command => {
    verifyRemotePhase('remote', 75, 'remote', false, command, undefined, undefined, 75);
  });
  it('remote test admission deferral without failures is confirmed by a second Forge dispatch', () => {
    verifyRemotePhase('remote', 0, 'local', false, 'npm run test:unit', undefined, undefined, 75, 0, undefined, '', false);
  });
  it('a green second Forge job overrides the remote red without taking local admission', () => {
    verifyRemotePhase('remote', 0, 'local', false, 'npm run test:unit', undefined, undefined, 1);
  });
  it.each([0, 1])('Forge-unreachable confirm uses wrapper local fallback and logs the reason (exit %i)', exitCode => {
    verifyRemotePhase('remote', exitCode, 'local', false, 'npm run test:unit', undefined, undefined, 1, exitCode, undefined, '', true, true);
  });
  it.each([false, true])('local-fallback red in an untouched file gets one admitted isolated retry (phaseAdmission=%s)', phaseAdmission => {
    verifyRemotePhase('local-fallback', 0, 'local', false, "npx vitest run 'one.test.mjs'", ['run', 'test:unit', '--', 'one.test.mjs'], phaseAdmission, 1, 0, 0);
  });
  it('a foreign directory with the wrapper suffix retains local admission in the spawned child', () => {
    verifyRemotePhase('raw', 0, 'local', true, 'node foreign/scripts/readiness/heavy-admission.mjs run -- vitest run');
  });
  it('nested local decision preserves the first local failure after remote preflight', () => {
    verifyRemotePhase('nested-local', 1, 'local', false, 'npm run test:unit', undefined, undefined, 1);
  });
  it('remote watchdog timeout remains infrastructure failure without confirmation', () => {
    verifyRemotePhase('watchdog', 2, 'unknown', false);
  }, 15000);
  it('remote signal remains infrastructure failure without confirmation', () => {
    verifyRemotePhase('signal', 2, 'unknown', false);
  });
  it('Forge-unreachable confirmation exit 124 is a local red, never remote-termination-unconfirmed', () => {
    verifyRemotePhase('remote', 124, 'local', false, 'npm run test:unit', undefined, undefined, 1, 124, undefined, '', true, true);
  });
  it('Forge-unreachable confirmation hitting the phase ceiling is a local verify-timeout, never remote-unconfirmed', () => {
    verifyRemotePhase('remote', 2, 'local', false, 'npm run test:unit', undefined, undefined, 1, 0, undefined, 'watchdog', true, true);
  }, 20000);
  it('Forge-unreachable confirmation killed by a signal is a local verify-signal, never remote-unconfirmed', () => {
    verifyRemotePhase('remote', 2, 'local', false, 'npm run test:unit', undefined, undefined, 1, 0, undefined, 'signal', true, true);
  });
});

describe('R332: scan phases and whole-gate chains route to Forge', () => {
  const scan = (files = ['scripts/a.mjs', 'dir/b-c.mjs']) => `VERIFY_SCAN_FILES='${JSON.stringify(files).replaceAll("'", "'\\''")}'`;
  const remote = { remote: true };
  it('bounds classification of repeated quoted assignments without losing local refusals or remote routing', () => {
    const prefix = "TZ='UTC' ".repeat(40);
    const cases = [
      { command: `${prefix}node scripts/x.mjs`, remote: true, local: true },
      { command: `${prefix}npx vitest run scripts/x.test.mjs`, remote: true, local: false },
      { command: `${prefix}npx vitest run scripts/x.test.mjs`, remote: false, local: true },
      { command: `${prefix}' npx vitest run scripts/x.test.mjs`, remote: true, local: true },
      { command: `${prefix}npx vitest run scripts/x.test.mjs && node scripts/x.mjs`, remote: true, local: true },
    ];
    // A child timeout bounds even synchronous regexp backtracking; a Vitest timeout cannot interrupt it.
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', `
      import { phaseAdmissionPlan } from ${JSON.stringify(pathToFileURL(resolve(repo, 'scripts/lib/verify-remote-routing.mjs')).href)};
      const plans = ${JSON.stringify(cases)}.map(({ command, remote }) => phaseAdmissionPlan({ command, decision: { remote } }));
      process.stdout.write(JSON.stringify(plans));
    `], { encoding: 'utf8', timeout: 5000, maxBuffer: 65536 });
    expect(result.error).toBeUndefined();
    expect(result.status).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual(cases.map(({ command, local }) => ({
      command: local ? command : command.replace('npx vitest run', 'npm run test:unit --'),
      takeLocalSlot: local, setHeld: local,
    })));
  }, 10000);
  it('routes a repo-scan command whose changed-file JSON is single-quoted', () => {
    const prefix = scan();
    const command = `${prefix} npx vitest run 'scripts/lib/__tests__/lane-git-diet.test.mjs' scripts/x.test.mjs --testTimeout=15000 --hookTimeout=30000`;
    expect(phaseAdmissionPlan({ command, decision: remote })).toEqual({
      command: `${prefix} npm run test:unit -- 'scripts/lib/__tests__/lane-git-diet.test.mjs' scripts/x.test.mjs --testTimeout=15000 --hookTimeout=30000`,
      takeLocalSlot: false, setHeld: false });
    expect(phaseAdmissionPlan({ command, decision: { remote: false } })).toEqual({ command, takeLocalSlot: true, setHeld: true });
  });
  it.each([
    ["VERIFY_SCAN_FILES='{\"a\":1}'", 'non-array JSON'],
    ["VERIFY_SCAN_FILES='[\"/etc/passwd\"]'", 'absolute path'],
    ["VERIFY_SCAN_FILES='[\"a\"]' VERIFY_SCAN_ROOT=/tmp/x", 'unlisted env key'],
    ["SECRET_TOKEN='x'", 'secret-shaped env key'],
    ["VERIFY_SCAN_FILES='[\"a\"]\ntouch /tmp/pwn'", 'newline in value'],
  ])('keeps a scan command with %s local (%s)', (prefix) => {
    const command = `${prefix} npx vitest run scripts/x.test.mjs`;
    expect(phaseAdmissionPlan({ command, decision: remote })).toEqual({ command, takeLocalSlot: true, setHeld: true });
  });
  it.each([['dir/b c.mjs'], ["d'e.mjs"]])('keeps a scan command naming a path Forge refuses local: %s', path => {
    const command = `${scan([path])} npx vitest run scripts/x.test.mjs`;
    expect(phaseAdmissionPlan({ command, decision: remote })).toEqual({ command, takeLocalSlot: true, setHeld: true });
  });
  it('keeps a scan command with a stray quote or trailing shell syntax local', () => {
    for (const command of [`${scan()}' npx vitest run x.test.mjs`, `${scan()} npx vitest run x.test.mjs; rm -rf x`,
      `${scan()} node scripts/x.mjs`]) {
      expect(phaseAdmissionPlan({ command, decision: remote })).toEqual({ command, takeLocalSlot: true, setHeld: true });
    }
  });
  it('routes the whole verify gate chain and keeps its original text', () => {
    for (const command of ['npm run test:unit && npm run check:standards', 'npm run test:unit',
      'npm test && npm run check:standards'.replace('npm test', 'npm run test:unit -- scripts/a.test.mjs'),
      'npm run test:unit && npm run check:standards -- --local --files=a.md,b.mjs']) {
      expect(phaseAdmissionPlan({ command, decision: remote })).toEqual({ command, takeLocalSlot: false, setHeld: false });
      expect(phaseAdmissionPlan({ command, decision: { remote: false } }).takeLocalSlot).toBe(true);
    }
  });
  it('wraps vitest segments of a mixed chain and leaves npm segments alone', () => {
    const command = 'npx vitest run scripts/a.test.mjs && npm run check:standards';
    expect(phaseAdmissionPlan({ command, decision: remote }))
      .toEqual({ command: 'npm run test:unit -- scripts/a.test.mjs && npm run check:standards', takeLocalSlot: false, setHeld: false });
  });
  it('a quoted vitest file in a mixed chain is wrapped like an unquoted one (formerly a keep-local case)', () => {
    expect(phaseAdmissionPlan({ command: "npx vitest run 'one.test.mjs' && npm run check:standards", decision: { remote: true } }))
      .toEqual({ command: "npm run test:unit -- 'one.test.mjs' && npm run check:standards", takeLocalSlot: false, setHeld: false });
  });
  it.each([
    'npm run test:unit && node scripts/x.mjs',
    'npm run test:unit && npm run build',
    'npm run test:unit || npm run check:standards',
    'npm run test:unit; npm run check:standards',
    'npm run test:unit && npm run check:standards -- --bogus',
    'npm run test:unit && npm run check:standards && echo done',
    'npm run test:unit -- --coverage && npm run check:standards',
    'npm run check:standards -- --files=a$(id)',
  ])('keeps a chain with an ineligible segment local: %s', command => {
    expect(phaseAdmissionPlan({ command, decision: remote })).toEqual({ command, takeLocalSlot: true, setHeld: true });
  });
  it('routes the always-run guard remote (report copied back locally) and keeps soak (--config) local', () => {
    const guard = "npx vitest run a.test.mjs --reporter=default --reporter=json --outputFile.json='/tmp/r/report.json' --testTimeout=15000";
    expect(phaseAdmissionPlan({ command: guard, decision: remote })).toMatchObject({ takeLocalSlot: false, setHeld: false });
    for (const command of [
      'npx vitest run --config vitest.soak.config.ts scripts/conveyor/soak/breaks/x.soak.test.mjs',
    ]) expect(phaseAdmissionPlan({ command, decision: remote })).toEqual({ command, takeLocalSlot: true, setHeld: true });
  });
});


let savedNetworkDisabled;
beforeEach(() => { savedNetworkDisabled = process.env.CODEX_SANDBOX_NETWORK_DISABLED; delete process.env.CODEX_SANDBOX_NETWORK_DISABLED; });
afterEach(() => { if (savedNetworkDisabled === undefined) delete process.env.CODEX_SANDBOX_NETWORK_DISABLED; else process.env.CODEX_SANDBOX_NETWORK_DISABLED = savedNetworkDisabled; });
describe('H10 heavy-default verify phase placement', () => {
  it.each([[false,0.1],[true,0.1],[true,0.9]])('network off=%s load=%s', async (offline,load) => {
    const root = mkdtempSync(join(tmpdir(),'mesa-phase-'));
    const cwd = join(root,'checkout'), pool = join(root,'pool'); mkdirSync(cwd); mkdirSync(pool);
    const env = {HOME:join(root,'home'),LANE_POOL_ROOT:pool,...(offline ? {CODEX_SANDBOX_NETWORK_DISABLED:'1'} : {})};
    const checkHealth = vi.fn(async () => ({ok:true}));
    const policy = resolveAdmissionPolicy({platform:{remote:{enabled:true,mode:'heavy-default',loadPerCoreThreshold:0.6}},env});
    try {
      const result = await decidePhaseRemote({cwd,env,policy,argv:['npm','run','check:standards'],loadPerCore:()=>load,checkHealth});
      expect(result).toEqual(offline ? {remote:false,reason:'sandbox-network-off'} : {remote:true,reason:'remote.enabled=true (platform); mode=heavy-default kind=standards'});
      expect(checkHealth).toHaveBeenCalledTimes(offline ? 0 : 1);
    } finally { rmSync(root,{recursive:true,force:true}); }
  });
});
