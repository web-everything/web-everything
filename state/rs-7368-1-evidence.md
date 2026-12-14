# RS-7368-1 evidence

## Pre-review repair: bound the actual read

The growth race is confirmed: stat is a preflight classification, not a bound on a subsequent whole-file read. The read-only injected fs interface now supplies statSync/openSync/readSync/closeSync. There is no whole-file fallback. Production callers are absent (confirmed by scoped rg); only the ledger tests inject this interface. Existing fixture assertions are retained while their read mocks move to the bounded interface.

The reader allocates at most MAX_BYTES + 1, reads only the remaining capacity, requires integer progress within the requested length, and stops at EOF or the cap. Read/open/close failures produce unknown/unreadable; reaching MAX_BYTES + 1 produces unknown/oversized without parsing, requiring caller refusal/repair as before. Closing an opened descriptor is attempted on every path; a close failure also refuses the read. The loop is bounded by the byte cap because every continuing iteration advances by at least one byte.

Red command: `node scripts/readiness/heavy-admission.mjs run --wait-ms=1800000 -- npx vitest run scripts/lib/daemon-rebuild/__tests__/omission-ledger.test.mjs -t 'concurrent growth requests'`. Observed exit 1, one executed failing test: `concurrent growth requests and reads at most MAX_BYTES + 1 bytes, never the whole file`. The whole-file spy was called once, contradicting the zero-call assertion. The fixture grows a temporary file to four times the cap after its real stat and records requested bytes, actual bytes and the reader allocation; no host state is read.

Green command: `node scripts/readiness/heavy-admission.mjs run --wait-ms=1800000 -- npx vitest run scripts/lib/daemon-rebuild/__tests__/omission-ledger.test.mjs`. Observed exit 0: `Tests 107 passed (107)`, duration 1.58s. No whole-file compatibility fallback was added. The regression's red run used the actual former implementation, so restoring whole-file reading is already demonstrated to fail the new test. Reader error fixtures now inject the read-only descriptor interface and still assert unknown/unreadable; their coverage adds open/close failures and verifies that parsing never follows an IO failure.

Repaired implementation size: 124 module lines + 5 state.mjs lines = 129 non-test lines; state.mjs is unchanged by this repair. No production caller, setting, existing pin or out-of-scope file was edited.

Repair temporary-cwd proof: created a fresh directory under the task TMPDIR using `mktemp -d "$TMPDIR/rs-7368-repair-cwd.XXXXXX"`. From that cwd, ran `node "$LANE/scripts/readiness/heavy-admission.mjs" run --local --wait-ms=1800000 -- npx --prefix "$LANE" vitest run --root "$LANE" scripts/lib/daemon-rebuild/__tests__/omission-ledger.test.mjs`. Observed exit 0, `Tests 107 passed (107)`, duration 1.77s. All new cases use injected IO or files inside their temporary fixture; none reads the host or checkout.

Repair standards command: `node scripts/readiness/heavy-admission.mjs run --local --wait-ms=1800000 -- npm run check:standards`. Observed exit 0: `0 error(s), 7621 warning(s)`. `git diff --check` also passed after removing the evidence file's trailing blank line. The earlier regression/soak/mutant runs below are retained as historical results; this repair reran only the affected ledger test file plus standards. The prior live-proof identification stop remains unchanged and unverified. No commit or push was performed.

## Mutant proof and final restored green

The first M1 invocation used `-t '^T2 '` and selected zero tests; it was rejected as evidence and the harness restored the source. The filters below omit the incorrect full-name anchor. Each mutant then executed its named case(s) once, failed as expected, and was reverted in a finally block. The runner also compared both restored source files byte-for-byte with their saved originals. No test assertion was edited during mutation proof.

Each command used `node scripts/readiness/heavy-admission.mjs run --local --wait-ms=1800000 -- npx vitest run scripts/lib/daemon-rebuild/__tests__/omission-ledger.test.mjs -t '<filter>'`. `--local` retains normal shared host admission while keeping sequential mutation probes in this checkout.

| Mutant | Filter | Observed tests | Exit |
| --- | --- | --- | --- |
| M1 object-backed store | `T2 ` | 1 failed, 97 skipped | 1 |
| M2 missing becomes empty | `T1 ` | 1 failed, 97 skipped | 1 |
| M3 latest sha only | `T3 ` | 1 failed, 97 skipped | 1 |
| M4 truthy ancestry | `T7 prune ` | 1 failed, 97 skipped | 1 |
| M5 no size bounds | `T5 ` | 4 failed, 94 skipped | 1 |
| M6 accept unknown write | `T8 refuses ` | 1 failed, 97 skipped | 1 |
| M7 skip bad entries | `T4 ` | 31 failed, 5 passed, 62 skipped | 1 |
| M8 reject leading underscore | `T2 ` | 1 failed, 97 skipped | 1 |
| M9 no rename-failure cleanup | `T12 .*rename failure` | 1 failed, 97 skipped | 1 |
| M10 ignore env | `T9 ` | 1 failed, 97 skipped | 1 |
| M11 mutate input | `T11 addOmitted returns ` | 1 failed, 97 skipped | 1 |
| M12 unlink after collision | `T12 .*collision failure` | 1 failed, 97 skipped | 1 |

After all restorations, repeated the temporary-cwd command recorded below. Observed exit 0:
```text
✓ scripts/lib/daemon-rebuild/__tests__/omission-ledger.test.mjs (98 tests) 65ms
Test Files 1 passed (1)
Tests 98 passed (98)
Duration 2.11s
```

Final scope probe: `git diff --check` passed; the only tracked-file modification is the five-line state.mjs addition. Untracked deliverables are the omission module, its test file and this explicitly requested evidence record. Existing tests, pins, standards/, design-map/ and scripts/ci/test-timings.json are unchanged. No production adoption caller or setting was changed. No commit, push or PR action was performed.


## Scoped regression and hermetic cwd results

Regression command: `node scripts/readiness/heavy-admission.mjs run --wait-ms=1800000 -- npx vitest run scripts/lib/daemon-rebuild/__tests__/adopt-then-add.test.mjs scripts/lib/daemon-rebuild/__tests__/audited-tip-drivers.test.mjs scripts/lib/daemon-rebuild/__tests__/evidence-readers.test.mjs scripts/lib/daemon-rebuild/__tests__/operator-retirement.test.mjs scripts/lib/daemon-rebuild/__tests__/orchestrator-ask.test.mjs scripts/lib/daemon-rebuild/__tests__/overlay-stale.test.mjs scripts/lib/daemon-rebuild/__tests__/pin-provenance.test.mjs scripts/lib/daemon-rebuild/__tests__/preview.test.mjs scripts/lib/daemon-rebuild/__tests__/probation.test.mjs scripts/lib/daemon-rebuild/__tests__/rebuild-job.test.mjs scripts/lib/daemon-rebuild/__tests__/review-compatibility.test.mjs scripts/lib/__tests__/daemon-rebuild.test.mjs scripts/lib/__tests__/daemon-rebuild-ready.test.mjs scripts/lib/__tests__/daemon-rebuild-force-adopt.test.mjs`.

