/**
 * @file seat-timeout-keep-answers.test.mjs — SEAT-TIMEOUT-KEEP-ANSWERS.
 *
 * Live 2026-12-22, PR #7908: four review runs on one unchanged head, no verdict. Each time one seat ran out of time, the
 * other seats' answers were saved on the run, and the next dispatch started a new run that asked every seat again.
 * End to end through the review driver (`runReviewLoopOnce`) with the real resume rule (`findResumableParkedRun`).
 */
// @vitest-environment node
import { gqlAccount } from '../../lib/__tests__/helpers/our-account-facts.mjs';
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const fixtureFs = vi.hoisted(() => ({ root: null, unexpected: [] }));
vi.mock('node:fs', async original => {
  const actual = await original();
  const { resolve, sep } = await import('node:path');
  const { URL: NodeURL, fileURLToPath } = await import('node:url');
  const { default: workerResultSchema } = await import('../../../schemas/worker-result.v1.json');
  const { default: cardBatchPolicy } = await import('../../lib/card-batch-policy.json');
  const bounded = fn => (path, ...args) => {
    if (typeof path === 'number') return fn(path, ...args);
    const absolute = resolve(path instanceof NodeURL ? fileURLToPath(path) : String(path));
    if (!fixtureFs.root || !(absolute === fixtureFs.root || absolute.startsWith(`${fixtureFs.root}${sep}`))) {
      fixtureFs.unexpected.push(absolute);
      throw Error(`fixture refused filesystem read outside its temp root: ${absolute}`);
    }
    return fn(absolute, ...args);
  };
  // Historical rubric fixture: review admission policy is held fixed while seat resumption is exercised.
  const reviewPolicyFixture = {"contract":"review-escalation-policy","version":1,"summary":"The deterministic review-escalation policy as an explicit, machine-diffable CONTRACT (#2566, first concrete instance of spec-based programming #2564, under #2563 Fork 1). It declares \u2014 as DATA, not code \u2014 the three policy VALUES that used to live only as literals inside the derivation code: the rubric thresholds, the escalation-reason vocabulary with each reason's family + clearance, and the strictest-wins disposition decision table. The DERIVATION LOGIC (scoreEscalation, deriveReviewDisposition) stays in code and is proven to realize this table by the conformance suite (review-policy.conformance.test.mjs). Because every VALUE lives here and nowhere else, 'did the policy change?' collapses to 'did this file change?' \u2014 a deterministic yes/no. A diff to this file trips the trust-chain policy-tier path test and forces review:human; an implementation change that keeps the conformance suite green is agent-clearable (a 1-char threshold flip is a SPEC change here \u2192 human; a behaviour-preserving refactor of the branches is IMPL \u2192 agent). Per #2564 a spec is a schema skeleton + a first-class prose layer in one artifact: the machine-checkable shape is the fields below, the contract's MEANING is the 'description' prose on each entry. An entry may also declare itself NOT YET IMPLEMENTED via the `todo` + `owedTo` marker \u2014 see the `todoMarker` block below for what that costs and what the gate does about it.","thresholds":{"description":"The rubric tuning knobs \u2014 loose to start, tightened from data. These are the ONLY home for the numbers; the code (scripts/lib/review-escalation.mjs DEFAULT_THRESHOLDS) imports them from here, so flipping one is necessarily a diff to THIS file \u2192 a human-gated spec change.","diffLines":{"value":400,"description":"A PR changing at least this many total lines escalates on size alone. Size is a care-level signal (raises the convergence loop's scrutiny), not a hard block (#2563)."}},"todoMarker":{"description":"The NOT-YET-IMPLEMENTED marker \u2014 how a contract entry declares itself DECLARED-BUT-UNBUILT, and the honest price of doing so. WHY IT EXISTS: #2839 relaxed the conformance suite's reason-token pin from set EQUALITY to directional CONTAINMENT (code may never outrun the spec; the spec MAY outrun the code) so a principle PR can land ahead of its impl PR. That relaxation made a THIRD state legal \u2014 declared in the contract, absent from the code, and UNMARKED \u2014 and it passed the suite whose entire job is to be the deterministic backstop. Worse than invisible: the only assertion it tripped was the decorated-fixture-map pin, whose message tells the author to add a decorated fixture, after which the phantom entry is fully green. A `todo` marker turns that third state from an accident into a DECLARATION. HOW TO MARK AN ENTRY: add `\"todo\": true` and pair it with `\"owedTo\": \"<backlog item>\"` naming the OPEN item that will build it (an `NNN` number or an `xNNNNNN` hash; a leading `#` is tolerated). The two fields are inseparable in BOTH directions \u2014 `todo` without `owedTo` is a free pass and is refused at load; `owedTo` without `todo` claims an implemented entry is owed something and is refused too. It is the same FAMILY of honest escape the invariant catalogue already carries \u2014 `status: \"judgment-only\"`, 6 entries in we:scripts/lib/invariant-catalogue.json \u2014 but deliberately STRONGER: that escape records only that a guarantee is unenforced, and has no field naming who owes the work, so nothing goes stale when the work lands. Adding an owing item to that catalogue is what #2844 PROPOSES; #2844 is still `status: open` and unbuilt, so this marker is not modelled on it and does not wait for it. The principle both share: a guarantee the repo has RULED but not yet BUILT does not get to read as built. WHAT THE GATE ENFORCES, and the half `test.todo` does not: the conformance suite pins (contract entries MINUS todo entries) EXACTLY equal to the code's vocabulary, in both directions. Absent-and-unmarked fails (the hole above). And a STALE marker \u2014 an entry still marked `todo` that the code has since IMPLEMENTED \u2014 fails too, which `test.todo` itself never catches: it reports a todo that passes as a note, never as a defect, so a marker outlives its work indefinitely. Here the marker must be REMOVED in the same PR that lands the impl, or the suite is red. TREAT IT AS DEBT, NOT A DIALECT: a `todo` entry is inert \u2014 it is excluded from every derived constant the impl imports, so it can never reach runtime classification, and a decorated-fixture pin ignores it (there is no emitted string to fix). It changes NO behaviour; it only reserves the vocabulary and names the debt.","appliesTo":["reasons"]},"reasons":[{"token":"gate-self","family":"sensitivity","clearance":"human","description":"The diff edits the DECLARATIVE LEASH of the auto-review trust chain \u2014 the encoded policy itself: this contract, the gate-config roster, and the invariant / conformance suites (POLICY_SPEC_BASENAMES, gate-config.mjs). Those files ARE the policy, so there is no behaviour-preserving edit to them and 'did the spec change?' is exactly 'did this file change?' \u2014 a human is essential (#2285, narrowed to the leash by #2771/#2785). Fires at classification time (before any review deadlock), so the panel may CONVERGE an advisory fix \u2014 but it never auto-lands. NOTE the narrowing kept this token's NAME and its human clearance unchanged on purpose: a PR already parked with a `gate-self` reason before #2785 landed keeps its human gate, and only the newly-split `gate-derivation` token below is agent-clearable."},{"token":"gate-derivation","family":"sensitivity","clearance":"agent","description":"The diff edits policy-tier DERIVATION CODE \u2014 the code that derives the gate from the declarative leash (the rubric review-escalation.mjs, the disposition router review-core.mjs, the contract loader review-policy.mjs, the two land seams). Ratified agent-clearable by #2771 Fork A (`#review-human-declarative-leash-only`): an independent, fresh-context committee that took no part in authoring the diff is sufficient independence for the CODE, PROVIDED the leash it implements stays human-gated (the `gate-self` token above) and the conformance suite stays green. The suite is the deterministic backstop \u2014 any change that alters the gate's BEHAVIOUR reddens conformance, which forces a contract diff, which is human-gated. So: escalates and runs the full panel, and a converged verdict lands; non-convergence still hands to a human."},{"token":"statute","family":"sensitivity","clearance":"human","description":"The diff edits the statute layer (platform-decisions.md / any statute doc) \u2014 a governance rule a human must ratify (#2412). Same disposition as gate-self: converge an advisory fix, never auto-land. UNCHANGED by the #2771/#2785 narrowing: every statute edit still fires this token and still forces a human."},{"token":"permission-change","family":"sensitivity","clearance":"human","description":"The diff changes what an automated actor may do: a `permissions:` line or scope grant in .github/workflows/*, a sandbox grant (Codex writable roots, --add-dir, sandbox_mode, ...), or branch-protection-adjacent config (CODEOWNERS, rulesets, the required-checks roster). Operator decision 2026-10-08, after PR #4318 widened a workflow token to contents: write and merged on the automatic accept. Same disposition as gate-self: converge an advisory fix, never auto-land; the drain also refuses a bare review:accepted without a recorded human clearance bound to the live head (decideReviewGate)."},{"token":"blast-radius","family":"sensitivity","clearance":"agent","description":"The diff touches a high-blast-radius surface (scripts, the agent-behaviour trees \u2014 skills and agent memory, in BOTH their .claude/ link spelling and their skills-src/ + agent-memory-src/ source spelling, #2909 \u2014 hooks, CI, the statute layer, standards defs) OR the engine tier of the trust chain (the lander). Escalation-worthy \u2014 a bad merge here is costlier than a leaf edit \u2014 but agent-reviewable: a converged verdict lands (#2445 two-tier flip). The statute layer is the exception that is ALSO human-gated: it is blast-radius here and separately carries the `statute` token's human clearance."},{"token":"size","family":"sensitivity","clearance":"agent","description":"Total changed lines reached thresholds.diffLines. A care-level signal, agent-clearable on a converged verdict."},{"token":"dismissed-findings","family":"sensitivity","clearance":"agent","description":"The lane's pre-PR review dismissed one or more findings \u2014 the strongest scored signal (it targets author anchoring: the lane judged its own reviewer's findings away). Agent-clearable on a converged verdict."},{"token":"cross-repo","family":"sensitivity","clearance":"agent","description":"An impl+WE couple spanning more than one repo \u2014 a coordinated multi-repo change. Agent-clearable on a converged verdict."},{"token":"non-convergence","family":"deadlock","clearance":"human","description":"The panel-editor negotiation loop already ran and could not agree within its round cap. Re-converging just repeats the deadlock, so this hands straight to a human \u2014 no further convergence."},{"token":"mandate-conflict","family":"deadlock","clearance":"human","description":"The review panel surfaced a genuine mutually-exclusive tradeoff between mandatory lenses (e.g. security wants X, simplicity wants not-X) \u2014 human judgment by definition. Hands straight to a human."}],"disposition":{"description":"The strictest-reason-wins decision table deriveReviewDisposition realizes: given the reason(s) a PR escalated for, what does a review surface DO about it \u2014 { mode: converge | human, autoLand }. Rules are evaluated in order (strictest first); the FIRST rule whose predicate matches ANY of the PR's reasons wins. 'match' is a predicate over a reason's declared family/clearance above. autoLand=false is the single enforcement point for the #2285 conflict-of-interest invariant: a human gates the merge regardless of how clean the findings look.","precedence":[{"match":{"family":"deadlock"},"mode":"human","autoLand":false,"description":"Any deadlock reason: the convergence loop already failed, so a human decides \u2014 no (re-)convergence. Evaluated first, so a deadlock reason beats every sensitivity reason in the same set."},{"match":{"clearance":"human"},"mode":"converge","autoLand":false,"description":"A human-clearance SENSITIVITY reason (gate-self or statute \u2014 deadlock is already caught above): converge an ADVISORY fix, but a human must still clear the merge. The #2445 two-tier flip keeps ONLY these two sensitivity classes human; the lander (engine tier) falls through to the next rule, and since #2771/#2785 so does `gate-derivation` (policy-tier code that is not the leash)."},{"match":{"family":"sensitivity"},"mode":"converge","autoLand":true,"description":"Any other sensitivity reason: agent-reviewable \u2014 a converged verdict lands. This is the catch-all for the remaining scored signals."}]},"careJury":{"description":"The care\u2192jury table (#2633, foundation slice of the jury cluster #2636). For each advisory care band (the CARE_LEVELS enum none/low/elevated/high, single-sourced in review-escalation.mjs) this declares \u2014 as DATA \u2014 WHICH lenses fan out, HOW MANY jurors per lens, the per-band roundCap (the max editor\u2194reviewer round-trips that band runs before a deadlock hands to a human), and the OPTIONAL validation methods each lens may pull in. It single-sources the bands hardcoded today in jury-core.mjs panelRigorForCareLevel (roundCap here is that function's per-band `rounds`): the conformance suite pins the two equal, so a re-tune becomes one human-gated edit to THIS file, not scattered constants. FORWARD-FIT NOW FILLED IN (#2651, ratified record 273a2dbd, FF3): the disposition-config knobs the #2633 shape reserved room for are now concrete under `disposition` below \u2014 per-lens/juror weights, a dissent-tolerance threshold, and a resolutionMode (accept-best \u2194 present-unless-all-agree), each overridable per care band and per decision. #2633 deliberately left every band an OPEN object and the shape validator tolerant of unknown keys, so #2651 adds these as PURELY ADDITIVE keys \u2014 an edit, never a migration; no existing band value changed. This is the CONFIG half only: the disposition JUDGE that reads it is #2652, not built here. Aggregation stays diversity-selection (strictest-wins, never a vote \u2014 #2567); resolutionMode tunes accept-best vs present-unless-all-agree WITHIN that, it never reintroduces majority voting.","disposition":{"description":"Disposition-config knobs (#2651, ratified record 273a2dbd, FF3). These tune HOW the jury's many verdicts reduce to one fork outcome \u2014 always WITHIN diversity-selection (strictest juror wins, never a majority vote \u2014 #2567): weights say which lens counts more, the dissent threshold says how much weighted disagreement a fork tolerates before it ESCALATES instead of auto-resolving, and resolutionMode picks accept-best vs present-unless-all-agree. Each value here is the GLOBAL default. A care band may narrow it via an optional per-band `disposition` key (bands[name].disposition), and a single review subject may narrow it further via a per-decision override whose allowed keys are fixed by `override.overridableKeys`. The stateless roster recompute (F3) reads this by merging decision-override > band-override > global default (resolveDispositionConfig in review-policy.mjs). CONFIG only \u2014 the judge that consumes it is #2652.","lensWeights":{"description":"Per-lens weight \u2014 how much a lens's verdict counts when the fork's verdicts reduce. Default 1 (equal weight); a lens absent from `values` is weight 1. A per-JUROR weight derives from its lens (jurors of the same lens share that lens's weight). Weights bias the dissent/tie accounting only; they NEVER convert diversity-selection into a majority vote (#2567). Global default is equal weight (empty map) \u2014 loose to start, tuned from data.","default":1,"values":{}},"dissentThreshold":{"description":"Dissent-tolerance \u2014 the fraction (0..1) of WEIGHTED juror disagreement a fork tolerates before it ESCALATES to a human rather than auto-resolving. 0 = any dissent escalates (weighted unanimity required to auto-resolve); 1 = dissent alone never escalates. A care-level signal like thresholds.diffLines: loose to start (0), tightened from data. The ONLY home for this number.","value":0},"resolutionMode":{"description":"How a fork's weighted verdicts reduce to one outcome. 'accept-best' takes the strictest single verdict and auto-resolves (diversity-selection to a decision); 'present-unless-all-agree' surfaces the fork to a human UNLESS every weighted juror agrees. The conservative default 'present-unless-all-agree' preserves #2576's the-human-disposes stance until the disposition judge (#2652) is ratified to relax it.","value":"present-unless-all-agree"},"landMode":{"description":"The auto-land seam's operating mode (#2675) \u2014 the ONE switch that gates whether a clean auto-dispose actually WRITES review:accepted (so the drain merges it) or merely OBSERVES what it would do. 'shadow' (the default): the seam LOGS its intended disposition for a clean auto-dispose but applies NO label and merges nothing \u2014 a human still clears the PR, for a confidence-building period. 'enforce': a clean auto-dispose writes review:accepted via decideSetLabel (INVARIANT 2 inherited unbypassed) and the drain lands it with no human in the loop. The default is SHADOW by ratified ruling (operator 2026-07-26): flipping to 'enforce' is a SEPARATE one-line ruling later, made only after shadow-mode logs build confidence. GLOBAL-only \u2014 this is a system-wide operating stance, NOT a per-band or per-decision knob, so it is absent from override.overridableKeys. Safety rails hold in BOTH modes: a red-judge-refuted or gate-self PR is never auto-landed, and any seam error fails closed to no auto-action.","value":"shadow"},"override":{"description":"The per-decision override CONTRACT \u2014 knob (4). A single review subject may override any of the three disposition knobs at runtime; this declares the ALLOW-LIST of keys an override may set, and nothing else. A decision is not known at authoring time, so the contract fixes only the SHAPE + allow-list, never the per-subject values \u2014 those arrive at runtime and the resolver merges them ahead of the band and global defaults (decision > band > global). An override naming a key outside this list is rejected.","overridableKeys":["lensWeights","dissentThreshold","resolutionMode"]}},"rosterTimingMode":{"value":"up-front","description":"Knob #4 \u2014 WHEN the jury roster is chosen relative to the run. 'up-front' (today's behavior) picks the whole roster before any juror runs; the reserved alternative 'incremental' would add jurors as care escalates mid-run. One human-gated setting; a per-decision override may narrow it later."},"bands":{"none":{"lenses":[],"jurorsPerLens":0,"roundCap":0,"validationMethods":{},"description":"The PR did not escalate \u2014 no panel, nothing to review. Zero jurors, zero rounds."},"low":{"lenses":["correctness","security","simplicity","standards-conformance","claim-accuracy"],"jurorsPerLens":1,"roundCap":1,"validationMethods":{},"description":"The baseline panel a routine spot-check earns \u2014 the full lens set, one juror each, a single editor\u2194reviewer round."},"elevated":{"lenses":["correctness","security","simplicity","standards-conformance","claim-accuracy"],"jurorsPerLens":1,"roundCap":2,"validationMethods":{},"description":"A system-machinery / dismissed-finding change earns a second negotiation round; still one juror per lens over the full set."},"high":{"lenses":["correctness","security","simplicity","standards-conformance","claim-accuracy"],"jurorsPerLens":2,"roundCap":3,"validationMethods":{},"description":"Maximum scrutiny (a gate-self/statute change, or several stacked scored signals) \u2014 three rounds and TWO jurors per lens, the diverse jury against shared blind spots."}}}};
  // Pin the unrelated settings readers in the import graph and reducer to fixture data too.
  const settingsFixtures = new Map([
    ['/settings/fix-executor.json', { fixExecutor: {} }],
    ['/drain-gate-settings.json', { drainBlocksOnCodeQL: true }],
    ['/settings/fix.json', { fix: {} }],
    ['/settings/human-review-surfaces.json', { humanReviewSurfaces: 'narrow' }],
    ['/settings/review.json', {}],
    ['/settings/red-team.json', {}],
  ]);
  const readFile = bounded(actual.readFileSync);
  return { ...actual, readFileSync: (path, ...args) => {
    if (path instanceof NodeURL) path = fileURLToPath(path);
    // An import-time capacity default from the unrelated executor graph is injected data, never a checkout read.
    if (typeof path === 'string' && path.endsWith('/settings/provider-capacity.json')) {
      return JSON.stringify({ providerCapacity: { providers: ['claude', 'codex', 'agy'].map(id => ({ id })) } });
    }
    if (typeof path === 'string' && path.endsWith('/review-policy.contract.json')) return JSON.stringify(reviewPolicyFixture);
    // The prep-review import graph loads this immutable contract before beforeEach creates the fixture root.
    // Supply it as module data, keeping direct filesystem reads bounded to the fixture.
    if (typeof path === 'string' && path.endsWith('/schemas/worker-result.v1.json')) return JSON.stringify(workerResultSchema);
    // Coordination identity only needs the repository exercised by this fixture, independent of the host roster.
    if (typeof path === 'string' && path.endsWith('/lib/swept-repos.json')) return JSON.stringify(['web-everything/web-everything']);
    if (typeof path === 'string' && path.endsWith('/lib/card-batch-policy.json')) return JSON.stringify(cardBatchPolicy);
    for (const [suffix, data] of settingsFixtures) {
      if (typeof path === 'string' && path.endsWith(suffix)) return JSON.stringify(data);
    }
    return readFile(path, ...args);
  }, openSync: bounded(actual.openSync),
    readdirSync: bounded(actual.readdirSync), statSync: bounded(actual.statSync),
    lstatSync: bounded(actual.lstatSync), existsSync: bounded(actual.existsSync) };
});

