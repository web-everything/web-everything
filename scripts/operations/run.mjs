#!/usr/bin/env node
/** Operation CLI; reusable declarations and IO bindings live in operation-bindings.mjs. */
export * from './operation-bindings.mjs';
import { resolveOperation, rootUsage, operatorControlCliPolicy, cliPreflight, createCliJudgeFactory } from './operation-bindings.mjs';
import { resolve, join } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { writeAllSync } from '../lib/write-all-sync.mjs';
import { runOperationCli, buildCliSpec, parseOperationArgv, cwdFlagValue, hasJsonFlag } from './cli-adapter.mjs';
import { createFileRunStore, createMemoryRunStore, newRunId } from './run-store.mjs';
import { createFileCallLogStore } from './call-log-store.mjs';
import { assertRunnerFreshness } from './runner-freshness.mjs';
import { createRunnerActivityCliStores } from './runner-activity-io.mjs';
import { RUNNER_ACTIVITY_OP } from './runner-activity.mjs';
import { REVIEW_PR_OP } from './review-pr.mjs';
import { HOST_GATE_DRYRUN_OP, recordHostGateDryrunWarning, prepareHostGateDryrun } from './daemon-host-gate-dryrun.mjs';
import { DELIVERY_FLOW_OP } from './delivery-flow.mjs';
import { PR_TRACE_OP } from './pr-trace.mjs';
import { ADOPTION_MATRIX_OP } from './adoption-matrix.mjs';
import { JUDGE_SWEEP_FACTS_OP } from './judge-sweep-facts.mjs';
import { STALE_STATE_OP } from './stale-state.mjs';
import { HEALTH_RESPOND_OP } from './health-respond.mjs';
import { ITEM_ACTIVITY_OP } from './item-activity.mjs';
import { WHY_OP } from './operator-why.mjs';
import { PR_SWEEP_OP } from './pr-sweep.mjs';
import { PR_SIZE_OP } from './pr-size.mjs';