Observed exit 0: `Test Files 14 passed (14)`, `Tests 1678 passed (1678)`, duration 358.72s. All existing suites and pins remain unedited.

Import-chain command: `node scripts/readiness/heavy-admission.mjs run --wait-ms=1800000 -- npx vitest run --config vitest.soak.config.ts scripts/conveyor/soak/breaks/deps-job-builtins-only-import-chain.soak.test.mjs`.

Observed executed output (exit 0):
```text
✓ scripts/conveyor/soak/breaks/deps-job-builtins-only-import-chain.soak.test.mjs (68 tests) 443ms
Test Files 1 passed (1)
Tests 68 passed (68)
```

Temporary-cwd proof: created a directory with `mktemp -d "$TMPDIR/rs-7368-cwd.XXXXXX"` and used that as the command cwd. With LANE set to the build checkout, command was `node "$LANE/scripts/readiness/heavy-admission.mjs" run --local --wait-ms=1800000 -- npx --prefix "$LANE" vitest run --root "$LANE" scripts/lib/daemon-rebuild/__tests__/omission-ledger.test.mjs`. `--local` preserves the actual temporary cwd while retaining host admission. Observed exit 0, `Tests 98 passed (98)`, duration 3.81s; includes the strengthened original-error-identity assertions.

Initial standards run exited 1 on R971: the raw live-probe array included private host prefixes in this evidence file. Those prefixes were replaced with the portable `<workspace>` label (the array shape, paths relative to workspace and empty matches are retained); no check or code was weakened. Rerunning `node scripts/readiness/heavy-admission.mjs run --wait-ms=1800000 -- npm run check:standards` exited 0: `0 error(s), 7621 warning(s)`.


## Red and initial green

Both commands: `node scripts/readiness/heavy-admission.mjs run --wait-ms=1800000 -- npx vitest run scripts/lib/daemon-rebuild/__tests__/omission-ledger.test.mjs`.

Red before implementation: exit 1, `FAIL scripts/lib/daemon-rebuild/__tests__/omission-ledger.test.mjs`, `Failed to resolve import "../omission-ledger.mjs"`, 1 failed suite (no tests collected).

Green after implementation: exit 0, `omission-ledger.test.mjs (98 tests)`, `Test Files 1 passed (1)`, `Tests 98 passed (98)`. Runtime 1.74s. Every case uses fixture state; the default path test injects homedir, all clone roots are temporary, and no subprocess/remote/clock is used by the new tests. No repository scan is added. No setting changes.

Initial size before the pre-review repair: new module 108 lines + 5 added state.mjs lines = 113 non-test lines (caps: 160 combined, 10 state.mjs).

## Live proof identification

Actual guard derivation is now at scripts/guard-bash.mjs:5578–5586: use WE_HOOK_ROOT if set, strip a lane prefix only for a pinned hook root, otherwise dirname of the checkout root. The stale prep citation :184 is the registry import. This session has no pinned hook root, so the parent of this lane checkout is used. The probe below follows that derivation and never supplies a typed control-clone path.

Command:
```sh
node --input-type=module -e 'import fs from "node:fs"; import path from "node:path"; import { daemonCloneRoots } from "./scripts/lib/daemon-clone-registry.mjs"; const weRoot = process.env.WE_HOOK_ROOT || process.cwd(); const laneIndex = process.env.WE_HOOK_ROOT ? weRoot.indexOf(path.sep + ".lanes" + path.sep) : -1; const workspace = laneIndex >= 0 ? weRoot.slice(0, laneIndex) : path.dirname(weRoot); const roots = daemonCloneRoots(workspace); const matches = roots.filter(root => path.basename(root) === "wev-control"); console.log(JSON.stringify({ workspace, derivation: "guard-bash.mjs:5578-5586", roots, matches })); if (matches.length !== 1) { console.log("control clone not identified"); process.exitCode = 2; } else { try { console.log(JSON.stringify({ root: fs.realpathSync(matches[0]) })); } catch (error) { console.log(JSON.stringify({ reason: "control clone not identified", error: error.code })); process.exitCode = 2; } }'
```
Exit: 2
```text
{"workspace":"<workspace>/.lanes/web-everything","derivation":"guard-bash.mjs:5578-5586","roots":["<workspace>/.lanes/web-everything/wev-review-daemon","<workspace>/.lanes/web-everything/wev-fix-daemon","<workspace>/.lanes/web-everything/wev-merge-daemon","<workspace>/.lanes/web-everything/wev-health-watch","<workspace>/.lanes/web-everything/wev-health-responder","<workspace>/.lanes/web-everything/wev-host-sampler","<workspace>/.lanes/web-everything/wev-pass-readers","<workspace>/.lanes/web-everything/plateau-drain-daemon","<workspace>/.lanes/web-everything/.lanes/we-drain-daemon/lane-1","<workspace>/.lanes/web-everything/.lanes/we-drain-daemon/code","<workspace>/plateau-drain-daemon"],"matches":[]}
control clone not identified
```

Live proof stopped with **control clone not identified** (zero matching entries), as required by the prep. No guessed alternate root, process-environment read, state copy or real ledger read/write was attempted. The real-state read and copy portions remain unverified; no daemon behaviour change is claimed.



Base: HEAD and local origin/main both `744c4794c0444f86e834a7bbef8754352649941d`. No fetch performed.

Initial working tree was clean. Base-drift checks (a)–(d): no omission module or path export; no shared persisted set of omitted shas; rebuildStatePath still takes (root, env) and delegates to stateDir/cloneKey; allowlist pins the existing path/call count and the soak fixture pins historical import edges, not exports/content/hash. No scope stop applies.

Current root-cause citations: plan.mjs:255,266,294 holds one sha per ref in the per-tick Map; :509–528 summary omits sha. smoke.mjs:636–641 ready record and adopt.mjs:580–583 adopted record persist applied only. smoke.mjs:898 returns dropped overlays. daemon-overlays.mjs:377–380 appends lifecycle events rather than a sha-keyed ledger. adopt.mjs:160–172,183–196 already computes omissions/withdrawal from applied state and event history; it remains unchanged. Paths in this paragraph are relative to scripts/lib/daemon-rebuild/, except daemon-overlays.mjs (scripts/lib/).