vi.mock('../../lib/settings-files.mjs', async original => ({ ...await original(),
  readSettings: () => ({}), readDeclaredSettings: () => ({ settings: {}, sources: {} }),
}));
vi.mock('../../lib/policy-cascade.mjs', async original => {
  const actual = await original();
  return { ...actual, platformPreference: () => undefined, readPlatformPreferences: () => ({ prefs: {}, errors: [] }),
    readOperatorPolicy: () => ({}),
    cascadePolicy: (name, tool, options) => actual.cascadePolicy(name, tool, { ...options, platform: {}, operatorOverride: {} }) };
});
vi.mock('node:child_process', async original => {
  const actual = await original();
  const refuse = () => { throw Error('unexpected external process in hermetic fixture'); };
  return { ...actual, execFileSync: refuse, execFile: refuse, spawnSync: refuse, spawn: refuse };
});
vi.mock('../telemetry-store.mjs', () => ({ recorderFor: () => null, setActiveRecorder: () => {} }));
vi.mock('../operation-bindings.mjs', () => ({
  resolveOperation: () => { throw Error('fixture requires an injected declaration'); },
  createCliJudgeFactory: () => { throw Error('fixture requires an injected judge'); },
}));
vi.mock('../../lib/dispatch-routing-policy-source.mjs', async () => {
  const { ROUTING_MODEL_CATALOG } = await import('../../lib/dispatch-routing-catalog.mjs');
  const model = ROUTING_MODEL_CATALOG.claude.find(name => name.includes('sonnet'));
  if (!model) throw Error('fixture needs a catalogued Claude model');
  return { ROUTING_POLICY_PATH: 'fixture-routing-policy.json', trustedSnapshot: () => null,
    initialRoutingPolicy: { version: 1, aliases: {}, criticalWorkGate: { kinds: [], openForNonCritical: {} },
      operations: { '*': { provider: 'claude', model, fallback: [] } }, taskTypes: {} } };
});
vi.mock('../../lib/dispatch-routing-policy-io.mjs', async () => {
  const policy = await import('../../lib/dispatch-routing-policy.mjs');
  const readRoutingPolicy = Object.assign(() => policy.DEFAULT_ROUTING_POLICY, { operatorKeys: () => [] });
  return { ...policy, readRoutingPolicy, createRoutingPolicyReader: () => readRoutingPolicy,
    resolveDispatchRoute: () => { throw Error('fixture requires an injected route'); } };
});
vi.mock('../../lib/review-care-exempt-paths.mjs', async original => ({ ...await original(),
  resolveReviewCareExemptPaths: () => ({ value: [] }),
}));
vi.mock('../../lib/gh-throttle.mjs', () => {
  const refuse = () => { throw Error('fixture requires injected GitHub IO'); };
  return { execFileSyncThrottled: refuse, runGhSync: refuse, runGhCliPassthrough: refuse,
    WE_GH_READ_MEMO_DIR: 'WE_GH_READ_MEMO_DIR',
    withCommandTiming: (_context, fn) => fn(), withGhObservation: (_observer, fn) => fn(),
    isGhThrottled: () => false, isGhDeferred: () => false, isRateLimitShaped: () => false };
});
vi.mock('../../lib/prevention-landing-job.mjs', () => ({
  spawnPreventionLandingJob: () => { throw Error('fixture requires injected prevention filing'); },
}));
vi.mock('../../lib/lane-git-hardening.mjs', async original => ({ ...await original(), pinDeveloperDir: () => {} }));
vi.mock('../needs-you-feed.mjs', () => ({ publishAttention: () => { throw Error('unexpected fixture notification'); } }));
vi.mock('../review-pr-io.mjs', () => ({
  recordPostAcceptAdvisoryShadow: () => { throw Error('unexpected fixture advisory write'); },
  recordPostAcceptAdvisoryLoops: () => { throw Error('unexpected fixture advisory write'); },
  recordPostAcceptAdvisoryRating: () => { throw Error('unexpected fixture advisory write'); },
  isBodyFileRefusal: () => false,
}));
vi.mock('../../lib/seat-assessment.mjs', () => ({
  SEAT_ANSWERS_SCHEMA: { type: 'object', properties: {}, required: [], additionalProperties: false },
  assessReviewSeats: () => { throw Error('fixture supplies finished seat answers'); },
}));
vi.mock('../../lib/judge-spawn.mjs', () => ({
  JUDGE_CLI: 'fixture-claude',
  PROBE_DIR_RULE: 'Use the injected fixture scratch directory.',
  DEFAULT_MODEL: 'sonnet', DEFAULT_EFFORT: 'medium', DEFAULT_BUDGET_USD: 1.5,
  FORBIDDEN_ARGV: ['--bare'],
  sessionSeed: fields => JSON.stringify(fields),
  deriveSessionId: () => '11111111-1111-4111-8111-111111111111',
  EFFORT_LEVELS: ['low', 'medium', 'high', 'xhigh', 'max'],
  JUDGE_TIMEOUT_MS: 1_200_000, JUDGE_TIMEOUT_GRACE_MS: 2000,
  JudgeTimeoutError: class extends Error {},
  assertNoForbiddenArgv: () => { throw Error('fixture must not build a judge process'); },
  judgeSpawn: () => { throw Error('fixture requires an injected judge'); },
}));