// The standard main check used across `we:scripts` — importing this module (tests do) must not run the CLI.
const IS_CLI = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (IS_CLI) {
  const [name, ...rest] = process.argv.slice(2);
  if (name === 'worker-pause') { const { main: pause } = await import('./worker-pause.mjs'); const pauseCode = pause(rest); process.exit(pauseCode); } // R480: tiny flag CLI, not a run-record operation
  if (name === 'await-checks') { const { main } = await import('./await-checks.mjs'); const code = main(rest); process.exit(code); } // worker CI wait (guard-bash refuses raw --watch)
  if (name === 'await') { const { main } = await import('./await.mjs'); const code = main(rest); process.exit(code); }
  if (!name || name === '--help' || name === '-h') {
    writeAllSync(1, `${rootUsage()}\n`);
    process.exit(name ? 0 : 2);
  }
  let resolved;
  let controlPolicy;
  try {
    // `rest` is this invocation's OWN argv, known before the declaration is — see `hasJsonFlag`'s doc for why
    // a full `parseOperationArgv` pass cannot run yet at this point.
    // #xu2pp2m — `cwd` rides alongside `json` for the SAME pre-parse reason (see `cwdFlagValue`): the
    // review-pr reader is built here, before the operation's own argv is parsed.
    // `review.seatsByTouchSet` — a `--resume` of a `review-pr` run is registered with the roster the run STARTED with.
    // Match parseOperationArgv: the last occurrence wins, including a bare --resume clearing an earlier one.
    const resumeId = name === REVIEW_PR_OP
      ? rest.findLast((a) => a === '--resume' || a.startsWith('--resume='))?.slice('--resume='.length) : undefined;
    controlPolicy = rest.includes('--help') ? { zeroWrites: false, memoryStore: false } : operatorControlCliPolicy(name, rest);
    resolved = resolveOperation(name, { cli: true, preview: controlPolicy.zeroWrites, json: hasJsonFlag(rest), cwd: cwdFlagValue(rest), resumeId,
      // Only this CLI can load the external pinned checkout. Shared daemon metadata stays static.
      loadPinned: () => import(/* @vite-ignore */ `${pathToFileURL(join(homedir(), 'workspace/.daemon-host-gate')).href}/scripts/lib/daemon-host-guard.mjs`) });
  } catch (e) {
    writeAllSync(1, `error: ${String(e.message ?? e)}\n\n${rootUsage()}\n`);
    process.exit(2);
  }
  const { declaration, registry, sinks, finish } = resolved;
  if (rest.includes('--help')) {
    writeAllSync(1, `${buildCliSpec(declaration).usage}\n`);
    process.exit(0);
  }
  // build-path-codex-isolation — `dispatch-lane` starts real work, so it gets the SAME stale-code preflight the
  // review/fix/ci-heal dispatchers already run, BEFORE any run record exists (see `assertDispatcherFresh`).
  try {
    cliPreflight(name);
    assertRunnerFreshness({ declaration, moduleUrl: import.meta.url,
      zeroWrites: controlPolicy.zeroWrites || [HOST_GATE_DRYRUN_OP, DELIVERY_FLOW_OP, PR_TRACE_OP, ADOPTION_MATRIX_OP, JUDGE_SWEEP_FACTS_OP, STALE_STATE_OP, HEALTH_RESPOND_OP, ITEM_ACTIVITY_OP, WHY_OP, PR_SWEEP_OP].includes(name) }, name === HOST_GATE_DRYRUN_OP ? { diagnostic: line => { recordHostGateDryrunWarning(declaration, line); writeAllSync(2, `${line}\n`); } } : undefined); if (name === HOST_GATE_DRYRUN_OP) { const parsed = parseOperationArgv(declaration, rest); if (!parsed.errors.length) await prepareHostGateDryrun(declaration, parsed.input); }
  } catch (e) {
    writeAllSync(2, `${String(e?.message ?? e)}\n`);
    process.exit(1);
  }
  // Only runner-activity promises bounded CLI persistence, including --resume and call logging.
  // These queries need no persisted cursor or call log, including when their evidence stores are read-only.
  const controlPreview = controlPolicy.memoryStore;
  const cliStores = controlPreview ? { store: createMemoryRunStore(), callLog: undefined }
    : name === RUNNER_ACTIVITY_OP ? createRunnerActivityCliStores()
    : [HOST_GATE_DRYRUN_OP, DELIVERY_FLOW_OP, PR_TRACE_OP, ADOPTION_MATRIX_OP, JUDGE_SWEEP_FACTS_OP, STALE_STATE_OP, HEALTH_RESPOND_OP, ITEM_ACTIVITY_OP, WHY_OP, PR_SWEEP_OP, PR_SIZE_OP].includes(name) ? { store: createMemoryRunStore(), callLog: undefined }
    : { store: createFileRunStore(), callLog: createFileCallLogStore() };
  runOperationCli({
    declaration,
    argv: rest,
    registry,
    store: cliStores.store,
    // #3451 — the real, file-backed call-visibility signal. A compute-only operation (gate-health,
    // suggest-next, verify, pr-status) settles in one `driveRun` sweep and never gets a run record; this
    // is the ONLY trace a real CLI invocation of one of those leaves behind.
    callLog: cliStores.callLog,
    sinks,
    // A TOOL-BEARING juror needs a lane of its OWN, and `assertLaneCwd` refuses the spawn without one. This
    // entry point still does not ACQUIRE that lane — it must not lease a resource whose release it cannot
    // guarantee, and a caller that has leased none should get the refusal.
    //
    // WHERE THE LANE COMES FROM (#3151): `--cwd` first, `$JUDGE_LANE_CWD` second. The env var was the ONLY
    // source until this card, which made a documented flag out of a side channel no `--help` mentioned — three
    // independent reviewers hit the refusal on 2026-08-17 and each fell back to a manual review. The env var is
    // KEPT as the fallback rather than replaced: dispatch prompts and shell wrappers already thread it, and
    // breaking them to make a point would trade one paper cut for another. The flag WINS when both are set —
    // the explicit act beats the ambient one.
    //
    // A FACTORY, NOT A JUDGE. The flags are parsed inside `runOperationCli`, so a judge built out here could
    // not see them; `makeJudge` is called with the parsed values ({@link createCliJudgeFactory}, which the
    // suite drives directly rather than re-deriving). `|| null` still holds, and still matters (PR #1178
    // review, blocking 1): an omitted cwd must reach `judgeSpawn` as `null`, never as this process's
    // directory. A review normally runs INSIDE a lane, so the old `process.cwd()` default silently handed the
    // juror the driver's own working tree — the very tree the parent was mid-review of, and one the juror's
    // mandate tells it to mutate. `null` makes the refusal fire, which is what the caller wanted all along. A
    // tool-free juror ignores `cwd`, so every existing operation is unaffected.
    makeJudge: createCliJudgeFactory({ operation: declaration.name }),
    newRunId: () => newRunId(declaration.name),
  })
    .then((outcome) => {
      // `finish` (when the table entry declares one) re-shapes `runOperationCli`'s generic `{run, code, lines}`
      // outcome into the operation's own trailer (e.g. docket-refresh's `publish: owed|none` last line) — every
      // operation that omits it prints `outcome` unchanged, so this is additive, never a behavior change.
      const { code, lines } = typeof finish === 'function'
        ? finish({ run: outcome.run, code: outcome.code, lines: outcome.lines, json: hasJsonFlag(rest) })
        : outcome;
      writeAllSync(1, `${lines.join('\n')}\n`);
      process.exit(code);
    })
    .catch((e) => {
      // The engine and the declaration both REFUSE rather than improvise; a refusal must reach the operator
      // with its own words, never a paraphrase.
      writeAllSync(1, `error: ${String(e?.message ?? e)}\n`);
      process.exit(1);
    });
}