WE_DAEMON_STATE_DIR confirmed at state.mjs:34 and daemon-last-good.mjs:84–85. cloneKey at daemon-overlays.mjs:73–74 canonicalizes root via daemon-clone-layout.mjs. state.mjs gains no imports. Omission state has no production callers in this slice.

## origin-context
Command: `git grep -n -i 'omit\|omission\|setAside\|rebuildStatePath\|WE_DAEMON_STATE_DIR' origin/main -- scripts/lib/daemon-rebuild scripts/lib/daemon-overlays.mjs`
Exit: 0
```text
origin/main:scripts/lib/daemon-rebuild/__tests__/adopt-then-add.test.mjs:39:it('never adopts a candidate that omits a still-registered live overlay', () => {
origin/main:scripts/lib/daemon-rebuild/__tests__/adopt-then-add.test.mjs:44:  expect(m).toMatchObject({ adopt: null, reason: `superseded-omits-live-overlay: ${seat}` });
origin/main:scripts/lib/daemon-rebuild/__tests__/evidence-readers.test.mjs:6:import { rebuildStatePath, readyCandidatePath, writeRebuildState, readRebuildState,
origin/main:scripts/lib/daemon-rebuild/__tests__/evidence-readers.test.mjs:76:  ['conflictWakes', (_r, e) => join(e.WE_DAEMON_STATE_DIR, 'overlay-conflict-wake.json'), (_r, e) => readOverlayConflictWakes(e)],
origin/main:scripts/lib/daemon-rebuild/__tests__/evidence-readers.test.mjs:78:  ['state', rebuildStatePath, readRebuildState],
origin/main:scripts/lib/daemon-rebuild/__tests__/evidence-readers.test.mjs:81:  ['lease', rebuildStatePath, (r, e) => readRebuildState(r, e).building],
origin/main:scripts/lib/daemon-rebuild/__tests__/evidence-readers.test.mjs:88:  const env = { WE_DAEMON_REBUILD_STRICT_EVIDENCE: '1', WE_DAEMON_STATE_DIR: join(root, 'state'), WE_DAEMON_OVERLAY_DIR: join(root, 'overlays') };
origin/main:scripts/lib/daemon-rebuild/__tests__/evidence-readers.test.mjs:183:  writeFileSync(rebuildStatePath(root, env), '{}'); // legacy reader accepts this historical empty shape
origin/main:scripts/lib/daemon-rebuild/__tests__/evidence-readers.test.mjs:251:  const files = [rebuildStatePath(root, env), readyCandidatePath(root, env), pendingAdoptionPath(root, env),
origin/main:scripts/lib/daemon-rebuild/__tests__/operator-retirement.test.mjs:59:    expect(result).toMatchObject({ adopt: null, reason: `superseded-omits-live-overlay: ${ref}`, omitted: [ref] });
origin/main:scripts/lib/daemon-rebuild/__tests__/operator-retirement.test.mjs:96:  it('ordinary in-main retirement with an allowlisted actor cannot authorize omission', async () => {
origin/main:scripts/lib/daemon-rebuild/__tests__/operator-retirement.test.mjs:124:  it('prototype-load without an actor removes but cannot authorize omission of a live overlay', async () => {
origin/main:scripts/lib/daemon-rebuild/__tests__/operator-retirement.test.mjs:153:      { ...removed, acceptedOmission: true, at: '2026-11-14T12:00:00Z' },
origin/main:scripts/lib/daemon-rebuild/__tests__/operator-retirement.test.mjs:169:      { ...removed, acceptedOmission: true },
origin/main:scripts/lib/daemon-rebuild/__tests__/operator-retirement.test.mjs:200:      env = { ...env, WE_DAEMON_STATE_DIR: join(root, 'state'),
origin/main:scripts/lib/daemon-rebuild/__tests__/operator-retirement.test.mjs:289:    'audited omission', 'explicitly pinned omission', 're-registered pinned during planning',
origin/main:scripts/lib/daemon-rebuild/__tests__/operator-retirement.test.mjs:291:    env = { ...env, WE_DAEMON_STATE_DIR: join(root, 'state'), WE_DAEMON_AUTO_REBASE: '0',
origin/main:scripts/lib/daemon-rebuild/__tests__/operator-retirement.test.mjs:292:      WE_DAEMON_OVERLAY_FOLLOW_TIP: mode === 'audited omission' ? 'audited-only' : 'follow' };
origin/main:scripts/lib/daemon-rebuild/__tests__/operator-retirement.test.mjs:297:    const pinnedOmission = ['explicitly pinned omission', 're-registered pinned during planning'].includes(mode);
origin/main:scripts/lib/daemon-rebuild/__tests__/operator-retirement.test.mjs:298:    if (mode === 'explicitly pinned omission') addOverlay(root, { ref, pinned: true }, { env });
origin/main:scripts/lib/daemon-rebuild/__tests__/operator-retirement.test.mjs:307:    if (mode === 'audited omission') plan.auditAdopted = [ref];
origin/main:scripts/lib/daemon-rebuild/__tests__/operator-retirement.test.mjs:311:      adopt: { finalSha: candidate, mainSha, inputsKey: 'ready-plan', applied: pinnedOmission ? [] : [{ ref: carried, sha }] } }, env);
origin/main:scripts/lib/daemon-rebuild/__tests__/operator-retirement.test.mjs:345:    if (pinnedOmission) {
origin/main:scripts/lib/daemon-rebuild/__tests__/operator-retirement.test.mjs:354:    else expect(match).toMatchObject({ adopt: null, reason: mainOnly ? 'overlay-no-longer-wanted' : `superseded-omits-live-overlay: ${ref}` });
origin/main:scripts/lib/daemon-rebuild/__tests__/operator-retirement.test.mjs:384:  it.each([undefined, false, 'true'])('refuses missing registration history without explicit omission acceptance (%s)', acceptedOmission => {
origin/main:scripts/lib/daemon-rebuild/__tests__/operator-retirement.test.mjs:386:    refused(match([{ ...removed, liveApplied: true, acceptedOmission }]));
origin/main:scripts/lib/daemon-rebuild/__tests__/operator-retirement.test.mjs:391:    refused(match([{ ...removed, acceptedOmission: true, liveApplied }]));
origin/main:scripts/lib/daemon-rebuild/__tests__/operator-retirement.test.mjs:396:    expect(match([{ ...removed, acceptedOmission: true, liveApplied: true }])).toMatchObject({
origin/main:scripts/lib/daemon-rebuild/__tests__/operator-retirement.test.mjs:406:  ])('explicit omission acceptance preserves the registration chronology veto (%s)', (_name, registration) => {
origin/main:scripts/lib/daemon-rebuild/__tests__/operator-retirement.test.mjs:408:    refused(match([registration, added, { ...removed, acceptedOmission: true, liveApplied: true }]));
origin/main:scripts/lib/daemon-rebuild/__tests__/overlay-stale.test.mjs:24:    WE_DAEMON_STATE_DIR: join(root, 'state'), WE_NEEDS_YOU_FEED: join(root, 'attention.jsonl'),
origin/main:scripts/lib/daemon-rebuild/__tests__/pin-provenance.test.mjs:6:import { readReadyCandidateStrict as readReadyRecord, assertReadyCandidatePins, readyCandidatePath, writeRebuildState, rebuildStatePath } from '../state.mjs';
origin/main:scripts/lib/daemon-rebuild/__tests__/pin-provenance.test.mjs:21:  const env = { WE_DAEMON_STATE_DIR: root, WE_DAEMON_OVERLAY_DIR: root,
origin/main:scripts/lib/daemon-rebuild/__tests__/pin-provenance.test.mjs:113:  if (fault === 'missing') rmSync(rebuildStatePath(f.root, f.env));
origin/main:scripts/lib/daemon-rebuild/__tests__/pin-provenance.test.mjs:114:  if (fault === 'corrupt') writeFileSync(rebuildStatePath(f.root, f.env), '{corrupt');
origin/main:scripts/lib/daemon-rebuild/__tests__/rebuild-job.test.mjs:14:import { writeReadyCandidate, readReadyCandidate, writeRebuildState, readRebuildState, readRebuildStateStrict, rebuildStatePath, readyCandidatePath, readReadyCandidateStrict } from '../state.mjs';
origin/main:scripts/lib/daemon-rebuild/__tests__/rebuild-job.test.mjs:105:  const env = { WE_DAEMON_STATE_DIR: join(root, 'state') };
origin/main:scripts/lib/daemon-rebuild/__tests__/rebuild-job.test.mjs:128:  const env = { WE_DAEMON_STATE_DIR: join(root, 'state') };
origin/main:scripts/lib/daemon-rebuild/__tests__/rebuild-job.test.mjs:129:  const file = rebuildStatePath(root, env);
origin/main:scripts/lib/daemon-rebuild/__tests__/rebuild-job.test.mjs:171:  const env = { WE_DAEMON_STATE_DIR: join(root, 'state'), WE_DAEMON_OVERLAY_DIR: join(root, 'overlays'),
origin/main:scripts/lib/daemon-rebuild/__tests__/rebuild-job.test.mjs:176:  const file = rebuildStatePath(root, env);
origin/main:scripts/lib/daemon-rebuild/__tests__/rebuild-job.test.mjs:231:  const env = { WE_DAEMON_STATE_DIR: join(root, 'state') };
origin/main:scripts/lib/daemon-rebuild/__tests__/rebuild-job.test.mjs:233:  const file = rebuildStatePath(root, env);
origin/main:scripts/lib/daemon-rebuild/__tests__/rebuild-job.test.mjs:247:    const env = { WE_DAEMON_STATE_DIR: join(root, 'state') };
origin/main:scripts/lib/daemon-rebuild/__tests__/rebuild-job.test.mjs:248:    mkdirSync(env.WE_DAEMON_STATE_DIR);
origin/main:scripts/lib/daemon-rebuild/__tests__/rebuild-job.test.mjs:282:  const env = { WE_DAEMON_STATE_DIR: join(root, 'state') };
origin/main:scripts/lib/daemon-rebuild/__tests__/rebuild-job.test.mjs:302:  const env = { WE_DAEMON_STATE_DIR: join(root, 'state') };
origin/main:scripts/lib/daemon-rebuild/__tests__/rebuild-job.test.mjs:310:    const env = { WE_DAEMON_REBUILD_STRICT_EVIDENCE: '1', WE_DAEMON_STATE_DIR: join(root, 'base-state'), WE_DAEMON_OVERLAY_DIR: join(root, 'overlays') };
origin/main:scripts/lib/daemon-rebuild/__tests__/rebuild-job.test.mjs:311:    const stateOpts = { env: { WE_DAEMON_STATE_DIR: join(root, 'override-state') } };
origin/main:scripts/lib/daemon-rebuild/__tests__/rebuild-job.test.mjs:313:    mkdirSync(stateOpts.env.WE_DAEMON_STATE_DIR);
origin/main:scripts/lib/daemon-rebuild/__tests__/rebuild-job.test.mjs:314:    const file = (kind === 'rebuild' ? rebuildStatePath : readyCandidatePath)(root, stateOpts.env);
origin/main:scripts/lib/daemon-rebuild/__tests__/rebuild-job.test.mjs:327:  const env = { WE_DAEMON_STATE_DIR: join(root, 'base-state'), WE_DAEMON_CLONE_LOCK_ROOT: join(root, 'locks') };
origin/main:scripts/lib/daemon-rebuild/__tests__/rebuild-job.test.mjs:328:  const stateOpts = { env: { WE_DAEMON_STATE_DIR: join(root, 'override-state') } };
origin/main:scripts/lib/daemon-rebuild/__tests__/rebuild-job.test.mjs:347:    const env = { WE_DAEMON_STATE_DIR: join(root, 'state'), WE_DAEMON_OVERLAY_DIR: join(root, 'overlays') };
origin/main:scripts/lib/daemon-rebuild/__tests__/rebuild-job.test.mjs:376:    const env = { WE_DAEMON_REBUILD_STRICT_EVIDENCE: '1', WE_DAEMON_STATE_DIR: join(root, 'state'), WE_DAEMON_OVERLAY_DIR: join(root, 'overlays') };
origin/main:scripts/lib/daemon-rebuild/__tests__/rebuild-job.test.mjs:442:  const env = { WE_DAEMON_STATE_DIR: join(root, 'state') };
origin/main:scripts/lib/daemon-rebuild/__tests__/rebuild-job.test.mjs:443:  mkdirSync(env.WE_DAEMON_STATE_DIR);
origin/main:scripts/lib/daemon-rebuild/__tests__/rebuild-job.test.mjs:444:  const file = rebuildStatePath(root, env);
origin/main:scripts/lib/daemon-rebuild/__tests__/rebuild-job.test.mjs:454:  const env = { WE_DAEMON_STATE_DIR: join(root, 'state') };
origin/main:scripts/lib/daemon-rebuild/__tests__/rebuild-job.test.mjs:472:  const env = { WE_DAEMON_STATE_DIR: join(root, 'state'), WE_DAEMON_OVERLAY_DIR: join(root, 'overlays') };
origin/main:scripts/lib/daemon-rebuild/__tests__/rebuild-job.test.mjs:488:  const env = { WE_DAEMON_STATE_DIR: join(root, 'state'), WE_DAEMON_OVERLAY_DIR: join(root, 'overlays') };
origin/main:scripts/lib/daemon-rebuild/__tests__/rebuild-job.test.mjs:491:  const snapshot = () => Object.fromEntries(nodeFs.readdirSync(env.WE_DAEMON_STATE_DIR, { recursive: true })
origin/main:scripts/lib/daemon-rebuild/__tests__/rebuild-job.test.mjs:492:    .filter(p => nodeFs.statSync(join(env.WE_DAEMON_STATE_DIR, p)).isFile())
origin/main:scripts/lib/daemon-rebuild/__tests__/rebuild-job.test.mjs:493:    .map(p => [p, readFileSync(join(env.WE_DAEMON_STATE_DIR, p), 'utf8')]));
origin/main:scripts/lib/daemon-rebuild/__tests__/rebuild-job.test.mjs:505:  const env = { WE_DAEMON_STATE_DIR: join(root, 'state'), WE_DAEMON_OVERLAY_DIR: join(root, 'overlays') };
origin/main:scripts/lib/daemon-rebuild/__tests__/rebuild-job.test.mjs:508:  const snapshot = () => Object.fromEntries(nodeFs.readdirSync(env.WE_DAEMON_STATE_DIR, { recursive: true })
origin/main:scripts/lib/daemon-rebuild/__tests__/rebuild-job.test.mjs:509:    .filter(p => nodeFs.statSync(join(env.WE_DAEMON_STATE_DIR, p)).isFile())
origin/main:scripts/lib/daemon-rebuild/__tests__/rebuild-job.test.mjs:510:    .map(p => [p, readFileSync(join(env.WE_DAEMON_STATE_DIR, p), 'utf8')]));
origin/main:scripts/lib/daemon-rebuild/__tests__/rebuild-job.test.mjs:521:  const env = { WE_DAEMON_REBUILD_STRICT_EVIDENCE: '1', WE_DAEMON_STATE_DIR: join(root, 'state'), WE_DAEMON_OVERLAY_DIR: join(root, 'overlays') };
origin/main:scripts/lib/daemon-rebuild/__tests__/rebuild-job.test.mjs:568:  const optional = (kind === 'ready' && path.length === 1 && path[0] === 'forced') // legacy ready records omit forced
origin/main:scripts/lib/daemon-rebuild/__tests__/rebuild-job.test.mjs:574:    || (path[0] === 'inProgress' && path[1] === 'verified') // pre-smoke-before-reset records omit the marker
origin/main:scripts/lib/daemon-rebuild/__tests__/rebuild-job.test.mjs:580:  const env = { WE_DAEMON_STATE_DIR: join(root, 'state') };
origin/main:scripts/lib/daemon-rebuild/__tests__/rebuild-job.test.mjs:581:  mkdirSync(env.WE_DAEMON_STATE_DIR);
origin/main:scripts/lib/daemon-rebuild/__tests__/rebuild-job.test.mjs:589:  const file = (kind === 'state' ? rebuildStatePath : readyCandidatePath)(root, env);
origin/main:scripts/lib/daemon-rebuild/__tests__/rebuild-job.test.mjs:602:  const env = { WE_DAEMON_STATE_DIR: join(root, 'state') };
origin/main:scripts/lib/daemon-rebuild/__tests__/rebuild-job.test.mjs:603:  mkdirSync(env.WE_DAEMON_STATE_DIR);
origin/main:scripts/lib/daemon-rebuild/__tests__/rebuild-job.test.mjs:623:  const env = { WE_DAEMON_STATE_DIR: join(root, 'state') };
origin/main:scripts/lib/daemon-rebuild/__tests__/rebuild-job.test.mjs:624:  mkdirSync(env.WE_DAEMON_STATE_DIR);
origin/main:scripts/lib/daemon-rebuild/__tests__/rebuild-job.test.mjs:625:  writeFileSync(rebuildStatePath(root, env), JSON.stringify(completeState()));
origin/main:scripts/lib/daemon-rebuild/__tests__/rebuild-job.test.mjs:644:  const env = { WE_DAEMON_STATE_DIR: join(root, 'state') };
origin/main:scripts/lib/daemon-rebuild/__tests__/rebuild-job.test.mjs:646:  expect(JSON.parse(readFileSync(rebuildStatePath(root, env), 'utf8'))[key]).toEqual(record);
origin/main:scripts/lib/daemon-rebuild/__tests__/rebuild-job.test.mjs:652:    const env = { WE_DAEMON_STATE_DIR: join(root, 'state') };
origin/main:scripts/lib/daemon-rebuild/__tests__/rebuild-job.test.mjs:677:    const env = { WE_DAEMON_STATE_DIR: join(root, 'state'), WE_DAEMON_OVERLAY_DIR: join(root, 'overlays'),
origin/main:scripts/lib/daemon-rebuild/__tests__/rebuild-job.test.mjs:680:    const file = rebuildStatePath(root, env);
origin/main:scripts/lib/daemon-rebuild/__tests__/rebuild-job.test.mjs:767:    const env = { ...process.env, WE_DAEMON_REBUILD_STRICT_EVIDENCE: '1', WE_DAEMON_STATE_DIR: join(root, 'state'),
origin/main:scripts/lib/daemon-rebuild/__tests__/rebuild-job.test.mjs:780:    const file = ({ ready: readyCandidatePath, pending: pendingAdoptionPath, forceWatch: watchPath }[reader] ?? rebuildStatePath)(root, env);
origin/main:scripts/lib/daemon-rebuild/__tests__/rebuild-job.test.mjs:791:    const evidenceFiles = [rebuildStatePath, readyCandidatePath, pendingAdoptionPath, watchPath].map(path => path(root, env));
origin/main:scripts/lib/daemon-rebuild/__tests__/rebuild-job.test.mjs:832:    const env = { WE_DAEMON_STATE_DIR: join(root, 'state'), WE_DAEMON_CLONE_LOCK_ROOT: join(root, 'locks') };
origin/main:scripts/lib/daemon-rebuild/__tests__/rebuild-job.test.mjs:834:    const file = rebuildStatePath(root, env);
origin/main:scripts/lib/daemon-rebuild/__tests__/rebuild-job.test.mjs:846:  const env = { WE_DAEMON_STATE_DIR: join(root, 'state'), WE_DAEMON_OVERLAY_DIR: join(root, 'overlays'),
origin/main:scripts/lib/daemon-rebuild/__tests__/rebuild-job.test.mjs:866:  const files = [registry, swap, registry.replace(/\.json$/, '.events.jsonl'), rebuildStatePath(root, env)];
origin/main:scripts/lib/daemon-rebuild/__tests__/rebuild-job.test.mjs:944:  const result = await rebuildClone({ root, env: { WE_DAEMON_STATE_DIR: join(root, 'state'),
origin/main:scripts/lib/daemon-rebuild/__tests__/review-compatibility.test.mjs:24:    const env = { WE_DAEMON_STATE_DIR: join(root, 'state'),
origin/main:scripts/lib/daemon-rebuild/__tests__/review-compatibility.test.mjs:57:  const env = { WE_DAEMON_STATE_DIR: join(root, 'state') };
origin/main:scripts/lib/daemon-rebuild/__tests__/review-compatibility.test.mjs:100:  const env = { WE_DAEMON_STATE_DIR: join(root, 'state') };
origin/main:scripts/lib/daemon-rebuild/adopt.mjs:114:    if (revokedFallback.length > 0) return { adopt: null, reason: 'ready-audit-revoked', omitted: revokedFallback };
origin/main:scripts/lib/daemon-rebuild/adopt.mjs:131:    if (revokedExact.length > 0) return { adopt: null, reason: 'ready-audit-revoked', omitted: revokedExact };
origin/main:scripts/lib/daemon-rebuild/adopt.mjs:141:    if (revokedSameTree.length > 0) return { adopt: null, reason: 'ready-audit-revoked', omitted: revokedSameTree };
origin/main:scripts/lib/daemon-rebuild/adopt.mjs:147:  if (revokedSuperseded.length > 0) return { adopt: null, reason: 'ready-audit-revoked', omitted: revokedSuperseded };
origin/main:scripts/lib/daemon-rebuild/adopt.mjs:160:  const omitted = uniqueLiveApplied.filter((a) => {
origin/main:scripts/lib/daemon-rebuild/adopt.mjs:171:  if (omitted.length > 0) {
origin/main:scripts/lib/daemon-rebuild/adopt.mjs:172:    return { adopt: null, reason: `superseded-omits-live-overlay: ${omitted.map((a) => a.ref).join(', ')}`, omitted: omitted.map((a) => a.ref) };
origin/main:scripts/lib/daemon-rebuild/adopt.mjs:189:    const liveWithdrawal = removed?.acceptedOmission === true && removed?.liveApplied === true;
origin/main:scripts/lib/daemon-rebuild/adopt.mjs:307:    refs: match?.omitted ?? (ready?.adopt?.applied ?? []).map((a) => a.ref),
origin/main:scripts/lib/daemon-rebuild/evidence-readers.mjs:68:          // Old registries can omit audit metadata; identity remains mandatory.
origin/main:scripts/lib/daemon-rebuild/index.mjs:36:  WE_DAEMON_STATE_DIR_ENV, isDaemonManagedClone, readReadyCandidate, readRebuildState, readyCandidatePath,
origin/main:scripts/lib/daemon-rebuild/index.mjs:37:  rebuildStatePath,
origin/main:scripts/lib/daemon-rebuild/plan.mjs:143: * @returns {Promise<{setAside:Map<string,{ref:string,pr:number|null,sha:string,reason:string,evidence?:string,tops:Array<object>}>,
origin/main:scripts/lib/daemon-rebuild/plan.mjs:255:  const setAside = new Map();
origin/main:scripts/lib/daemon-rebuild/plan.mjs:266:      setAside.set(p.ref, { ref: p.ref, pr: p.pr, sha: p.sha, reason: 'stack-contained', tops: containing.map(({ ref, pr, sha }) => ({ ref, pr, sha })) });
origin/main:scripts/lib/daemon-rebuild/plan.mjs:294:      setAside.set(p.ref, {
origin/main:scripts/lib/daemon-rebuild/plan.mjs:301:    setAside,
origin/main:scripts/lib/daemon-rebuild/plan.mjs:481:    : { setAside: new Map(), tops: [], unconfirmed: [], unknown: [] };
origin/main:scripts/lib/daemon-rebuild/plan.mjs:509:  if (stacks.setAside.size > 0) {
origin/main:scripts/lib/daemon-rebuild/plan.mjs:511:    const asides = [...stacks.setAside.values()];
origin/main:scripts/lib/daemon-rebuild/plan.mjs:528:        setAside: asides.map((a) => ({ ref: a.ref, pr: a.pr, reason: a.reason, tops: a.tops.map((t) => t.ref) })),
origin/main:scripts/lib/daemon-rebuild/plan.mjs:624:    const aside = stacks.setAside.get(ref);
origin/main:scripts/lib/daemon-rebuild/prepare.mjs:84:/** An omitted overlay is safe only when merging it changes nothing in the candidate's own tree.
origin/main:scripts/lib/daemon-rebuild/preview.mjs:203: * `setAside` (every result) lists already-registered PINNED overlays that no longer fold onto main and were
origin/main:scripts/lib/daemon-rebuild/preview.mjs:205: * @returns {Promise<{ok:true, clean:true, mainSha:string, cur:string, candSha:string, setAside:Array<object>}
origin/main:scripts/lib/daemon-rebuild/preview.mjs:207: *      conflicting:Array<{ref:string,pr:number|null}>, setAside:Array<object>}
origin/main:scripts/lib/daemon-rebuild/preview.mjs:208: *   |{ok:false, reason:string, detail?:object, setAside?:Array<object>}>}
origin/main:scripts/lib/daemon-rebuild/preview.mjs:259:    // candidate — so set it aside, re-plan without it, and REPORT it (`setAside`), rather than refusing every
origin/main:scripts/lib/daemon-rebuild/preview.mjs:262:    const setAside = [];
origin/main:scripts/lib/daemon-rebuild/preview.mjs:274:      setAside.push({
origin/main:scripts/lib/daemon-rebuild/preview.mjs:279:    if (!planExisting.ok) return { ok: false, reason: 'existing-overlays-unresolved', detail: planExisting, setAside };
origin/main:scripts/lib/daemon-rebuild/preview.mjs:289:    if (mt.status === 0) return { ok: true, clean: true, mainSha, cur, candSha, setAside };
origin/main:scripts/lib/daemon-rebuild/preview.mjs:292:      return { ok: true, clean: true, mainSha, cur, candSha, setAside };
origin/main:scripts/lib/daemon-rebuild/preview.mjs:315:        return { ok: true, clean: true, mainSha, cur, candSha, setAside };
origin/main:scripts/lib/daemon-rebuild/preview.mjs:325:        ok: false, reason: 'merge-tree-failed', setAside,
origin/main:scripts/lib/daemon-rebuild/preview.mjs:343:    return { ok: true, clean: false, mainSha, cur, candSha, files, conflicting, setAside };
origin/main:scripts/lib/daemon-rebuild/rebuild-job.mjs:145:      // New clone-copy stores omit only the copied .vite cache; source and completed stores stay untouched.
origin/main:scripts/lib/daemon-rebuild/smoke.mjs:898:          return { ...fin, reason: 'overlay-set-aside', setAside: { from: plan.finalSha, to: planA2.finalSha, dropped: culprits } };
origin/main:scripts/lib/daemon-rebuild/state.mjs:25:    return existsSync(rebuildStatePath(root, env)) || existsSync(overlayFilePath(root, env));
origin/main:scripts/lib/daemon-rebuild/state.mjs:34:export const WE_DAEMON_STATE_DIR_ENV = 'WE_DAEMON_STATE_DIR';
origin/main:scripts/lib/daemon-rebuild/state.mjs:47:export function rebuildStatePath(root, env = process.env) {
origin/main:scripts/lib/daemon-rebuild/state.mjs:92:// Admission requires identity/audit evidence. Legacy records omit backoff and false
origin/main:scripts/lib/daemon-rebuild/state.mjs:125:    const parsed = JSON.parse(read(rebuildStatePath(root, env), 'utf8'));
origin/main:scripts/lib/daemon-rebuild/state.mjs:157:  const file = rebuildStatePath(root, env);
origin/main:scripts/lib/daemon-rebuild/state.mjs:218:  // Pre-upgrade normal candidates omitted forced; normalize only after validating
origin/main:scripts/lib/daemon-rebuild/world-capsule.mjs:76:  // An omitted cwd still means the process cwd, so the repository must always be explicit in argv.
origin/main:scripts/lib/daemon-rebuild/wrong-branch-heal.mjs:82: * `inProgress`: markers found in the git dir (`[]` none, `null` git dir unreadable; omitted = not checked).
```