const NOW = Date.parse('2026-12-22T08:00:00Z');
let root, tick;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'keep-seat-answers-'));
  fixtureFs.root = root;
  tick = NOW;
  vi.spyOn(process, 'cwd').mockReturnValue(root);
  vi.stubEnv('WE_REVIEW_RESUME_PARKED', '1');
});
afterEach(() => {
  vi.restoreAllMocks(); vi.unstubAllEnvs(); rmSync(root, { recursive: true, force: true });
  expect(fixtureFs.unexpected.splice(0)).toEqual([]);
  fixtureFs.root = null;
});

import { createRegistry } from '../registry.mjs';
import { createMemoryRunStore } from '../run-store.mjs';
import { judgeOutcome } from '../cli-adapter.mjs';
import { REVIEW_EFFECTS, reviewPrOperation } from '../review-pr.mjs';
import { runReviewLoopOnce } from '../review-loop-cli.mjs';
import { decideSameHeadHold, findResumableParkedRun, reviewRunEvidence } from '../../conveyor/review-referral-hold.mjs';
import { reapDeadReviewRuns } from '../../lib/reap-dead-review-runs.mjs';
import { readDrainRedTeamEvidence } from '../../lib/drain-red-team-evidence.mjs';
import { seatTimeoutEscalation } from '../review-seat-timeout-escalation.mjs';
import { REARM_COMMENT_MARKER } from '../../conveyor/rearm-review.mjs';
import { OPERATOR_LOGINS } from '../../lib/marker-authorship.mjs';

const REPO = 'web-everything/web-everything';
const HEAD = 'd'.repeat(40);
const PATHS = ['scripts/operations/review-pr.mjs'];
const ARGV = ['--pr=1234', `--repo=${REPO}`, '--json'];
const later = (min) => new Date(NOW + min * 60_000).toISOString();
const comment = (body, login = 'web-everything') => ({ body, createdAt: later(1), author: { login, ...gqlAccount(login) } });
const livePr = (over = {}) => ({ number: 1234, headRefOid: HEAD, body: 'the PR description', labels: [{ name: 'review:pending' }], comments: [], ...over });

function build(opts = {}, transform = d => d) {
  const readPr = ({ pr, repo }) => ({ state: 'OPEN', clearerId: undefined, createdAt: '', headRefName: 'lane/thing', body: 'the PR description',
    detail: { pr, repo, title: 'a PR', url: `https://example.invalid/${pr}`, labels: ['review:pending'], humanRequired: false, reviewClass: 'pending',
      disposition: { mode: 'converge', autoLand: false }, escalationReason: [], advisoryComment: null, humanComment: null,
      diffStat: PATHS.map((p) => ({ path: p, additions: 1, deletions: 0 })) },
    net: { paths: PATHS, base: 'abc123', rev: HEAD, scored: true }, diff: { text: '--- a/x\n+++ b/x\n+one line\n', scored: true } });
  const transformed = transform(reviewPrOperation({ readPr, codexAdvisory: true, correctnessAdvisory: true, ...opts }));
  // Model a newly declared roster: op() assigns indexes from array positions. Retaining old indexes after
  // a splice makes parallel lookahead revisit the same seat indefinitely instead of testing resume eligibility.
  const declaration = { ...transformed, steps: transformed.steps.map((entry, index) => ({ ...entry, index })) };
  const registry = createRegistry();
  registry.register(declaration);
  return { declaration, registry };
}