## origin-state
Command: `git show origin/main:scripts/lib/daemon-rebuild/state.mjs | sed -n '1,80p'`
Exit: 0
```text
/** @file scripts/lib/daemon-rebuild/state.mjs — Per-clone state files.
 * Split out of daemon-rebuild.mjs (move-only).
 */
import { makeAuditedTipGate } from './audited-tip.mjs';
import { rebuildReaders } from './evidence-context.mjs';


import { existsSync, readFileSync, mkdirSync, writeFileSync, renameSync, unlinkSync } from 'node:fs';
import { overlayFilePath, cloneKey } from '../daemon-overlays.mjs';
import { daemonStateDir } from '../daemon-last-good.mjs';
import { join, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { FULL_SHA_RE, REBUILD_IDENTITY_ENV, verifyRev } from './shared.mjs';

/**
 * Is `root` a daemon-managed clone — one the rebuild moves with `reset --hard`? True once it has a rebuild
 * state file or a registered overlay list (both keyed on the same `cloneKey`). A plain checkout or lane has
 * neither. Never throws.
 * @param {string} root
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {boolean}
 */
export function isDaemonManagedClone(root, env = process.env) {
  try {
    return existsSync(rebuildStatePath(root, env)) || existsSync(overlayFilePath(root, env));
  } catch {
    return false;
  }
}

// ── per-clone rebuild state (outside the git tree, per clause 3(iii) — same posture as daemon-overlays.mjs) ──

/** Env var pinning the rebuild-state root outside any git tree. */
export const WE_DAEMON_STATE_DIR_ENV = 'WE_DAEMON_STATE_DIR';

export function stateDir(env = process.env) {
  // One definition, shared with the staleness guard's last-good read (x5wbsbc) — never two spellings.
  return daemonStateDir(env);
}

/** `<stateDir>/<cloneKey>.rebuild.json` — reuses `daemon-overlays.mjs#cloneKey` so every per-clone state file
 *  (overlay list, rebuild state) keys on the SAME identity, never re-derived.
 * @param {string} root
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {string}
 */