/** Every seat accepts, except the ones named in `timeout`, which run out of time. `asked` lists the spawned lenses. */
function panel({ timeout = [], finding = [] } = {}) {
  const asked = [];
  const models = [];
  return { asked, models, makeJudge: ({ model }) => async (request) => {
    if (request?.skipSpawn?.answer != null) return judgeOutcome(request.skipSpawn.answer);
    if (request.lens === 'referral-verifier') return judgeOutcome({ verifications: [] });
    asked.push(request.lens);
    models.push(model);
    if (timeout.includes(request.lens)) throw Object.assign(new Error(`seat ${request.lens} timed out`), { timedOut: true, timeoutMs: 1_200_000, wallMs: 1_200_025 });
    return judgeOutcome({ summary: 'looked', findings: finding.includes(request.lens)
      ? [{ summary: 'an unchecked input reaches argv', file: PATHS[0], disposition: 'blocker' }] : [] }, { costUsd: 0.1, sessionId: `s-${request.lens}` });
  } };
}

async function dispatch({ store, seats, id, pr = livePr(), opts, change = (r) => r, transform, model, storeOverride }) {
  const { declaration, registry } = build(opts, transform);
  const applied = [];
  const rows = () => store.list().map((n) => reviewRunEvidence(change(store.read(n)))).filter(Boolean);
  const out = await runReviewLoopOnce({ declaration, registry, argv: [...ARGV, `--cwd=${root}`, ...(model ? [`--model=${model}`] : [])],
    store: storeOverride ?? { read: key => change(store.read(key)), write: store.write }, makeJudge: seats.makeJudge, mintRunId: () => id,
    sinks: Object.fromEntries(Object.values(REVIEW_EFFECTS).map((t) => [t, async () => { applied.push(t); return { ok: true }; }])),
    appendLearning: () => ({ path: join(root, 'learnings.json') }), fileItem: async () => ({ code: 0, lines: ['{}'] }),
    now: () => new Date(tick++).toISOString(), clock: () => tick++,
    acceptPolicy: { value: { unattendedAcceptRequiresCleanReferrals: true } },
    redTeamOnSkipSettings: () => ({ value: { ciHeldRecordRetryMax: 0 } }),
    advisorySettings: () => ({ value: { mode: 'off' } }), advisoryLog: () => {},
    readResumePr: () => pr, cardReadable: () => false,
    findFiledPrevention: () => null, findFiledRoundCards: () => null,
    readAcceptancePr: () => pr, parallelJudges: true, diagnostics: { log: vi.fn(() => ({ ok: true })) },
    seatLanes: { acquire: async ({ step }) => ({ cwd: join(root, 'lanes', step), release: () => {} }) },
    findResumableRun: () => findResumableParkedRun(pr, rows(), { repo: REPO })?.id ?? null });
  return { out, applied, rows };
}

async function timedOut(timeout = ['correctness']) {
  const store = createMemoryRunStore();
  const seats = panel({ timeout });
  const { out, applied } = await dispatch({ store, seats, id: 'review-pr-first' });
  expect(out.stopped).toBe('juror-timeout');
  expect(applied).toEqual([]);
  return { store, asked: seats.asked };
}

describe('SEAT-TIMEOUT-KEEP-ANSWERS: the next dispatch asks only the seat that ran out of time', () => {
  it('replay of #7908: correctness timed out, everybody else answered: one seat is asked, and the verdict equals a clean run', async () => {
    const { store, asked } = await timedOut();
    expect(asked.length).toBeGreaterThan(2);
    const seats = panel({ finding: ['correctness'] });
    const { out } = await dispatch({ store, seats, id: 'review-pr-second' });
    expect(seats.asked).toEqual(['correctness']);
    expect(out.run.id).toBe('review-pr-first');
    expect(store.read('review-pr-second')).toBeFalsy();
    const clean = await dispatch({ store: createMemoryRunStore(), seats: panel({ finding: ['correctness'] }), id: 'review-pr-clean' });
    expect(out.run.findings.reduce).toEqual(clean.out.run.findings.reduce);
    expect(out.run.prefilledSeats ?? []).toEqual([]);
  });

  it('two seats timed out (#7915): both are asked again, the others are not', async () => {
    const { store } = await timedOut(['correctness', 'security']);
    const seats = panel();
    await dispatch({ store, seats, id: 'review-pr-second' });
    expect([...seats.asked].sort()).toEqual(['correctness', 'security']);
  });

  it('the resume is tried once: a second timeout leaves no verdict, writes nothing, and the dispatch after it starts a full panel', async () => {
    const { store, asked } = await timedOut();
    const again = panel({ timeout: ['correctness'] });
    const second = await dispatch({ store, seats: again, id: 'review-pr-second' });
    expect(again.asked).toEqual(['correctness']);
    expect(second.out.stopped).toBe('juror-timeout');
    expect(second.out.run.verdict).toBeFalsy();
    expect(second.applied).toEqual([]);
    const third = panel();
    const { out } = await dispatch({ store, seats: third, id: 'review-pr-third' });
    expect([...third.asked].sort()).toEqual([...asked].sort());
    expect(out.run.id).toBe('review-pr-third');
  });

  it('while the missing seat is being asked, the same run is not offered again', async () => {
    const { store } = await timedOut();
    let during;
    const seats = { makeJudge: () => async () => {
      during = findResumableParkedRun(livePr(), [reviewRunEvidence(store.read('review-pr-first'))], { repo: REPO });
      return judgeOutcome({ summary: 'looked', findings: [] }, {});
    } };
    await dispatch({ store, seats, id: 'review-pr-second' });
    expect(during).toBeNull();
  });
});

describe('SEAT-TIMEOUT-KEEP-ANSWERS: any doubt starts a full panel', () => {
  const patchRun = (over) => (run) => (run.id === 'review-pr-first' ? { ...run, ...(typeof over === 'function' ? over(run) : over) } : run);
  it.each([
    ['the head moved', { pr: livePr({ headRefOid: 'e'.repeat(40) }) }],
    ['the operator commented since', { pr: livePr({ comments: [comment('please look again', OPERATOR_LOGINS[0])] }) }],
    ['a re-arm since', { pr: livePr({ comments: [comment(`${REARM_COMMENT_MARKER} again`)] }) }],
    ['a send-back since', { pr: livePr({ comments: [comment('🔁 review — changes requested again')] }) }],
    ['the thread is missing', { pr: livePr({ comments: undefined }) }],
    ['the thread is unreadable', { pr: livePr({ comments: null }) }],
    ['the comment time is unreadable', { pr: livePr({ comments: [{ ...comment('please look again', OPERATOR_LOGINS[0]), createdAt: 'invalid' }] }) }],
    ['the comment author is unreadable', { pr: livePr({ comments: [{ ...comment('please look again'), author: null }] }) }],
    ['no answer was saved', { change: patchRun({ prefilledSeats: [] }) }],
    ['a saved answer has no value', { change: patchRun((r) => ({ prefilledSeats: r.prefilledSeats.map((s) => ({ ...s, value: null })) })) }],
    ['a saved answer has no request', { change: patchRun((r) => ({ prefilledSeats: r.prefilledSeats.map((s) => ({ ...s, request: null })) })) }],
    ['a saved answer has no step', { change: patchRun((r) => ({ prefilledSeats: r.prefilledSeats.map((s) => ({ ...s, step: '' })) })) }],
    ['a saved answer has an ambiguous step', { change: patchRun((r) => ({ prefilledSeats: [...r.prefilledSeats, r.prefilledSeats[0]] })) }],
    ['the timeout was on another head', { change: patchRun((r) => ({ seatTimeouts: r.seatTimeouts.map((t) => ({ ...t, head: 'e'.repeat(40) })) })) }],
    ['the seat failed but not on time', { change: patchRun({ seatTimeouts: [] }) }],
    ['an unreadable resume counter', { change: patchRun({ seatTimeoutResume: { attempts: 'corrupt' } }) }],
  ])('%s', async (_, over) => {
    const { store, asked } = await timedOut();
    const seats = panel();
    const { out } = await dispatch({ store, seats, id: 'review-pr-second', ...over });
    expect([...seats.asked].sort()).toEqual([...asked].sort());
    expect(out.run.id).toBe('review-pr-second');
  });

  it('the seat list changed between the two dispatches', async () => {
    const { store } = await timedOut();
    const seats = panel();
    const { out } = await dispatch({ store, seats, id: 'review-pr-second', opts: { codexAdvisory: false } });
    expect(out.run.id).toBe('review-pr-second');
    expect(seats.asked).toContain('security');
  });

  it('a new seat after the saved seats is asked while the saved answers are kept', async () => {
    const { store } = await timedOut();
    const parked = store.read('review-pr-first');
    const seats = panel();
    const { out } = await dispatch({ store, seats, id: 'review-pr-second', opts: { antigravityReview: true } });
    expect(out.run.id).toBe(parked.id);
    expect(seats.asked).toContain('correctness');
    expect(seats.asked).toHaveLength(2);
    for (const saved of parked.prefilledSeats) expect(out.run.findings[saved.step]).toEqual(saved.value);
  });
});