export function rebuildStatePath(root, env = process.env) {
  return join(stateDir(env), `${cloneKey(root)}.rebuild.json`);
}

export function alertsFilePath(root, env = process.env) {
  return join(stateDir(env), `${cloneKey(root)}.alerts.jsonl`);
}

const EMPTY_STATE = Object.freeze({
  adopted: null, rejected: null, inProgress: null, quarantine: null, unverified: null, building: null, held: null, busySkippedTrees: null, forceUnverifiedTrees: null, smokePassed: null, pinnedNotified: null,
});

/**
 * Read the per-clone rebuild state, never throwing — a missing or corrupt file reads as the empty state. Legacy, best-effort consumers only;
 * admission must use the strict reader and retain its snapshot.
 * @param {string} root
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {{adopted:object|null, rejected:object|null, inProgress:object|null, quarantine:object|null,
 *   unverified:{head:string, prevHead:string}|null, building:object|null, smokePassed:Array<{key:string, tree:string, passedAt:string}>|null}}
 */
export function readRebuildState(root, env = process.env) {
  return rebuildReaders() ? rebuildReaders().state(root, env) : readState(root, env, false);
}

/** Launch admission: only ENOENT means empty; unreadable/corrupt evidence throws for refusal. */
export function readRebuildStateStrict(root, env = process.env, read = readFileSync) {
  return readState(root, env, true, read);
}