describe('SEAT-TIMEOUT-KEEP-ANSWERS: a resume spends one of the existing attempts for this head', () => {
  const t = Date.parse('2026-12-22T08:00:00Z');
  const row = (id, min, over = {}) => ({ id, repo: REPO, pr: 1234, head: HEAD, startedAt: t + min * 60_000, completedAt: null, incomplete: true,
    quotaOnly: false, parked: false, attempted: false, persistenceFailed: false, count: 0, pending: ['review-incomplete'], rulings: [], ...over });
  const hold = (rows, min) => decideSameHeadHold(livePr(), rows, { repo: REPO, env: {}, now: t + min * 60_000, retry: { cooldownReleases: 6 } });

  it('two runs of which one was resumed count as three attempts, like three runs', () => {
    expect(hold([row('a', 0), row('b', 50)], 100)).toBeNull();
    expect(hold([row('a', 0), row('b', 50), row('c', 90)], 100)).toMatchObject({ kind: 'same-head', count: 3 });
    expect(hold([row('a', 0, { seatResumes: 1, seatResumedAt: t + 30 * 60_000 }), row('b', 50)], 100)).toMatchObject({ kind: 'same-head', count: 3 });
  });

  it('the cool-down counts from the resume, not from the first start', () => {
    const rows = [row('a', 0), row('b', 50, { seatResumes: 1, seatResumedAt: t + 90 * 60_000 })];
    expect(hold(rows, 140)).toMatchObject({ retryAt: t + 150 * 60_000 });
    expect(hold(rows, 151)).toBeNull();
  });
});

describe('SEAT-TIMEOUT-KEEP-ANSWERS: durable resume boundaries', () => {
  it.each(['inserted', 'removed'])('fixture seat indexes stay aligned with their positions after a seat is %s', change => {
    const { declaration } = build({}, declaration => {
      const steps = [...declaration.steps];
      const index = steps.findIndex(entry => entry.name === 'judge');
      if (change === 'inserted') steps.splice(index, 0, { ...steps[index], name: 'insertedSeat' });
      else steps.splice(index, 1);
      return { ...declaration, steps };
    });
    expect(declaration.steps.map(entry => entry.index)).toEqual(declaration.steps.map((_, index) => index));
  });

  it('the opus choice reaches the missing seats and keeps the saved answers', async () => {
    const { store } = await timedOut(['correctness', 'security']);
    const before = structuredClone(store.read('review-pr-first'));
    const escalation = seatTimeoutEscalation({ ended: { reason: 'juror-timeout', provider: 'claude', model: 'sonnet',
      runId: before.id, lens: 'correctness', head: HEAD, timeoutMs: 1_200_000 }, consumed: null, tier: 'sonnet', env: {} });
    expect(escalation).toMatchObject({ result: 'escalated', model: 'opus' });
    const seats = panel();
    const { out } = await dispatch({ store, seats, id: 'review-pr-second', model: escalation.model });
    expect(seats.asked.sort()).toEqual(['correctness', 'security']);
    expect(seats.models).toEqual(['opus', 'opus']);
    expect(out.run.id).toBe(before.id);
    for (const saved of before.prefilledSeats) expect(out.run.findings[saved.step]).toEqual(saved.value);
    expect(out.run.prefilledSeats ?? []).toEqual([]);
    expect(out.run.resumedAt).toBeUndefined();
    expect(out.run.resumeOf).toBeUndefined();
  });

  it.each(['inserted', 'removed', 'replaced'])('a finished earlier seat that is inserted, removed or replaced gives a full panel (%s)', async change => {
    const { store } = await timedOut(['security']);
    const parked = store.read('review-pr-first');
    const earlier = parked.stepTimings.find(t => t.finishedAt && t.step === 'judge');
    expect(earlier).toBeTruthy();
    const transform = declaration => {
      const steps = [...declaration.steps];
      if (change === 'inserted') steps.splice(earlier.stepIndex, 0, { ...steps[earlier.stepIndex], name: 'insertedSeat' });
      if (change === 'removed') steps.splice(earlier.stepIndex, 1);
      if (change === 'replaced') steps[earlier.stepIndex] = { ...steps[earlier.stepIndex], name: 'replacementSeat' };
      return { ...declaration, steps };
    };
    const seats = panel();
    const { out } = await dispatch({ store, seats, id: 'review-pr-second', transform });
    expect(out.run.id).toBe('review-pr-second');
    expect(seats.asked).toContain('security');
    expect(seats.asked.length).toBeGreaterThan(1);
  });

  it.each([undefined, [], [null], [{ step: 'read', stepIndex: -1 }]].map(value => [value]))('missing or malformed step timings start a full panel: %j', async stepTimings => {
    const { store } = await timedOut();
    const parked = store.read('review-pr-first');
    const seats = panel();
    const { out } = await dispatch({ store, seats, id: 'review-pr-second',
      change: run => run?.id === parked.id ? { ...run, stepTimings } : run });
    expect(out.run.id).toBe('review-pr-second');
    expect(seats.asked).toContain('security');
  });

  it('a newer attempt on the PR prevents reuse of an older timeout', async () => {
    const { store } = await timedOut();
    const first = store.read('review-pr-first');
    store.write({ ...first, id: 'review-pr-newer', prefilledSeats: [],
      stepTimings: first.stepTimings.map(t => ({ ...t, startedAt: later(1) })) });
    const seats = panel();
    const { out } = await dispatch({ store, seats, id: 'review-pr-second' });
    expect(out.run.id).toBe('review-pr-second');
    expect(seats.asked.length).toBeGreaterThan(2);
  });

  it('a failed resume save stops before asking any seat or starting another run', async () => {
    const { store } = await timedOut();
    const seats = panel();
    const write = vi.fn(() => { throw Error('fixture resume write refused'); });
    await expect(dispatch({ store, seats, id: 'review-pr-second', storeOverride: { read: store.read, write } }))
      .rejects.toThrow('fixture resume write refused');
    expect(write).toHaveBeenCalledOnce();
    expect(write.mock.calls[0][0]).toMatchObject({ id: 'review-pr-first', seatTimeoutResume: { attempts: 1 } });
    expect(seats.asked).toEqual([]);
    expect(store.read('review-pr-second')).toBeFalsy();
  });

  function hold(runs, now) {
    return decideSameHeadHold(livePr(), runs.map(reviewRunEvidence), { repo: REPO, env: {}, now,
      retry: { cooldownReleases: 6 } });
  }
  function prior(parked) {
    const { seatTimeoutResume: _spent, ...original } = parked;
    return { ...original, id: 'review-pr-prior', stepTimings: parked.stepTimings.map(t => ({ ...t,
      ...(t.step === 'read' ? { startedAt: new Date(NOW - 60_000).toISOString() } : {}) })) };
  }

  it('a killed second drive still counts and still cools down', async () => {
    const { store } = await timedOut();
    const seats = panel();
    const write = vi.fn(run => { store.write(run); throw Error('fixture kill after durable save'); });
    tick = NOW + 90 * 60_000;
    await expect(dispatch({ store, seats, id: 'review-pr-second', storeOverride: { read: store.read, write } }))
      .rejects.toThrow('fixture kill after durable save');
    const parked = store.read('review-pr-first');
    expect(parked.seatTimeoutResume).toEqual({ attempts: 1, at: new Date(NOW + 90 * 60_000).toISOString() });
    expect(seats.asked).toEqual([]);
    expect(hold([prior(parked), parked], NOW + 140 * 60_000))
      .toMatchObject({ count: 3, retryAt: NOW + 150 * 60_000 });
    expect(hold([prior(parked), parked], NOW + 151 * 60_000)).toBeNull();
  });

  it.each([null, 1, [], {}, { attempts: 1 }, { at: later(90) }, { attempts: 0, at: later(90) },
    { attempts: '1', at: later(90) }, { attempts: 1.5, at: later(90) }, { attempts: 1, at: 'unreadable' },
    { attempts: 1, at: null }, { attempts: 1, at: 123 }].map(value => [value]))('an invalid resume record is used up and still holds: %j', async seatTimeoutResume => {
    const { store, asked } = await timedOut();
    const parked = { ...store.read('review-pr-first'), seatTimeoutResume };
    store.write(parked);
    expect(findResumableParkedRun(livePr(), [reviewRunEvidence(parked)], { repo: REPO })).toBeNull();
    const at = typeof seatTimeoutResume?.at === 'string' ? Date.parse(seatTimeoutResume.at) : NaN;
    const lastStart = Number.isFinite(at) ? Math.max(NOW, at) : NOW;
    expect(hold([prior(parked), parked], lastStart + 59 * 60_000)).toMatchObject({ count: 3, retryAt: lastStart + 60 * 60_000 });
    expect(hold([prior(parked), parked], lastStart + 61 * 60_000)).toBeNull();
    const seats = panel();
    const { out } = await dispatch({ store, seats, id: 'review-pr-second' });
    expect(out.run.id).toBe('review-pr-second');
    expect(seats.asked.sort()).toEqual(asked.sort());
  });

  it('the reaper leaves an active second drive alone', async () => {
    const { store } = await timedOut();
    const record = { ...store.read('review-pr-first'), seatTimeoutResume: { attempts: 1, at: later(90) } };
    const dir = join(root, 'runs');
    mkdirSync(dir);
    const env = { WE_PLATFORM_PREFERENCES_FILE: join(root, 'preferences.json'), WE_SHARED_RUNS_DIR: dir };
    writeFileSync(env.WE_PLATFORM_PREFERENCES_FILE, '{}');
    const now = NOW + 100 * 60_000;
    const jobs = vi.fn(() => [{ repo: REPO, pr: 1234, pid: 4242 }]);
    const probes = { reviewJobs: jobs, pidIdentity: vi.fn(() => ({ alive: true })),
      leases: () => { throw Error('unexpected lease probe'); }, sessions: () => { throw Error('unexpected session probe'); } };
    const io = { listRunIds: () => [record.id], tryReadRun: () => record, runPath: id => join(dir, `${id}.json`),
      stat: () => ({ mtimeMs: NOW + 90 * 60_000 }), markRunAbandoned: () => { throw Error('must keep active run'); } };
    const young = reapDeadReviewRuns({ env, dir, now, tool: {}, thresholdMs: 60 * 60_000, probes, store: io, log: () => {}, apply: true });
    expect(young.kept.young).toEqual([record.id]);
    expect(jobs).not.toHaveBeenCalled();
    const live = reapDeadReviewRuns({ env, dir, now, tool: {}, thresholdMs: 60_000, probes, store: io, log: () => {}, apply: true });
    expect(live.kept['live-review-job']).toEqual([record.id]);
    expect(probes.pidIdentity).toHaveBeenCalledWith(4242);
    expect(live.reaped).toEqual([]);
  });

  it('the drain gives the same answer with and without the resume field', async () => {
    const { store } = await timedOut();
    const original = store.read('review-pr-first');
    let current = original;
    const runsDir = join(root, 'runs');
    mkdirSync(runsDir);
    const read = () => structuredClone(current);
    const options = { repo: REPO, pr: 1234, head: HEAD, runsDir, now: NOW + 2 * 60_000,
      env: { WE_SHARED_RUNS_DIR: runsDir, WE_PLATFORM_PREFERENCES_FILE: join(root, 'preferences.json') },
      list: () => [original.id], read, stat: () => ({ mtimeMs: NOW + 60_000, size: JSON.stringify(current).length }),
      scanSettings: { tool: {}, platform: {}, env: {}, log: () => {} }, readScorecards: () => [],
      host: 'fixture-host', namespace: 'fixture-pids', isAlive: () => false, readPidStart: () => 'fixture-start' };
    const without = readDrainRedTeamEvidence(options);
    current = { ...original, seatTimeoutResume: { attempts: 1, at: later(1) } };
    const withResume = readDrainRedTeamEvidence(options);
    expect(without).toMatchObject({ ok: false, reason: 'review-unfinished' });
    expect(withResume).toEqual(without);
  });
});