const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const string = v => typeof v === 'string' && v.length > 0;
const date = v => string(v) && Number.isFinite(Date.parse(v));
const positive = v => Number.isSafeInteger(v) && v > 0;
const strings = v => Array.isArray(v) && v.every(string);
```

## origin-allowlist
Command: `git show origin/main:scripts/push-gate-allowlist.json | sed -n '185,205p'`
Exit: 0
```text
    "scripts/lib/daemon-rebuild/edge-fetch.mjs": {"status":"pending-migration","reason":"S2: inspect existing raw or unresolved git calls and migrate push paths to authorized push.","sites":6},
    "scripts/lib/daemon-rebuild/local-state.mjs": {"status":"pending-migration","reason":"S2: inspect existing raw or unresolved git calls and migrate push paths to authorized push.","sites":10},
    "scripts/lib/daemon-rebuild/overlay-main-sync.mjs": {"status":"pending-migration","reason":"S2: inspect existing raw or unresolved git calls and migrate push paths to authorized push.","sites":23},
    "scripts/lib/daemon-rebuild/overlay-prune.mjs": {"status":"pending-migration","reason":"S2: inspect existing raw or unresolved git calls and migrate push paths to authorized push.","sites":2},
    "scripts/lib/daemon-rebuild/overlay-strategies.mjs": {"status":"pending-migration","reason":"S2: inspect existing raw or unresolved git calls and migrate push paths to authorized push.","sites":7},
    "scripts/lib/daemon-rebuild/plan.mjs": {"status":"pending-migration","reason":"S2: inspect existing raw or unresolved git calls and migrate push paths to authorized push.","sites":36},
    "scripts/lib/daemon-rebuild/prepare.mjs": {"status":"pending-migration","reason":"S2: inspect existing raw or unresolved git calls and migrate push paths to authorized push.","sites":12},
    "scripts/lib/daemon-rebuild/preview.mjs": {"status":"pending-migration","reason":"S2: inspect existing raw or unresolved git calls and migrate push paths to authorized push.","sites":2},
    "scripts/lib/daemon-rebuild/shared.mjs": {"status":"pending-migration","reason":"S2: inspect existing raw or unresolved git calls and migrate push paths to authorized push.","sites":2},
    "scripts/lib/daemon-rebuild/smoke.mjs": {"status":"pending-migration","reason":"S2: inspect existing raw or unresolved git calls and migrate push paths to authorized push.","sites":7},
    "scripts/lib/daemon-rebuild/state.mjs": {"status":"pending-migration","reason":"S2: inspect existing raw or unresolved git calls and migrate push paths to authorized push.","sites":3},
    "scripts/lib/daemon-rebuild/wrong-branch-heal.mjs": {"status":"pending-migration","reason":"S2: two fixed-command sites: read-only merge-base --is-ancestor against origin/main and shared update-ref saves (create-only for detached HEAD). Static stash-create argv and consolidated ref saves retain the original two-site budget.","sites":2},
    "scripts/lib/daemon-self-sync.mjs": {"status":"pending-migration","reason":"S2: inspect existing raw or unresolved git calls and migrate push paths to authorized push.","sites":7},
    "scripts/lib/daemon-version-migrate.mjs": {"status":"pending-migration","reason":"S2: inspect existing raw or unresolved git calls and migrate push paths to authorized push.","sites":10},
    "scripts/lib/daemon-version-state.mjs": {"status":"pending-migration","reason":"S2: inspect existing raw or unresolved git calls and migrate push paths to authorized push.","sites":3},
    "scripts/lib/daemon-version.mjs": {"status":"pending-migration","reason":"S2: inspect existing raw or unresolved git calls and migrate push paths to authorized push.","sites":5},
    "scripts/lib/delivery-policy.mjs": {"status":"pending-migration","reason":"S2: inspect existing raw or unresolved git calls and migrate push paths to authorized push.","sites":5},
    "scripts/lib/diff-branch-coverage.mjs": {"status":"pending-migration","reason":"S2: inspect existing raw or unresolved git calls and migrate push paths to authorized push.","sites":4},
    "scripts/lib/diff-hunks.mjs": {"status":"pending-migration","reason":"S2: inspect existing raw or unresolved git calls and migrate push paths to authorized push.","sites":1},
    "scripts/lib/drain-api-reads.mjs": {"status":"pending-migration","reason":"S2: inspect existing raw or unresolved git calls and migrate push paths to authorized push.","sites":2},
    "scripts/lib/drain-facts-source.mjs": {"status":"pending-migration","reason":"S2: inspect existing raw or unresolved git calls and migrate push paths to authorized push.","sites":3},
```

## origin-soak
Command: `git show origin/main:scripts/conveyor/soak/breaks/deps-job-builtins-only-import-chain.soak.test.mjs | sed -n '150,195p'`
Exit: 0
```text
    expect(b.judge(b.run({}))).toEqual([]);
  });

  it('ENTRY exists in the checkout and matches the break metadata', () => {
    const root = fileURLToPath(new URL('../../../../', import.meta.url));
    expect(b.fixedBy.paths).toEqual([ENTRY]);
    expect(existsSync(join(root, ENTRY))).toBe(true);
    expect(() => probe(root)).not.toThrow();
  });

  it('probe and judge name micromatch, markdown-it and js-yaml in the pre-fix deps-job chain fixture', () => {
    // Import edges from 186ce82511^, retaining only the three reviewed package paths.
    // Use source fixtures so this regression also runs in shallow CI checkouts.
    const common = [ENTRY, 'scripts/lib/daemon-overlays.mjs', 'scripts/lib/daemon-self-sync.mjs',
      'scripts/lib/daemon-rebuild.mjs', 'scripts/lib/daemon-rebuild/index.mjs',
      'scripts/lib/daemon-rebuild/rebuild.mjs', 'scripts/lib/daemon-rebuild/evidence-readers.mjs',
      'scripts/lib/daemon-rebuild/state.mjs', 'scripts/lib/daemon-rebuild/audited-tip.mjs'];
    const review = [...common, 'scripts/operations/prototype-load.mjs',
      'scripts/lib/net-diff-fingerprint.mjs', 'scripts/lib/review-escalation.mjs'];
    const chains = [
      [...review, 'scripts/lib/review-care-exempt-paths.mjs', 'micromatch'],
      [...review, 'markdown-it'],
      [...common, 'scripts/operations/prototype-load-io.mjs', 'scripts/daemon-overlay.mjs',
        'scripts/operations/prototype-retire.mjs', 'scripts/conveyor/supersede-rule.mjs',
        'scripts/conveyor/stand-down.mjs', 'scripts/conveyor/fix-dispatch-claim.mjs',
        'scripts/operations/dispatch-lane-io.mjs', 'scripts/conveyor/pr-watch.mjs',
        'scripts/merge-ai-prs.mjs', 'scripts/conveyor/pr-comments-complete.mjs',
        'scripts/conveyor/fix-loop-ledger.mjs', 'scripts/conveyor/main-red-recovery.mjs',
        'scripts/conveyor/ci-heal-escalation-mark.mjs', 'scripts/conveyor/ci-auth-diagnosis.mjs', 'js-yaml'],
    ];
    const edges = new Map();
    chains.forEach(chain => chain.slice(0, -1).forEach((path, i) => {
      const next = chain[i + 1];
      const spec = next.startsWith('scripts/') ? `./${posix.relative(posix.dirname(path), next)}` : next;
      if (!edges.has(path)) edges.set(path, new Set());
      edges.get(path).add(`import ${JSON.stringify(spec)};`);
    }));
    const checkout = checkoutWith(Object.fromEntries([...edges].map(([path, imports]) => [path, [...imports].join('\n')])));
    expect(b.judge(probe(checkout))).toEqual(chains.map(chain => chain.join(' -> ')));
  });

  it.each([
    [0, false, true], [0, true, true],
    [1, false, false], [1, true, false],
    [128, false, false], [null, true, false],
  ])('fixPresent follows ancestry independently of probe violations (git status %s, violations %s)', (status, violations, expected) => {
```

## suite-list
Command: `ls scripts/lib/daemon-rebuild/__tests__`
Exit: 0
```text
adopt-then-add.test.mjs
audited-tip-drivers.test.mjs
evidence-readers.test.mjs
operator-retirement.test.mjs
orchestrator-ask.test.mjs
overlay-stale.test.mjs
pin-provenance.test.mjs
preview.test.mjs
probation.test.mjs
rebuild-job.test.mjs
review-compatibility.test.mjs
```
