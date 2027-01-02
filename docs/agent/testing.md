# Testing — Three-Tier Strategy

## Review PR fetch isolation (R37)

Review PR transport runs in a fresh temporary bare repository with empty global/system
config, never in the agent-writable lane. The lane contributes only alternate objects and
one negotiation ref; a bounded binary pack/index-pack handoff imports the pinned commit.
`review-job-fetch-security.test.mjs` replants hostile local/worktree/includeIf config after
the scrub to prove isolation, and checks failed handoffs and moved heads leave the commit absent.

## Merge drain CLI fixtures (R1063a)

`merge-ai-prs-prestage.test.mjs` and `merge-ai-prs-listing-dedupe.test.mjs` call the exported
`main(argv, { env, stdout, exit })` through `scripts/__tests__/fixtures/merge-ai-prs-cli-harness.mjs`.
Mock `node:child_process` before importing the CLI. The harness reloads module-scoped paths/settings
per invocation, captures exit with a sentinel, restores ambient IO in `finally`, and refuses unported
commands even if a best-effort CLI reader catches the error. It spies on `process.cwd()` because
Vitest's thread pool cannot chdir. Run it sequentially within each test file.
The gh/git function ports also generate the executable shims for the two `*.real.test.mjs` smokes.
Those files are explicitly excluded from the PR unit config. There is currently no filename-based
scheduled real-process config discovery; scheduled-runner enrollment remains separate.
> Authors: add new testing notes in their own file under [testing/](testing/README.md). This file keeps existing sections only; do not append new notes here.

## Review PR transport isolation (R37)

`review-job-fetch-security.test.mjs` replants URL rewrites and transport settings after the lane
scrub: the network fetch must run in a fresh bare repository with empty global/system config.
Only object data crosses back through a bounded thin-pack handoff. Keep both review entry points,
worktree/includeIf config, unborn HEAD, and refused pack/index-pack cases covered; a moved PR head
must be refused before importing objects. Do not replace this boundary with more config reject rules.

## Human-only enqueue approval license (R212)

`human-only-enqueue-license.test.mjs` uses local Git repositories to exercise exact clearance,
the shared numbering proof, and main merges whose sensitive blobs match `origin/main`.
Admission reads complete comments and live head/labels; missing or unreadable evidence retains
the human hold. Successor proof is read-only, with 8 MiB per Git output and 1024 changed paths;
exceeding either limit asks the operator to re-approve the current head or queue it. All license
and numbering Git reads share `numberingGitRunner`, which discovers and disables every promisor
before reading objects, denies transports and lazy fetch, and isolates global config and replacement
objects. Caller `exec` handles only GitHub evidence. The runner's `readFailed` flag blocks license
fallback even when optional alias reads fail; only grep status 1 and config `--get-regexp` status 1
mean absent optional evidence. Keep real missing/corrupt objects, output overflow, and marker-writing
promisor helpers in the license/numbering suites. Drive the actual proofs through their internal runner
seams with a spy wrapping real Git: assert every call's explicit 5-second timeout and exact 8 MiB
output / 1 MiB numbering-blob caps, environment and pins. Replaying commands through factory defaults
does not verify proof call sites. The structural AST test ignores comments and allows only the shared
runner's Git process site and the license's `gh pr view`; its inline bypass samples must fail.
`drain-merge-strategy.test.mjs` covers the setting-off refusal and best-effort `needs-you` event.
Run these and `merge-queue-enqueue.test.mjs` through the host heavy-admission queue.

## Direction-aware operation evidence (R131)

In-process review callers import the pure shape derivation from `scripts/lib/review-shape.mjs`.
Keep CLI evidence loading outside that module: unknown dynamic imports make daemon/promotion import
closures incomplete and force conservative restart, smoke and staleness fallbacks.

Shape shadow evidence must preserve every current file-only shape field. Pass hunks through the scorer's
`proposalDiffHunks` input so the proposal proves changes against the historical hold and sensitive hits;
clearing the hunk-aware gate alone cannot clear the proposal. Self-contained read-only import and registration
wiring can be proven; stored-array additions retain human review without consumer evidence, even beside
provable wiring. A harmless comment retains the hold with a `no new op reference` reason. Classifier
self-changes retain proposed human review even when the current gate did not fire.
Diff lines over 2000 characters require human review before parsing expressions.

PR-head modules are untrusted data: never import them into the reviewer process, even in shadow mode.
Read-only proof first requires an explicit IO audit in `read-only-ops.mjs`: only `heavy-queue`
and `pr-reconcile` are currently admitted. Compute-only declarations alone cannot prove purity:
injected IO can execute arbitrary commands, as `verify` does in run mode. Audit every mode before
admitting an operation; unaudited operations retain human review. The verify regression exercises
its real `createChecksRunner` with an injected spawn, then checks loader exclusion and live scoring;
a separate regression rejects another unaudited compute-only operation with complete byte evidence.
Proof also uses the reviewer checkout's registry and unchanged declaration plus every runner-imported `-io.mjs` module and their closures, regardless of operation name; new or
unreadable operations retain human review. `direction-aware-shape.test.mjs` probes a top-level host-write
attempt in native Node, dependency tampering, and live-mode holds on registry/step-kind changes.
An operation reference in hunk context never proves allow-list membership: moving a write-capable
import into `zeroWrites` beside a read-only addition must retain human review in live mode.
Standalone entries and complete named arrays retain human review: insertions can change positional or
length-based write guards regardless of an array's name, freezing, or neighbouring entries.
Total diff text over 200000 characters retains human review with an oversized-diff reason.
Removal matching consumes indexed normalized-text buckets while preserving same-hunk ordering.
Allow-list additions accept only balanced import/registration wiring or
balanced re-adds preserving a removed line's bracket counts and executable structure. Replacements
must be identical apart from indentation. Replacement evidence
must be the immediately preceding removed line in the same hunk; matching text elsewhere cannot
prove control-flow scope. The guard-relocation regression also pins the live-mode human hold.
Word conservation alone
cannot prove semantics: the guard-inversion-with-comment regression must retain human review. Other structural
lines retain human review, as does any net bracket-count change outside pure entries/wiring.
Every removed allow-list line also needs a distinct added partner in the same hunk, in removal
order, identical after stripping newly introduced op references from the addition and whitespace
and commas from both. Unpaired deletions retain human review; the scheduled-sweep quiet-hours
bypass and duplicate-guard regressions prevent borrowing another guard's replacement.
The health early-return bypass and removed-bracket regressions pin these fail-closed paths;
the #5961/#5962 fixture preserves the real import, registration and array-replacement shapes and retains
human review. Shape wiring tests separately exercise provable registration and stored-array holds in
shadow/live output, including event emission only when the current and proposed decisions differ.
Sandbox tokens anywhere in a hunk and hidden separators/control characters in protection additions
retain the hold. Missing/invalid tool mode stays shadow even when the platform requests live;
dependency proof checks regular-file sizes before reads, and shadow event logging waits at most 2s.
Review each "nearest", "only", and "never" qualifier in this document against a named test
that would fail if the qualifier were removed; prose qualifiers require review, not a deterministic gate.
The array cases cover complete, partial, positional and frozen lists. The shape tests
read the shipped settings with an empty environment and require shadow mode. Loader rejection
cases start with successful read-only evidence, then isolate missing trusted declarations,
incomplete dependency graphs, and the accepted 512-file / rejected 513-file boundary.

## PR size admission trust-boundary fixtures

`scripts/lib/__tests__/pr-size-admission.test.mjs` exercises Git with real shadow refs and
round-trips hostile filenames through `planFileItem` and `js-yaml`. Size evidence must carry
full head/base SHAs; mock symbolic SHA strings no longer represent valid Git evidence.
Retry fixtures need a trusted card store keyed by repository and head SHA; assigning a PR
number after creation must reuse the initial card. Cover retries with and without a saved body.
Body markers are display hints; publication must be confirmed again from the store/publisher.
Size sections use exact `<!-- pr-size:begin -->` and `<!-- pr-size:end -->` markers on
their own lines. One unambiguous plain pair replaces the enclosed display text, even if
edited; no pair appends a fresh section. Malformed, partial, nested, duplicate or nonplain
markers preserve the entire body and append a fresh section. Identical retries are byte-stable,
including after a conservative append. No machine-local state is read or created (R126).
Test replacement across a fresh HOME and preserve all bytes before and after the pair,
including CRLF. PR text remains untrusted: neither delimiters nor enclosed receipts authorize
card filing or publication, which must be checked through the trusted store/publisher (R115).
The fresh-HOME child also records and rejects synchronous file open/read/write and subprocess
attempts after module loading, with diff/card effects injected. Assert no attempts on creation
or retries: an empty directory alone cannot detect a secret read whose failure was swallowed.
Without pinned evidence, the display key hashes repo, PR-or-ref, requested SHA and base; it
does not make an unresolved head eligible for trusted card lookup.
pr-land re-reads the live body after card filing and skips the note when it changed or is unreadable.
Author text is never truncated or escaped: past the forge body limit the note is skipped and the
body returned unchanged (no edit), and every fallback, including the runner's outer catch, returns
the caller's body. Reviewers are still requested in each case.
Unknown or stale evidence and unreadable/ambiguous stores file conservatively and request reviewers.

The legacy `file-item` scope flag is a comma list whose renderer supplies YAML double quotes.
Size admission JSON-escapes each scalar's contents before bounding entries; it also escapes YAML
line separators and trailing whitespace. Comma-bearing paths are omitted with an explicit count.
Every incomplete summary names human review of the full diff as its fallback. Keep these tests
in the shared suite and run it and the scoped producer/prepare suites through heavy admission.
Identity, path and published batch-ref validators use explicit absolute-end assertions
(`(?![\s\S])`). Keep the named trailing-newline regressions and the CR/CRLF/Unicode
line-separator suffix cases in that required scoped gate.

## Drain identity admission regressions

Identity admission must fetch the pinned PR head as well as main before reading cards.
Test a remote-only head by rejecting diff/show until that head has been fetched; use a real
temporary remote when Git writes are available. Prepared file lists never replace the guard's
fresh Git evidence, including empty, stale, or truncated lists. Any wrapper substituting synthetic
output for a guard's command needs named positive and negative tests for every eligibility check.

Infrastructure refusals must leave defect labels untouched. Test Git read failures through strategy
admission, and keep raw command errors out of public comment bodies. An unreadable check holds the
enqueue with a note and makes no PR comment or label edit of any kind. Corruption heals once per check
and retries the failed command once; prove it on a real temporary clone with a planted commit-graph
naming a missing object, and prove that a network failure or a surviving corruption is not healed again. Test notification retries after
comment and label failures independently, and deduplication across fresh strategy instances using
the paginated thread and trusted leading markers. Scope queue failure/rebuild history to the enqueue
identity; old persisted records without it start fresh. Keep enqueue result recording and event
emission in one helper, test each outcome and delivery failures, and exercise exported helpers
instead of evaluating extracted source with `new Function`.

The post-plan detector regressions in `scripts/lib/daemon-rebuild/__tests__/overlay-stale.test.mjs`
cover consecutive conflicts, moved tips, registration identity, open PR/pin exclusions, unknown evidence,
read-only stale inspection, and event/attention publication. F1 refuses pending drop intents before planning;
F3 proves supersession against the applied carrier SHA even when `pinnedFrom` names a newer fetched tip.
The static case forbids registration mutation APIs in the detector; a local Git fixture exercises merge-tree.

## Established-overlay auto-rebase

Operator withdrawal wins over a detached repair: the worker rechecks its source registration
before push, then `addOverlay` compares the same snapshot under the overlay list mutex before
registering a replacement. An absent, changed (including a new `addedAt`) or corrupt source refuses registration,
creates no pending swap and reports `auto-rebase-needs-you`. A removal during push can leave an
unregistered remote branch; it never authorizes loading that branch. Unrelated list edits are preserved.
The `operator withdrawal during detached repair` tests cover each async phase and the final write boundary;
the `auto-rebase-operator-withdrawal` soak scenario uses the real removal CLI with injected Git and agents.
All three registration guards share `registrationIdentity`: cached `stackBases` rewrites do not change
operator intent, while every other field still participates in the comparison. Worker regressions rewrite
the cache during audit and at registration, then exercise adoption cleanup.
Pending evidence is persisted before replacement registration. Write or rename failure leaves only the
original registration; a rejected registration removes its pending file. An interruption between persistence
and registration leaves evidence for cleanup to escalate safely. The persistence regressions also retry the repair.
Under Vitest, `prepareRebuild` defaults auto-rebase to off without mutating the caller's environment;
tests exercising worker launch or pending cleanup must explicitly set `WE_DAEMON_AUTO_REBASE=1`.

The detached worker in `scripts/lib/daemon-rebuild/auto-rebase.mjs` merges main into a new
`<ref>-auto-<n>` branch so ancestry preserves the original tip. It retains the old registration
until the verified adopted HEAD contains the replacement SHA and the replacement contains a freshly
fetched origin tip of the old ref. An advanced or unreadable old tip retains both registrations and
escalates through `auto-rebase-needs-you`. Cleanup requires the replacement's freshly fetched origin
tip to contain the pending SHA, and `removeOverlay`'s `requireRef` checks the replacement is still
registered under the same list mutex that removes the original, so a withdrawal up to that write wins;
its `expectedOverlay` is the original's registration recorded in the pending file at swap time (never a
fresh read), so an original re-registered at any point since is never removed, on that pass or a later
one; a pending file without it fails closed. A replacement
unregistered before adoption escalates every cleanup pass instead of waiting silently;
the pending file stays, so a fresh repair is the operator's call;
missing or unreadable evidence retains the old registration and pending file and alerts in both sinks.
A mechanism-pinned original is never set aside as stack-contained, so the plan still lists it as lost
beside its applied repair. `prepareRebuild` does not hold for a lost overlay whose current tip the
build contains (git ancestry; an unreadable answer still holds), so the repair can be adopted and cleaned up.
In tops mode, deferring a pinned base behind its containing overlays requires proof that its exact
registered tip is already in the running HEAD and in each containing overlay's tip. Missing HEAD,
non-containment or unreadable ancestry preserves ordinary pin handling. The stack-tops regressions
cover those closed paths. Deferral also requires an unresolved conflict at the base's ordinary position against
the accumulated build. A clean base retains its position: applying it can make a containing top
merge cleanly even when that top conflicts directly with main because of a newer merge base.
The clean-base regressions cover explicit and mechanism pins, including a preceding overlay that
makes the base clean; `pinned-stack-clean-base-order` replays adoption through the daemon soak harness.
Each conflicting base can be deferred only once; failed tops return it to ordinary pin handling.
Reviewed edge resolution runs before deferral, and an unreadable merge cannot authorize reordering.
Edge-resolved rebuilds retain the registered overlay tip as their second parent and the approved edge tip
as a third parent. Copying only its tree loses ancestry when a later overlay has identical content.
History readers accept both merge shapes; ready-build verification allows only the approved edge as the
extra parent, still checks current approval and content, and accepts persisted two-parent builds.
Registered auto-rebase repairs do not trigger deferral; the mechanism-pinned
auto-rebase cases preserve the original's conflict/loss decision, repair adoption and loss protection.
Per-ref JSON sidecars next to the overlay
list survive ticks; per-ref markers expire after 30 minutes without a heartbeat. Live detached
workers touch their own token's marker every minute with an unrefed interval, cleared in `finally`.
Long-running agents and tests use asynchronous child processes so they cannot starve that timer.
Test liveness past expiry with a fake clock and injected filesystem touch. Failed workers retain their
marker until expiry to bound retry cost. `WE_DAEMON_AUTO_REBASE=0` disables
new jobs and pending-swap cleanup. Cleanup follows interrupted-build recovery and requires
`state.adopted.head === HEAD`. Launch and pending-swap failures write both the needs-you event and alert.
Pending files are isolated: unreadable JSON, invalid swaps and failed removal retain the evidence
and leave later files eligible for cleanup. Unexpected scan failures also escalate from prepare.
Both Codex JSON reports must carry exit code zero, no timeout, and terminal `turn.completed`;
the wrapper process exiting zero alone is insufficient. The source of the switch is logged on consultation. Missing related tests, incomplete
reads, more than 100 selected tests, failed tests, or an audit without the exact verdict
`NOT WEAKENED` escalate through `auto-rebase-needs-you`; the old registration remains.
Select scoped tests from the completed candidate diff against the old tip as well as the
original conflict paths: the fixer can edit modules beyond those conflicts.
Git path listings use `-z` and split on NUL without trimming, so non-ASCII and whitespace
paths match the import graph in conflict, candidate-diff and overlay-branch selection.
The static reverse-import graph supplies scoped tests, so dynamic-only relationships require human intervention. Exercise both registration and adoption with real git in temporary repos;
Codex and the queued test runner stay fake in `daemon-rebuild-auto-rebase.test.mjs`.
The queued test run must also produce a fresh Vitest JSON report proving every selected file executed.
Load its inventory helper only during validation: its dependency graph needs npm packages, while
the copied-script backlog CLI fixtures intentionally boot without `node_modules`.
Exit zero alone is insufficient: a mixed selection can pass while the unit config excludes an integration
file. Missing, malformed, partial, oversized (over 8 MiB), or entirely skipped inventories stop before audit, push and registration
with `auto-rebase-needs-you`; verifying excluded tiers requires human review. The worker uses the shared
`alwaysRunInventory` check, compares paths against the scratch clone's real path, and removes its private
report on exit. The `auto-rebase executed-test inventory` regression includes a real Vitest exclusion probe;
the existing `auto-rebase-operator-withdrawal` soak break also exercises the omitted-file refusal.
Cleanup attempts both the private report and the scratch clone before rejecting a removal failure.
It emits one cleanup needs-you event and alert, including both reasons if both removals fail,
and retains the original registration and pending swap. The report/scratch/both cleanup cases
in `daemon-rebuild-auto-rebase.test.mjs` pin those guarantees.
The existing [test-selection fallback and durable evidence](../../scripts/lib/__tests__/daemon-rebuild-auto-rebase.test.mjs) cases cover overlay tests, reverse imports, skipped empty runners and exact audit refusal.
Report and scratch cleanup are both attempted. A cleanup pass emits one needs-you incident containing
each removal failure; scratch cleanup failure still rejects the worker, while report-only failure remains
best-effort. The cleanup regression covers report-only, scratch-only and simultaneous failures.
Missing related tests fall back to overlay-branch tests plus import reach; fenced `noTestFiles` reaches the required audit, which must certify exactly `NOT WEAKENED`.
Selection rules and original conflict markers persist as JSONL evidence before tests; each conflict read and capture is capped at 65,536 bytes, with its descriptor closed in `finally`.
Evidence append failures stop at stage `tests` before tests, audit, push or registration; the needs-you event remains the fallback when the alerts file is unwritable.
Before test selection, list the candidate and both parent trees and require every parent's
`.test.*` or `.spec.*` JS/TS test path to remain at the same path in the candidate, including renames.
Any existing test removed by resolution requires human review at stage `tests`, even if other tests
remain or an auditor would certify the result. Unreadable tree listings also fail closed.
The `codex-audit-required` fallback covers genuinely uncovered files only; it cannot rescue deleted tests.
Capture skips non-regular files and platforms without `O_NOFOLLOW`; inspection, open and read failures remain best-effort omissions from evidence.

## Copied CLI fixtures

When copying `scripts/` into a throwaway checkout, link that checkout's `node_modules` to the source
checkout's installed dependencies. Run the copied entry point so its `import.meta.url` still resolves
mutations inside the fixture. Node resolves package imports from the copied modules' location, even
when the child process runs from another directory. Copy repository-relative imports outside `scripts/`
too: the transcript checker needs `skills-src/inspect-codex-transcript/` at the fixture root. When moving
`scripts/` for locus guards, move that dependency alongside it and retain access to `node_modules`.
Remove the fixture during teardown.

Post-run transcript diagnostics resolve their policy independently of the optional inspector dependency.
Keep the named checker-import failure regression in `scripts/__tests__/codex-direct-task.test.mjs`:
a completed run must still return its report, preserve the shipped warn default, and enforce fail in
both foreground output modes. `scripts/lib/__tests__/codex-transcript-check.test.mjs` pins the real
settings file to warn/3000000 with tool provenance, checks unreadable settings/platform sources, and
guards executable-looking custom input with an execution sentinel and a static evaluation check.
An unreadable policy source must retain a readable higher-priority mode; unknown mode fails closed.

## Health tick watchdog deadlines

`scripts/conveyor/__tests__/health-watch.test.mjs` keeps the real child-process kill probe and uses an
injected child with virtual time to cover production-sized deadlines without waiting minutes. Inject load
readings through `resolveTickWatchdogLimit.readLoad`; do not depend on the host's current load.
The deadline is `min(tickKillCeilingMs, tickBudgetMs * 3 * clamp(load1 / cores, 1, tickKillLoadScaleMax))`.
Defaults are a 60000ms budget, maximum scale 3 and absolute ceiling 540000ms. Policy
`healthWatchTickWatchdog` resolves standard → platform → flat health-dir `config.json` keys → environment
(`WE_HEALTH_TICK_KILL_LOAD_SCALE_MAX`, `WE_HEALTH_TICK_KILL_CEILING_MS`). Invalid settings fall back to
their standard values with provenance logged; invalid/unreadable load uses scale 1. Keep named cases for
healthy 174s completion under load, the idle 180s deadline, exact scaled-limit SIGKILL, actual-limit
`overrun.json` persistence, invalid knobs and oversized values capped by the absolute ceiling.

## Daemon entry boot smoke

Rebuild candidates must also work with the old live daemon's smoke environment: it exports
`WE_SMOKE_LIVE_CLONE` and `LANE_POOL_ROOT`, but may omit `LANE_POOL_CANONICAL_ORIGIN`.
The canonical-origin CLI fixture covers the named candidate's verified Git owner under a fake pool;
forged markers, lane owners and unreadable ownership must retain the explicit-origin refusal.
The candidate-env fixture also checks that configured local origins are anchored to the live root before
export, so changing to the candidate directory preserves the destination; explicit env values keep precedence.
The inherited origin applies only without `--reference`, `--repo` or `--pool`; those selectors resolve
their own primary. The CLI fixture exercises recovery against separate local bare repositories and
checks that cross-pool release never publishes another pool's work to the inherited origin, including
when that pool's primary is missing or has no origin.

Boot each entry in a fresh child to preserve cold import graphs. `rebuildSmoke.bootConcurrency`
(default 3) bounds initial boots; after those children drain, `rebuildSmoke.bootSignalRetries`
(default 1; zero disables) retries only SIGTRAP/SIGSEGV/SIGABRT/SIGBUS/SIGILL deaths, serially.
Exit failures and `ok:false` never receive this retry. Both settings use the policy cascade via
`scripts/settings/rebuild-smoke.json`, with env overrides `WE_SMOKE_BOOT_CONCURRENCY` and
`WE_SMOKE_BOOT_SIGNAL_RETRIES`; log effective values and sources. Env integers are strict
digits; empty is unset. `rebuildSmoke.bootMinChildMs` (default 10000; env
`WE_SMOKE_BOOT_MIN_CHILD_MS`) uses the same cascade and source log. Each boot asks for a
per-call floor of `min(daemonBootMs, bootMinChildMs)`; less shared rebuild budget means the
existing budget refusal, never a doomed short child. Live smoke tracks that same floor when
marking budget interruptions. Only an all-timeout boot failure set at the full requested caps
counts as env-timeout (caps at least `MIN_OWN_CAP_MS`, each attempt's measured `elapsedMs`
at least `min(minElapsedMs, cap * 0.9)`; aggregate row time cannot substitute for entry timing).
An import failure already reported on child stdout remains `import failed` even when a pending
timer keeps the child alive until a timeout kills it.
Mixed import failures, crashes, budget slices and missing entry evidence remain code failures.

Smoke diagnostics never carry raw child stderr or stdout (operator decision, PR 5460). A boot or
dispatch smoke failure detail, held state, self-sync alert and PR comment carry only an
allow-listed summary (`daemon-boot-smoke.mjs#pickSmokeDiagnostics`): entry name, signal, exit
code, attempts, launch start time, session/transcript presence, and an error class. The class is
the first line matching `^[A-Z][A-Za-z]*Error:` that is not inside a quote opened on an earlier
line, cut to 80 chars, with its quoted text (ASCII, typographic, guillemet and fullwidth) replaced
by `<…>`: one cleanly bounded string in place, any other shape (several quotes, an unterminated
or glued-on one) from the first quote to the end, because V8's JSON parse messages copy input
with unescaped quotes. Control/format characters are dropped and token shapes redacted; a bare
`Error:` line has none, and unparsable child output gets a fixed class. The raw output's last 30 lines go only to a new owner-only (0600) file under
`<daemon state dir>/smoke-diagnostics` (0700, newest 500 kept), and the summary names its path.
Culprit attribution reads typed repo-relative `files` the boot check extracts from the raw text
in-process (`sourceFilesIn`), never the text itself.
A transcript denial is counted, never quoted. Test with sentinel words that are not
secret-shaped, so only the design can keep them out of every sink.
Cover retry recovery, exhausted retries, non-signal refusal and concurrency with injected children;
exercise diagnostic propagation through a real-git rebuild fixture. Run these suites through heavy admission.

## Red-team re-check evidence

Recovery distinguishes a policy-clear from a completed seat and a failed execution. A trusted
acceptance re-stamp at the live head can carry only the policy-clear of its preceding trusted
acceptance record. A newer result on another revision, including one posted after the live-head
re-stamp, or missing/untrusted source acceptance
refuses carry; recovery never searches older revisions for a convenient clear.
Stored-review recovery passes explicit `storedReviewPolicyClear` authority only after its acceptance/hold guards; ordinary job settlement still refuses contradictory `not-owed` results. The stored-context tests in `red-team-skip-outcome.test.mjs` require acceptance, a bound read and no guard/cap deferral.
Both carry and stored clear pass formal reviews into `latestAcceptRecord`; unreadable reviews
refuse publication and require operator inspection. A standing formal CHANGES_REQUESTED blocks both.
Stored clear (null status or finished/not-owed) requires a trusted acceptance record whose SHA is
the live head, alongside the matching stored read, no seats, and no deferral. An accepted label
alone cannot establish that boundary; keep real accept comments in R100 clear-success fixtures.
One non-completed seat with finished/ran permits one fresh retry under the daemon cooldown;
two failed seats retain the refusal and require operator inspection. Completed seats retain
result/effects-only resume. Preserve the failed status through queued admission so the shared
seat guard can independently recheck the same bound. The R100 regressions in
`review-red-team-on-skip`, `drain-red-team-evidence`, and `review-job-red-team-only` cover these paths.

The post-accept re-check reads a separate, self-contained checkout pinned to `read.netBasis.rev`,
never the released review lane's current HEAD or the red-team probe's working tree. Its Claude
juror uses `judge-spawn.mjs` with `Read`, `Glob`, and `Grep` only, in an independent lane-shaped
scratch directory; cleanup runs after success or failure. A configured provider unable to honor
that tool allow-list fails the re-check rather than silently dropping repository access.
`review-red-team.test.mjs` pins this with **rejects incompatible providers when repository reads
are enabled**, parameterized over Codex and Antigravity, with a tool-free twin and zero spawns
on refusal.
The mandate requires reading cited files and callers and reporting repo-relative `filesRead`
per claim. A negative answer with no files read, missing answer, unavailable context, or failed
re-check is `unverifiable`, not `not confirmed`. That outcome and the files read survive evidence
storage and comment retries; only confirmed findings count as misses.
Model-reported paths pass the same secret scrub and strict ASCII path policy before evidence
storage and comment rendering, including legacy retries. Unsafe entries are discarded whole;
the policy checks at most 100 entries of at most 600 characters each, deduplicating valid paths.
While the pinned clone exists, paths must resolve to regular files inside it; missing files,
Git metadata, and symlinks escaping the clone are discarded. This validates reported evidence;
it does not prove a tool actually read the file or confine the tool's filesystem access.
Re-check reasons use a fixed vocabulary (`demonstrated break`, `relevant code refutes claim`,
`insufficient evidence`); unknown text becomes `reason withheld`. Enforce this in the answer
schema, parser, and publication paths, including completion of saved speculative passes and
legacy comment retries. Pattern-based secret scrubbing cannot safely publish arbitrary text
from a juror with filesystem access. Regression coverage: **withholds unrecognized re-check
reasons at every publication sink**. Filesystem read confinement remains separate work.
Provider failure text can contain raw juror output too: re-check statuses use fixed values
(`ok`, `pending`, `not-needed`, `error`), including saved-pass completion and legacy retries.
Regression coverage: **withholds raw juror errors and legacy re-check statuses from stored and
public evidence**.
Regression coverage: **scrubs unsafe filesRead at the comment and evidence sinks**,
**scrubs filesRead when completing speculative evidence and retrying legacy rows**, and
**the production re-check uses an independent pinned lane and cleans it**.
For evidence leak assertions, inspect nested string values directly: JSON property names can
match unsafe inputs such as `"file"`, while serialization can hide control characters by escaping them.

`redTeam.recheckReadsRepo` and `redTeam.skipCardOnly` default to true. The cascade is standard
→ platform (`delivery-platform-preferences.json`'s `redTeam` block) → tool
(`scripts/settings/red-team.json`'s `redTeam` block) → environment
(`WE_RED_TEAM_RECHECK_READS_REPO`, `WE_RED_TEAM_SKIP_CARD_ONLY`; true/false, on/off, 1/0).
Effective values and sources are logged before probes. Card-only detection reuses
`ci-card-only.mjs#isCardOnlyDiff` on the net changed-file list plus `netRenameSources` (both
rename and copy sources); unknown/empty destination lists or malformed source lists do not skip.
Moves into or out of `backlog/` probe whenever either side is code; card-to-card moves still skip.
Regression coverage: **includes rename sources before deciding to skip probes**, covering both
sequential and speculative paths. The speculative fingerprint also includes rename sources.
Replay derives rename/copy sources from diff headers using the review reader's existing parser;
**replay retains rename/copy sources so code moved into backlog still probes** pins that wiring.
The sequential and speculative paths skip before budget reservation and record the reason
`red team skipped: card-only`. Setting `recheckReadsRepo=false` restores a tool-free re-check;
negative answers without file reads remain unverifiable.

Red-team cap deferrals retain the reservation provider's daily-cap reason when the operator's
routing chain is exhausted; a roster provider outside that chain is never a fallback. Explicit
operator cap env values survive launcher settings overlays that omit caps (or contain invalid caps)
and the speculative spawn. A valid settings cap takes precedence, including lowering to zero;
an own provider cap still takes precedence over the legacy Codex fallback. The
reservation union includes today's scorecards and outstanding ledger IDs, so a scorecard-only
availability snapshot can still lose the reservation race. Regressions live in
`review-extra-seats.test.mjs`, `review-job.test.mjs`, and the behavior-probed
`red-team-reservation-route-exhaustion` soak break.
Named coverage: **launch cap precedence matrix** crosses valid, invalid and absent parent/overlay
values for each cap key; **settings overlay can lower a cap to zero through both the job and
speculative launch** pins the wiring. **default settings resolver forwards the passed** and
**default settings resolver refuses failed shim setup** exercise dispatch without replacing its
resolver, including both daemon markers. **logs each resolved provider cap and its source** covers
explicit caps, defaults, legacy caps and routing controls; **retains codex daily-cap denial** also
asserts the deferral log. **counts the union of scorecards and outstanding reservation IDs**
asserts overlap deduplication and denial at the combined cap for every provider;
**defers red team when the scorecard and outstanding ledger union exhausts codex capacity**
reaches that accounting through speculative routing without a reservation stub.

## Drain red-team disposition and retry evidence

Stale abandonment publishes a complete marker before replacing the writer, under the shared status
claim. Its intent binds the old writer digest, evidence digest, timestamp and the exact JSON bytes
of the abandoned writer. Recovery may finish that intent only while those inputs still match;
admission still requires the completed writer binding. Keep the atomic JSON rendering and digest
in agreement. The persistence-boundary matrix in `review-recovery-witness.test.mjs` interrupts
before/after each rename for queued/running owners and fresh/resume modes, then attempts admission
twice. The dead-owner soak also interrupts after marker publication and requires one dispatch.
Keep a named mutation row for each intent binding: old writer, evidence, expected writer and
abandonment timestamp. Change the timestamp alone to exercise its digest binding; for a non-string
timestamp, recompute the expected writer digest so the type guard is tested independently.
The same suite exercises production carry-conflict selection and isolates each admission codec
field and rollback identity check. Exact-head panel evidence takes precedence over a carry journal.

The status writer may repair truncated JSON, null JSON or a mismatched identity only when no retry
marker exists; readers still reject that evidence. The writer-contract table in
`drain-red-team-evidence.test.mjs` covers queued, running, finished, fresh-retry and refund writes,
with and without a marker. Marked damage requires operator inspection; filesystem errors and invalid
retry counts remain errors. Keep the negative refund table that varies queued state, explicit refund
inputs, PID, process start time, host and namespace independently: a refused refund must preserve both
the marker and spent count, and a later admission must still refuse. Existing review-job tests cover
cap, guard and disabled deferrals through the production writer with zero model calls before refund.
Run publication failures through both carry and clear: comment-post and label-sync failures become
skip rows without spending dispatch capacity. A successful post followed by failed label sync remains
visible to the next tick, which deduplicates the comment and leaves label repair to the label sweep.

Moved card-only skips recover through the normal red-team-only review job. The planner requires a
finished policy skip with a pinned card-only read and no seat, then proves the move with
`card-only-head-move.mjs` (shared numbering proof, otherwise a complete no-renames card-path diff).
The job repeats that proof before settling the policy comment on the new head; it never sends
the historical diff to a model or changes the original panel review. Unknown moves stay skipped.
Both initial recovery and failed-comment retries resolve the live `redTeam.skipCardOnly` cascade
after the proof/fetch; a disabled policy or missing/throwing policy hook refuses with
`red-team-not-owed` before admission or settlement. Cover card-only and numbering-only moves, retries, and old accepting
as well as non-accepting verdicts, including a policy change after IO construction.
Carried settlement payloads retain `carriedFrom` (the original reviewed head) and clear `verdict`;
their live `netBasis.rev` identifies settlement, not a panel read. The drain reader also strips
any verdict on a marked carry before exposing it to scheduling consumers. Persisted comment-failure
tests must prove that the payload cannot authorize a post-accept model pass and remains retryable.
Carry publication uses a separate `(repo, pr, head, kind)` journal in `red-team-status/carry`:
intent → clear label → result comment → done. The shared file lock serializes resumes; the
journal is not a panel verdict or a queued model job. Each unfinished step checks live policy,
head, holds and superseding review evidence, then its own observable postcondition before acting.
Crash tests must cover each boundary, including a successful remote effect whose reply/journal
write is lost. Exercise both accepting and non-accepting source verdicts through the persisted
evidence reader, recovery planner and job. For lost status-write, label and comment replies, assert
one status write, one label change, one comment and no model call after retry, with a null carried verdict.
Recovery discovery must include an unfinished journal even when the result comment
is already visible. A later real panel or changed head refuses recovery; it cannot inherit the
carry's null verdict. A contended lock or unreadable evidence leaves the journal for the next
recovery tick and reports an inspect/retry diagnostic; it never authorizes a model call.
The moved-card cases in `review-red-team-on-skip.test.mjs`, `drain-red-team-evidence.test.mjs`
and `review-job-red-team-only.test.mjs` pin selection, fail-closed proof and real comment settlement.
Keep these files in the affected-test gate whenever the moved-card readers, proof or job wiring change:
`npm run test:unit -- scripts/lib/__tests__/review-red-team-on-skip.test.mjs scripts/lib/__tests__/drain-red-team-evidence.test.mjs scripts/operations/__tests__/review-job-red-team-only.test.mjs`.
Exercise new factory IO members through `createReviewJobIo` with temporary persisted evidence and an
injected command reader; cover runner defaults as well as injected proofs. History cases must include
20 and 21 commits, a root, an intermediate code change, and a code-to-card rename whose source becomes
visible only with `--no-renames`. Historical evidence filters need a refusal case for each condition,
with distinct old and live heads. Byte fixtures exercise the complete numbering detector without Git writes.
Maintain a table with one independently falsified row per candidate-predicate conjunct, alongside
planner/job integration tests. The moved candidate table must isolate status/read head equality;
the historical fallback table must isolate `inFlight` from finished status (the reader currently
derives them together). Give the status its own read so a mismatch does not also invalidate the
status's internal provenance. Document logically implied clauses (real-head validity also follows
from matching a valid status head); otherwise require a named row that fails if the conjunct is
removed. Keep these tables in the affected-test gate above.

Accept carry-forward's advisory exemption must use `readConfirmedBreaks` and `planRedTeamActions`,
including settings and `WE_RED_TEAM_CONFIRMED_BREAKS` overrides. A send-back finding or an
unresolved policy supersedes the stale accept; the fallback is a fresh review. Regression cases
in `accept-carry-forward.replay.test.mjs` cover `degraded=send-back`, cosmetic classification,
non-blocking overrides, and throwing, missing, incomplete or unknown policy resolution.

Gate exemption tests must isolate each predicate with an otherwise valid envelope. The replay
cases **rejects complete gate envelopes with forbidden outcomes** retain a successful card action;
**rejects card-queued without a successful card line** covers absent, advisory-only, failed and
malformed card actions. A successful card beside a failed or unrecognized action must also refuse
carry, independently defending validation of every action line.

The drain owes a live-head red team only after a speculative or sequential pass is scheduled
(recorded queued/running status or seat evidence). The review job records the pass as queued as
soon as the loop returns an owed accept, before the added seats. Before that status exists, the
persisted accepting review run for the live head holds (the loop labels the accept first), while
the red team is enabled; the job's later status supersedes it, but a finished status older than
that run (an earlier review of the same head) does not. Labels alone never schedule one.
Card-only net diffs (including rename/copy sources) never owe a pass. A queued or running status
is live only while its writer's pid is. A crashed scheduled pass, or an accepting run no job
picked up, retains the 45-minute never-scheduled recovery path; live passes and recorded breaks
cannot use it.

Already-reviewed heads with an owed result can use the existing review job's `--red-team-only`
mode (`--red-team-only=resume|fresh`; the bare flag retains fresh guards). A completed scorecard seat (`completedRecorded === true`) plus a finished status whose `result` string or `result.status` is `ran` or `resumed`
resumes its missing comment/effects without another model call; a failed recovery persists `resumed` and remains eligible after cooldown, subject to the same clean-row guards.
Daemon and soak fixtures that expect legacy completion strings to resume must carry that seat evidence explicitly; with `recorded === true`, missing or incomplete completed-seat evidence refuses dispatch.
Only a head with neither status nor row starts fresh. A trusted result comment, live pass,
non-accept, unreadable evidence, recorded row without a status, or any prior result other than `ran` or `resumed`
prevents dispatch, except a finished `skipped` status with `skipCardOnly === true` and a
stored card-only net read with non-empty trimmed `diffText` and `netBasis.rev` matching the status head: that historical gap dispatches fresh to settle the skip. A structured result with an absent policy, or with a policy other than `card-only` or `no-way-in`, never heals; legacy string `skipped` remains eligible as card-only.
A finished `{status: 'skipped', policy: 'no-way-in'}` result with no result comment and no seat also dispatches fresh (`redTeamSkipMayRestart`), with or without `skipCardOnly`. The job's runner asks again: while the exemption holds it skips and settlement posts the clearance; once it does not (setting `redTeam.skipNoWayIn` off, a break recorded since, the review no longer proving it) the pass runs, so the head never waits without a result.
While that exemption holds, the findings the verdict is worked out from (every seat but the extra advisory ones, without findings put off to later) may become follow-ups only when each is in a plainly harmless category (coverage, test-coverage, missing-test, wording, style, speed, performance, simplification, layout) with cosmetic or degraded impact, or broken and labelled exactly `COVERAGE:`; every other or no category, any other broken finding, unrecoverable and unrated ones hold there. Findings of the extra advisory seats and findings put off to later become follow-ups whatever their category or impact, unless they concern security or are referred for a ruling. Security findings, referrals that are more than a missing test, confirmed red-team breaks, `review:human` heads and open operator send-backs hold.
`noWayInStillHolds` (`red-team-skip-outcome.mjs`) reads the live setting and the stored red-team history, so `redTeamSkipNeedsSettlement` is not pure for this policy. First settlement and the retry both ask it, and both need the finished review of that exact head (`loopPayload`); without it no `no-way-in` clearance is posted.
The dispatcher carries the selected mode into the job. At job time, resume requires a clean row selected by `priorRedTeamRow` from a strict scorecard-store read, plus a finished `ran` or `resumed` status without a posted comment. Fresh mode re-reads and refuses any status or red-team seat row for that head; admission treats the validated historical card-only skip as fresh while retaining the seat-row and comment guards. Unreadable scorecards refuse with `red-team-not-owed`; inspect the stored evidence before retrying.

Settlement runs for skipped, error, disabled and unknown outcomes before the finished status write and gate in both normal and red-team-only jobs. Budget/guard deferrals (including `deferredByCap` and `deferredByGuard`) also reach non-policy settlement. An accepted head already owes a pass: even plain `not-owed` settles as non-policy needs-you with reason `red team reported not-owed on an accepted head`. Only completed (`ran`/`resumed`) outcomes with a `posted` or `deduped` result comment bypass settlement. Completion also requires no truthy guard/cap deferral flag, successful summary/diagnostic derivations, and a complete live comment read with a trusted result for exactly the settlement head. The production visibility hook shares settlement's `readCompletePrComments` reader and uses `redTeamForHead`; missing readers, unreadable/incomplete threads, other heads and untrusted authors fail closed to needs-you, without posting or clearing. Completed outcomes that fail these checks settle as `unpublished`; those with any other or missing comment status settle as `unpublished`, with reason `red team <status> but its result comment is <comment status or unknown>` through the same sanitized, bounded needs-you path; they never post a result comment or clear.
The persisted `skipCardOnly` boolean records the writer's resolved setting; consumers must still classify the stored net read, so a `.mjs` code diff remains owed. Settlement exception diagnostics cannot abort the finished status write or gate even if the logger throws.
Contain summary construction, seat diagnostics and unpublished-comment reason coercion too: malformed
findings or an unstringifiable comment status must still reach settlement and preserve the finished
status write and gate. Runner exceptions and policy-comment post failures use the shared
`safeErrorText` catch boundary (including message access and string coercion), falling back to
`unprintable error`; post failures still persist pending needs-you before publication and retry.
Guard deferrals clear queued admission for retry instead of writing finished status. A `ran` or
`resumed` result carrying a cap deferral suppresses the gate; a `skipped` cap attempt rolls back
admission and still runs the gate over existing findings. Completion-evidence and red-team-only
tests assert those lifecycle differences.
Gate suppression retains the completed status and runner's cap flag before reading comment
diagnostics, so a throwing comment-status accessor cannot admit a cap-deferred completion in either job mode.
The fallback summary also retains guard deferrals before diagnostics, preserving admission rollback.
Coerce diagnostic values with `String()` inside a catch boundary, using `unknown`
for an unreadable comment status; retain the original completed status when summary rows fail.
Only structured `status: 'skipped'` with `policy: 'card-only'` or `policy: 'no-way-in'` (the latter only while `noWayInStillHolds` says so, asked just before the post), without any truthy `deferredByGuard`
or `deferredByCap` flag, with a real 40-hex `readHead`
(the loop read's `netBasis.rev`) matching the settlement head case-insensitively produces a trusted,
head-bound zero-finding result comment. An absent, invalid or mismatched read head publishes
needs-you with reason `policy skip head not bound to the reviewed read`. Reason strings never grant clearance. Other skips and failed policy comment posts
publish needs-you with kind `red-team-skip-<first 26 hex of the SHA-256 identity key>`, so distinct reasons survive feed deduplication. Embedded reasons are sanitized with `sanitizeForFeed` and capped at 80 characters before constructing both the item and deterministic identity key. Markers deduplicate by repo/PR/head/sanitized bounded reason under `red-team-status/skip-published`;
Write the item atomically to `red-team-status/skip-pending/<key>.json` before publication, then write the published marker and remove the pending record after success. Before retry publication, re-sanitize and bound the embedded reason (80 characters) and title (200 characters), and require the filename and kind to match the content-addressed identity of the sanitized fields. Invalid records, including unreadable per-record metadata, move to `.json.bad` (or are removed if quarantine fails) with a quarantine diagnostic; an operator must inspect and repair or reissue them. Every settlement first retries up to 25 unpublished pending records without a model call, even when settling another PR. Failures retain their records and do not abort the current settlement; overflow is logged and remains for the next settlement. Already-published pending records are removed without republication. Settlement uses the stored review head, then the prepared lane head; the job refuses an invalid prepared lane head before running the arc. If no real head is available, publish with `head: 'unknown'` and include the run ID in the identity key (a fresh attempt ID if absent); the attempt ID is persisted as `attemptId` so retries can verify the key. Unknown-head pending records without that identity are quarantined. Fallback heads identify needs-you items but cannot authorize policy clearance.
Regressions: `red-team-skip-outcome.test.mjs`, `red-team-skip-outcome-regressions.test.mjs`, `review-job-red-team-skip.test.mjs`, `review-red-team-on-skip.test.mjs`, `review-red-team-resume-only.test.mjs`.
Regression mapping (one representative assertion per guarantee; names are in the files above unless noted):

- Sanitized bounded identity and publication: **sanitizes and bounds %s reasons before publication and deterministic deduplication**.
- Lane validation precedes the arc: **invalid prepared lane head stops the job before settlement (%s)**.
- Missing read revision needs no live read: **missing read revision uses the valid lane head without reading live carry evidence**.
- Settlement exceptions preserve the arc: **throwing settlement still writes finished status and runs gate (redTeamOnly=%s)**.
- Retry display bounds: **pending retry re-sanitizes and bounds reason and title before publication**.
- Retry content identity fails closed: **pending record with a valid-shaped kind but mismatched content key is quarantined**.
- Unknown-head retries preserve identity: **unknown-head pending records retain their attempt identity across retries**.
- Legacy unknown-head retries fail closed: **legacy unknown-head pending records without attempt identity are quarantined**.
- Production comment and feed effects: **production settlement posts marker via gh argv/body and publishes real needs-you**.
- Budget/guard deferrals escalate once per head/reason without posting a result: **unfinished publication or deferral publishes needs-you once without a result comment: %j**.
- A plain `not-owed` on an accepted code head is contradictory evidence and escalates in both job modes: **not-owed on an accepted head publishes needs-you (redTeamOnly=%s)** in `review-job-red-team-skip.test.mjs`.
- A terminal `not-owed` cannot grant policy clearance even with a card-only policy or a misleading reason, and repeated settlement notifies once: **contradictory not-owed never clears and notifies once: %j** in `red-team-skip-outcome.test.mjs`.
- Finished but unpublished results escalate once without posting or clearing: **unfinished publication or deferral publishes needs-you once without a result comment: %j**.
- Writer setting never classifies a code PR as card-only: **never exempts a code read from speculation, recovery guards or an owed pending label**.
- A throwing settlement logger preserves finished status and gate: **throwing settlement and logger still write finished status and run the gate**.
- Unreadable record metadata cannot block pending retries: **unreadable pending metadata is quarantined without blocking a valid pending record**.
- Healing retains fresh guards: **healed card-only fresh admission still refuses a prior %s**.
- Structured policy provenance: **policy predicate requires both structured fields: %s cannot clear**.
- Read/head binding fails closed: **policy cannot clear an unbound reviewed read (%s)**.
- Case-insensitive read/head binding: **policy read head binding is case-insensitive**.
- Missing read revision cannot clear a lane head: **policy skip without a valid netBasis.rev cannot clear the lane head (%s)**.
- Publication precedes deduplication: **failed publication leaves no marker; retry succeeds before deduplication begins**.
- Identity includes repo, PR, head and reason: **successful publication deduplicates by repo/PR/head/reason: changing %s publishes again**.
- Feed kinds preserve distinct reasons: **distinct reasons on one head survive real feed deduplication**.
- Kind collision regression: **colliding 32-bit reason prefixes produce two real feed lines with 40-character kinds**.
- Unknown heads retain run identity: **unknown heads deduplicate within a run but retain different attempts**.
- Absent run IDs retain attempt identity: **unknown-head skips without runId both publish with fresh attempt identities**.
- Unknown heads cannot clear policy: **policy cannot clear without a real head (%s)**.
- Incomplete outcomes reach settlement: **production dispatch settles every incomplete outcome %j**.
- Unverified, deferred or malformed completions notify without clearing: **completed result with %s notifies without posting or clearing**.
- Production completion evidence uses the complete trusted head-bound thread: **production visibility reader requires a complete trusted result on the settlement head**.
- Visible completed results bypass settlement: **completed %s with a visible result does not settle**.
- Fallback head identity survives feed deduplication: **two real lane heads without netBasis.rev publish twice**.
- Read head takes precedence: **stored review head takes precedence over the prepared lane head**.
- Prepared lane head fallback: **a missing pinned rev falls back to the prepared lane head, never a null identity**.
- Historical recovery rejects incomplete reads: **does not heal incomplete or mismatched stored read %j** in `review-red-team-on-skip.test.mjs`.
- Historical recovery requires provenance: **policy-absent object %j never heals even with a complete card-only read** in `review-red-team-on-skip.test.mjs`.
- Durable cross-PR retry: **failed publication persists the item before publishing and another PR retries it exactly once**.
- Retry failure retains pending evidence: **pending retry failure does not block current policy settlement or discard the item**.
- Parse failures quarantine pending evidence: **unparseable pending evidence is quarantined and cannot prevent current settlement**.
- Retry bound and overflow fallback: **flushes at most 25 pending records and leaves overflow for the next settlement**.
- Crash cleanup avoids duplicates: **already-published pending records are removed without republication**.
- Contradictory policy/deferral evidence fails closed and deduplicates escalation: **policy with contradictory %s=%j fails closed and notifies once**.
- Malformed completed results retain settlement, finished status and gate: **malformed result settles once without a comment and preserves finished status and gate: %j**.
- Malformed diagnostics cannot abort settlement: **malformed reason cannot prevent settlement or throw (redTeamOnly=%s)**.
- Finished status preserves provenance: **persists skip provenance and keeps other outcomes as strings: %j**.
- Persisted recovery honors policy: **real persisted skip survives drain reads and recovery admission (policy=%s)**.
- Poison records cannot consume retry slots: **30 invalid records do not consume the attempt budget; one valid record publishes and poison is never rescanned**.
- Failed attempts count toward the bound and rotate fairly: **failed valid publications count toward 25 attempts and rotate oldest-first across settlements (mtime=%s)**.

Recovery admission carries the `readRedTeamRecoveryStatus` normalization of a confirmed-dead queued
`ran`/`resumed` prior into the shared guard before writing its own queued status. A confirmed-dead
queued writer without a resumable prior becomes a finished null-result placeholder, so the planner
can dispatch fresh only when seat evidence establishes that no pass ran and the evidence reader
retains the original queued status. An ordinary finished null result has unknown run provenance
and never authorizes fresh dispatch. The shared placeholder predicate requires explicit original
queued provenance for null results; admission supplies its pre-write record only after recovery
normalization. The execution guard supplies no such provenance, so direct fresh calls and queued
handoffs carrying an ordinary finished/null prior both refuse before provider selection.
Regression prevention in `review-job-red-team-skip.test.mjs`:
**fresh guard refuses a finished null prior without queued provenance (admitted=%s)** and
**fresh admission preserves unknown null completion but recovers a dead queued writer (prior=%s)**.
The back-port from `8173660fcf` also pins the guard in `review-red-team-resume-only.test.mjs`:
**refuses a finished null result without queued provenance and with no seat or comment (admitted=%s)**.
Its production admission regression in `review-job-red-team-only.test.mjs` is
**fresh recovery preserves unknown finished-null history through production admission and launches no call**;
it verifies that refusal restores the original finished/null status and publishes no comment.
These exercise the shared execution guard and production admission, alongside the planner's
**f: a null completion without queued provenance skips (stored status %s)** in
`review-red-team-on-skip.test.mjs`. Live or unknown liveness
and invalid writer PIDs keep the queued record blocked. Regressions in `review-job-red-team-skip.test.mjs`:
**accepted code head dispatches fresh after queued fresh recovery crashes before running with no seat or result comment**,
**queued fresh recovery still skips with %s**, and
**dead queued fresh recovery cannot dispatch over an existing seat row**. A guard
refusal that launches no call rolls back admission (removes queued status when no prior exists, or restores the
prior status/result); only a trusted result already on the head is terminal. Regression:
**a transient comments-unreadable guard refusal leaves status absent and fresh recovery eligible**
and **a confirmed-dead queued/ran prior admits and reaches the shared resume path without a model call**.
Recovery shares the tick's lane/live-review capacity and host admission (including recovery-only ticks).
`reviewConcurrency.maxLiveReviewRounds` accepts 1..16 (configured default 8); the host per-tick
start burst remains independently bounded at 1..8. The review daemon's production lane scan budgets
two acquirable lanes per ordinary round. Red-team-only recovery starts need one lane each and use
the unhalved free lane count, less starts already accounted for in the tick (minimum zero); a failed
recovery lane read gives recovery zero lanes and never aborts ordinary dispatch.
Excess owed ordinary reviews, including a pool with only one lane left, stay
queued with the existing lane deferral / `poolExhaustion` reason. The focused live-cap-16 pool-fit
cases in `review-daemon.test.mjs` cover empty, single-lane, even and odd pools without dispatch failures.
Ordinary and recovery starts share the remaining host per-tick allowance; confirmed starts and
unknown outcomes consume the cross-repo host budget, while confirmed non-starts do not.
Recovery defaults to a 30-minute retry cooldown through
`reviewRedTeamOnSkip` (tool: `scripts/settings/review-red-team-on-skip.json`; environment:
`WE_REVIEW_RED_TEAM_ON_SKIP`, `WE_REVIEW_RED_TEAM_ON_SKIP_RETRY_COOLDOWN_MIN`). Focused cases
live in `review-red-team-on-skip.test.mjs` and `review-job-red-team-only.test.mjs`.
An accepted head move with no trusted carry and no stored review at the live head recovers through
an ordinary full review, provided live-head status/seat evidence is explicitly absent and the shared
hold guard permits it. It shares recovery's per-head cooldown and dispatch capacity; it publishes
no policy-clear. Unknown evidence stays skipped for operator inspection. The **unprovable accepted
head move — fresh full review** replay covers the planner and effects boundary; **plain recovery
dispatch spawns an ordinary job and runs its full loop plus red team** proves accepted labels do not
require a dispatcher bypass option.
Full-review recovery requires readable formal reviews independently of acceptance comments.
It applies `laterReviewHold` without a timestamp floor; an unreadable channel or formal
hold stays skipped for operator inspection. The same replay pins both refusals with
empty comments and absent live-head evidence, and allows a readable empty review list.
Red-team-only admission strictly persists `queued` and reads back that status with the current
process's pid before releasing the job slot. A write/read failure or mismatch refuses with
`red-team-not-owed` and `queued red-team status could not be persisted`, without running the
red team; label syncing remains best effort. Regression: **refuses a throwing strict queued
hook in %s mode with zero red-team calls** covers fresh and resume admission.

For filesystem settings and plain Node child imports, resolve paths with
`join(dirname(fileURLToPath(import.meta.url)), relativePath)`; wrap child import paths in
`pathToFileURL`. Vite rewrites literal `new URL(relativePath, import.meta.url)` expressions
as browser asset URLs, which can become HTTP URLs under Vitest's DOM environment.
Node's ESM loader refuses those URLs, and a settings read can silently fall back instead.
Assert tool-layer provenance when testing a real default settings path.

Async child output is complete at `close`; `exit` can precede the final stdout/stderr
chunks. Exercise that ordering for success and failure with an injected child, alongside
real-process tests. Keep timeout and output bounds active while draining pipes retained
by descendants; reaching either bound must still reject the result.
When updating the shared spawn wrapper, check every caller's injected child fixture:
emit `close` after `exit` and the final output, and use real streams when the wrapper
can destroy retained pipes. An exit-only fixture leaves the completion promise pending.

`redTeam.statusLabels` defaults true through the same cascade as the probe controls, with
`WE_RED_TEAM_STATUS_LABELS` as the environment override; effective value and source are logged.
The existing label provider provisions the known metadata and writes the mutually exclusive
`red-team:pending`, `red-team:clear`, and `red-team:blocked` labels. They describe scheduling
and the recorded disposition on the live head, never grant clearance.
`red-team:pending` blocks merge and never blocks a fix LAUNCH for the closed route set
E1-E7, or for the separate pre-existing stale-base exception (`repair.staleBase`, unchanged);
every other route stays held. E5 is a joined CI-plus-review repair with a valid `joinedInputs`
object (non-null, non-array, lowercase 40-hex `head`, array `ciFailures`, nonempty array
`reviewFindings`), no repair mode, conflict, MQ recovery or open operator send-back, and no
excluded route (takeover, scopeBloat, restack, rulingNotAddressed, blockRuledReferrals,
operatorSendBack). Its joined, planned and live heads must match; planned and live labels
must carry `review:changes`; live labels must carry none of `review:accepted`,
`red-team:blocked` or `merge-status:conflicting`; the live PR must be MERGEABLE on `main`.
Presence of malformed `joinedInputs`, including explicit falsy values, refuses E5 without
falling through to E3 or E6. Independent human and mechanical holds still apply. The exemption
is evaluated at launch only and grants nothing at the merge gate or any push-side check.

E5a is a joined CI-plus-review repair planned with `advisoryHandoff: true`: it exempts
`review:human` and `red-team:pending` at launch only with E5's valid joined evidence bound
to the planned and live head, no mode or excluded route (takeover, staleBase, scopeBloat,
restack, rulingNotAddressed, operatorSendBack, MQ recovery, block-ruled referrals, open
operator send-backs or conflict), planned and live labels both carrying `review:human`
and `advisory:changes`, and live labels carrying none of `review:changes`, `review:accepted`,
`advisory:accepted`, `red-team:blocked` or `merge-status:conflicting`. The live PR must be
MERGEABLE on `main`. E5a adds this one exemption and changes no other route: a flagged row
that fails E5a gets the existing hold result, including independent stale-base and human
repair arms. It grants nothing at merge or at any push-side check. The shared E5a matrix
pins both label orders; fresh and resume fixtures recheck authority inside the claim.

E6 is a block-ruled-referral repair: planned mode `block-ruled-referral` with a nonempty
array `blockRuledReferrals`, with a nonblank string `key` identifying every finding (including
no null, empty or sparse entries). Shared exclusions run first, as for E1-E5: live `red-team:blocked`,
any other excluded mode, `takeover`, `staleBase`, `scopeBloat`, `restack`, `rulingNotAddressed`,
`operatorSendBack` outside E4, or block-ruled referrals carried on any mode other than
`block-ruled-referral`. Planned and live heads must be equal lowercase 40-hex. Presence of
`joinedInputs`, even malformed or falsy, judges the row as E5 only, with no fallthrough to E6.
E6 must carry no MQ recovery, no conflict and no open operator send-back. An explicitly
present `openOperatorSendBacks` must be an empty array; malformed evidence stays held and
is preserved by both planning paths. Live labels must
include `review:human` or `review:changes` and none of `review:accepted`, `advisory:accepted`
or `merge-status:conflicting`. The live PR must be MERGEABLE on `main`.
E6 is evaluated at launch only and grants nothing at the merge gate or any push-side check;
the human, mechanical, kill-file and fix-hold rules retain their existing authority.
Concurrent red-team execution on the old head remains an accepted compute cost. Missing
acceptance does not prove that no red team is running. Landing safety relies on head-bound
red-team enforcement being enabled: `WE_REVIEW_RED_TEAM`, `WE_REVIEW_EXTRA_SEATS` and
`WE_DRAIN_WAIT_FOR_RED_TEAM_BEFORE_ENQUEUE` must remain on. E6 checks those switches and the
effective drain policy on every admission/launch/resume read; disabled, invalid or unreadable
evidence retains pending. Restore enforcement/evidence before retrying. The three named E6
regressions in `reconcile-fix-dispatch.test.mjs` cover enforcement, unidentified referrals and
malformed operator send-backs. With that enforcement, an old-head
result cannot admit a new head without its own result; the legacy kill-switch bypass is unchanged.
E6 plus pending allows launch; acceptance, an excluded flag or unknown evidence refuses it.
E7 is a planned `ruling-not-addressed` escalation-ladder repair. `rulingNotAddressed` must be
a non-null, non-array object with a nonempty `matches` array: every entry must be a non-null,
non-array object whose `finding` is a non-null, non-array object with a nonblank string `key`;
sparse entries refuse the route. Its `rung` must be a non-null, non-array object with a nonblank
string `id`; the operator send-back variant without a rung stays held. Planned and live heads
must be the same lowercase 40-hex SHA. Presence of `joinedInputs` judges the row only as E5,
which refuses a repair mode. E7 requires no MQ recovery, no conflict and no open operator
send-back; explicitly present `openOperatorSendBacks` must be an empty array. Head-bound
red-team enforcement must be enabled, using the same enforcement check as E6. Live labels
must include `review:human` and none of `review:accepted`, `advisory:accepted`, `review:pending`,
`review:awaiting-advisory`, `merge-status:conflicting` or `red-team:blocked`. The live PR must
be MERGEABLE on `main`. E7 reads no stored red-team evidence, removes no label, and grants
nothing at the merge gate or any push-side check. E7 is launch-eligibility for `red-team:pending`
only. Shared exclusions (`takeover`, `staleBase`, `scopeBloat`, `restack`, `operatorSendBack`,
`blockRuledReferrals` on this mode, or `rulingNotAddressed` on any other mode) refuse E7.
Independent launch holds (`fix-hold`, the kill sentinel, `review:held-mechanical`, an unwaived
`review:human`) still apply. The pre-existing `repair.staleBase` bypass of pending is separate
and unchanged.
For `staleBase`, `pendingExemptRoute` returns false, while the separate, unchanged
`readLivePushHold` stale-base exception still returns null through pending.
The conveyor's existing
label sweep removes stale head labels and repairs missed status writes. Re-arm removes merge
readiness and stale status labels atomically; missing-only re-arm preserves readiness only
when a trusted acceptance marker still names the unchanged live head.
CI-heal missing-only recovery carries `--expect-no-readiness` into the child command. Readiness
first observed by the child, or at its final pre-write read, supersedes the parent's earlier
observation of missing routing, even when no acceptance marker accompanies it.

Queue admission and operator escalation share `red-team-gate.mjs#readRedTeamDisposition`.
Read the live head's recorded per-finding gate actions before consulting current policy:
a card/advisory record releases that finding, while sent-back and round-cap records retain
only their unresolved findings. Without a recorded per-finding action, a policy send-back
candidate still blocks enqueue and derives `red-team:blocked`, even if no run is currently
owed. A card record for another finding (or a failed card action) cannot release it.
An action binds to the result it was recorded against: only gate records after that result
count, so an earlier same-head result's card cannot release a newer result's finding. Action
lines are read only as whole `buildGateComment` lines right after the gate marker, with indices
from the action's own `(#N, …)` list; text elsewhere (a carried finding summary, a landing-job
name) is never an action. A proven identical-contribution carry keeps the actions bound to the
result it was carried from; the new head's own records win.
Legacy cap comments omit indices; exclude separately
recorded card/advisory findings before surfacing the remaining confirmed breaks. Acceptance
labels alone do not prove an operator ruled on a cap-held break; use the sanctioned
head-bound clearance ceremony, including proven identical-contribution carries.

Persist red-team backoff independently of whether the scheduler currently owes a pass.
The observed comments and live reviews wake a pending head when their evidence changes;
otherwise a recorded break waits until its retry deadline, including after the health-smell
age. Only missing-result scheduling gaps retain the maximum-age scheduling fallback.

## Heavy admission in a restricted filesystem

Verify-daemon orphan fixtures must inject both `isAlive` and `groupAlive`: a fake dead PID
does not imply its host process group is gone. Signal-zero probes can return `EPERM` in a
restricted execution environment, which correctly retains the entry. The real-process adoption
test additionally requires permission to inspect child argv with `ps`.

Runner fixtures using synthetic PIDs must inject `identity` alongside `alive`: a successful
existence probe still checks process identity. Stamp fixtures must also inject `identityOf`
or supply both `runnerStart` and `runnerArgv`, so stamping cannot inspect a host process.

Keep production PID caller tests in a dedicated file using injected IO: the Vitest
`node:child_process` module mock does not reach `pid-alive.mjs` in this configuration.
Inject `buildLeaseSignalsFor`'s `isPidAlive`, composing `defaultIsPidAlive` with a fake
`kill` and `pidIdentity` with a fake `exec`. Assert the `ps` call as well as liveness
and reclamation outcomes; see `pid-identity-lease-reaper.test.mjs`.

PID identity probes return `true`, `false`, or `null`: callers must compare explicitly,
never truthiness-test `defaultIsPidAlive` or `probePid`. Only `false` establishes death;
unreadable identity or claim-runner command evidence retains a fresh claim's lane veto.
Test both wrapper and claim-runner wiring. Cover every changed `catch` branch with an
injected error: existence success and `EPERM` must consult identity (including false and
null verdicts), `ESRCH` proves death, and other errors remain unknown without identity IO.
Include invalid PID inputs and an identity probe that throws. A working Claude session
can retain `claude bg-spare` argv; require stored start/argv mismatch or other positive
death evidence to reclaim it. Legacy unstamped spares retain TTL recovery.

The host queue needs write access to the admission pool's parent as well as the pool:
`releaseLockDirIf` atomically renames a lock to a sibling tombstone before removal.
An `EPERM` on that rename is an admission infrastructure failure, not a suite result.
Keep the host queue; do not switch to a private pool or run tests directly.

## Prepare throughput

Prepare batches use `prepare.batchSize` (6) and the just-in-time window uses
`prepare.aheadCount` (20), standard → platform `prepare` → tool `prepare` → env
(`WE_PREPARE_BATCH_SIZE`, `WE_PREPARE_AHEAD_COUNT`). Effective values and sources are logged.
An explicit `--prepare-ahead-window` or `WE_BUILD_DAEMON_PREPARE_AHEAD_WINDOW`
overrides that cascade. Resolve it once per tick for planning, replanning, and batch
membership; `off` disables the window while keeping queued cards eligible for batches.
Only build-bound cards in that window are eligible, including stale stamps. Order is
`build.priority`, then ready-queue order. Batch members must belong to the same repository
and have disjoint scopes. Every card gets a fresh worker launch containing only its own
card and scope, and one commit. `prepare.batchParallel` (true) uses separate leased lanes;
`prepare.batchMaxParallel` (3) limits fan-out to the builder external concurrency cap.
Both follow the same cascade with `WE_PREPARE_BATCH_PARALLEL` and
`WE_PREPARE_BATCH_MAX_PARALLEL` overrides, logging effective values and sources.
Sequential mode still launches a fresh worker per card. Worker IO and gates carry the
card session identity; assembly reuses the first surviving card's lane and identity
so verify-lane observes its own lease. Local `lane/prep-<card>` refs
retain individual commits and never open PRs. An assembler lane cherry-picks them in
priority order onto `lane/prepare-batch-<first-id>-<n>`; conflicts are aborted with rerere
disabled and the card is deferred to the next batch, without manual resolution.
Only cherry-pick conflicts enter `deferredToNextBatch`: the daemon releases deferred lead/member
claims without a failure hold, then admits them again on the next tick. Each surviving card
passes its own checks and receives its own stamp; a failed card is restored and its reason
recorded in the batch result and PR body. One PR is titled `prepare: <ids>`.
Worker failures stay in `groupDropped` and enter the normal prepare failure/hold path,
including failed leads and members. A failed assembly gate or publication accounts for
every undelivered card except conflicts. Test consecutive ticks to prevent immediate
readmission; replay `prepare-batch-window-and-failure-accounting` for both cases.
The batch branch uses the first surviving card and surviving count; status reads require
that branch to agree with the exact title membership. Preserve the original group lead
in settlement fixtures, including when that lead failed but a member has a stamped OPEN PR.
Redact diagnostics before any head/tail limit and again at the public body writer;
replay `prepare-batch-publication-boundaries` for credential cuts and claim retirement.

`review.cardOnly.lightLane` (true) seats one blocking Codex correctness juror for a net
diff containing only direct `backlog/*.md` cards. `review.cardOnly.claudeSeat` (false)
adds a Claude seat when enabled. Both resolve standard → platform `review.cardOnly` →
tool `review.json` `cardOnly` → environment (`WE_REVIEW_CARD_ONLY_LIGHT_LANE`,
`WE_REVIEW_CARD_ONLY_CLAUDE_SEAT`), logging sources. Rename sources participate;
unreadable/empty lists keep the full roster. The pinned net read must confirm the
classification before judging, and resumes retain the saved roster.
The existing `redTeam.skipCardOnly` cascade and CI card-only path filter are reused.

## Codex usage accounting

Every direct task, Codex delivery/fix worker, wrapped Codex dispatch worker, and Codex review
seat appends through `scripts/lib/codex-usage-ledger.mjs`. The default ledger is
`<daemonConveyorStateRoot>/codex-usage.jsonl`; `WE_CODEX_USAGE_LEDGER` overrides the file.
Direct CLI attribution flags are `--caller`, `--repo`, `--pr`, `--card`, and
`--usage-task-kind` (an accounting label that preserves model routing).
Redirect the ledger to a temporary file in tests. Append/probe failures must preserve the launch's result
or original error. Unknown tokens, quota, file changes, and exit codes stay null; quota resets have no delta.
Persist repository identities as `owner/name`, stripping remote credentials, queries, and fragments.
Worker-writable snapshots use the shared Git hardening, refuse lane-defined filters, and never read
worktree contents or run Git diff/conversion commands. Fingerprints include HEAD, index entries,
and nanosecond file metadata; touches can count as changes. Snapshot limits are 4096 untracked
paths, 65536 tracked entries, 8 MiB per Git output, and a five-second budget. Lazy fetch is disabled;
submodules, sparse directory entries, and unsafe or incomplete snapshots record unknown file changes.
Delivery providers accept `usageTaskKind` separately from routing `taskKind`.
Quota is sampled from the newest persisted Codex rollout observations, so ephemeral runs may
have no fresh observation and concurrent runs can contribute to the observed bucket delta.
`node scripts/codex-usage-report.mjs --since=24h` (or `--json`) reads without launching Codex.
Cached input is a subset of input; reasoning is a subset of output when reported, not additive spend.


> Tier-1 reference. Read when writing or changing tests.

Keep the 50-tick daemon soak baseline alone in shard 1 when splitting the soak suite. Balance break
scenarios by measured time across the remaining shards; timing estimates must never put a sibling
scenario beside the baseline. Those scenarios fork real daemon and git children, so concurrent worlds
can exhaust the baseline's wall-clock timeout while its per-tick invariants continue to hold.

Injected Gemini subprocess tests must set `ANTIGRAVITY_QUOTA_DIR` to a per-test temporary directory:
real backend holds otherwise prevent even the fake child from starting. Real POC branch-sync fixtures
must pass a temporary `lockRoot` through `withPocLandLock`, preserving the mutex without touching host locks.

## PR time-loss safeguards

R125: `measureNonTestLines` excludes pure data from the 300-line budget and reports it separately as
`dataLines`; those files still require review. Built-in data extensions are `.json`, `.yaml`, `.yml`,
and `.csv`, under a `config/` or `data/` directory segment at any depth. Exact `dataPaths` add exceptions
only for those four extensions; `dataExtensions` may select only within that set. Code and markdown
cannot become data exemptions. Absolute paths and paths with empty, `.` or `..` segments always count.
The shared producer admission resolves `prSize` through the shared policy cascade and `scripts/pr-size-settings.json`;
JSON-array env overrides are `WE_PR_SIZE_DATA_EXTENSIONS`, `WE_PR_SIZE_DATA_DIRS`, and `WE_PR_SIZE_DATA_PATHS`.
Invalid present settings at any layer make size unknown, file a split card conservatively and request
extra reviewers without refusing PR creation; only an absent tool settings file uses lower layers and
built-in defaults. Restore valid settings before retrying measurement.
The counter defaults to dependency-free frozen built-ins to preserve the declaration's import safety.
Keep the classification, settings provenance, data accounting, binary/overflow errors, and conservative
rename cases in `scripts/operations/__tests__/open-pr-size-cap.test.mjs`.

`fix.alertAtRoundCap` publishes through the needs-you feed as soon as the notes pass observes exhaustion,
independently of note-comment dedup and quiet-hour desktop delivery. Polling must include `needsPerson`
rows so it does not clear and reopen those events, losing the original idle timestamp.
`fix.resetOnRepeatedFinding` keys full normalised claims by lens and file (not moving line numbers),
requires a trusted completed fix between sightings, and accepts `scope-baseline: <full sha>` only from
an operator comment. Fix-end comments carrying the shared infrastructure-stall marker (including permission
stalls) do not complete a fix. Identity reads full finding text, including multiline continuations, and
binds it to the complete rendered Findings envelope: em dashes and apparent Markdown boundaries inside
summaries must not discard a distinguishing suffix. Source coordinates are ignored only when both the
envelope's total and anchored bullet counts agree with its declared count. Changed scenarios, metadata or companion findings can therefore
conservatively decline a repeat. Keep the coroner's compact display separate from this identity read.
A corrective tree reset preserves published ancestry and replays only whole linear
commits inside the declared scope; unreadable or ambiguous history stands down. Test real Git trees,
untrusted markers, changed lens/text, no intervening fix, and the launcher path for every executor.
A non-main merge fixture must reach history inspection with a valid scope and clean lane, then assert
refusal before `read-tree` or `cherry-pick`, with identical index bytes, HEAD, status and worktree bytes.

`review.carryAcrossIdenticalNetPatch` compares nonempty `git patch-id --stable` outputs for each head's
net diff against its own merge-base with main, then requires equal contribution fingerprints and
byte-identical added/removed lines (including the root manifest). Patch-id alone discards meaningful
whitespace and hunk locations. On an unchanged base, require the full positioned patch, including hunk
headings and context. When bases advance, require identical positioned base-to-base and head-to-head
deltas, ignoring only index blob IDs; unreadable deltas decline the proof. This preserves offset-only
rebases when the upstream edit lands at the same location in both trees, while conservatively declining
overlapping edits. Read raw buffers and refuse lossy UTF-8 decoding before computing equality. Exercise
non-UTF-8 source bytes, indentation, string whitespace, trailing spaces and CRLF through the writers,
as well as a successful offset-only rebase and edits moved between identical functions through both writers.
Changed context can decline this proof without disabling
independent contribution/replay or tree proofs; test those with the setting both on and off.
Human carries bind both Git diffs to the recorded and pinned fingerprints,
then re-read the complete thread and formal reviews through the existing writer. Automated carries use
the same guarded numbering-restamp writer. Keep numbering-only fixtures explicitly on that proof so they
cannot silently reach real Git when the new fallback runs. The tamper-park callback derives numbering-only
mode from missing recorded fingerprints; exercise its production callback with fingerprinted and SHA-only
clearances through the durable writer, including refusals and live holds.
Pass the evidence repository's `cwd` into `proveIdenticalNetPatch` even with a cwd-bound exec wrapper:
the reader supplies a `cwd` option, and an undefined value can otherwise override the wrapper's directory.

Review-held gates belong to review regardless of advisory settings; unrelated failed checks still need
repair. Cancelled test/soak shards, including long-running cancellations, use the existing rerun ledger
once per head before heal. Do not let the stale-CI fallback grant a second rerun after that allowance.
The read-only Actions workflow cannot keep a completed job pending, so its exit-code hold stays intact.

## Human clearance across empty commits

An empty recovery commit can carry a fingerprinted human clearance when `rev-parse --verify
<sha>^{tree}` proves the cleared and live heads have exactly the same root tree. This includes
paths, modes, blobs and the lane manifest; changed trees receive no tree-based carry.
Use `applyHumanClearanceCarry`, with a pinned scored diff and a fresh complete comment thread
from `readCompletePrComments` plus formal reviews before the durable record. Missing fingerprints,
unknown evidence and head mismatches refuse general carry before Git or the writer. SHA-only
clearances remain confined to the explicitly requested numbering-only proof. Test real empty
commits and changed trees through the writer, alongside refusal cases with zero writer calls.

## Human clearance across drain numbering

`proveNumberingOnlyMove` owns its hardened local Git runner; its compatibility `exec` argument
is ignored. Pass `cwd` explicitly through callers. Use real repositories and remove loose objects
to test unreadable evidence; use Trace2 only to observe reads, never to replace them. Promisor
regressions also run without `GIT_TRACE*` and assert no upload-pack marker is written. Missing
objects refuse with `retryable: true`; restore local evidence before retrying.

An approved human-surface head hold suppresses rebasing, never pending-card numbering before
enqueue. Regress that preparation predicate with an approved human-only head carrying a hash card,
and run real branch numbering with workflow edits while unqueued. Queued human-only or
human-enqueued hash cards retain their skip event and emit `needs-you` with the files and
dequeue/re-queue instructions; hash-free branches emit no alert.

Branch preparation accepts flat backlog cards and `backlog/raised-by/<digits>/<basename>.md`
ledger files; ledger basenames allow ASCII letters, digits, dots, underscores and hyphens.
Reject `..`, NUL and symlinks at every parent or file before numbering. Keep nested ledgers
outside card discovery, renaming, number floors and reservation pruning.
`queue-branch-numbering.test.mjs` exercises real Git
numbering beside unchanged ledgers, including a hash-like ledger basename. Preparation skips
emit a best-effort `needs-you` event with the refusal and manual-numbering fallback; numbered
and final outcomes emit none. Regress both synchronous and asynchronous emitter failures.

A `clear-human` record already counts as acceptance; a numbering carry must also run before
workflow and anti-test-gaming holds can re-park it. Use the existing human carry writer with a
fresh head, complete comment thread and formal reviews before posting. Its numbering tier uses
`proveNumberingOnlyMove` unchanged: exact blob bytes, file modes and a bounded linear chain.
A SHA-only clearance can use that proof without an old diff fingerprint; the new record still
requires a pinned, scored live diff and retains the original human actor and carried-from head.
`review.carryHumanClearanceAcrossNumbering` defaults true and resolves through standard,
platform, tool and env (`WE_REVIEW_CARRY_HUMAN_CLEARANCE_ACROSS_NUMBERING`), with its source logged.
The existing human carry master switch still applies. General refresh equivalence cannot waive
the exact-head workflow ceremony. Regress through the production gate with real numbering git
objects: a human clearance, numbering alone, numbering plus an unrelated byte, SHA-only markers,
a live objection, the disabled switch and an automated acceptance. Keep the automated restamp
suite intact; the human-specific switch must not disable automated acceptance carries.

## Human-only re-park net basis

The human-surface sweep uses `readHumanSurfaceNetFiles` over the shared `readNetFileSets` reader.
Unlike the scope reader, this gate requires a successful fetch of current `origin/main`; cached refs
following a failed fetch cannot prove the absence of a sensitive change. Test inherited-main identity
files separately from the PR's own identity edits (#5381). On an unavailable net basis, a complete
GitHub files API list below its 3000-file cap with no human-only hits skips the PR. A sensitive hit,
cap-sized list, malformed list or failed list read still fails closed. Inject a sweep-wide net outage
across several accepted PRs with clean lists and assert zero re-parks, including in the soak fixture.
The fallback provider must retain both rename paths: moving a workflow to an ordinary directory
still removes a human-only surface. Count both paths conservatively against the API cap.
Inject net reads into sweep and soak
fixtures so synthetic heads never cause real network fetches. `review.humanSurfaceUsesNetDiff`
(default true) resolves through the policy cascade; false explicitly restores the legacy list decision.
Public comments use fixed failure reasons; raw git diagnostics stay in local logs. Test fetch,
merge-base and diff failures containing private paths and remote URLs, plus thrown reader errors.
Every fail-closed branch needs a named test, including successful-looking net results with missing
or non-string file arrays, including sparse arrays whose empty slots `.every()` skips. Validate both
net and fallback lists with the same check. Deterministic reader tests must reject branch/worktree mutation commands;
real-git fixtures must preserve HEAD, branch, index, status and dirty file contents around each read.
Review checklist: for each new fail-closed path, does the failure mode scale per PR or per sweep?

## Quarantine proof fixtures

Quarantine addition scenarios using `red-main-quarantine-62da75ed3.json` must explicitly supply a
hypothetical earlier run of the failing sha whose re-run passed the job (run attempt 2, latest job
attempt `success`), never a passing attempt on the failing run itself (a job that passes there is no
longer failing): the recorded episode had none and must remain a negative replay. A green merge group is never flake
proof, because it tested its queued PR's changes, which may fix the failure. Keep proof validation
enabled and the recorded fixture unchanged, including when exercising the once-per-tick safety net
through both health smells.

## Soak shard isolation

Keep the 50-tick baseline alone in CI shard 1; balance break scenarios by measured time across the other
four shards. Each world spawns real daemon and Git subprocesses, so timing balance alone can put competing
worlds beside the baseline and exhaust its overall deadline even when completed ticks satisfy every invariant.
Regression coverage must preserve every file exactly once, the single-shard fallback, and baseline isolation
when its stored timing is missing or stale. Keep tick counts, invariants, and timeout limits intact.

## Model routing retry verification

Codex `modelByTask` resolves model, effort and the optional `retry` array as independent cascade
leaves. Each retry pair must use a catalogue model and one of its supported efforts; `[]` disables
same-provider retries. Cover standard, platform, tool and env provenance, invalid pair rejection,
and the actual launch sequence before Claude fallback. Routing-policy model vetoes must survive
settings expansion at the launch boundary. Only a definite pre-launch `notApplied` refusal advances
the chain; an indeterminate or already-started launch must never start a second worker.
Repair defaults (`operations.fix`, `operations.ci-heal`, `taskTypes.bugfix`) keep `inherit: true`
at high effort so evidence routing, backend holds and fixer escalation remain effective. Assert the
Codex retry order through `codex.modelByTask` settings; use an explicit route fixture for launch-boundary tests.
Claude helper defaults resolve through `claudeHelper` and `WE_CLAUDE_HELPER_MODEL`; explicit
per-lens design models still override the helper default.

## Rebuild smoke proof reuse

Rebuilds retain up to five complete passing smoke proofs in the existing per-clone rebuild state.
Keys bind clone kind, Git tree, lockfile, Node version and the running smoke harness hash.
`rebuildSmoke.reuseEnabled` (true) and `rebuildSmoke.reuseHours` (12) resolve through the
standard → platform → `scripts/settings/rebuild-smoke.json` → env cascade; env overrides are
`WE_REBUILD_SMOKE_REUSE_ENABLED=0|1` and `WE_REBUILD_SMOKE_REUSE_HOURS`. Log each leaf's source.
On reuse, materialize the candidate and skip only table rows declaring `kind: code`; every `env`
row runs again, including lane lease/release, daemon boot and tree cleanliness. A failed env
check refuses adoption. Reused passes never refresh the original proof timestamp; missing rows,
failures, disabled gates, busy-pool skips and other partial runs never establish a proof.
After a candidate failure, set-aside, plain-main, confirmation and last-good smokes run fresh
code checks, without cached proofs or unchanged-code skips. Even a fallback already running
must pass a fresh comparison before the rebuild blames and removes an overlay.
Probe identical-content commits, changed trees, expiry, disabled reuse, failure and partial
results through the real rebuild fixture, plus actual check selection through `runLiveSmoke`.
Run these suites through the host heavy-admission queue.

## Daemon entry import regression

`daemon-entries-import.test.mjs` cold-imports every `DAEMON_ENTRY_MODULES` entry from the
rebuild boot smoke in a separate eval-mode Node child, without invoking daemon main functions.
Keep this in the unit tier: shared-process imports can hide ordering-dependent ESM cycles.
Process liveness helpers shared by drain evidence and review jobs live in the dependency-free
`scripts/lib/pid-alive.mjs`; importing the job store for a helper pulls in dispatch and reconcile.

## Smoke sentinel worker isolation

Daemon rebuild dispatch dry-runs force `WE_WORKER_WRAPPER=off` so injected spawners capture both fix and
review prompts. Missing or blank captures fail; synthetic review PRs inject an allowed CI gate so the brief
check cannot silently skip dispatch. At the provider-neutral dispatch sink and inside `defaultClaudeProvider`,
a `fix` or `ci-heal` launch on either
the wrapped or the `claude --bg` branch is admitted only when a sentinel PR or slug (`9xxxxx`) has
`allowSentinel` true (an explicit io value wins; otherwise the request's effective env, then the tool setting,
then the platform preference, then false) and a real-range ci-heal has github.com confirm that exact PR is
open, except a PR-less `main-red` heal; test environment variables never authorize a launch. Tests inject
the PR-state reader (or its GitHub runner) at each boundary they exercise. The sink checks before provider
selection, including probation, mechanical and policy fallback routes. Direct Claude calls independently
check admission, so a sink dispatch to Claude can read PR state at both boundaries. Any other launch refuses
with `WORKER_LAUNCH_REFUSED` before the provider's own side effects (the sink may already have prepared the
scratch session directory). The deliberate overlay real-worker smoke sets this opt-in itself. Test refusal
with a sentinel slug and opt-in as well: a supplied real or malformed ci-heal PR still passes through PR
validation; only a sentinel PR or a slug-only smoke with no PR supplied skips that read. Test refusal
with an injected launcher, for every default-on role. The dispatch-lane fix path is not covered by the
open-PR read; it relies on its lane-ref lookup. The overlay smoke's worker is named
`overlay-smoke-<kind>-999998`, outside every repair reader's grammar.

When changing dispatch provider behavior, inventory `scripts/conveyor/soak/breaks` for
`defaultClaudeProvider` and `createDispatchSinks` callers and run the matching scenarios. Every PR-backed
CI-heal fixture must inject `readLivePr`; the provider guard test inventories those soak call sites.

Admission seam options need boundary tests with explicit values against conflicting defaults.
`dispatch-provider-pr-guard.test.mjs` covers sink `allowSentinel: false` against an environment opt-in,
explicit true against an environment refusal, and forwarding true through the default agent. Trust
comments must name the trusted input and its regression test: `allowSentinel` is trusted configuration,
while a supplied real ci-heal PR still requires live validation. New soak breaks declare `fixPresent`
as `{ marker: '<export>' }` or `{ fixCommit: '<sha>' }`; callable checks are limited to grandfathered IDs.
Include `scripts/conveyor/soak/__tests__/fixpresent-source.test.mjs` and
`scripts/conveyor/soak/__tests__/breaks-index-discovery.test.mjs` when validating break changes, since
default unit-test discovery does not execute the `.soak.test.mjs` wrappers.

## Wrapped worker verification waits

For the 117 S3b regression (2026-10-08), replay the saved StructuredOutput fixtures against both
reader caps and the Claude launch schema. Keep the checked-in Codex schema unchanged. A wrapped
Claude turn may end while verification runs: the wrapper publishes its own live pid and idle status,
then consumes a resume request for the same session. Use temporary await/spec/completion stores,
a fake child, and an injected clock to cover expiry, the overall deadline, foreign requests, and the
six-resume limit. Only the last turn supplies the final result, including when it omits StructuredOutput.
A wait that ends with no verdict delivered (expired or cleared record, deadline, foreign request, or the
cap spent while the last turn still awaited) is not a completion: the awaiting turn's `done` becomes a
retryable `infra-transient` block (`verify-wait`), so nothing reads an unverified, unpushed run as done.
The await-verify pass treats a session missing from an incomplete listing (either population failed to
list, or a wrapped record was unreadable) as unknown, not gone: cover it with a listing that throws.

## GitHub points admission

Each GitHub attempt costs one point by default; `throttle.points` may supply an integer
from 1 to 60. Invalid or oversized costs refuse execution; split larger work into bounded
attempts. The host bucket refills at `pointsBudgetPerMin / 60` points per second (300/minute
by default). Hosts may raise the refill with the operator leaf
`gh.throttle.pointsBudgetPerMin` (1-600, read on every call). The primary host runs 400
since 2026-11-29, because batch smoke callers waited 16-20 s per call at 300 (host spend
306/min). Batch classification and its safety rules are unchanged. Revert by removing
the leaf; it takes effect on the next call. The bucket holds at most 60 points and shares
the existing `points-budget` mutex.
Priority (writes, critical callers, reserved reads) retains a floor of 0; standard retains
10; batch retains 30, reduced to 10 after a ticket at 20 seconds. For ticketed batch costs
above 50, the reserve reduces further to `60 - cost`, so every valid batch cost can fit
on an idle host after aging. Batch classification uses
the first matching normalized caller pattern, default `^rebuild-smoke`. Malformed patterns
are skipped. Batch spends at most 60 points in any rolling 60 seconds; entries expire at
exactly 60 seconds. Only the oldest live ticket may admit batch work while tickets exist;
standard preserves an additional oldest-ticket cost. Dead and expired tickets are removed.
Batch is best effort: sustained priority load can delay or starve it. Batch fails closed at
60 seconds, reserved reads at their `reservedCapMs`; retry on the next tick. Neither may
execute through setup errors, gate exceptions, held locks, or the slot `ungated` override.

Other calls may run after 120 seconds, proceeding through slot admission. A timeout charges
the full cost as debt down to -60 and logs `points_bypass`. When the full cost would cross
-60, the call runs uncharged, retains its tokens, and logs `points_bypass_overflow`. A lock
timeout or gate exception logs `points_bypass_uncharged`. Only charged points satisfy the
bound `120 + refillRate * intervalSeconds`; uncharged calls are outside it. Missing, corrupt,
or unreadable bucket state recovers to -60 tokens and a full batch cap for one 60-second
window, never fresh capacity. Clock rollback neither refills nor expires future entries.
State writes use a same-directory temporary file and rename. A pending legacy charge is
persisted before writing that ledger and repaired under the mutex after interruption;
recovery may overcharge but cannot grant a second spend from that interrupted write.
Recovery logs `points_state_reset`. With no algorithm switch, charged points over any
interval of T seconds are at most `120 + (pointsBudgetPerMin / 60) * T`. Uncharged
overflow, exception and held-lock bypasses are outside that bound and are logged as
`points_bypass_overflow` or `points_bypass_uncharged`. More than 1% uncharged bypasses
in an hour calls for operator rollback to `window`.

New code starts in compat mode: it both requires and charges the legacy fixed window.
Bucket mode requires configured `ghThrottle.pointsBucketAdoption` evidence: `requiredHead`
is the full commit containing this feature, and `daemons` is the complete operator-supplied
list of daemon clone roots. Every daemon-self-sync `adopted.head` must descend from it.
Missing, unreadable, incomplete, or failed ancestry evidence keeps compat. There is no
clean-window auto-switch. Bucket mode still charges the legacy ledger; old spend or corrupt
legacy state immediately restores compat. Old processes' uncharged timeout executions remain
invisible to both ledgers; no total-execution bound is claimed during mixed-version operation.

`ghThrottle.pointsAlgorithm` defaults to `bucket`; `window` restores the legacy path.
It resolves standard → platform → tool (`scripts/settings/gh-throttle.json`)
→ environment (`WE_GH_THROTTLE_POINTS_ALGORITHM`). `pointsClasses.batch` resolves through
settings only (standard → platform → tool); environment values cannot reclassify callers.
Invalid values retain the lower layer; provenance is logged in `points-admission-settings.jsonl`. Settings are
read on every admission decision, so running waiters observe rollback. Algorithm switches
retain each ledger; the charged bound applies only within intervals without a switch.
Test with injected clocks, sleep and jitter, temporary roots, seeded property arrivals, and
real child processes sharing the mutex, including an old-code ledger simulator. Run only
scoped throttle suites through the host heavy queue; never use live GitHub quota for scarcity.
Adoption fixtures inject `testOnlyAdoptionCheck` through the separate second argument of
`acquireGhPointsSync`; production wrappers always use real evidence. Roster holes, malformed
entries and non-string heads retain compat. Pending-charge repair treats an existing corrupt
legacy ledger as full for a fresh window; only an absent ledger can recover from the journal alone.
Every conservative legacy recovery persists that full window under the shared mutex even
when admission is refused. Retries reuse its start time, and unknown recovery spend clears
new-build charge attribution so adoption cannot bypass the recovery window. The window
expires normally; a batch request that reaches its deadline first retries on the next tick.

## GitHub priority admission

The throttle returns a JSON `deferred-low-budget` result without invoking GitHub when a fresh,
identity-scoped GraphQL observation crosses the caller's reservation threshold (background 25%,
normal 10%). CLI status is zero; stderr and the spend report distinguish a skipped pass from success.
Use `isGhDeferred` from `we:scripts/lib/gh-deferred.mjs` before parsing query data or caching results;
a deferred response is not an empty PR list. Discovery CLI passes can use `deferGhPass` to skip before
making decisions. Critical review/drain callers still respect actual exhaustion and secondary backoff.
Test with a temporary throttle root and injected subprocesses; never spend live GitHub quota to test scarcity.
The gh holder policy lives in `scripts/settings/gh-throttle.json` and resolves once per process/env object. Holder tests use a temporary lock root and injected clock/sleep; watch calls must remain unslotted. Watch detection and the write/op classifiers read gh argv the way gh's own parser does, so test leading global flags (`--repo o/r run watch`), `--flag=value` booleans and flag values that look like flags (`--body --watch`). Verify timeout fidelity against a real local child, preserving native timeout errors and releasing its slot without signalling the holder process.
Holder diagnostics persist only allowlisted command labels, omitting endpoints and all argument values. Sanitize old metadata and process-table commands at the output boundary as well as new lock writes. Cover admission with a decision table over caller-capped, pool-full and over-age states. Reaping waits for the greater of policy and the recorded effective timeout plus grace; an explicit zero timeout prevents age-based reaping of that holder. Metric operation labels use the same bounded vocabulary as default call logs.
Daemon simulator worlds with independent clocks must each override `WE_GH_THROTTLE_LOCK_ROOT`
and `WE_COORDINATION_ROOT`, even when Vitest already supplies per-file roots. A previous world's
future-dated exhausted budget can otherwise make a fresh world wait for the production timeout.
Use the clone's routing policy rather than an inherited daemon snapshot, and exclude generated
GitHub App shim directories before scanning the host's tool PATH.

General simulator and soak fixtures model the full required-check set and pin `WE_REVIEW_START_AFTER=ci-green`
in the shared world environment. Keep the planner and dispatch-time gate on the same fixture policy across
daemon restarts. Production fast-check eligibility is covered by `review-timing-dispatch.test.mjs` and
`review-ci-gate-io.test.mjs`; scenarios exercising that timing must explicitly set their world policy and checks.

Fake-`gh` CLI fixtures that exercise throttling must set `WE_GH_THROTTLE_LOCK_ROOT` to a temporary
directory per invocation and route the binary to their fake. An intentional rate-limit response writes
cooldown state; sharing that state with another test or the host delays unrelated reads.
Generated shims that embed functions with `Function#toString` must embed every dependency as well.
Keep the resource classifier and its argv parsers together in `scripts/lib/gh-argv.mjs`: imported
references inside a stringified function can retain Vite's SSR binding names. Exercise the emitted
source in an empty VM context and the real shim after its generating checkout is removed.
For Node subprocess script paths imported by Vitest's browser environment, use
`join(dirname(fileURLToPath(import.meta.url)), filename)`: Vite can rewrite a relative `new URL(...,
import.meta.url)` as a browser asset URL, which `fileURLToPath` then rejects.

## Standalone probation builds

`scripts/operations/probation-build-run.mjs` accepts `--taskType=doc-fix|bugfix|test-fix|prepare` (doc-fix default),
roster names or legacy JSON in `--worker`, and an allowlisted `--model`. Each omitted session is
generated independently. Different items use separate lane clones; do not reuse an explicit session
and lane for simultaneous runs. Task files, worker logs, commit messages and PR bodies are lane-local.
Before acquiring a lane or claiming, the runner reads the launch card’s `blockedBy` and checks blocker
frontmatter on `origin/main`. Unresolved or missing blockers return `blocked` with their IDs; a local
resolution does not count. The isolation tests cover this refusal and the resolved/no-blocker paths.
Pool discovery uses `defaultPoolRoot` with the script checkout root, never the caller cwd.
Mutation subprocesses must use both the lane cwd and the lane’s script copy: backlog and operation tools
derive their roots from `import.meta.url`. Daemon clones remain read-only launch sources. The isolation
test snapshots every launch-checkout file, including `.git`, across success and pre-worker failure.
Prepare edits only the target card body and preparation stamps, never claims/resolves it, and verifies
the runner-authored stamp before opening a parked PR. Its implementation scope does not bound preparation;
the card path does. `prepare.runner=codex` passes that card path to routing; `scope` retains implementation-scope
gating, and `claude` forces the daemon fallback. Use a named critical gate file (for example,
`scripts/lib/dispatch-contracts.mjs`) in scope-gating fixtures: arbitrary `scripts/lib/` files are not
critical by directory alone. Decision preparation remains a Claude judgment role.
Flash keeps the Codex read-only checker; a checker refusal undoes the attempt.
`test-fix` uses Flash without a separate simple flag and refuses non-test worker diffs.
The CI-heal decision currently has no structured failing-file list; do not infer one from check names.
Standalone Findings are publication text: strip absolute local paths, qualify code references using the
standards locus detector, and cap the final excerpt. The temporary-lane regression runs the actual
file-scoped standards gate on a written card. Envelope refusals discard and verify removal of the worker
diff before writing a card-only finding; preserve scope and hold for the builder rather than routing
these cards to auto-prepare. Capture the first gate error before truncating subprocess output, so the
runner result names the failed check even when the output tail only contains the summary.


Verify parallel isolation with the integration test
`scripts/__tests__/lane-pool-acquire-shares-scan-cache.test.mjs` (the three concurrent acquirers case).
The build-run tests separately race real scorecard writers in temporary storage. Probation builds
pass `requireLock: true` through scorecard migration and append, refusing the shared lock's usual
unlocked fallback on timeout. A refused scorecard write is reported on stderr without undoing a
successful build. Operation records use UUID filenames and atomic rename; call logs use append-only
writes, so they do not replace a sibling process's records.

## Antigravity quota hold evidence

The usage reader's login regression uses the raw ANSI capture in
`scripts/operations/__tests__/fixtures/agy-login-screen.raw.txt`. With fake timers,
assert resolution before startup, zero stdin writes, cleared timers and descendant
cleanup: Escape or an interrupt sent as text can select a login method. Signed-out
snapshots carry only `at` and `status`, never quota windows.

Exercise holds with an injected temporary `dir` in
`scripts/lib/__tests__/antigravity-run-evidence.test.mjs`. Explicit Claude and Gemini
requests read their own backend folders; default or unrecognized models scan
`anthropic`, `google`, and `unknown`. Legacy root JSON holds use the known served
model's backend, falling back to the requested model's backend; unattributed legacy
holds apply globally. Reads leave legacy files untouched. A skipped run retains
`servedModel: 'unknown'` and `modelEvidence: 'not-launched'`; `heldBackend` and
`heldModel` identify the observation responsible for the refusal.

Judge scorecards and run-record telemetry keep the effective agy effort: a model-id
suffix takes precedence, otherwise apply the CLI map and legacy model override.
Use `antigravity-model-effort.mjs`'s shared predicate in both launchers. Regression
coverage lives in `antigravity-judge-spawn.test.mjs`; `parallel-judges.test.mjs` checks
that both drive modes preserve provider effort while retaining the request fallback.

## Shadow reviewer agreement evidence

`promotionReplaces` names the existing seat Carbon replaces on manual promotion (default `claude`); the pure `assertCrossVendorPanel` helper checks that the resulting panel retains a non-builder vendor, with tests preserving seat count for Claude, Codex and agy builders.

The agy mandatory-seat shadows are off by default (operator 2026-10-16).
`review.shadowSeats.antigravity.enabled` / `WE_REVIEW_SHADOW_AGY_ENABLED` enables shadows only within the selected scope.
`scope` / `WE_REVIEW_SHADOW_AGY_SCOPE` defaults to `high-care`: use the read's
`earnedShape` from `review-core-cli.mjs shape`, seating elevated/high care and sensitive
escalation reasons (including human-required surfaces). Routine PRs stay unseated.
`sampled` restores the deterministic PR sample, with `sampleRate` / `WE_REVIEW_SHADOW_AGY_SAMPLE_RATE` defaulting to 0.1.
Rates must be finite numbers in `[0, 1)`; 1 is refused and the invalid layer is logged.
Selection uses SHA-256 of lowercase `owner/repo#pr` (first unsigned 32 bits below
`floor(sampleRate * 2^32)`; at least one bucket always excluded), shared across lenses and rounds. Missing PR identity does not seat a shadow.
Disabled panel rows say `agy shadow off (setting)`; unsampled rows say `off (sample)`.
Routing-policy declarations and model/trial settings alone do not enable live shadows.

`review.minNonClaudeSeats` / `WE_REVIEW_MIN_NON_CLAUDE_SEATS` defaults to 1, accepts
positive integers, and adds the Codex simplicity and then correctness advisory seats
as needed. These answers stay advisory. A skipped/unavailable answer does not count;
a shortfall (including a minimum above the two available Codex lenses) is recorded on
the verdict and printed in both the verdict write-up and human advisory note. Saved
runs retain their original roster and persisted minimum. Historical runs saved before
both `seatSteps` and `minNonClaudeSeats` existed resume with their original zero minimum;
incomplete modern policy records still use the live minimum. `review-ruling-resume.test.mjs`
pins that migration and drives a historical two-seat panel through reduction.
These settings resolve through standard → platform `review` → tool
`scripts/settings/review.json` → env, logging effective values and sources.
Validate each complete scalar before cascading: nested and empty objects, arrays,
and null must be logged as invalid and fall through. Cover every safeguard setting at
both platform and tool layers, including platform `{value:false}` against tool
`enabled:false` through directive selection: neither lens may launch a shadow.
Test the actual judge request and panel reduction with injected providers, including
zero agy calls when disabled and failed Codex answers, through heavy-admission.
Historical optional-roster fixtures explicitly use a zero declaration minimum; the
operational settings never accept zero.
Exercise historical confirmation through both `resolveOperation('review-pr', {resumeId})`
and the real `run.mjs review-pr --resume=<id>` CLI, with Codex flags off and the default
minimum, then with changed flags and a minimum of two. Both CLI confirmation paths
use `reviewSeatOptionsForRun` to keep every saved optional seat; fresh registrations
still enforce the live minimum.

`dailyCap` / `WE_REVIEW_SHADOW_AGY_DAILY_CAP` defaults to 100 sessions per
America/New_York day (zero disables launches). The runner atomically reserves a
numbered slot under `agy-shadow-agreement.jsonl.sessions/<day>/` before each
attempt, including model retries. Reservations count starts rather than completions;
quota refusals and crashes conservatively consume a slot. Slots are shared across
lanes and survive process restarts; local midnight, including DST, selects a new day.
A full budget logs `daily cap reached` and records a skipped shadow. An unreadable
counter refuses admission. Neither a cap skip nor a quota hold retries on the
routing model or adds a Claude fallback; the original mandatory Claude answer remains.
Skipped shadows have their own count in agreement and trial reports; they are neither
failures nor comparisons and do not advance the trial. A primary `agy` seat still
falls back to Claude on quota or skip results when its `onEscape` policy is `claude`.
Use temporary stores and injected admission/providers in tests, never host quota.

Gemini admission settings leave Codex advisory selection to the requested roster and the non-Claude minimum.
Tests cover primary and shadow modes with each escape policy, quota holds, quota exhaustion, and cap skips,
all runner statuses through the real row builder and both reports, unavailable
budget storage, and reserving a second slot before a model retry at the cap.

`review-runner.mjs` appends each shadow prediction through `appendVerdict` as `verdict: observed`,
`mode: shadow`, boolean `wouldClear`, and `applied: false` / `mutated: false`. The builder and reader
reject shadow metadata on bearing verdicts. The existing non-bearing fold keeps these rows in history
without changing clearance, outstanding holds, review-round counts, or live label drift comparisons.
Append failures are reported best-effort on stderr and do not abort the shadow report.

Query the durable evidence offline with
`node scripts/lib/verdict-ledger.mjs shadow-agreement --repo=web-everything/web-everything --human-actor=nic --json`.
Use the exact declared human actor stored in your verdict rows. Without `--human-actor`, only the explicit
`clear-human` ceremony is a human outcome; with it, accepted/changes rows for that actor also qualify.
Declared attribution is not identity verification. `summarizeShadowAgreement` compares the latest preceding
prediction against the next qualifying human outcome for the same repo and PR, consuming each pair once.
It reports superseded predictions and unmatched pending predictions separately. This is PR-level outcome
agreement, not proof that two reviews covered identical content, and it does not enable enforcement.
`summarizeAgreement` retains its separate ledger-versus-live-label drift meaning.

Tests redirect `WE_VERDICT_LEDGER_DIR` and `CONVEYOR_JURY_DIR` into temporary directories and drive the
runner with a read-only `gh` fixture; a file in place of the ledger directory probes real append failure.

## Build-dispatch prepare retirement

A live daemon PID does not prove its prepare worker is live. Probe dispatch-entry `live`,
`expectedBy`, and `lastSeenLiveAt` independently: an explicitly dead session retires past its
expected deadline or after 20 minutes without a live observation. Settlement records
`prepare-session-dead`, clears the claim and guard, and increments `itemPrepareAttempts`
without double-counting a same-tick TTL retirement. Keep this outcome retryable rather than
turning it into a permanent `prepare-unstamped` hold on the next tick.

## Build-dispatch executor admission

Candidate executor prediction must call `decideDispatchRoute` with the dispatch loader's scope, size,
risk, tags and delivery-agent override, then `probationLaunchDecision` with the actual launch setting.
`routing.executed` alone is the fallback: an enabled probation worker can actually execute the build.
Test a real predicted external route with Claude capacity full, and preserve the run record's known
executor when deduplicating it with an earlier executor-less claim. The total own-item WIP cap applies
across both executor pools.

## Stacked PR check absence

`scripts/conveyor/reconcile-pass.mjs` treats complete required-check absence on a non-default base
as waiting for that base PR; an unowned base surfaces `stacked-base-orphaned`. Partial or truncated
rollups still hydrate. `WE_STACKED_PR_CHECK_POLICY=strict` restores the prior hydration behavior.
Replay #3915 with `scripts/conveyor/soak/breaks/stacked-pr-missing-checks-refused.soak.test.mjs`.
The review daemon tags stacks surfaced only in notes, and promotion clears `awaiting-base` via
`applyReviewStatus`'s shared status matcher.

## Constellation conveyor probes

Inject `exec` and `fetchOpenPrs` into `makeCliMechanicalPasses` to inspect each repo's argv
and snapshot lifetime without spawning workers. Review briefs select the checkout with
`--repo` on the pool `acquire`; release stays `--all-pools --session=<slug>` (it sweeps every pool).
The fix and review refusal writers preserve each other's actions in `unsupported-repo.json`.
CI history keeps WE's filename and adds the constellation key for sibling repos, including
when `CONVEYOR_CI_QUEUE_FILE` supplies the base path. Subprocess tests that use fake `gh`
still acquire the throttle lock; set `LANE_POOL_ROOT` to a temporary directory in a sandbox.

Daemon simulator worlds must override `WE_GH_THROTTLE_LOCK_ROOT` under their own temporary
root. Vitest's per-file override takes precedence over `LANE_POOL_ROOT` and otherwise shares
budget windows across worlds. A world that advances its clock can leave future-dated spend
that makes a later world wait; sibling daemons within one world should share its throttle.

## Runner activity report

`node scripts/operations/run.mjs runner-activity --json` reports the liveness of all three known
standalone conveyor daemons in `verdict.runners` — an array of `{ name, present, pid, alive,
heartbeatAt, source, livenessSource, state, stalled, stalledReason, ... }`, one entry per daemon in
`KNOWN_DAEMONS` (`scripts/operations/runner-activity-io.mjs`): `dispatcher` (the mechanized tick
driver, `skills-src/conveyor/runner.mjs`), `fix-dispatch` (`reconcile-fix-dispatch-daemon.mjs`,
#3870), and `review` (`review-daemon.mjs`, #3876) — each its own machine-global singleton lease
under the same primitive (`skills-src/conveyor/runner-lock.mjs`), keyed distinctly so none contend.
Every entry uses the same four-state vocabulary — `down` (no lease) / `dead` (the recorded PID no
longer identifies that daemon's own process) / `alive-and-stalled` / `alive-and-idle` — computed
identically per daemon by `assessDaemonState`. Only `dispatcher` corroborates against a tick (the
driven checkout's `.conveyor/driver-status.json`: zero-based tick number, timestamp, planned
dispatch lists, the tick core's own held-work stalls); `fix-dispatch` and `review` have no tick
concept of their own and are assessed on heartbeat freshness alone. A single snapshot proves
recency, not continuous progress between observations. The stale window is the existing runner
lease duration. Missing first-tick data stays null, with the fresh lease providing startup evidence.

The top-level `state`/`stalled`/`stalledReason`/`dispatching`/`checkout` fields mirror the
`dispatcher` entry specifically — the pre-existing "driver health" vocabulary, kept so a caller that
only ever cared about the conveyor dispatcher reads the same shape as before this operation reported
on three daemons. `inFlightDispatches`, `completedDispatches`, `lastTick`, and `dispatching` stay
dispatcher-only top-level fields; the fix-dispatch/review daemons have no dispatch-lane or tick
concept of their own, so those are never forced into their `runners[]` entries.

**Failure isolation.** Reading ONE daemon's own lock directory (a corrupt `lock.json`, an unreadable
lock dir, or a lease with no usable PID) never aborts the whole snapshot: it surfaces only in that
daemon's own entry as `present: null` (distinct from `present: false`, a genuinely absent lease) plus
an `error` string, and `state: 'down'`. The other daemons' entries are unaffected. This is narrower
than it sounds — it covers only the lease file's own read/parse. A genuine `ps`/`lsof` infra failure
during a daemon's process-identity check (a permission error, a timeout — never a plain "no such
PID", which is ordinary process-gone evidence) still propagates as an operation error for the WHOLE
read, for every daemon, not just the dispatcher: the pre-existing #3884 fix (a timeout must never
silently masquerade as "dead") generalizes to all three rather than staying dispatcher-only.

In-flight rows reuse `inFlightDispatchesFor`, `stampLiveness`, and `dispatchStillHolds`. Terminal
dispatch effects supply `applied`/`failed` outcomes. Their dispatch-step finish time orders recent
outcomes; legacy records without it explicitly report a `last-attempt-proxy`. Call-log completion
is not dispatch completion: a dispatch call can complete without launching anything.

The IO shell places all synchronous file/store reads inside a 10-second, SIGKILL-bounded snapshot
subprocess; process/session reads have a 2-second bound within it. A failed required read is an
operation error, never `down`. Corrupt individual run records are counted as partial history, and
an unavailable session listing preserves unknown liveness. This report performs no restart,
reaping, tick execution, or liveness write-back. For runner-activity only, CLI persistence (including
resume reads, all run-record writes, and call-log appends) uses separate 2-second SIGKILL-bounded
children. Store failures refuse the invocation; call-log failures remain best-effort. Other operations
retain their existing CLI stores. Relative runner script paths are resolved against the runner PID's
cwd before identity checking and deriving the checkout; cwd itself is not the checkout.

## Proof-based verification — observe before you claim

The first rule of verifying anything here is **observe the real running system; don't reason about
what it probably does.** A diagnosis is a *finding* backed by output, not a plausible hunch. This
applies to every "does it work / why is it broken" moment, not just to written test files.

**The discipline:**
- **Reproduce against the live system first.** Probe what the user actually sees: `curl` the served
  HTML, drive a real browser (Playwright — see the recipe below), run the gate, `grep` the real
  output. Let the result name the cause.
  - **Ad-hoc Playwright recipe.** Node ESM resolves `import { chromium } from 'playwright'` relative
    to the *script file's* directory, **not** the cwd — so a script in `/tmp` fails even when you
    launch it from the repo root. Write the throwaway script **inside the repo tree** (e.g. a
    git-ignored `./.probe.mjs`), `node ./.probe.mjs`, then delete it. The first port is whatever the
    user named; otherwise probe 3000/8080 (WE) and 6000/6080 (FUI). Always capture `page.on('console')`
    + `page.on('pageerror')` so silent client-side failures surface. For "is the current page marked?"
    questions, dump each nav link's `aria-current` and class — don't eyeball the screenshot.
- **The render layer is not the server output.** A page can be in the DOM yet invisible because of
  client-side JS (a filter adding `is-filtered-out`, `display:none`) or persisted `localStorage`
  state. `curl` proves what the server *sent*; only a real browser proves what the user *sees*. If
  the claim is about visibility/interaction, the browser is the only valid probe.
- **"Cache / stale tab / hard-reload / it's just uncommitted" are hypotheses, never diagnoses.**
  They are the convenient explanations that *feel* right without a test. Rule each in or out by
  observation before you offer it. (Eleventy renders from disk regardless of git state — uncommitted
  is almost never why something is "missing"; the real cause is usually a render/wiring bug. The
  `/backlog/` type-filter once hid every `type: review` item this exact way — a one-`curl` find that
  three untested guesses missed.)
- **A probe can lie too.** If you guessed a selector, storage key, port, or fixture, the run may be
  inconclusive (it tested the wrong thing and "passed"). Say so — an inconclusive run is not proof,
  and presenting it as one repeats the original sin one level down.
- **When you fix a class of bug, add a gate guard and prove the guard fires** — reintroduce the bug,
  watch it error, restore. An untested guard is itself an untested claim. (Worked example: the
  type-filter-coverage guard in `scripts/check-standards.mjs` §10.) Note `check:standards` does **not**
  run the 11ty build, so render-layer bugs stay green-invisible — smoke template changes with a real
  build/probe too.

### Default-parameter dependency tests

The lane-scan resolver's default-parameter tests must mock `platformPreference` and
`readDeclaredSettings` at the module boundary with hoisted `vi.mock` factories; post-import
namespace spies did not reach the resolver's named imports in this suite. Preserve the real
exports and use `mockReturnValueOnce` for each layer case so other callers retain real IO.
Also exercise the real platform reader with a temporary `WE_PLATFORM_PREFERENCES_FILE`
and an empty mocked tool layer, calling `resolveLaneScanPolicy()` without injected arguments.
For an unset environment layer, register the stub for restoration, then explicitly delete the
key; passing `undefined` to `vi.stubEnv` can leave a string value in older Vitest versions.

### Imported action-wrapper inventories

Lane-action boundary tests inventory imported helper targets from every module, including
module/export identity and aliased callees. Keep exact per-occurrence counts, keyed by file,
module, export and callee, for mutating helpers and every helper owned by the change. Only
known read-only/noise helpers (filesystem reads, pure formatters and renderers; redaction scrubbers keep exact counts) may vary in
count; a mutating name or target overrides that exemption. Keep distinct module/export identity
checks for every helper, including noise. Named negative controls must reject repeated existing
mutations as well as aliased cleanup wrappers imported from outside the owned modules.

### Gates in git fixtures

When a publish gate runs the suite that tests its own caller, use a fixture-local npm script in the
temporary git repo to verify gate arguments and green/red handling without recursively launching the
suite. Exercise real subprocesses and git transport. Emit gate chatter in the fixture too: a CLI's
machine-readable JSON stdout must remain parseable when its child gate prints output.

Keep real-Git fixtures compatible with Forge's Git 2.43. An unsupported repository extension can
prevent even read-only repository commands: inspect configuration with `git config --file`, and
prove refusal by comparing filesystem bytes. Git's fetch negotiation may avoid a stale commit-graph,
so verify an existing graph explicitly when testing corruption admission and repair. An `ls-files`
exit 1 alone does not prove an untracked path: sparse-tree read failures can share that exit status.
For a narrowed catch, keep one negative test per independent condition: the expected status with
an unrelated diagnostic, and the expected diagnostic with another status. Fail-closed hook checks
also need nonempty stdout and extra or partial stderr cases, in both reporting and repair modes.
A test promising "only" or "never" must exercise the excluded case as well as the permitted one;
assert the absence of retries or writes, not just the returned error.
Send repository-sized path lists through NUL-delimited stdin, not argv; real-Git regressions should
exceed the host's `getconf ARG_MAX` and prove the argv form fails with `E2BIG` while stdin succeeds.

### Passive-wait hook regression probes

Security hooks (`PreToolUse`, `Stop`, `SubagentStop`) bootstrap the launcher and guards only
from `$HOME/workspace/.guard-main`, never an env-selected clone or the primary or lane copies.
Tests redirect that fixed location through a temporary `HOME`. The launcher derives its clone
from its own realpath and refuses locations other than `<clone>/scripts/hooks/run-pinned-guard.mjs`.
The launcher requires a real regular file within the clone's `scripts/` tree (symlinks cannot
escape), sets `WE_HOOK_ROOT` to the real cwd checkout toplevel, and preserves stdin, argv,
cwd and guard exit codes. From a cwd outside Git (a dispatched worker's scratch directory),
`WE_HOOK_ROOT` is the primary checkout beside the clone (`webeverything` or `web-everything`);
with neither present the launcher denies. For `PreToolUse`, missing clone, launcher, script or
Git evidence fails closed with stderr and exit 2, and the settings wrapper maps any nonzero
launcher result to exit 2. `Stop` and `SubagentStop` use a separate wrapper
(`exec node "$launcher" --stop-hook …`): exit 2 there means "keep going", so a launcher
failure that would recur on every retry exits 1 (non-blocking, stderr shown), and the guard's
own exit code passes through unchanged. `scripts/lib/pinned-hook-command.mjs` recognizes the
two forms separately, and dispatch carries only the deny form as a `PreToolUse` guard.
The hook never fetches. Sync freshness uses only `<clone>/.git/FETCH_HEAD` mtime;
missing, unreadable, non-file, invalid or future-dated evidence denies execution. A last sync
older than 24 hours fails closed with exit 2, the exact recovery command
`node <clone>/scripts/hooks/sync-guard-clone.mjs`, and the launchd template path
`<clone>/scripts/hooks/com.we.guard-main-sync.plist.template`. An old HEAD commit in a
quiet repository does not make a recently synchronized clone stale. The pristine check
requires every `git ls-files -v` tag to be `H`, clean
`status --porcelain --untracked-files=all --ignored` (so a file hidden by `.gitignore` or
`info/exclude`, such as a planted `node_modules` package, also denies) and
`diff-index --quiet HEAD --`, and HEAD equal to origin/main. Test fixtures therefore link
`node_modules` beside the clone, never inside it. Git checks disable
`core.fsmonitor` and `core.untrackedCache`. Refresh with `node scripts/hooks/sync-guard-clone.mjs`
from a repo with the intended origin, or pass `--origin=<url>` from any directory.

The sync script creates a single-branch main clone and records its canonical path in local
Git config (`we.guardClone`). Subsequent runs validate that ownership, origin, main branch,
and main-only fetch refspec before fetch/reset/clean. Every successful run updates
`FETCH_HEAD` mtime, including initial creation and unchanged origin/main. Initial creation
resets HEAD to the fetched origin/main too; the deterministic clone/fetch race regression
advances a temporary local origin after clone completes and verifies convergence before success.
An existing unowned checkout is refused:
move it aside and rerun sync to create the disposable clone. Never point this at a working
checkout; all tracked edits and untracked/ignored files in the owned clone are discarded.
Use an absolute origin URL/path so the scheduler and interactive invocations agree.

Hooks matching one event run in parallel (six share the `Edit|Write` matcher), so launchers
never exclude each other. Each launcher holds a shared lease, a
`<clone>.guard-readers/<pid>-<nonce>` file holding its start time, until its guard exits.
Only sync takes the exclusive sibling `<clone>.guard-lock`, a file holding
`<pid> <start-ms> <nonce>` and published with one hard link, so it exists only once complete.
Sync fetches into the private ref `refs/we-guard/incoming` (empty `--refmap`, no FETCH_HEAD
write) before taking the lock, so the lock covers only `update-ref`, `reset` and `clean`. A
launcher that finds a live sync waits up to 20 seconds, then denies with "retry the hook".
Sync takes its lock before it lists leases, and a launcher re-checks the lock after publishing
its lease, so sync cannot reset a clone a guard is running from. After taking the lock, sync
waits up to 20 seconds for live leases to drain, then refuses with "retry sync" without
resetting or cleaning; a live sync lock is refused before any fetch. Ownership is judged by
process liveness, never by a timer: a pid that is gone, or that now names a process with a
different `ps -o lstart` start time (pid reuse), is an exited owner. Unknown evidence counts as
live. Launchers ignore an exited owner's lock (and an ownerless old-protocol lock directory) but
wait for, then deny behind, an old-protocol directory whose `owner` record is live, judged exactly
as reclaim judges it; an `owner` that is not a readable file denies. That record is
`<pid> <hex nonce>`, never read as a start time: its pid is a reuse only when that process started
after the `owner` file was written. The next
sync reclaims an abandoned lock and prunes exited leases, and the pristine and freshness checks still guard a
clone a crashed sync left half-reset. Reclaim is serialised behind `<clone>.guard-lock.reclaim`
and removes only an existing record judged dead: a lock observed absent is never reclaimed
(a peer may publish at any moment after that read). An old-protocol directory (the empty mkdir
lock, or an earlier revision's directory holding an `owner` record) is reclaimed only when that
record is absent or dead, by unlinking `owner` and then `rmdir`, which cannot remove a lock file
published meanwhile; a directory with other entries is refused and named. An abandoned reclaim marker
(a sync killed inside that few-millisecond step) makes sync refuse and name the marker to
remove. Sync sweeps staging and aside debris left by exited syncs, and ignores entries in
`.guard-readers` that are not `<pid>-<hex>` leases. A launcher killed outright orphans its
guard, which can then run while a sync resets the clone. `WE_GUARD_LOCK_WAIT_MS` may only
shorten either wait (tests use it); it can never lengthen it. Both waits print their effective
bound ("waiting up to <ms>ms"), so the cap is tested without waiting it out, and a test keeps
the launcher's and sync's copies of the lock helpers identical. The soak break
`lane-local-guard-loaded-as-hook` inspects every security event: `PreToolUse`, `Stop` and
`SubagentStop`.
The launcher canonicalizes the clone and guard entry path, passes the guard realpath as
Node's `argv[1]`, and runs in place without a temporary copy. This keeps CLI entry checks
working through symlinked HOME/TMPDIR paths (including macOS `/var` → `/private/var`).
After the child exits, a changed or unreadable entry realpath fails closed with exit 2;
repair the clone with `scripts/hooks/sync-guard-clone.mjs` before retrying.
The named concurrent-sync regression pauses before a delayed import, removes that dependency
in origin/main, verifies sync refuses while the guard's lease is live, and verifies refresh
succeeds after the original import finishes and the lease is released. The named
concurrent-hook regression starts every `Edit|Write` hook at once and requires each to report
ready while all leases are held, then exit 0. Keep test coordination event-driven (stdout and
stderr lines), without sleep/poll loops.

For macOS scheduling, initialize the clone first, then render
`scripts/hooks/com.we.guard-main-sync.plist.template` with
`node scripts/hooks/render-guard-sync-plist.mjs --node-path=<absolute-node> --guard-clone-path=<absolute-clone> --origin-url=<origin> --executable-path=<PATH-including-Git> --log-directory=<existing-absolute-log-directory>`.
Quote each argument as needed and redirect stdout to
`~/Library/LaunchAgents/com.we.guard-main-sync.plist`. The renderer XML-escapes values,
preserves an explicit `DEVELOPER_DIR`, and pins standalone Command Line Tools only when
that directory exists; otherwise it omits the variable so full Xcode can remain selected.
Use the renderer rather than copying the raw template. launchd does not expand shell
variables or tildes. Install with
`launchctl bootstrap gui/$(id -u) "$HOME/Library/LaunchAgents/com.we.guard-main-sync.plist"`;
remove with `launchctl bootout gui/$(id -u)/com.we.guard-main-sync`.
It runs every 900 seconds; inspect the configured stderr log after installation.

Use temporary independent guard clones and primary/linked-worktree fixtures under the task's
`TMPDIR`; replace primary and lane guards/launchers to prove neither runs. Settings-wiring
probes execute every configured command through `sh -c` with a temporary `HOME`, including
a hostile `WE_GUARD_CLONE` that must never select a launcher. Cover assume-unchanged and
skip-worktree edits, failed index/diff reads, stale or invalid FETCH_HEAD, and old HEAD
with a fresh sync (no warning). Cover unchanged sync timestamp refreshes.
Sync probes use local temporary origins only, including wrong-origin and unowned-target refusals.

Test Stop/SubagentStop with distinct parent and subagent JSONL files: SubagentStop prefers
`agent_transcript_path`, falling back to `transcript_path` only when absent; an unreadable or malformed
selected file fails open. Keep Monitor cases event-specific: any Monitor call plus passive-wait
language blocks SubagentStop, even with its immediate "started" result, while Stop permits it.
Agent/Task remain excluded for both events.
The PreToolUse Monitor guard denies only when `agent_id` identifies a subagent and leaves main-session
watches alone. Exercise each script through stdin as well as its pure decision functions; these
probes verify local decisions and wiring, not whether the upstream harness fires every hook.

### Nested CLI isolation probes

Establish an ordinary child CLI baseline before attributing failure to isolation. In #3371 Probe 10,
`codex exec` failed at app-server initialization and even Seatbelt's allow-all `true` control failed
at `sandbox_apply`; neither result tested doctrine exclusion. Parent-shell edits do not prove child
agent tools work. Deleting a tracked doctrine file also leaves it recoverable via `git show HEAD:AGENTS.md`,
which the same probe observed: distinguish automatic context exclusion from enforced read denial.
See [the commands and output](../../backlog/3371-probe-one-alternate-provider-against-the-judge-contract.md#probe-10--tool-bearing-doctrine-isolation-attempted-2026-09-10).

The dispatching session subsequently supplied successful unsandboxed baseline/deletion/tool-bearing
runs ([Probe 11](../../backlog/3371-probe-one-alternate-provider-against-the-judge-contract.md#probe-11--dispatching-sessions-unsandboxed-deletion-proof-2026-09-10)).
Attribute that evidence to its actual observer; do not repeat nested probes already blocked by Seatbelt
or describe supplied observations as locally reproduced. Root AGENTS.md deletion before child startup
prevents its automatic loading in that setup; it does not erase Git history or other instruction sources.
The `we:scripts/lib/isolation-provider.mjs` preparation port owns a disposable clone, not a process sandbox.
Await preparation before launch, preserve exclusive ownership until the child exits, collect results,
then await cleanup in `finally`. Injected-exec tests verify preparation mechanics, not model context.

**Correction — Probe 9's "no override flag" conclusion was wrong (#3371 Probe 12, 2026-09-11).** A real
Codex config override, `-c project_doc_max_bytes=0`, suppresses the CLI's automatic doctrine-file
injection, live-verified in both `-s read-only` and `-s workspace-write` (tool-bearing) modes, with real
tool use still working. It is weaker than deletion — the file stays on disk and a deliberate `cat
AGENTS.md` still recovers it, also live-verified — so `we:scripts/lib/isolation-provider.mjs` gained
`createConfigOverrideIsolationProvider` as a second backend alongside the deletion one, not a replacement.
Lesson for future nested-CLI probes: a probe that finds no override flag by trying one or two candidate
flags (`--ignore-user-config`, a bare `-C`) has not shown none exists — check the CLI's full `-c
key=value` config surface (`codex exec --help`, or grep the installed binary's embedded config schema)
before concluding a capability is absent.

### Hard rule — every verification must be agent-runnable; if it needs a real runtime, the harness is a dependency

A verification item is only *real* if an agent can **reproduce its proof mechanically** — run a
command, observe the result. "Verify end-to-end in a real browser / a real extension host / a real
device" is **not** a finished verification when no harness exists to drive that runtime headlessly;
it's a claim waiting on a human, and "I eyeballed it / I reasoned it works" is exactly the untested
guess the discipline above forbids.

So, as a **hard rule**:

- **If a verification's proof needs a runtime the standard tiers can't reach** — a real service worker
  / Background Fetch / push (happy-dom has none), a real VS Code Extension Development Host (Vitest
  never loads one), a real device sensor, a GPU, a secure-context-only API — then **the test harness
  that makes that runtime agent-runnable is its own backlog item, and the verification item carries a
  `blockedBy` edge to it.** Build the harness first; verify against it second.
- **Never claim a real-runtime verification you did not mechanically observe.** If part of a claim
  genuinely cannot be driven even with the harness (e.g. a network transfer that only survives in a
  flagged real profile), say so explicitly and file that residual — an inconclusive run is not proof
  (see "A probe can lie too").
- **The harness card's own DoD is a green sample** in that runtime (a trivial spec going green via the
  lane's command), so the harness itself is proven before anything depends on it.

This is why a card whose only remaining step is "verify in a real X" is **not agent-ready** until its
harness exists: at batch/selection pre-flight it reads as `blocked-in-fact` (a needed gate verified
absent) and the remediation is to scaffold the harness card and add the `blockedBy` edge — not to skip
the item, and never to mark it done off an un-run claim. Worked example: #675 (real SW + Background
Fetch) `blockedBy` #684 (the real-Chromium SW E2E lane); #676 (real extension host) `blockedBy` #685
(the `@vscode/test-electron` host harness).

## Pyramid

| Tier | Pattern | Runner | Env | Purpose |
|------|---------|--------|-----|---------|
| Unit | `*.test.ts` | Vitest | happy-dom | Single class/function, mocked deps |
| Integration | `*.test.ts` | Vitest | happy-dom | Multiple components together |
| E2E | `*.spec.ts` | Playwright (`chromium`) | real browser | User flows on the live demo |
| SW / durable-tier | `*.sw.spec.ts` | Playwright (`chromium-sw`) | real browser, **SW allowed** | Service-worker + Background-Fetch reload-survival |

> **Real-browser service-worker lane (#684).** Vitest runs under happy-dom — **no service
> worker, no Background Fetch** — and the default `chromium` E2E project neither allows SW
> registration nor serves a SW origin. A verification whose proof needs a real runtime (e.g.
> #675's durable-tier reload-survival) must depend on a harness that provides it. The
> `chromium-sw` Playwright project is that harness: it runs `*.sw.spec.ts` in a context with
> `serviceWorkers: 'allow'`, served by the zero-dependency static fixture server at
> `plugs/__tests__/e2e/sw-fixtures/serve.mjs` (http://localhost:3210 — a SW-capable origin
> sending `Service-Worker-Allowed: /`). Drive reload-survival via the reusable
> `sw-fixtures/rehydrate-helper.ts` (`assertSurvivesHardReload(page, task)`): register → arm →
> hard-reload → assert the worker re-hydrated. The fixture's Background-Fetch feature-detect
> honours `window.__forceNoBgFetch`, so the degraded (navigation-guard re-arm) branch is
> exercised deterministically. **Residual manual step:** a true Background-Fetch *network*
> transfer surviving reload may need a flagged/real Chromium profile — drive what headless can,
> document the rest as the one manual check.

### Locations
```
plugs/{module}/__tests__/unit/*.test.ts
plugs/{module}/__tests__/integration/*.test.ts
blocks/__tests__/unit/{group}/*.test.ts
blocks/__tests__/integration/*.test.ts
plugs/__tests__/e2e/*.spec.ts
plugs/__tests__/e2e/*.sw.spec.ts          # real-browser SW lane (chromium-sw project)
plugs/__tests__/e2e/sw-fixtures/          # static fixture server + SW/page + rehydrate-helper
```

## What to test where

| Scenario | Unit | Integration | E2E |
|----------|------|-------------|-----|
| New class/function | Yes | Maybe | No |
| Bug fix | Yes (reproduce) | If cross-component | If user-visible |
| New public method | Yes | If uses injectors | No |
| Parser | Yes | Yes (with registry) | No |
| Attribute | Yes | Yes (with DOM) | Yes (user flow) |
| Store | Yes | Maybe | If in demo |
| Demo feature | No | No | Yes |

## Delivery policy path probes

All worktree delivery-policy sources and journal IO use `resolveTrustedConfigPath` in
`scripts/lib/delivery-policy.mjs`. Canonical allowed bases may resolve platform aliases;
symlinks below those bases are refused, including parents whose targets stay inside the base.
Use its `beforeRead` hook to swap a leaf or directory after validation: reads/appends must
refuse the swap or retain the originally validated inode. The fd's device/inode and size
are checked before IO, and reads are bounded even if a concurrent writer grows the file.
Cache hits still check paths; the existing mtime-based content cache remains intentional.

Explicit journal redirects must stay inside the working directory, daemon state, or the
configured logs root. Fixtures should put journals under their isolated daemon state.
Invalid policy sources retain defaults (or the protective failsafe) with warnings; journal
failures remain best effort (empty reads, skipped writes). Journals reaching the 1 MiB source
limit require operator rotation before further reads/appends. Regression home:
`scripts/lib/__tests__/delivery-policy.test.mjs`.

Policy defaults use a code-owned runtime import allow-list (currently empty).
Check source before bundling, generated output after bundling, and the exact bytes at
the runtime import boundary. Computed imports, template specifiers (including plain
templates), concatenation, unlisted literals, `import.meta`, and dynamic code constructors
must be refused. Type-only imports are erased; strings and comments are inert data.
The `policy runtime import allow-list` tests pair an approved literal with isolated
refusals at both scan and runtime boundaries. Keep each refusal independent of unrelated
forbidden syntax so a second guard cannot mask a regression.

Journal append tests cover exclusive lock creation, owner-token checks before writes and
release, and size checks after acquisition. A stale lock with a live or unknown PID must
remain held. Competing stale removers must serialize through the same generation guard
as normal release, then recheck ownership; an abandoned generation guard requires
operator cleanup after checking that no writer is active. Preserve the synchronized
two-writer tests, including the case with capacity for only one more record.

## Quality guidelines
Real Git fixtures must pass `-c gc.auto=0 -c maintenance.auto=false` on their Git invocations.
A large seed commit can launch detached maintenance/repack that outlives `execFileSync`, racing
recursive snapshots and cleanup. Apply the same flags to bounded production freshness fetches;
do not hide the race with sleeps, cleanup retries, or exclusions from the snapshot.

Git path safety tests must preserve raw command-output bytes until UTF-8 round-trip validation;
include invalid filename bytes as well as a valid U+FFFD name. For generated safety attributes,
probe the effective value with `git check-attr`, and test encoded line lengths near Git 2.43's
2048-byte limit. An ignored override must refuse the merge before Git can allocate conflict markers.

1. Test behavior, not implementation.
2. One concept per test; descriptive names (`should notify listeners on setItem`).
3. Arrange-Act-Assert. Reset state in `beforeEach`/`afterEach`.
4. Mock external deps with `vi.fn()` / spies.
5. **Exercise default arguments by omitting them (#4412).** An exported function whose optional parameters have
   defaults (a clock, a sleep, a poll interval) needs at least one behavioral test that leaves those overrides
   out. Passing the default value explicitly does not test the default, and an immediate return never reaches a
   default timer. Required inputs are still supplied. Existing coverage counts; do not duplicate it for the
   sake of a new test name. Example: the default-timing case in `we:scripts/__tests__/lane-verify.test.mjs`
   (`waitForVerifySettle`), which omits `now`, `sleep` and `pollIntervalMs` and drives the real defaults under
   vitest fake timers.
6. **Integration-test a polling loop while its target changes (#4412).** A polling tool needs a case where the
   target moves from pending to terminal AFTER the loop has started, not only the start boundary (already
   terminal) and the timeout boundary (never terminal). Synchronize the writer to evidence that the loop is
   inside its first sleep, never a guessed delay, and assert more than one poll so a too-early update cannot
   pass as a first-poll success. Replace file-backed state atomically (write a temp file, then rename). Example:
   the running-to-green / running-to-red cases in `we:scripts/__tests__/verify-lane.test.mjs`
   (`check --wait=`), which hook the child's first 2000ms timer over IPC.

## Coverage
Enforced in `vitest.config.ts` — **80% minimum** for lines, functions, branches, statements over `plugs/**/*.ts` and `blocks/**/*.ts`. Excluded: `**/index.ts`, `**/__tests__/**`, `*.test.ts`, `*.spec.ts`, config files.

### Per-diff trust-chain branch floor (#2876)

`check:standards` runs the separate `diff-branch-coverage` check with an 80% floor
(`DIFF_BRANCH_COVERAGE_FLOOR` in `scripts/lib/diff-branch-coverage.mjs`). Generate
`coverage/coverage-final.json` with `npx vitest run --coverage` after editing source.
The default base is `HEAD` (staged + unstaged + untracked additions); for committed
branch changes, set `DIFF_COVERAGE_BASE` to the intended base commit, typically the
PR merge-base. The gate reports its base and does not fetch or guess a remote base.

Only added/replaced lines in `isTrustChainTier` files are attributed. Deletions,
empty diffs and changes outside the tier require no coverage report. Each Istanbul
branch outcome whose parent or arm range intersects changed lines counts once;
multiline ranges include body edits. This conservatively includes V8 function ranges.
An empty branch map is valid (no branches); missing files, malformed counters and
reports older than changed source fail closed. The timestamp check catches ordinary
stale local reports, but is not a source hash or provenance attestation: generate
coverage in the same checkout, after edits, and do not reuse copied reports.

The result says how many branches introduced or touched by this diff were exercised.
It does not establish implementation correctness or assertion quality. The existing
scoped-planes coverage thresholds remain independent.

## Commands
```bash
npm test                            # all unit + integration
npx vitest run blocks/              # a directory
npx vitest run path/to/file.test.ts # one file
npx vitest watch                    # watch mode
npm start                           # dev server (needed for E2E)
npm run test:integration            # E2E (Playwright)
npx vitest run --coverage           # coverage report
```

## Developing & manually testing in a lane

An entry guard placed in the first side-effect import must finish synchronously before
transferring execution. Awaiting IO in that guard lets sibling entry dependencies evaluate.
The tools-root subprocess fixture pins this: a later dependency throws if local evaluation
starts, while the selected tools entry records its actual cwd, argv and exit status.
Tools-root redirection accepts only the three entries declared in `TOOLS_ROOT_ENTRIES`;
an ordinary `scripts/` runner importing one of them as a library must stay local, even
when a counterpart exists in the tools checkout. Pin both the no-spawn seam and the real
import path. Pin every explicit resolver rejection reason, including a successful Git
probe that names a different checkout root. The default event-writer fixtures must cover
both timeout and excessive-output recovery before selected tooling starts.

The synchronous tools-root wrapper cannot forward a signal addressed only to its PID;
the selected child (or the event writer) can outlive it. Supervisors must terminate the
whole process group. Moving to async signal forwarding also requires deferring sibling
entry imports; awaiting the first side-effect import alone does not defer them.
Oversized-input fixtures must measure requested ranges and cumulative bytes through the
filesystem seam, including short reads; rejection alone does not prove bounded IO.

Every edit — including an ad-hoc "just fix this one thing" — happens in an **isolated lane clone**, never the main checkout (#2123; the writer model in [platform-decisions.md#pr-flow-rollout-mechanism](platform-decisions.md#pr-flow-rollout-mechanism)). The lane trigger is *making an edit*, not *running a command*. The main checkout stays the human's — its dev server on `:3000`/`:8080` is theirs; don't build or serve into it.

**1 — Pick or provision a lane** (persistent clone pool under `~/workspace/.lanes/<repo>/lane-N`, git objects shared via `--reference`, own HEAD):
```bash
node scripts/lane-pool.mjs status --json     # per-lane path / head / clean / deps
node scripts/lane-pool.mjs provision --count=N   # create/refresh N lanes
```
Lane deps prefer pnpm 12+ with matching lockfiles and a shared store at `~/.cache/we-pnpm-store` (override `WE_PNPM_STORE_DIR`); npm ci remains the per-lane fallback, and backend switches rebuild `node_modules`. A lane whose marker matches either backend's current hash is left alone, so a lane changes backend only when its install inputs change: the lockfiles, or for pnpm the store path and the store's generation token (`.we-lane-store-generation`, created once per store). A pnpm lane also reads stale when a top-level `node_modules` link no longer resolves (store content deleted under it), and an install during which the store was wiped and recreated stamps no marker. A not-ready pnpm lane always reinstalls from an empty `node_modules`. The shared store trades per-lane isolation for disk and speed: a write into a store file is visible to every lane and survives `git clean`. To recover, delete the whole store directory; the recreated store gets a new token, so every pnpm lane reads stale and reinstalls on its next acquire. Lockfile parity also requires each pnpm package's registry integrity to be one of npm's hashes for that name@version; any other pnpm resolution fails parity, and lanes then use npm ci. Keep `package-lock.json` authoritative for npm and run `npm run check:lockfile-parity` after lockfile updates.

With a `packageManager` pin, pnpm 12 writes a YAML stream containing an environment lockfile
and a project lockfile. The parity reader and installer helper run before `node_modules`
exists, so they must import only `node:` builtins. Keep a copied-script child-process
regression with real YAML lockfiles and no dependency installation. Parity must read all
documents and select the project importer;
the environment's own `packages` map is not project dependency evidence. Run the
`pnpm --version` probe from `os.tmpdir()`, since probing inside the repository can rewrite
its lockfile. Regression coverage lives in `check-lockfile-parity.test.mjs` and
`lane-deps-installer.test.mjs` under `scripts/__tests__/`.

Use a `clean` lane. `git -C <lane> reset --hard <sha>` to check out any local commit (shared objects — no fetch needed, works for un-pushed HEADs).

**2 — Boot the lane's OWN dev pair.** The `.env.local` port pair is **not auto-loaded** — export it first, or the servers fall back to the main band (`:3000`/`:8080`) and collide:
```bash
cd ~/workspace/.lanes/web-everything/lane-N
set -a; source .env.local; set +a        # sets WE_VITE_PORT / WE_ELEVENTY_PORT
npm run dev
```
Verify Playwright/curl against **that** lane's `WE_ELEVENTY_PORT` (the 11ty docs site) — not `:8080`.

**3 — The constellation render-siblings (#2166 → #2282 → #2349).** Every WE grid page SSRs through the pinned FUI build-artifact, resolved as a `frontierui` checkout *sibling* of the WE repo root — which a lane clone (`<pool>/lane-N`) has no sibling for, so `build:docs` and the 11ty dev-serve would hard-fail with *"pinned FUI artifact missing at …/.lanes/web-everything/frontierui/dist/tools/component-render/cli.mjs"*. `lane-pool.mjs provision`/`refresh` now provisions **real, pushable git clones** at the pool root (`~/workspace/.lanes/web-everything/frontierui`, `~/workspace/.lanes/web-everything/plateau-app`) — one clone per sibling repo, serving every lane at the same `../<name>` path. Each clone is fetched/reset to `origin/main` and rebuilt via its own `npm run build:tools` (where it has one — FUI does, ~1.2s; plateau-app doesn't, a plain clone is enough). You only need each sibling's PRIMARY checkout to exist locally (it's the source the pool-root clone's `origin` URL is derived from):
```bash
cd ~/workspace/frontierui && npm run build:tools   # optional — the pool-root clone builds its own dist/ on provision/refresh
```
If a sibling's primary checkout is missing entirely, provision warns and skips that sibling (the pool is still usable for non-render work). A pool-root sibling that is DIRTY or AHEAD of its own `origin/main` (real local state, now that it's a pushable clone) is left untouched on refresh, same as a lane (`--force` overrides).

**4 — Known lane limitations.**
- For rendering/screenshots, a **static build is most reliable**: `npx @11ty/eleventy --output=/tmp/site-X --quiet`, then `python3 -m http.server` in that dir. (This is how you diff two commits: build each into its own dir, serve on two ports, screenshot.)
- **Visual baselines**: `tests/visual/rendered-site-visual.spec.ts` (the snapshot-baseline spec, #2236) targets its OWN dedicated, Playwright-booted Eleventy server (`WE_VISUAL_FIXTURE_PORT`, default `:8099`) rendered from the checked-in frozen fixture set (`tests/visual/fixtures/backlog/*.md`, via `WE_VISUAL_FIXTURES=1`) — it needs no `:8080` at all, so it regenerates cleanly from ANY lane with no coordination or collision risk with the main checkout. The sibling `tests/visual/fui-card-cross-origin-render.spec.ts` is a live token-render check (not a snapshot baseline) and still reads `WE_ELEVENTY_PORT` (default `:8080`), so regenerate/run *that* one from a checkout that owns `:8080` (or the lane's own bound port, per step 2 above). To add a new frozen-fixture visual target, see the header comment in `tests/visual/pages.json`.

> **Visual-regression substrate is self-hosted Playwright, in-repo committed `-linux` PNG baselines — no hosted SaaS** (decision #2233, ratified 2026-07-09). The governing rule + rationale + evidence-gated escape hatches (Argos-as-review-UI-only #2233 fork 2; graduate-baselines-off-PNG #1967) live in [platform-decisions.md#visual-regression-substrate](./platform-decisions.md#visual-regression-substrate).

> **Skill/memory replay substrate is an ephemeral throwaway clone (`mkdtemp` + `git init`, `rmSync`), never the shared lane pool** (decision #2274, ratified 2026-07-09). Even testing the lane tooling itself uses a fabricated `LANE_POOL_ROOT` under a temp dir, never allocated production lanes; `--dry-run` is never the fidelity substrate. Full rule + rationale in [platform-decisions.md#skill-memory-replay-substrate](./platform-decisions.md#skill-memory-replay-substrate).

## Web Cases — protocol conformance fixtures
"Web Cases" are the source of truth for protocol conformity: live documentation examples **and** input fixtures for E2E conformance testing.
- **Directory**: `src/cases/<protocol-id>/`
- **Naming**: ordered — `01-registry-standard.html`, `02-edge-case.html`.
- **Format**: raw HTML fragments. ❌ No `<html>`/`<body>`/`div.wrapper`. ✅ Only the directive/component and its direct children.
- **Running**: a case page says that it is only markup to read unless its path is in `casesThatRun` (`src/cases/cases.11tydata.json`); add the path only when the page works as shown, by itself or with what it loads.

**Mandatory coverage per protocol:**
1. **Registry Standard** — happy path using valid registry defaults.
2. **Visual Overrides** — inline slot/template customization.
3. **Parameterization** — passing args via attributes (`args-*`).
4. **Reliability** — error handling, timeouts, forgivable failures.
5. **Deferred/Lazy** — interaction with the loading/visibility Intent.

### Stale-state inventory

`node scripts/operations/run.mjs stale-state --json` inventories this checkout's active/preparing
backlog claims, its repository lane pool, and the configured operation run store. Read
`verdict.records` together with `verdict.gaps`; a failed source enumeration is never an empty-source
claim. Corrupt run records remain visible as unknown. Lane status preserves lease read/parse failures
as `readError`; the inventory retains each such lane as a lease record with unknown owner liveness.

`pidAlive` records the current probe of the recorded PID; `ownerPidAlive` drives the verdict.
The lease `pid` is the acquire CLI, not the agent, so leases without a durable `agentPid` have unknown
owner liveness even if their recorded PID is dead. Probes reuse `reconcile-pass.mjs#probePid`;
null/invalid PIDs and foreign-host PIDs remain unknown. TTL and run completion never prove death.
Claims do not normally record an owner or PID; the report preserves that missing evidence as null.

`hasUnsafeWork` reuses lane status cleanliness and supplements it with a read-only count of commits
absent from the verified expected branch and main origin refs. Dirty status or a positive ahead
count reports true. A zero local ahead count reports null with a publication reason: even these
expected tracking refs are lane-writable and cannot prove publication. This reader never reports
false, whether fresh or cached; destructive actions require `guardLaneAction` with fresh trusted
publication evidence. Unassociated claims/runs have null work safety.
Age is milliseconds since the recorded acquisition/start time, or null when missing/unreadable.

The CLI normally persists runs and call telemetry even for compute-only operations. This inventory
uses the existing memory run store and omits the optional call logger to honor its zero-write contract.
All child git reads inherit `GIT_OPTIONAL_LOCKS=0` so status does not refresh an index. Cleanup stays
with supported manual lifecycle commands; never edit lease/claim files by hand.

## Builder prepare admission probes

The builder's `cliPlanTick` and `cliDispatch` must pass the same
`WE_MAX_CONCURRENT_LANES` override to their tick subprocesses. Otherwise the
second read can lose a planned prepare to capacity and report the original
build's `needs-prepare` hold. Probe both through `planTick`, `readTick`, and
`shapeDispatchRead` without applying dispatch effects. A refused prepare must
release its claim and discard its proposed guard so the next tick can retry;
only a claimed prepare guard's TTL retirement consumes the prepare retry budget.

## Dispatch eligibility reports

When the runner is alive but an item does not move, use
`node scripts/operations/run.mjs dispatch-eligibility --item=NNN --json` (omit `--item` for
all cleared queue entries). Supply the runner's `--bookkeepingFile=<path>` when available.
The report reuses `dispatch-lane-io.mjs#readTick` and `dispatch-lane.mjs#shapeDispatchRead`.
`verdict.items[].gates` records the executed short-circuit path; later gates were not evaluated.
`buildAdmission.selection` records the existing `selectClearedRows` / `clearedNotReady` checks;
`buildAdmission.gates` is `dispatchPlan`'s ordered build trace. A build hold can route to preparation
or PR repair; `buildAdmission.prepare` records `planPrepareSpawns`'s guard, existing-PR and lane checks.
The first blocking gate names the failing recorded condition, including that alternate prepare route. `markers` are observed values, not additional
admission rules: a missing `deliveryAgent` is not a refusal in this path, and an omitted
`deliveryTarget` resolves to `main`.

Attach the JSON, observation time, item id, and expected progress to a starvation bug filed
through the `file-item` operation. Preserve `guardsFrom`, dropped bookkeeping and unreadable
record counts: an incomplete observation must not read as a complete guard check.

Eligibility reads explicitly send `config.verbose: false` to the tick CLI: omitting it advances
and persists the runner's bounded diagnostic verbose window, even if liveness recording is disabled.
The prepare trace records `dispatch-paused` before its other gates so an unscoped item's build
`scope` hold does not mask the pause. Whole-queue shaping errors appear on the affected entry as
`error` with `eligible: false`; single-item invariant failures retain the CLI error contract.

### Standalone worker declines

No-change already-done reports must reach `planHoldRouting` before the decline prefix is added.
The shared classifier requires `spec already done on main: commit <sha>`; the worker verifies
Done-when against main and supplies that citation. Exercise the existing `landRoute` with a temporary
Git origin: assert `graduatedTo`, unchanged scope, unrelated-citation refusal, and launch-checkout
isolation. A bare already-exists assertion is insufficient and retains the decline path.

Standalone no-change builds (#4552): replay with an empty implementation diff and a launcher report (Codex `lastMessage` or Gemini `events.finalResponse`). Assert the Findings note and scope removal on disk, the `worker-declined` dispatch hold, and the router lease that prevents duplicate landing. The card stays open; the existing verified PR path parks it `review:pending`. Missing final text must exercise the same path with a generic finding. Codex `--json` can emit JSONL before its pretty-printed report: replay that mixed stdout, prefer the report, and fall back to completed agent-message events or a fresh lane log before cleanup. Gemini uses result responses or per-step agent-response deltas. Never reuse an untouched prior-run log. Blocker references in decline Findings are advisory (`possible blocker: #NNN`); prepare verifies them before setting `blockedBy`.

## Claude subagent usage

`node scripts/operations/agent-usage-report.mjs --session=<id>` extracts usage automatically from
Claude's persisted parent and child transcripts. Omit `--session` to use `CLAUDE_CODE_SESSION_ID`
with the cwd project slug; `--transcript=<parent.jsonl>` is the unambiguous cross-project form.
Run ingestion after the children finish: records are append-only snapshots, and a later scan of the
same agent does not update an earlier snapshot. This CLI does not install a scheduler or Claude hook.
It is suitable for a serialized session-end job; overlapping writers are not supported.

The script streams **every line** of each child, reusing `inspect-agent-health/agent-health.mjs`'s
project root, decorated-id handling and transcript resolver. `CLAUDE_PROJECTS_DIR` overrides that
root (set before module import). Sidecar `toolUseId` and parent `tool_result.tool_use_id` link the
actual `Agent` dispatch; structured `toolUseResult.agentId` or textual `agentId:` supplies the child
when the sidecar is absent. Task metadata prefers the sidecar description, then dispatch description,
otherwise null; raw prompts are never a fallback. Descriptions are capped at 200 characters, including
an ellipsis when truncated. Explicit child paths must resolve inside `PROJECTS_DIR` after symlink
resolution; outside paths (including sibling-prefix collisions) are rejected and counted in `skipped`.
The resolver compares against the physical project-store root while preserving `PROJECTS_DIR` for
diagnostics. ID-search candidates use the same containment check; escaping symlinks are skipped before
choosing the newest valid hit. Regression fixtures must include a deliberately symlinked store root:
realpath-normalized temporary roots alone mask mismatches between logical and physical paths.
Missing children and malformed transcript rows are counted explicitly.

The local sidecar is `.operations/agent-usage/<day>.jsonl`, covered by the existing `.operations/`
gitignore rule. Like `call-log-store.mjs`, its default root is the **script's checkout**, never cwd.
Separate physical lane clones therefore have separate defaults; set `OPERATION_AGENT_USAGE_DIR` to
one absolute directory to aggregate across them. Each timestamp day's `agentId` is the dedupe key;
no historical directory scan occurs on append. The first physical transcript line supplies the timestamp,
otherwise mtime does. For mtime-only transcripts, ingest after they stop changing so the day stays stable.

Records retain `task`, `modelTier`, `delegatedProvider`, `delegatedModel`, every `delegations` occurrence,
nullable `outcome`, `timestamp`/`timestampSource`, `agentId`, `sessionId`, transcript paths and `toolUseId`.
A single Claude model/provider is a string; multiple distinct models/providers are arrays so mixed runs
are not silently assigned to their last provider. `delegatedModel` is a `{command, model}` object, an
array for repeated invocations, or null for none. `delegations` additionally records the provider and
whether its model was explicit, the current script default, or unspecified. Codex's default comes from
its real exported `CODEX_MODEL`. Gemini's wrapper has **no pinned default**: it delegates model selection
to agy, so absent flags yield null, not a guessed model. The current Codex pin is a fallback inference,
not proof of the pin a historical checkout used.

Both command fields contain only the detected invocation's normalized argv, with content-bearing
`task`, `task-file`, `prompt`, `message`, `description`, `body` and `text` values replaced by
`[redacted]` (case-insensitive, both separate and equals forms). The result is capped at 300 characters,
including a truncation ellipsis. Shell wrappers and adjacent commands are not copied into this summary;
model extraction still uses the original parsed flags. Keep this transformation pure and redact before
capping: truncating raw content still leaks its prefix.

Only assistant `Bash` tool uses executing the named direct-task script count as delegation. The
conservative shell classifier understands literal script paths, node, common wrappers, shell `-c`,
quotes, comments, separators and heredocs. It does not evaluate shell variables, aliases or dynamically
generated commands. This counts recorded invocations, not proof that the external provider succeeded.
PR outcomes retain nearby text evidence for a created/opened/merged/rejected/closed PR or a bare PR URL;
these are best-effort transcript observations, not independently verified GitHub state or attribution.

`node scripts/operations/agent-usage-report.mjs --report --days=7` prints dispatch counts by exact
Claude model string, delegated provider and day. `--since=YYYY-MM-DD` is inclusive; `--days=N` includes
today in UTC. `--json` works in both scan and report modes. Each distinct model/provider observed in a
mixed dispatch receives one count, so category sums can exceed total dispatches. Missing models count
as `unknown`. Corrupt store rows are skipped and counted; scans also report corruption encountered in
target day files. Keep this unscored operational log separate from the committed delegation trial scorecard.

Tests under `scripts/operations/__tests__/agent-usage-report.test.mjs` create temporary project trees and
redirect the store. They exercise missing sidecars/children, full reads beyond the health helper's tail
budget, shell false positives, model changes, day rotation, reruns, corrupt rows and the actual CLI.

### Cross-clone numbering regression

`lane-drain-numbering.test.mjs` must exercise two separate repositories: a blocker numbered in
clone A, then a dependent landed in clone B with an empty local ledger. The shared `origin/main`
`bornAs` record supplies the fallback; local-ledger persistence alone cannot prove this path.
Unknown references report `in-flight` when a provisional item is visible in the checkout or a
local/remote branch tree, otherwise `unresolvable` (potentially dead, not proven dead: refs may be
unfetched). Dry-run returns the same diagnostics without changing numbering state. The fallback
visits explicit reference syntax, preserving bare birth-hash prose and `resolutionNote` quotes;
the older local-ledger blind-rewrite behavior is unchanged.

### Multi-repo check contract

`scripts/__tests__/multi-repo-checks.test.mjs` scans non-test JS/TS sources in
`scripts/conveyor`, `scripts/operations`, `skills-src/conveyor`, and `scripts/lib`.
The pure TypeScript-AST scanner ignores comments, checks repository scoping on gh
calls, and rejects duplicated constellation slugs. Specific exceptions live in
`scripts/lib/we-only-checks.json`; an exception with no remaining finding fails
with “remove this entry”. This is a Vitest contract, not a standards-gate rule.
The isolated parked-review workflow cannot import the shared table; its table is
pinned to `CONSTELLATION_REPOS` by `scripts/lib/__tests__/review-core.test.mjs`.

### Operator notification probes

Operator send-back regressions replay the whole PR thread, including a newer mechanical conflict bounce,
fix-end and advisory accept. `scripts/lib/operator-send-backs.mjs` owns resolution: trusted fix evidence must
explicitly name the request and a different head (short/full SHA spellings of the same commit do not count).
Acceptance labels alone never clear it. Evidence comments begin with a standalone `## Fix evidence` heading
or a standalone addresses marker (optionally preceded by `Head:`). Reviewer prose, blockquotes, fenced and
indented examples of those formats must never resolve a request, even from a trusted author. Keep evidence
markers in fixer prompts and replay quoted instructions through queue holds and verdict reduction. Verify the
complete comment reader retains URLs, and exercise planning, resumed prompts, review reduction, red-team
input fingerprints and both operator-queue entry paths. Unknown send-back heads remain open conservatively.
Partial operator-queue CLI copies load the send-back reader optionally, report import errors, and withhold
all readiness when it is unavailable. Notice retry receipts stay separate from thread-derived `noticedRungs`
and are scoped to the dispatch target, head and rung; a failed post must remain retryable.

`operator-notify` consumes only `operator-queue`'s `ready` rows. Tests inject the notifier,
including child CLI probes; never exercise real desktop delivery in this suite. Persisted
successes deduplicate until an item leaves NEEDS YOU; queue errors preserve all prior keys.
The operations IO fidelity gate requires the shared real-repo fixture even for filesystem
state: the notifier test proves its external state path leaves that checkout clean.

When spying on filesystem reads in a child process, reset observations after importing the
module and immediately before calling the operation. Node's module loader can use the same
filesystem API; including its startup reads makes bounded-read assertions runtime-dependent.

A core file that dynamically imports its CLI cannot await that import at module scope when
its CLI statically imports the core. A staged Node probe of that cycle exits 13 with unsettled
top-level await. Defer the import with `.then(...)`, and test both entry paths as subprocesses.

Keep the local admission heartbeat import graph free of remote CLI modules with top-level
await: terminating a watchdog worker during their evaluation can abort Node with SIGTRAP.
Load remote health only after selecting remote execution. The subprocess startup/stop case
in `scripts/__tests__/verify-lane.test.mjs` exercises that worker lifetime boundary.

### Daemon worker risk routing

For the [daemon model rule](platform-decisions.md#daemon-claude-worker-risk), exercise
card loading through `readTick` and spawn argv: a pure router test cannot catch
`findItem` dropping frontmatter risk. Review daemon fixtures must inject both
`readPrs` and `readAgents` to exercise its shared PR snapshot; that snapshot carries
escalation reasons and touched paths into the session model selection.

### Explicit Claude spawn models

Operator rule (2026-09-29): every fresh daemon-launched Claude session must pass an explicit
`--model`; only `--resume` retains the existing session's model. `buildAgentArgv` refuses an
unresolvable model with `notApplied`. Its launch-kind table test covers every `LAUNCH_KINDS`
member, plus review/inspect, and the provider test checks that kind survives request narrowing.
Preserve routed choices; defaults use `workerTierFor` and `CLAUDE_SPAWN_MODEL_BY_TIER`.

### Automatic item-prepare retirement

Prepare claims reuse build claim locks and orphan PID classification, with the shared 15-minute heartbeat
TTL plus confirmed dead ownership (a known live worker still wins). Retirement reads the card from remote
main and checks this attempt's prepare PR; a failed read keeps the claim. Tests must cover stale run-store
rows and prior guards so a retired claim actually frees capacity. A completed unstamped result is held as
`prepare-unstamped`, including across daemon restarts and cooldown expiry; the hold clears when main carries
a valid `preparedDate`. An open PR's committed stamp is checked separately while it awaits landing.

Prepare result recovery: pass durable prepare holds into tick-core before candidate selection (including
its dispatch-lane re-read); filtering after its two-slot cap starves every later card. Held item guards
are excluded from capacity. Replay two held queue leaders plus two eligible successors. The daemon
uses `prepare-stamp-pending` for sectioned results and a detached lane worker to run `prepare-stamp`,
verify the committed stamp and submit via `open-pr --mode=label-on-green`; only missing sections retain
`prepare-unstamped`. Test fresh-main and existing-PR recovery, lane-local command paths, stale section
observations, resolved cards, failed stamps, freeze/dry-run, and a fresh Node `--bogus-flag` boot.

Duplicate-prepare guards must preserve recovery: cross OPEN/MERGED/CLOSED/no PR with main stamps,
sections and worker liveness in daemon-tick tests. An OPEN unstamped PR with a dead worker recovers
its stamp when sectioned and surfaces `prepare-unstamped` otherwise; a stamped OPEN PR awaits landing,
and a MERGED PR never triggers an unstamped retry. Keep replaced-stamp and live-worker cases pinned.
Offer two persistently refused candidates before a clean successor at cap two, across successive ticks:
refusals must not consume worker capacity. Missing, non-callable, throwing or malformed PR-list effects
must refuse dispatch. Reader integration fixtures must apply the actual search filters, including title-only
PRs outside `lane/`, `bornAs` branches, saturated shared listings, date-floor fallback and async prefetch.
Prepare launch fixtures, including grouped unit and soak scenarios, must supply `listPreparePrs: () => []`
when modeling no existing prepare PR; omitting the effect models an unavailable listing and refuses launch.
Every component search must be complete before its union can prove absence; cache by both identities.
When replacing a regression test, identify the replacement covering its original recovery behavior during review.


### Probation prepare validation and fallback

A prepare worker's clean exit is not a landable result. Require the substantive card sections, run
`prepare-stamp` in the acquired lane, and return a rejected stamp's diagnostic to the worker once
before abandoning. The #4325 regression produced 43 lines but lost them to the guarded writer's
locus-prefix validation; briefs must teach repository-prefixed code references. A no-diff result
must retain the worker's final explanation (#4322's old launcher log omitted it).

The build dispatcher reads durable `probation-launch` scorecard rows for WE `taskType: prepare`.
Two consecutive attempts without a PR activate `prepare-route-fallback`: subsequent prepares disable
probation and retain explicit Claude Sonnet argv. Re-reading history across ticks/restarts does not
reset this route; a newer successful probation prepare clears it. Test the diagnostic repair through
the parked-PR path, bounded refusal, and the daemon's dispatch environment as well as its route decision.

### Prepare launch evidence and brief boundaries

Standalone Claude prepares use `skills-src/conveyor/prepare-item-agent-brief.md`; probation's
runner reads `skills-src/conveyor/prepare-item-worker-brief.md`. Keep these separate: worker-only
instructions delegate stamping and publishing to a runner that standalone sessions do not have.
Dispatch success requires a persisted effect with a handle, never the planning verdict alone;
regress failed effects through the CLI reader and assert immediate claim release with the error.
Prepare retirement probes the worker handle independently of the daemon-owned claim PID.
A failed session listing remains unknown. The daemon's records live in the coordination
`build-dispatch-runs` store; scratch-started Claude transcripts live under dispatch project paths,
even after the session changes into a lane. Lane-only transcript searches miss those sessions.


### Builder postmortem accounting

Stream headless JSONL and match the first user message plus the dispatch attempt identity.
A session slug can be reused across attempts (observed for `conveyor-4341b`); join by
run/effect ID, worker UUID, implementation repo/lane and timestamps instead. Distinguish
preparation effects from build attempts: a `b` suffix alone does not prove a failed build.
Pair tool IDs and union their intervals before subtracting from wall time. Coalesce usage
by assistant message ID; split known external verify intervals from model/unobserved time
when a resumed transcript spans the gate. Tool `is_error=false` does not establish green
tests when output was piped through `tail` or a later report command succeeded. Intended
mutation RED runs and changed-input reruns are not waste. `lastSeenLiveAt` is not completion,
and `pr-opened` is not landed. Preserve unknown timings rather than converting them to zero.
The 2026-09-30 worked example and source offsets are in
`reports/2026-09-30-builder-postmortem.md`; operational metrics belong in the existing
`run-rating.mjs` / `run-scorecard-store.mjs` machinery, not a parallel history store.

## Prepare PR isolation

Prepare-item refs (`lane/<item>-prepare-item-*`) receive a fixed item-specific title from the open-pr producer,
never a commit subject. Other `-prepare-` refs (prepare-decision, prepare-stamp) are not guarded: decision
prepares legitimately touch research files. Its submission boundary fetches origin/main, checks the full three-dot diff
against the unique target card, rejects lane merge commits, and pins the observed source SHA before
calling pr-land. Observation failures refuse publication. Prepare agents acquire fresh origin/main
lanes and never merge another lane. Regression histories live in
`we:scripts/operations/__tests__/prepare-pr.test.mjs`.

Builder red-draft recovery: test the raw draft snapshot before normalization (the build-policy projection drops draft metadata). GitHub REST check-runs responses contain a `check_runs` array, unlike the bare arrays returned by annotations and pull files. Exercise that IO shape, author liveness, durable PR-level retry accounting, exact branch forwarding, and comment plus `blocked:needs-human` construction. The recovery pass runs before in-flight holds; dry runs never dispatch. `WE_BUILD_DAEMON_RED_DRAFT_MINUTES` defaults to 60.

## Prepare failure diagnosis and release

`we:scripts/conveyor/prepare-failure-policy.mjs` records evidence and cause per attempt in the
coordination-root prepare failure ledger. Only observed rate-limit/network faults permit two automatic
retries; wrapper errors, timeouts and missing output alone are unknown. Unknowns reserve a prevention
landing job once per cause and stay held. A pending/failed filing is not a landed card: inspect its
record and job output, never blindly respawn it.

Release through `we:scripts/conveyor/prepare-failure-releases.json`: cite the exact attempt, known cause,
report evidence and full fix commit. The daemon verifies the commit is in its own ancestry before
applying the data. A later attempt is not covered by an earlier release. Route entries use target
`route:prepare` and exact scorecard `handle:scoredAt` keys; every failed probation attempt must be covered
before the latched route returns. Neither elapsed time nor a later successful run clears that latch.
The incident report `reports/2026-09-30-prepare-failures-root-causes.md` distinguishes worker cause from
claim retirement: dead-session cleanup frees capacity but does not prove why authoring failed.

Prepare PR identity is shared in `we:scripts/conveyor/prepare-pr-match.mjs`: same-repo branches
accept one uniqueness letter after the card number (or `bornAs`), with the `WE #<num>: prepare`
title as a fallback. That fallback is refusal grade only (`isPreparePrFor`): it may refuse a launch,
never drive a write. The status reader, whose result drives retirement, holds and the stamp worker,
uses the write-grade `isLanePreparePrFor` (lane branch required). Test every write path with a
title-only PR outside `lane/` and assert no stamp, hold or retirement comes from it.
An ended attempt frees its prepare slot even while its PR is OPEN (that PR refuses the re-launch):
test cap-many ended OPEN-PR cards and assert a clean card still launches.
Probe OPEN and MERGED PRs without stamps: neither is an unstamped failure.
The launch guard must also run without a surviving claim, and refuse when PR listing throws.
Merged launch refusals measure age from `mergedAt`, falling back to `closedAt`, then `createdAt`,
under `prepare.mergedGuardHours` (default 24; 0 disables only the merged refusal). They apply even
without surviving dispatch history. Probe the time boundary with an injected clock, including a PR
created over 24 hours ago but merged 21 minutes ago. Scope drift on a recently merged prepare
records a "scope moved after prepare" note for the build step in the refusal and its persisted
bookkeeping; it must never dispatch another prepare within the window. A card the planning pre-scan
skips for that merge carries the same note and persists the same `prepareRefusals` record as a
launch refusal; assert both on the planning tick, not only on a merge that appears after planning.
A needs-you park in the newest ledger record refuses the launch while it is `held` and not `completed`.
Any one of three things clears it: a stamp on main (it completes the record, so a hand stamp resolves
the park), explicit `releasedAt`/`releasedBy` metadata, or a reviewed release of that exact attempt in
the releases store. Cover each clearing path, and an older park under a newer record, so an operator's
hand stamp never re-parks the card (the stale-reprepare livelock).
tick-core offers at most two item prepares and cannot see these launch refusals. The daemon keeps a
refused card out of the plan, and out of a clean lead's prepare group, for `PREPARE_REFUSAL_HOLD_MS`,
then checks it again. Build-backoff cards and group members in flight are held out the same way.
Every group member passes the same launch admission as its lead (`refusePrepareLaunch`); test a member
that was never refused before and has its own open PR. When nothing else tracks a card refused for its
own lane prepare PR, the daemon reads THAT PR once per refusal (`prNumber`). A finished but unstamped
result (open, with sections, no stamp, judged against the stamp a re-prepare replaces) goes to stamp
recovery, and later reads stay on that PR while its hold stands; anything else
stays a refusal that takes no prepare slot and places no hold. Test that capacity
rule with the REAL `planTick`, never a stub that offers more picks than the cap: two refused cards and
a clean third, across ticks.

Stamp-recovery reservations do not expire. A terminal recovery error is recorded in its dispatch log,
classified by the daemon, and cannot spawn again without a remaining transient budget or a cited fix.
A new starting marker prevents the previous failure from being mistaken for the newly running job.
Historical probation evidence can accompany an item release under its exact `probationAttempt` key;
this improves the recorded diagnosis but does not authorize a route release.

Red-draft inactivity in `we:skills-src/conveyor/build-dispatch-daemon.mjs` is measured from the later of the current head commit’s committed date and the builder effect’s `lastSeenLiveAt`. Never age recovery from PR `updated_at`: labels, check reruns and advisory notes refresh it without author activity. Replay a recent PR metadata update with old author evidence, and separately assert that a live author, a recent commit or recent live observation prevents recovery. Missing both usable timestamps fails closed.

### Preparation terminal handoff

Prepare probation launches carry the original dispatch run ID and effect key into the terminal writer.
A stamp on main invalidates prepare guards and holds before build planning; a positively live worker
still retains ownership. Probe with an in-flight run on disk, duplicate terminal delivery, a restarted
reader, and a stamped card at the next daemon tick. Held dispatch reads must not invoke the full planner.
Use the integration Vitest config for we:scripts/operations/__tests__/dispatch-lane-integration.test.mjs;
the default config excludes that file. Keep dead-PID and unknown-session crash recovery tests.

## GitHub spend regression probes

Use TOTAL App GraphQL counter movement over a named wall-clock window as the success metric.
Per-caller counter deltas include concurrent traffic and are not query costs. The metered read
queries in `we:scripts/lib/gh-metered-reads.mjs` include `rateLimit { cost }`; the throttle
records that response cost and a query hash without storing request variables or response bodies.
Historical ledger rows without cost remain estimates and cannot supply a measured per-shape projection.

Git-derived already-done results must preserve the body-disclaimer exclusion. Default GitHub
merge commits contain a title, not the original PR body; a potentially implementing match must
fall back unless that body is available. Older nonstandard merges are irrelevant only when git
ancestry proves they predate the item's creation (including its bornAs/JIT-number alias).
PR-limit fixtures should compare the existing authorship classifier over git's author, message,
and parsed co-author trailers, and assert no GitHub invocation on a successful git read.

Already-done CLI fixtures must run in their own git checkout: complete history proves zero host
calls; shallow history exercises the metered GraphQL fallback. Preserve exact stale-ID call counts
and cache replay assertions on that fallback. Keep the fake host's throttle store private so another
suite cannot consume its budget. Numbering fixtures likewise pass a private `lockRoot` to the real
mutex instead of acquiring the developer's shared drain lock.

### Card numbers at birth

`card-number-allocator.mjs` shares the drain numbering mutex and persists host reservations
before releasing it. Allocator tests must inject temporary `lockRoot` and `statePath` values;
remote-claim probes use an injected transport, never the live remote. Producers fall back to
hash paths on unavailable or truncated canonical main or remote-ref evidence; `backlog.cardNumbering.remote=required`
refuses instead. `WE_NUMBER_AT_BIRTH=off` retains hash naming. Numeric cards carry their fresh
hash only in `bornAs`. The drain's existing hash-only selection leaves these cards untouched.
CLI probes must also isolate `HOME` and Git transport so they cannot reserve production card numbers.
The create-only `refs/card-ids/<HASH_RE id>` mapping and number reservation share one blob and
one atomic push with empty-ref leases. Test replay with separate host state, two distinct ids,
and races on either claim; neither ref may be replaced. Settings resolve through the shared
cascade with each leaf’s source logged under `backlog.cardNumbering.*`.

Deferred numbering uses the same atomic remote reservations even when birth numbering is off.
With a configured remote, an unavailable canonical tree or reservation listing holds the hash cards;
only repositories without any remote retain local-only numbering. Test an outstanding birth claim
against the actual deferred-numbering dry run, and test allocation/replay races through the shared core.
Refresh canonical evidence before scanning landed `bornAs` identities. Cover a stale checkout
whose pending hash already landed without reservation refs: identical content deduplicates and
differing content holds, with no new claim. Deferred-numbering fixtures inject the `execFile`
option on `numberPendingHashes` and mock the shared process reader, so every Git path uses
the same fixture without depending on captured builtin imports or patching native ESM bindings.
Review staleness fixtures must use off-path files from the current sandbox import closure.
Collision healing now pulls `backlog/frontmatter.mjs` onto that path; cover its refusal and
use `backlog/capacity.mjs` for tolerated unrelated lag in both dispatch modes and the soak.
Both collision planners refuse to move a `bornAs` card or a reserved source number. Remote-backed
heals never reuse a gap below the frontier: trees and reservation refs cannot show whether a gap
held a legacy card deleted before reservation refs existed. They take a fresh number above every
reserved, canonical and local number, claim all targets atomically before rewriting, and refuse
for manual repair when the number range is exhausted. The manual `yield` command uses the same
guards, including with `--force`. Claims survive a failed rewrite or publish.
Test reserved legacy sources without `bornAs` independently in both planners and in `yield --force`.
Exercise `yield` and the renumber CLI with a stub Git transport: leave an untraced gap below the
frontier, include a canonical-tree number, and snapshot every backlog file at push time to prove
the claim precedes any write or delete. Rejected claims, unavailable evidence, and an exhausted
range must preserve all files; a renumber dry run must neither claim nor write. No-op renumber runs (including
base-owned or entirely published duplicates) must not read remote numbering evidence.
The allocator suite pins the held-fix-claim refusal before constraint reads or reservation
pushes, and asserts that reservations survive both failed index rewrites and failed publication.
It also observes the allocator's log callback for each effective setting and its source.
Remote-backed gap selection uses current trees and reservation refs, without historical deletion
evidence; the historical-number reuse policy is tracked in
#7317.
Canonical tree reads use NUL-delimited paths; cover Unicode, quotes, backslashes and embedded newlines.
Allocation and replay must obey the five-digit numeric ID grammar, including contention at 99999.
Numbering evidence reads leave tracking refs unchanged by default: fetch with an empty refmap
into a unique per-call `refs/tmp/numbering-*` ref without writing `FETCH_HEAD`, then delete the
private ref in `finally`. Interleaved readers must retain their own trees; failed fetches or
tree reads must still attempt cleanup. Collision healing cannot change a rebuild's parent
after its tree was computed. Deferred numbering explicitly opts into refreshing tracking
before its `bornAs` scan, while reading numeric evidence from its own private ref too.
Cover a remote main advance during the actual `rebaseDropManifest` collision-healing path and
assert that the committed parent and tree still describe the same main snapshot.
Permanent reservation listings use a bounded 32 MiB budget in both the parser and subprocess,
enough for paired number/card-id refs throughout the five-digit range, including SHA-256 OIDs.
Canonical path reads use the same budget so a full backlog does not hit a smaller output cap.
Cover 8,500 claims, allocation of 99999, replay after a lost push response, and oversized refusal;
also exercise the shared Git runner to catch adapters that silently discard `maxBuffer`.

### Dispatched conflict resolution

`we:scripts/conveyor/resolve-conflict.mjs` uses index stages only inside a lane clone with
an active merge. Probe with real conflicting repositories under `.lanes/<repo>/lane-<n>`;
assert stage 0 content and no unmerged entries (taking ours can leave no cached diff).
Redirect `WE_RESOLVE_CONFLICT_LOG` to temporary storage. Permission-denial completions carry
`denied`, hold for 60 minutes, and surface a `permission-blocked` note immediately; they are
separate from transient infrastructure failures and their retry streak.

### Forge client telemetry and remote admission

Admission reaper fixtures pass through the real telemetry parser: use `easternTimestamp()` for
timestamps and include receipt `stageMs: {install, run}`. Reaper-only fixtures do not prove that
health admission accepts the same sample. Release logs keep their original five-key JSON and
byte order for markers without new provenance or exit evidence; PID accompanies new evidence,
and unknown optional values are omitted rather than logged as null or `no-exit-record`.

R1017 (under R1012): for a host-bound marker with a provably dead local owner, preserve the
marker grace and death-sample margin. With a persisted 32-hex nonce and fresh integer receipt
(including 97/254) still listed active, finish on the owner's behalf before claiming/removing
the marker. Bound SSH and output; failed or timed-out finishes retain capacity, log once and
retry no faster than 30 seconds per run. Legacy nonce-less markers keep their existing rules.
For 97/254, finishing on behalf requires a persisted numbered worker slot (`forge-exec-N`, N >= 1), since only that finish path proves descendant cleanup; missing, legacy or malformed slots keep the marker held.
A run-less dead-owner marker keeps the existing zero-active and 120-minute-plus-skew orphan
rules. R1017 also permits release when the marker is at least `RUNLESS_DEAD_GRACE_MS = 15 * 60_000`
old and a fresh sample is at least that grace after first-seen-dead. Require `activeRunIds` and
a parseable start in `recent` for every unclaimed active id, strictly outside the inclusive ownership
window `[marker.at - CLOCK_SKEW_MS, diedBy + CLOCK_SKEW_MS]`. Any in-window null-code or 97/254
receipt retains the marker.
Both the 15-minute and bounded-orphan checks skip active IDs bound to another marker in the
same root (inline or owner-matched `.run` sidecar), whether its owner is live or dead. This
permits recovery when that run has fallen out of the newest-50 receipt window. Unclaimed
active IDs missing from `recent` still fail closed; receipt-window guards remain unchanged.

The accepted residual risk is a request the dead client already dispatched that Forge starts
MORE than 15 minutes after owner death. Observed start lag is about one minute; client SSH
calls are short and bounded by `ConnectTimeout`. The dead client never issues `run`, so only
a prepared run can exist. The grace is an operator ruling, not an enforced remote start
deadline. If this residual occurs, the consequence is one extra concurrent Forge run until it
finishes (Forge enforces its own cap). No run is killed and no result is lost: the owner is dead
and cannot collect one. Pin that accepted behaviour explicitly: release at 15 minutes even if
a delayed request starts later and remains active at 28 minutes.

Missing IDs, receipts or parseable starts still fail closed; stuck-slot signals and
operator-confirmed cleanup remain the fallback while capacity is retained.
Cancel-finish waits for the supervisor, then proves the reserved UID empty before clearing a stale
`executing` lock; unprovable cleanup holds the marker and raises one needs-you alert naming the slot (throttled per slot).
Keep regressions for the exact seven-active-run live shape released at >=15 minutes, 14-minute retention, unknown evidence,
finish retries and legacy state. Markers carry optional caller/session/parent PID/command-word,
lane and PR tags; `.exit` records synchronous best-effort exit or signal evidence. Release logs
and stuck-slot detail carry these tags plus the exit record, or `no-exit-record` for a client
that had no chance to log. Remove `.exit` with its marker; operator-confirmed cleanup remains
the fallback when evidence stays incomplete.

For selected `npx vitest run` phases, verify-lane's remote admission plan rewrites plain
arguments to `npm run test:unit -- ...`; spawn that planned command without a local slot
or `WE_HEAVY_ADMISSION_HELD`, so the nested wrapper owns remote execution and local fallback.
Local decisions keep the raw command and slot. Env-prefixed scanners, JSON-report guards,
isolated retries and unsupported shell syntax stay local. Keep both planning and actual
spawn regressions in `scripts/__tests__/verify-remote-routing.test.mjs`.
When a phase planned without a local slot exits non-zero without proven local execution,
confirm it once with a second fresh Forge run of the planned command, with `WE_FORGE_GATE_DISPATCH`
and no local slot or `WE_HEAVY_ADMISSION_HELD`. The nested wrapper falls back to the Mac only
when Forge is unreachable. Log `confirming on Forge`; on fallback also log
`Forge unreachable for the confirm run - confirmed on the Mac`. Use the second run's verdict
and failure inventory, including a green result overriding the first red. Preserve that run's
own `ranOn` and record `remoteRedConfirmed: 'forge'` for remote/mixed execution, or
`remoteRedConfirmed: 'forge-unreachable'` for local fallback. Never acquire a confirmation
slot in verify-lane or write a `remote-red-confirm` fallback row.
A valid `local-fallback` report already supplies the local verdict: preserve its exit code and
failure details without another confirmation, including for edited tests and with isolated retry off.
Untouched failing files remain eligible for the existing one-time isolated retry, which acquires
its own local slot. The nested wrapper must report a local completion even when its policy/load
decision changes after verify's remote preflight, or admission takes a bypass branch.
The `proven local fallback verdict` regressions execute production `timedRunGate` with injected
child IO for Vitest and standards under both admission modes, offering a passing second child
to catch an unconditional retry into green.
Both the remote-planned first attempt and its Forge confirmation set `WE_FORGE_GATE_DISPATCH`,
without a held local slot. Local phases clear even an inherited dispatch flag so nested wrappers cannot
dispatch remotely while the local slot is held. Pin both environment shapes in the spawn fixture.
Each attempt retains its own phase timeout; admission heartbeats belong to the slot owner. Remote green never
reruns; watchdog timeouts and signal failures (including shell-inferred signals) retain their
infrastructure verdict without confirmation. Exit 124 never reruns and remains
infrastructure/unconfirmed until an operator confirms remote termination. Cover green,
red, 75 deferral, 124, watchdog timeouts, signals and local-planned red,
including Forge confirmation failure, unreachable-Forge local fallback, and preservation of command flags in the spawn fixture.
Set `WE_VERIFY_PHASE_ADMISSION` to `0`/`1` in fixtures and assert the recorded admission mode;
`false`/`true` strings are ignored and can silently exercise the default twice.
Wrapper eligibility checks the entire command: compound commands, redirections and shell
expansions retain a local slot and `WE_HEAVY_ADMISSION_HELD` for their full execution scope.
Direct wrapper paths must resolve to `scripts/readiness/heavy-admission.mjs` in the target
checkout; foreign directories with the same suffix retain local admission.
Keep the compound-wrapper table for both npm scripts and the direct heavy-admission wrapper,
plus the native spawn regression that observes HELD on both the wrapper and following scanner.
Plan each phase's own command even when admission spans the whole gate; never reuse an
earlier phase's rewrite for standards, scanners or guards. Check all original arguments with
Forge's existing `allowedCommand` guard. Unsupported flags, including `--passWithNoTests`,
`--testTimeout` and `--hookTimeout`, keep the original command and local admission. Never strip
flags to qualify a command for Forge: its nested wrapper may fall back locally, where losing
the requested timeouts or empty-match behavior changes the verdict. Keep the timeout-preservation
regression for both whole-gate and per-phase admission, including quoted flags. Remote location evidence
requires a non-empty receipt ID and an integer exit code; a dispatched attempt with an incomplete or missing report is location `unknown` (never local), and any unknown phase makes the overall location unknown.
Observe report reads in tests: reject an already oversized file before reading content, and
request at most 65,537 bytes even if a regular file grows after its size check.
Keep allowlisted reporters; unknown options retain the original local command and admission.

The runner's `telemetry` subcommand samples the host on demand, including on fresh installs
without `telemetry.json`; it never returns a saved timestamp as evidence of current health.
Keep the stale-idle-file → SSH adapter → health-check regression alongside the ten-second
cache boundary and SSH-failure/backoff recovery assertions. Boolean flags `--run`, `--silent`
and `--no-color` must reject immediately following tokens beginning with `true` or `false`:
Vitest can consume those positional-looking filters as flag values and change execution mode.

`forge-client-controls.test.mjs` pins strict bounded telemetry, the read-only single-SSH CLI,
runner sampling at prepare/run/finish and five-second in-process updates, fixed command
classes, receipt argv binding, separate remote capacity, and persisted health/cache state.
Use temporary lock roots and injected telemetry in legacy remote-contract fixtures; never
contact Forge or consume the real host's remote slots from a unit test. Retain the original
termination acknowledgements and refusal assertions when updating those fixtures.

Coverage transport fixtures must use absolute Istanbul source keys and preserve report/source
mtimes. Compare local and remote attribution after transport makes keys relative. Pin coverage
base refs to local commit SHAs in the manifest; reject bases outside reconstructed public ancestry,
including unrelated commits already present in the worker's object cache.

Remote telemetry older than 30 seconds or more than 60 seconds ahead routes through local
admission. Compare ET timestamps by instant with `Date.parse`, independent of the process timezone.
`forge-health-fresh.test.mjs` pins both freshness boundaries, winter/summer offsets, strict optional
boolean `prewarmed` entries, and stale persisted-cache recovery. Stale cached telemetry gets exactly
one fresh read under the mutex before deciding; a failed read is `forge-unreachable`, and a still-stale
sample is `telemetry-stale`. Fresh data and failed reads share the ten-second cache; an active backoff
still returns before reading. Back-off and failure counts are host-shared too.
Persist `slot-N.unconfirmed` exclusively before invoking the remote executor;
remove it only after confirmed completion or termination. Abrupt client death skips `finally`,
so quarantine cannot depend on cleanup running. A dead client PID or expired slot lease never
authorizes reusing an outstanding execution's capacity. An operator must confirm Forge termination
before manually clearing a retained marker. If marker creation fails, refuse remote dispatch and
fall back through local admission. The SIGKILL subprocess regression leaves its simulated remote
job alive and asserts that a second caller cannot reclaim that capacity. Keep this crash test
alongside the returned-result and confirmed-cleanup cases when changing remote-slot lifecycle.
Model the surviving job with `keepAliveScript()` anchored to the test runner, with a bounded
lifetime; anchoring to the simulated client would invalidate the crash-survival assertion.
The local host's heavy semaphore is acquired only on a safe local fallback.

A settled integer receipt can coexist with its run in `activeRunIds` when finish has not removed
the prepared/running state. `runVerdict` treats that as finished, except supervisor codes 97/254,
which retain their conservative cleanup rules. Preserve the reaper's death margin and two-sample
guards. After a client failure, a local rerun needs the current execution's run ID and a fresh
telemetry sample taken after the failure; a bounded probe that stalls or returns incomplete evidence
keeps exit 124 and the marker. Telemetry confirms termination, never a verified remote success.
Regressions live in `forge-slot-markers-per-run.test.mjs` and `heavy-admission-remote.test.mjs`.

After a run timeout, allow 180 seconds for cancellation (`WE_HEAVY_TIMEOUT_CANCEL_WAIT_MS`,
validated as a nonnegative integer and capped at 300 seconds), probing fresh per-run telemetry
about every two seconds while also waiting for the executor. R989 accepts a late receipt-verified
`mode: 'remote'` answer with an integer code 0–254 only inside this cancel wait and only when
its string `run` strictly matches the non-null execution run recorded by `onRun` for this dispatch;
return its exit code (including failures), record it, and release the slot and both marker files.
Missing/mismatched run IDs, invalid codes, executor rejection and other ambiguous answers must
not stop telemetry probes. A client signal still wins. Only confirmed cancellation
or fresh `finished` telemetry permits local fallback; deadline expiry
keeps exit 124 and both marker files. Busy unit-run rejections preserve `forge-busy`;
only a matching finish from protected `prepared` state certifies `started: false`.
A protected `running` state and plain non-sibling snapshot rejection remain unconfirmed.
### Forge warm bases and delta snapshots

The Mac client and public-base warmer share `forge-exec-manifest.mjs`: path bytes,
ordering, exclusions, credential-name policy, and leaf hashing must stay identical.
Run `forge-offload.test.mjs` alongside the existing remote client, runner, output-boundary,
and admission-contract test files through heavy-admission when changing this protocol.
Exercise the actual rsync file list and full reconstructed manifest, including executable
bits, worktree deletions, public credential-named sources, and ignored/excluded tests.
Give transport and retry cases an explicit 30-second deadline: they perform real Git and
runner subprocess work, and a safe retry repeats the complete transport/run/finish cycle.

Read-only `bases` discovery precedes local admission so older runners keep their original
full-ship order: no prepared run or transported bytes before snapshot admission/staging.
The subsequent `prepare` response must confirm the chosen base and pin it in ops-owned
state. Base pin creation and pruning share a guard; unknown or unreadable evidence keeps
pruning closed. A worker receives independent copies, and the existing full-tree manifest
and input-digest checks still run before cache extraction or npm. Pre-run delta build or
transport failures rebuild through full shipping; execution ambiguity never retries.
Delta membership compares each final Mac worktree leaf (plus its executable bit) against the base.
Git-clean leaves with verified base blob bytes and stable metadata reuse the base SHA-256; changed,
untracked, filtered/CRLF, index-flagged or unverifiable leaves are read and hashed, and any Git
evidence failure falls back to a full scan (see "Forge manifest reuse"). Transfer paths use byte order.
Unchanged leaves skip staging and rsync. Pin this with real Git autocrlf and post-diff race fixtures.
Each warm tick revalidates retained READY records and their tree count/metadata digest;
a missing tree marker requires one full manifest verification before publication, while
mismatched evidence removes and rebuilds the base. Test both legacy-marker migration and
same-size corruption. A bound protected delta rejection with `started=false` permits
exactly one fresh full prepare; test the second rejection and ambiguous receipt paths,
and require `shipMode: delta-then-full` in transfer timings.

The standalone installer embeds the fixed allowlisted dependency graph into both installed
programs. Probe both installed programs outside the repository's ESM package boundary.
The warmer fetches only the explicit public HTTPS URL with a fresh credential-free Git
environment; private siblings always remain Mac snapshots. Its timer runs as ops under
flock, and only atomically published READY trees are candidates.

Cache profiles retain their complete snapshot/sibling binding. The fixed warmer may seed
another complete profile only with matching registry-only install evidence (all package
manifests, lock, runtime/platform, fixed install flags). Workspaces, local dependencies,
unknown locks and unproven resolutions use the original full-input cache/install path.
Check archive hashes on both source and destination; normal runs still validate npm before
extracting a seeded profile. Cover sibling-bound profiles as well as primary-only runs.
Negative reuse cases must seed both a valid archive and the exact candidate
`.warm-inputs-*` index; a full profile alone cannot challenge the eligibility guard.
Include a supported-input control proving the seeded evidence can actually reuse
the archive, and inspect extracted dependency contents after changing the snapshot.

Stage timings use an injected millisecond clock and Eastern timestamps with the actual
seasonal offset. Install/run durations come from optional, strictly typed receipt timing
fields; older runners provide only a combined wall run duration. Transfer byte counts
represent staged file payload, including separately shipped sibling files.

### Direct heavy-run hook probes

Pool maintenance uses health-watch's existing tick and `scheduled-lane-maintenance.mjs`.
Its per-pool `.maintenance-stamp.json` records attempts before running the trim and gc
CLIs under a shared stamp lock; the interval is at least 24h, even with a shorter
`lanes.gc.schedule`. Invalid/oversized/future stamps refuse work: inspect and repair the
named stamp before retrying. Dry-run ticks do not consume the schedule. The named tests in
`scripts/lib/__tests__/scheduled-lane-maintenance.test.mjs` cover restart suppression,
lock contention, subprocess failures, du byte accounting, real trim lease protection,
and GC refusing lease markers (including a marker appearing during host admission).
GC conservatively skips even stale or malformed markers; lease reclamation stays with
lane-pool's existing trim/recovery paths.

Daemon clone GC is serialized by `clone-maintenance.mjs` with the shared WRITE lock;
keep Git asynchronous so its lock heartbeat can run during packing. The named cases in
`scripts/lib/__tests__/clone-maintenance.test.mjs` cover lock contention, persisted rate
limits, idle-hook order and real local packing that preserves recent unreachable objects.
`cloneMaintenance.intervalMs` resolves through the policy cascade with
`WE_DAEMON_CLONE_MAINTENANCE_INTERVAL_MS` as the environment override. A corrupt or
oversized stamp skips GC (`stamp-unreadable` in the `clone-maintenance` event); inspect
and repair `clone-maintenance-<cloneLockKey>.json` under the daemon state directory.

Memory-warn regression cases must distinguish missing free-memory evidence (hold, even with flat swap)
from missing swap growth (admit when free memory is readable and clean). Only pressure level 2 may relax;
level 3 and unknown levels above 1 still hold. Exercise the sampler's unrounded bytes ratio at 19.96% and
20%, and verify checkout-local/per-call warn overrides only tighten the resolved settings. Environment
variables remain the operator settings layer. Scoped coverage lives in `memory-available`,
`resource-sampler`, `resource-admission`, `resource-gate`, and `heavy-admission` tests.
Keep the shared pressure/floor decisions in the import-free `memory-warn-corroboration.mjs`:
read-only operations reach them via `resource-policy` and must never inherit the measurement module's IO imports.

The `heavy-enforce` guard requires admission even for one-file Vitest runs, `related`,
and direct `check-standards.mjs` execution. Use `node scripts/readiness/heavy-admission.mjs run -- npx vitest run <file>`
or the admitted `npm run test:unit -- <file>` / `npm run check:standards` scripts.
If `run` exits 75 (host busy or queue full), do not loop: re-run it once with `run --wait-ms=540000 -- …`,
which keeps re-trying admission itself (load gate and slot queue, holding its queue place) and still exits 75
when the budget runs out. `heavyAdmission.runWaitMs` sets a default budget through the settings cascade.
`WE_FULL_SUITE_OK` bypasses only full-suite selection, never admission. Guard tests should
assert the suggested command verbatim and probe stdin-to-stdout hook wiring; unrelated
allow-case fixtures must use admitted commands.

For a CLI fixture that must preserve literal brace globs, spawn `process.execPath` with the repo's
`node_modules/vitest/vitest.mjs` and an argv array inside the admitted parent test. npm/npx introduce
an internal shell whose argument escaping leaves braces unquoted, so Bash can expand one brace
argument into multiple flags even when the fixture's own spawn uses no shell.

### Orchestrator responsiveness hook probes

`session.orchestratorMode` defaults to false and resolves through the shared policy cascade;
`WE_ORCHESTRATOR_SESSION=1` opts in. The Bash hook keeps policy diagnostics silent by default;
`WE_POLICY_CASCADE_LOG=1` logs the final effective value and source to stderr through the shared
cascade logger, and `WE_POLICY_CASCADE_LOG=0` silences it.
Subagent hook payloads (`agent_id`), dispatched agents, and marked daemon workers always resolve
false, even with inherited opt-in settings. `operator-session-bootstrap` currently records no
session ID, so it does not automatically enable this policy.

`session.orchestratorDelegateCommands` replaces the executable-prefix array declared in
`scripts/lib/orchestrator-session-settings.mjs`. Configure it in
`scripts/settings/orchestrator-session.json` (or platform preferences); an empty array disables
this delegation check. Match executable positions, including Node options before the script and
npm options before `run` or its script name. Heredocs fed to a shell (including `cat <<EOF | bash`)
are executable scripts and must be checked, as are shell here-strings. Unquoted heredoc bodies can
execute command substitutions even when used as data; quoted delimiters suppress those expansions.
Plain mentions and literal heredoc data stay opaque.
Probe hook stdin with both an interactive payload and a subagent payload sharing the same env.
The existing background-verification denial must still win in every session: delegate the work
to a background agent, which runs the command in its own foreground.

### Prepare queue admission

Operator decision 2026-10-06: prepare-family dispatches (`prepare`, `prepare-scope`, `prepare-decision`,
`prepare-item`, `investigate`) are gated by the same heavy-test queue budget (`queue-cap`) as builds. Each is
charged the rolling median of a prepare session's summed heavy holds (seeded with one selected run plus one
check:standards until three sessions are recorded). `WE_QUEUE_ADMISSION_PREPARE=exempt` restores the old
exemption. Review stays exempt.

### Ungated heavy-run observations

`we:scripts/conveyor/heavy-run-ungated.mjs` classifies executable/argv positions and walks
parent PIDs; shell command text alone is not proof that a heavy child started. Its sample
counts are observations across time, not distinct invocations. Exercise the sampler with
`--ps-fixture` and a private `--state-root`; health-watch fixture ticks never append their
synthetic process observations. For the tick's append path, supply a fake `ps` executable
through a temporary `PATH`: sandboxed hosts can deny real `ps` with “Operation not permitted”.
The CLI records that failure as an error sample, which does not count toward a breach.

## Auto-repair round boundary

Reconcile permits the final review at the effective round cap; another fixer is refused at that cap.
Only generic fix exhaustion parks to `review:human`, independently of note-comment dedup.
`WE_REVIEW_ROUND_CAP` sets the positive integer base cap (default 5).
An operator can grant 1–5 extra rounds with
`node scripts/operations/run.mjs extend-rounds --pr=123 --repo=web-everything/web-everything --by=2 --actor=chalbert --channel=console --reason="Try two more rounds" --preview`.
Omit `--preview` to post the audited grant and verify its trusted count in the PR thread.
The grant must be posted under the operator's own GitHub credential: the operation refuses to post under any other
login, and a grant counts only when the comment's GitHub author is an operator and names a registered operator actor
(an automation-authored comment never counts, whatever its body says). Repo keys and slugs are equivalent.
Grants on one PR together add at most 10 rounds; a further grant is refused and the count is clamped.

### Card batch publication recovery

Batch publication shares admission's token lock. A seal journals each completed step and retains the
actual green `.lane-verify` receipt for the pinned head across lane release/reacquisition. A finished
or failed seal is archived before the active slot is replaced with its sequence seed; admission's
existing successor rule then allocates `seq + 1`. Keep real bare-origin coverage alongside transport
fakes: the former proves ref checks and rollover, while the latter pins park → hold-label ordering,
red verification, and each durable crash boundary. Health ticks only launch detached seal workers.

### Grouped build recovery

Grouped members have no worker run row of their own. Restart adoption must use the lead's
PID, session liveness or bound resume marker, using the single-card liveness classifier.
Only the lead resumes or settles that worker; the daemon's grouped retirement path owns
member cleanup. Probe real member claim files with a dead daemon PID and a live lead,
including session and resumed-worker evidence. Recovery carries the durable dispatch's
full member list through resumability, resume argv and wrapper publication; a missing
original dispatch record refuses publication. Member claim edits are wrapper-owned,
while unrelated card edits still refuse recovery. Test generated mixed numeric/hash
`Resolves` lines through the real resolution reader, retaining diff corroboration and
bornAs alias checks for hashes.

### Enqueue catch-up ordering

Catch-up children share `--listing-snapshot` within one round; the target is always re-read live. Replay
fresh, expired, foreign and malformed round files, and candidates missing labels or base `main`.
Queue eviction must use fresh, unfiltered rows even when candidates come from that round file.
The CLI regressions in `scripts/__tests__/merge-ai-prs.test.mjs` cover newly held manually queued PRs
with no follow-up record, omitted snapshot rows, reconciliation off, and failed eviction reads.


The enqueue catch-up regression must exercise spawned fast drains, not only the planner:
`duePending` can otherwise undo the selected priority order. Queue fill depth comes from
`mergeQueue.enqueueOnEvent.catchUp.maxQueued`, independently of `mergeDelivery.batchSize`.
First acceptance is the earliest structured accepted/clear-human comment across heads;
include a removal/restore replay, comment pagination, and the ready-time fallback.
Include an older PR with running checks ahead of a green PR at capacity one, and a window
that closes during the first wake read then reopens on a later interval. Skipped wakes must
allow later candidates to run; retained catch-up work reserves room in the next plan.
Confirmed drain gate skips and revalidation aborts also release room; successful enqueues
and ambiguous failures consume it. Give each fake child its actual target PR number.
Also cover a queue that fills while the window is closed and an unreadable next snapshot:
retained attempts must stay within the latest room, and cannot use a failed snapshot.

Catch-up concurrency tests use manually completed child processes to prove the cap while siblings
remain active, including concurrency 1. Re-read live queue depth/capacity before each start and
reserve room for active siblings; retain the round attempt budget for ambiguous outcomes.
Snapshot-first catch-up fixtures must model whether the fast-drain snapshot reader accepts the round file:
legacy concurrency contracts inject an already-published snapshot; writer tests hold it absent, publish during an active child,
and cover invalid/unreadable files and throwing checks keeping starts serial, plus failed/timed-out writers
releasing the next attempt. A published fixture must pass the real reader; released children must reuse it.
Clean-first applies within the same priority class and known-hold/recent-miss demotion group; test a BLOCKED P0 incident fix against an ordinary CLEAN PR at capacity one and retain every non-clean candidate.
Snapshot readiness and released-child reuse must require `defaultBranch`, as production does; a round file missing it keeps catch-up serial.
A batching deferral stops new starts but lets existing children finish their locked admission checks.
Probe busy scheduling from round completion with room and an unqueued runnable PR, and full-interval
scheduling with a full queue or backed-off work. Never start a second drain for an active PR; a
wake that arrives during its run stays pending until the run ends, unless that run verified the enqueue;
shutdown must kill every child and prevent further starts. Inject all GitHub reads in these tests.



## Referral rulings answering stand-downs

The ruling pass relays a later trusted operator referral ruling through the existing operator-answer
builder only when the current head has no pending, blocked or disputed findings and later operator rulings
cover every explicit `{runId, key}` subject in the stand-down's final trailer. The stand-down CLI accepts
`--finding-refs='[{"runId":"review run","key":"finding key"}]'` for a referral question; legacy markers and
non-finding questions require an explicit operator answer. The builder encodes these subjects as base64url
JSON, so quoted/free-text trailers cannot inject them. Multiple unresolved stand-downs also require an
explicit answer: the shared answer ceremony supersedes older questions as well as the named question.
Replay with real referral, ruling and stand-down
builders; verify comment-before-label order, retry after either write fails, fresh same-head findings,
head movement during the answer post, and auto-policy exclusion. The fixer brief's referral escalation
command must pass `--finding-refs`; check that producer/consumer contract directly. Legacy holds,
including the original #5246 marker, still require an explicit operator answer; do not infer subjects
from free text. Failed label writes recover only with a complete paged label-event history that
strictly predates the relay answer (equal-second timestamps are ambiguous). Re-read the head and
revalidate comments and label history after posting the answer and before editing labels. Keep
resolution rows under `rulingStandDown`, outside the fix dispatch count. NEEDS YOU lists outstanding
findings before the first ruling.
The queue routes needs-judgment questions to NEEDS YOU
by default; select `WE_REVIEW_STAND_DOWN_QUEUE_SECTION=stood-down` for legacy-layout fixtures.

### PR movement health job (card 335)

`health-pr-sweep` runs the deterministic PR sweep separately from health gh probes. The health tick only
queues, reattaches and consumes; the child writes `pr-sweep.json` beside health `state.json` and appends
one ET line to the handoff home's `pr-sweep.log`. The sweep never writes health `episodes` or `daemons`.
Its worker keeps synchronous session/log reads off the durable job's heartbeat loop. Reuse the health
job's detached prewarm and trash eviction paths: cold snapshots and npm installs must not block a tick.
The reused reconcile agent-reader graph needs npm dependencies (`js-yaml`, `markdown-it`).

Settings resolve through `cascadePolicy('prSweep')`: standard/platform defaults, `scripts/settings/pr-sweep.json`,
the health `config.json` `prSweep` block, then `WE_PR_SWEEP_*` env values (for example
`WE_PR_SWEEP_IDLE_MINUTES`, `WE_PR_SWEEP_DISPATCH_DIAGNOSIS`, and comma-separated `WE_PR_SWEEP_REPOS`).
Sources are logged and carried into the child report. Diagnosis defaults off and delegates exclusively to
`stuck-pr-watch.mjs sweep`; alerts use the existing checked desktop/quiet-hours gate.

A session owns a PR only while it is actively running: every listed `state`/`status` value is
`working`, `running` or `busy`, its pid probes alive, and its transcript (or its start) is newer than
`sessionActiveWithinMinutes` (default 30). Finished fixers are listed `idle`, `offline`, `blocked` or
`waiting`, so those and any unknown state never own a PR. A PR is `unknown` when a session named for it
is running and alive but its transcript cannot be read (a review job has none; this lasts at most
`stuckAfterMinutes` after the session starts), or when the agent listing could not read that session's
record. An `unknown` PR is never owned: its episode clock keeps running and it alerts after twice
`stuckAlertMinutes`, so a brief unreadable tick never alerts and a permanent one still does. Item
sessions (`conveyor-N`, `prepare-N`) and unnamed rows never make a PR `unknown`.

A failed owner read pauses stuck-alert episode updates, and so does a listing gap that names no session,
since a missing session is unknown, not gone. An incomplete operator queue also pauses them,
since operator-owned PRs cannot safely be distinguished, and preserves the previous NEEDS YOU set.
A complete first queue sample records the set without alerting. A PR move or head change resets its
unowned episode; a recovered owner clears it. Failed notification delivery leaves the episode/set due
for retry. Dry runs and fixture health ticks never dispatch the sweep against the host.

Sessions marked `hung`, `idleFinished`, `authExpired` or `selfReportedDone`, and sessions whose pid is dead
or unprobed, cannot refresh sweep ownership. Recent daemon evidence still counts. Replay the PR #5323 findings
with the `pr-sweep-unhealthy-owner-and-symlink-entry` soak break: successive dry sweeps must alert once
after the delay (including for idle, offline, blocked and waiting fixers), and the three CLI entry points
(`pr-sweep-job.mjs`, `pr-sweep.mjs`, `health-watch.mjs`) must execute when reached through a symlink.

Dispatch refusals from health memory or daemon logs are diagnostic signals, never ownership or progress
(including review-daemon's `not dispatched`, `no review dispatched` and failed-dispatch formats).
Log ownership requires a recognized work event (start, dispatch, applied action, or completed movement);
rankings, repeated notes, dry runs and unknown diagnostic wording cannot renew ownership.
The same soak break refreshes refusals on every sweep through 24 hours and requires exactly one stalled
alert. Qualified daemon references (`repo#number`, `repo PR #number`, and GitHub PR URLs) override the
clone's default repository; replay colliding PR numbers to catch cross-repository ownership attribution.

Use the `pr-sweep*.test.mjs` files in `scripts/conveyor/__tests__/` through the heavy-admission queue.
Inject every owner/queue/PR reader and every send/dispatch sink; the IO collector exposes separate
agent, health-state, clone-root, log-listing and bounded-tail seams. Never let a missing test seam fall
through to the host's live agents or daemon clones.

### Fix verification infrastructure retries

An await-verify `infra` verdict for a fix stays in the harness: it persists a same-head
retry before requesting verification, with `verify.infraRetry.maxAttempts` (3) and
`verify.infraRetry.backoffMinutes` (15) resolved through the policy cascade and logged
with their sources. No model wakes during backoff or an infrastructure retry. Green
uses the existing evidence/hand-back resume; a real red resumes the repair loop.
Exhaustion is logged once and retains the infrastructure wait for operator recovery;
it never creates a new fixer. Probe restart persistence, write failure, head movement,
and both terminal verdicts with the pass's injected ports.

Timeout-only fix reds under high host load wait for a quiet host before a same-head
reverify. `verify.loadRetry.maxAttempts` defaults to 3 through the policy cascade;
`WE_VERIFY_LOAD_RETRY_MAX_ATTEMPTS` supplies the environment override. Its counter
is persisted before requesting and does not consume ordinary retries. If that request
fails (or never runs), the old red is not a new verdict: the harness re-requests it under
the ordinary retry and infra-retry bounds and never escalates it.
While a load retry exists on the record, its sha is known red: a running or overdue
retry is never pushed early or handed back as a no-op. A deferral refreshes the
record's `requestedAt`, so the session reaper keeps the fixer exempt until the
deferral's own two-hour cap; after that the red ladder resumes it.
Missing per-test timeout evidence, assertions, truncated inventories, low load on first
observation, and exhaustion retain the normal red/escalation path. Inject `loadHigh`
to probe both transitions, write failure, and the unchanged no-push kinds.

`verify.gateCeiling` defaults to `load-scaled`, using rebuild smoke's bounded load/core
factor; `fixed` restores 30 minutes. `VERIFY_DISPATCH_TIMEOUT_MS` sets the base ceiling;
it never undercuts the announced gate budget plus its floor.
The gate job records the same resolved budget its supervisor used; admission waits
still consume only the separate queue ceiling. Reconcile probes bound PIDs each pass
and must discard a previous `pidAlive` value if the new probe is unknown.

### Operator repair round replay

Replay round-extension grants after an already over-cap thread, then a completed repair and the
review of its new head. Fix admission uses `< cap`; the owed review uses `<= cap`.
`fix.roundExtensionAnchor` defaults to `grant` (env `WE_FIX_ROUND_EXTENSION_ANCHOR`); `off`
retains additive caps. Each cap anchors to its own counter on the thread prefix before the grant;
never use the current durable count map as historical evidence. Open send-back allowances use
trusted fix-end comments after the latest open operator ceremony and `fix.operatorRulingExtraRounds`.
Set that allowance to zero in tests isolating the older `operatorFixBudget` mechanism.
An open send-back allowance must preserve the takeover gate predicate: a reviewed head with zero
open defects and an own-gate hold still goes through cap handling for its advisory or operator note.
Replay human, awaiting-base, stacked-base, review-gate and merge-gate holds alongside the allowance.

### Stand-down head lifetime

Terminal stand-downs hold on their recorded head. Reconcile and operator/health listings use the shared
`stand-down.mjs` head reader; legacy unbound comments lapse with later current-head commit evidence, never
from PR `updatedAt` (comments also update it). `fix.standDownHoldsAcrossHeads` defaults to false through
the standard → platform → tool → env cascade and logs its source. Replay both raw planner inputs and
queue listings; include same-head holds, abbreviated legacy Head markers and missing/older timestamps.

## Drain enqueue confirmation

Post-accept admission imports the review scheduler’s `redTeamOwedFor` and `redTeamEnabled` over
the exact repo/PR/head review payload; acceptance labels alone never establish an owed pass.
An owed pass waits for the trusted red-team result marker for the exact PR and live head. Replay both GraphQL `author.login` and REST `user.login` bot comments, plus untrusted
lookalikes. Persist red-team pending age and retry time per PR/head in queue state and preserve it
through follow-up writes. `drain.redTeamPendingBackoffSec` defaults to 300; a newly observed comment
can wake the head early. `drain.redTeamPendingMaxMin` defaults to 45; even during backoff, an accepted
head past that age must log a named health smell and recheck complete comments and run evidence.
Past the deadline the PR stays HELD: it never enqueues without a red-team result. `redTeam.deadlineAction`
(`requeue-then-hold` standard, or `hold`; env `WE_RED_TEAM_DEADLINE_ACTION`, source logged) decides whether a
missing pass is first re-requested once through an available review dispatch hook (its own full wait), then the
drain logs the hold and publishes one `red-team-deadline-held` needs-you note per repo/PR/head. A recorded or live
pass also holds with the note. Release needs a result on that head, a proven-identical carry, an operator ruling
through the red-team ruling path, or a card-only diff. The retired `drain.enqueueWhenRedTeamNeverScheduled` is
ignored; only the operator's env `WE_RED_TEAM_DEADLINE_ACTION=merge-without-result` with a named
`WE_RED_TEAM_DEADLINE_OVERRIDE_BY` enqueues without a result, logged on every use. Test restarts, head resets,
request-once (a refused or throwing hook is tried once per head, then holds), note dedupe and failed publication, policy provenance and comment-read backoff before the deadline. Review jobs publish head-bound running/finished evidence
in the shared operations sidecar. Store the host, PID namespace (where available) and process birth time with the pid: a live pid
with a different birth time is a reused process, not an active red team. An unavailable birth-time
probe preserves the conservative liveness result. Normalize the birth-time probe to UTC and the C
locale in both writer and reader. A running status from another host or PID namespace stays held
until its result arrives; a local pid probe cannot prove a remote process has crashed. Replay both
cases, plus old records without birth-time metadata and finished records. Also replay acceptance
with empty status and run stores: labels alone still do not schedule work (#5439/#5443). The
persisted accepting run must hold admission before the job's first running-status write. Missing
or pruned run evidence remains the explicit label-only boundary, rather than an invented accept.
A confirmed send-back finding still holds during the result-comment → gate-label race. Queue
admission must also read the exact combined comment emitted by verdict carry: gate markers,
the carried marker and producer prose, then the re-keyed advisory. Test the real review job's
carry path, CRLF, stale/foreign/untrusted markers and malformed or quoted layouts. An operator's
later `clear-human` ceremony on the same head releases findings handed over at the round cap;
an ordinary accept, restamp alone, superseded clearance or ruling before the finding does not.
Preserve a proven ruling through chains of identical-contribution carries. Both paginated comment
reads (admission and clearance dedupe) allow 256 MiB with a timeout; exercise a thread above
Node's default 1 MiB using a real child process, retaining the complete thread and clearance stamp.
Queue removal probes must observe `isInMergeQueue=false` after `dequeuePullRequest`, and replay the gate and
drain backstop to verify one mutation and one reason comment. Include a PR missing `ready-to-merge`
from the unfiltered open listing, without a durable follow-up entry. Discover membership once per
sweep through the shared batched merge-queue reader before revalidating any individual PR. Assert
one discovery call and zero per-PR reads for 150 non-queued rows, for each send-back label shape;
mixed listings must revalidate only queued rows. Failed or incomplete discovery (including more
than 100 entries) skips the sweep and retries next pass, without an expensive per-row fallback.
Manual queue entries also follow the existing label policy; membership alone never authorizes a
dequeue without fresh labels. Table-test every gate outcome: only `sent-back` invokes removal;
`round-cap` stays operator-owned under the current ruling. Both safeguards resolve through
the `drain` policy cascade and default on; test off switches without using the host's live GitHub IO.

Queue enqueue tests must distinguish mutation responses from membership reads: a returned entry is
followed by GraphQL `isInMergeQueue` plus the judged head. The installed `gh pr view --json` does not
expose `isInMergeQueue`; use `readMergeQueueState`, not an invented CLI field. GraphQL errors (including
“already queued”), null payloads and missing entries are failures. An already queued PR is recovered
only by observing membership at the pinned head before mutation. Clearance comments follow confirmed
membership, with trusted live comments plus the shared follow-up state's `clearanceHead` deduping retries.
Failure counts/backoff live in that same state file; preserve them during follow-up writes. Exercise false
membership, conflicting refusal, transient backoff across restarts, threshold provenance and stamp recovery
with injected IO, never a live enqueue.

### Builder cap and prepare cooldown

`build.maxOpenPrsCounts` defaults to `builder`; `all` restores the earlier open-PR
population. The policy cascade logs the effective value and source. Builder provenance
is an explicit `lane/<card><optional-attempt>-build-*` or `lane/<card><optional-attempt>-prepare-*` ref (including hash identities)
or the mechanical delivery wrapper's body signature. A generic lane ref, fixer, or
Codex author does not prove ownership. The REST producer and normalized planner input
must preserve `body`; the producer-contract test pins that path. Existing card-only
and accepted exclusions still apply; scope and freeze-label guards inspect every PR.

Before finalizing prepare picks, inspect the actual planned picks using
`recentMergedPrepare`, shared with `prepareLaunchRefusal`. Add recent merges to the
planner's prepare exclusions and re-plan the same tick so the next candidate gets the
slot. Inspect selected group members before finalizing groups, refilling groups after
cooldown skips. Share the same lookahead budget between leads and members; never scan
the entire grouping pool. Bound it to eight distinct cards (at most 32 listing calls), leaving
the shared tick budget available for launch guards. Log the elapsed minutes and PR number.
Picks outside that window still pass the final launch guard. Replay a merge 20 minutes
ago with one slot and a clean second candidate; include grouped members, hash aliases,
guard-off, and older merges in the touched suites. Use the production reader in a tick
with more than 50 held cards and late-ordered picks; assert the picks launch without
listing-budget refusals. Also cover consecutive merged picks and group members beyond
the lookahead limit, with uninspected replacements still passing final launch admission.

### Build dispatch launch lifetime and prepare discovery

Dispatch confirmation consumes the real `run.mjs --json` envelope, not a synthetic full run. The
dispatch-lane envelope includes persisted effect receipts (`key`, `type`, `status`, `handle`, `error`);
an in-flight key alone does not prove a launch. Keep the serializer → daemon parser regression in
`build-dispatch-non-blocking-launch.test.mjs`. Live 2026-10-17, #4413/#4415 workers had PID receipts,
but the CLI omitted effects, making the primary confirmation falsely fail before live-session rescue.
The launch timeout was not involved. Both cards were real WE prevention stories scoped to lease-reaper tests.

Persist detached build launch failures before planning another launch in the same tick. Count unconfirmed
launches by card and launch base (the dispatch checkout HEAD, carried in the pending record); unknown
bases share a conservative bucket. At `build.unconfirmedLaunchMax` (2), hold for
`build.unconfirmedCooldownMin` (120) and expose a durable needs-you row with the card, base and last
redacted evidence. Both leaves use standard → platform `build` → tool `build` → environment
(`WE_BUILD_UNCONFIRMED_LAUNCH_MAX`, `WE_BUILD_UNCONFIRMED_COOLDOWN_MIN`), with source logging.
Replay two unconfirmed launches through detached settlement, restart, cooldown expiry and changed bases.
Attempt exhaustion takes precedence over the unconfirmed cooldown: replay mixed failures with the last
unconfirmed launch reaching the attempt cap, then verify the hold survives cooldown expiry until re-arm.
Guard the shared CLI/HTTP `outcomePayload` with secret-bearing dispatch error and handle fixtures;
new receipt fields require explicit payload assertions. Exercise raw producer envelopes too, since the
daemon parser must scrub effect errors and verdict reasons independently. Detached settlement must
redact stdout/stderr before truncating excerpts and attaching them to tick failure reasons. Decode
JSON string values before scrubbing; omit undecodable structured excerpts so escaped credentials
cannot return through the parse-error fallback.

Launch admission and launch confirmation do not prove delivery. Retain the build failure ledger across
both, including daemon restarts; clear it only after observing a delivering PR. Before releasing an
orphan claim, persist its failure so a failed ledger write keeps the claim. Regress the #4413 shape:
pending launch → confirmed run → dead worker with no delivery → backed-off retry → exhausted attempts.
Validate a build card against the fetched WE origin/main backlog before acquiring its claim; missing
identities are permanent card refusals, while an unavailable Git read remains a retryable observation:
the clone-wide `card-lookup-unavailable` code, never charged to the card's retry budget. Because history
outlives a launch, late-launch (quick-schedule) attempts are counted apart from real failures, and the
orphan pass keys its failure on the dead claim so a retried release never charges it twice. The ledger
keeps every key charged to a card, not only the last: orphan and fail-group records interleave every
tick while a release throws, and each must still dedupe its own attempt. Both key a dispatch on its run
row's start time (`dispatch:`), so the two paths charging one dead dispatch in one tick charge it once.
A run row can be unreadable on one pass and back on the next, so orphan adoption passes the claim
(`orphan:`) and the row as aliases of one attempt: any charged alias dedupes, and the new aliases join it.
Group member claims (`member:`) are aliases on both paths too: orphan adoption can release the lead claim
before the fail-group pass looks, but the member claims survive.

Prepare discovery searches each card's current lane identity, bornAs lane identity and title, then
unions the complete results. The title is searched under both ids: a batch published before numbering
names only the bornAs id, and its `lane/prepare-batch-<lead>-<n>` branch matches no per-id head search. Never use an unfiltered repository PR listing as the launch guard's proof
of absence. Cache component failures for the tick as well as successes. The prepare policy leaf
`maxPrListingCallsPerTick` defaults to 128, resolves through standard/platform/tool/env, and logs its
source; `WE_PREPARE_MAX_PR_LISTING_CALLS_PER_TICK` overrides it. Prefetch and lazy readers share the
same budget, including failed commands. A component at its result cap or a spent budget refuses only
that card. Test with over 500 unrelated PRs, all three identity forms, concurrency, repeated reads and
budget exhaustion. GitHub calls use the shared throttle in both synchronous and asynchronous paths.

### Nightly coroner health job

`nightly-coroner` is a detached health-watch job, independent of chat sessions and accounts.
`coroner.nightly.at` defaults to `22:17` in `America/New_York`; `coroner.nightly.enabled` defaults true.
Both resolve through standard → platform `coroner.nightly` → `scripts/settings/coroner.json`
(and health `config.json`'s `coroner.nightly`) → `WE_CORONER_NIGHTLY_AT` / `WE_CORONER_NIGHTLY_ENABLED`.
The health log records each effective value and source. Fixture and dry-run ticks never enqueue it.

A stable `nightly-coroner-YYYY-MM-DD` job ID and retained daily records enforce one job per ET night
without depending on health `state.json`. The next live tick catches up the most recent due night,
including before tonight's deadline after a restart; multiple missed nights coalesce into one extraction.
`coroner.nightly.laneWaitMs` defaults to 600000 and is passed to lane-pool's normal `--wait-ms`.
`attempts` defaults to 3; the daemon retries the whole run with exponential backoff starting at
`retryBackoffMin` (10 minutes). `deadlineEt` defaults to `03:30` on the following ET calendar date;
no attempts launch after that deadline, including late catch-up.
`runTimeoutMin` (default 30) caps each extractor CLI run; a run past it is killed and the attempt fails. DST uses New York wall time:
nonexistent deadlines expire at the first valid instant after the spring-forward gap; ambiguous
deadlines use the first occurrence. Pin ordinary, gap (multiple configured minutes), and repeated
wall times to explicit UTC instants in the named deadline tests.
Exhaustion or a missed deadline emits a deduplicated needs-you event and the `nightly-coroner-failed`
health smell, naming the job, last error and attempts. `alertAfterProbeFailures` (default 3) also
alerts on consecutive `nightlyCoronerJob` probe errors, including exceptions before a record exists.
This smell notifies in shadow mode. A successful probe resets the streak.
Only the currently due night's job contributes to `alerts` and `failures`; retained failed nights
remain historical ledger entries and feed events. Advancing to the next night clears their health
episodes. A terminal job failure does not count as a supervisor probe error or emit a second probe
failure event. Test this through the real job ledger and health tick, across a failed then successful
night and repeated later ticks; the `nightly-coroner-retained-failure` soak break preserves the incident.
Failure feed fields are scrubbed, sanitized and bounded before append; test the raw line with a
credential-shaped token, oversized text, line separators and bidi controls. Every configurable
behavior needs a valid nondefault value test asserting its observable effect, alongside fallback
tests. The named lane-wait and retry-backoff tests pin exact arguments and persisted retry times;
the fresh late-catch-up test asserts zero launches and lane acquisitions plus a deadline alert.
For alerts sourced from any persistent ledger, define and test when the active alert clears.
The next night's extraction still starts at the last successfully published cursor; retries recover
an existing report through its receipt rather than extracting twice. Never prune daily job records without preserving the once-per-night ledger.

The child leases a lane via the lane-pool CLI, runs its `coroner-extract.mjs` (which imports
`coroner-rounds.mjs`) with explicit `--since`/`--until`, `--json`, `--no-save`, and releases the lane in
`finally`. If present, `coroner-false-findings.mjs` is invoked with the same window and `--json`.
Both CLIs must declare every option in `coronerExtractorArgs`; a contract test runs that exact argv
through both real parsers, so the job and the scripts cannot drift.
Resolve both extractor filenames to physical paths before invoking Node: CLI entry guards may
compare argv with Node's canonical module URL, so a symlinked lane or script can otherwise exit
successfully without output. The `nightly-coroner-symlinked-lane` soak break exercises both CLIs
through real subprocesses, including report publication, lane release, and receipt recovery.
Extraction fixtures must inject `sweep` alongside `acquire` and `release` so orphan-lease cleanup
cannot invoke the real lane pool or be counted as an extractor subprocess.
The first window is 24 hours; subsequent windows begin at `nightly-coroner-cursor.json`'s `lastEnd`
beside health `state.json`. Cursor writes are atomic and follow atomic publication of the dated
`coroner-YYYY-MM-DD.md` in `handoffHome()`. The report carries a recovery receipt, so direct re-entry
can recover publication without extracting again. One `coroner-ready` line is appended to the existing
needs-you feed (honoring `WE_NEEDS_YOU_FEED`). No Claude session or judgment step is launched.

Run `nightly-coroner-*.test.mjs` under `scripts/conveyor/__tests__/` through heavy admission.
Cover ET boundaries and DST, persisted job adoption/catch-up, source logging, cursor continuity,
publication deduplication, real isolated extraction, and release without cursor advance on failure.

## Automated repair hand-offs

`review-set-label` and the red-team gate signal the local fix daemon after a successful
send-back. CI lifecycle/status writers use the same `scripts/lib/fix-handoff.mjs` wake
path after their existing classification; they do not classify failures a second time.
The mailbox survives signals during a tick; one-second file polling interrupts the plain
sleep without consuming native filesystem watchers, and the optional webhook sleep also checks the mailbox. `WE_FIX_HANDOFF_DIR`
provides an isolated mailbox for tests. A wake only schedules a normal pass; claims,
scope, host admission and attempt budgets remain authoritative.

Pinned plain re-arm fixtures must exercise the partial state between the label swap and
the durable marker: three failed comment attempts restore the pre-swap labels, while a
pending PR resumes by posting only its missing marker. Inject `rearmRetrySleep` to avoid
real delays. Assert head checks on comment retries and rollback, trusted verdict-bound
coverage in thread order (including the same timestamp second), and round counts after
rollback and successful retry. A rollback failure must name the unmarked pending state.
Compensating label writes must also revalidate the complete trusted review evidence
and the review/readiness labels created by the swap. Exercise a same-head human
clearance on the third failed comment attempt, a newer or edited verdict with labels
still pending, changed holds/readiness, and unreadable state. Refuse compensation
when superseded; preserve unrelated labels and ignore untrusted verdict claims.
The `pinned-rearm-orphan-marker` soak replay retains one provider's PR state across
exhausted HTTP 503 retries, successful or failed rollback, and subsequent retries.
Assert that failed rollback resumes with only a marker write, a completed retry writes
nothing further even within the verdict's timestamp second, and rollback spends no
repair round or bypasses the orphan redispatch cap.

The shared policy cascade resolves `fix.sendBackReservedSlots` (standard 1),
`fix.ciMissingAfterPushMin` (standard 10), and `drain.mergeableUnknownRepollSec`
(standard 20), independently through platform preferences, declared tool settings and
`WE_FIX_SEND_BACK_RESERVED_SLOTS`, `WE_FIX_CI_MISSING_AFTER_PUSH_MIN`, and
`WE_DRAIN_MERGEABLE_UNKNOWN_REPOLL_SEC`. The cascade logs the value and source in
daemons. Ordinary repairs cannot consume reserved slots, even after memory pressure
reduces the effective cap; a send-back still needs host admission.

The fixer pusher ensures `checking` and `status:awaiting-ci` exist before marking its new
head with them. Test an initially empty repository label catalog and a same-head retry;
`gh pr edit --add-label` refuses labels that have not been created. The existing
`ci-red-recovery-watch` missing-run pass re-requests absent CI after the configured
age (using a recorded fixer push time when available), retaining its conflict, claim, head and retry-budget guards. The drain re-reads
UNKNOWN listings before collecting head-bound context and also revalidates before
merging, waiting for the configured delay at most three times per read stage.
Before listing re-polls, a bounded REST GET trigger requests mergeability computation for up to ten unknown or empty candidates without changing their facts or classification.
Hermetic drain CLI fixtures with synthetic UNKNOWN reads pin
`WE_DRAIN_MERGEABLE_UNKNOWN_REPOLL_SEC=0` while retaining the retry count and
merge/hold assertions. Several read stages can otherwise exhaust a child-process
deadline with production waits alone. Verify production delay defaults separately
in the retry helper tests.

### Overlay dispatch launch timeouts

The real overlay dispatch smoke keeps its five-minute budget per attempt. Resolve
`overlaySmoke.dispatchLaunchRetries` through the policy cascade (default 1, allowed 0–1;
`WE_OVERLAY_DISPATCH_LAUNCH_RETRIES` overrides it) and log its source. Retry only a timeout
with no marker file, completion record, Claude session file, or transcript. Use a fresh
scratch store and session ID, retain both attempts' diagnostics, and report
“retried after launch timeout” on recovery. Assertion failures never retry.
The smoke opts into wrapper stderr capture and first-byte timing; missing output is
represented by `firstOutputMs: null`, not zero. Failure alerts retain the wrapper PID,
liveness at timeout, launch time, session/transcript presence, the error class and the path of
the 0600 file holding the last 30 stderr lines; the wrapper's raw capture is removed after each
attempt (see *Daemon entry boot smoke* above).
Exercise the launch with injected processes and isolated homes; wrapper output capture
also has a real Node-child probe in `worker-wrapper.test.mjs`. Run these suites through
`node scripts/readiness/heavy-admission.mjs run -- npx vitest run <files>`.

## Referral re-checks on the live head

Unpromoted Carbon must retain prior unresolved referrals through both the mandatory-referral sink and the acceptance gate, like an unset Gemini cap. Keep default-path fixtures alongside promoted variants and assert that no settlement or audited retirement was written.

`review.recheckCarriedReferrals` and `review.autoPolicyRespectsNotReal` default true in
`scripts/review-settings.json`, with standard → platform → tool → environment resolution and source diagnostics.
Historical referrals persist a `recheck` provenance marker and go through the existing mandatory review against the pinned live net diff;
changed or unavailable citations require re-check, never an inherited block. The reviewer must
check the condition asserted in the finding, including function replacements, resolved settings
and completed card splits or negative controls. Unchanged citation bytes alone do not prove a defect.
Auto-policy respects authenticated operator and counted reviewer not-real decisions across heads,
including exact claim copies with an empty or `(no file)` citation. Only proven changes at the
original citation permit another automatic block; unavailable comparison evidence refuses the write.
An interrupted re-check stays review-owned; auto-policy cannot replace its missing reviewer answer.
This protection is narrower than gate clearance: a policy skip never accepts a PR.

## False-finding coroner pass

`coroner-false-findings.mjs` reads PRs updated in the window (including older and closed PRs),
complete comment threads through the shared reader, and the shadow agreement store. It never advances
`WE_CORONER_STATE`; run it before the main extractor when using `--since=last`.
`coroner-extract` also includes it as `errorRates.falseFindings`, feeding daily `perf-snapshot` counts.
`WE_CORONER_NO_FALSE_FINDINGS=1` skips that census in the main extractor.

Confirm or override each rule guess using the ruling reason, the red-team Re-check, and a bounded
live-head probe when needed. Recorded `--cause` on `record-referral-ruling --ruling=not-real` takes
precedence; the writer also preserves the finding lens. Allowed causes are `diff-only-recheck`,
`stale-head-reraise`, `auto-policy-over-not-real`, `card-only-probe`, `config-prose`, `test-nit`, and `other`.
A repeated not-real on another head is a stale hint, not proof the newer finding is false for the same reason.
Report code and card-only separately and keep unknown PR types visible when file reads fail.

Counts describe source events, not unique defects: a fixer stand-down can overlap a ruling.
Unmatched agy findings are separately **unconfirmed**, never proven false by non-agreement alone.
Capped PR discovery and failed reads are explicit; do not present such a census as exhaustive or infer
false-findings / total-findings percentages without a matching denominator.
For each confirmed cause, name a prevention, rank by frequency and mark NEW or COVERED-BY using the
coroner's existing held-card checks. Daily summaries carry cause/lens/seat/PR-type counts plus the
separate shadow count and read completeness.

### Build completion safeguards

Builder, fixer and Codex briefs quote `reviewer-expectations.md` inside a data fence (it is derived
from untrusted PR and CI text). The coroner proposes its concrete examples from recurring findings by PR. `scripts/settings/build.json` overrides the platform's `build` block:
`finalGate` defaults to `full` (whole unit tier plus standards through heavy admission), with `related`
and `none` escape settings. `finalGateStandards` defaults to `always`: non-full gates keep related-test
selection but run standards on every diff, including code-only and card-only changes (scoped where safe),
and disable the local card-only skip, including since-last-green selection. Set it to `selected` to retain
`verify-settings.json` standards selection and card-only skipping. `full` is unchanged by this setting.
`node scripts/verify-lane.mjs --dry-run` prints the default command, reasons and standards decision without
running a gate or writing markers. `selfReview.enabled` defaults true and `selfReview.maxRounds` defaults 2
(0–10). `reviewerExpectations.enabled` defaults true. Sources use the shared policy-cascade formatter.
Environment overrides are `WE_BUILD_FINAL_GATE`, `WE_BUILD_FINAL_GATE_STANDARDS`, `WE_BUILD_SELF_REVIEW_ENABLED`,
`WE_BUILD_SELF_REVIEW_MAX_ROUNDS`, and `WE_BUILD_REVIEWER_EXPECTATIONS_ENABLED`.

The verify cache checks both the requested command (`suites`) and the executed command (`executedGate`).
A child's standards policy can change the execution plan while keeping the requester's stamp. An earlier
green cannot replace that changed plan; legacy markers without `executedGate` require one fresh run.

A green build gets one cheap correctness/security review of its net diff. Each repair resumes the
original builder and re-runs the gate; at most `maxRounds` repairs occur, with a final observation
and remaining notes carried into the PR body. The cheap self-check opens to independent review,
never directly to acceptance. An unavailable review or red repair gate stops publication; neither is a clear verdict. Disabling self-review keeps the existing
conveyor converge path; Codex skips the extra review. `finalGate=none` keeps Codex ungated and
leaves conveyor's existing verification selection in place; `related` requests diff selection.
Codex `--ephemeral` requires self-review disabled, since an ephemeral builder cannot be resumed.
Every `reviewBuildDiff` reviewer invocation explicitly requests `SELF_REVIEW_EFFORT = 'medium'`.
It preserves routed model selection and the default 30-minute parent timeout, with no explicit model
or timeout override. Reviewer tasks remain read-only and ephemeral. `build-safeguards.test.mjs`
pins this with **self-review effort policy is literal medium** and **self-review adapter requests
policy effort and preserves reviewer options**. Live proof captures the spawned model, medium effort,
`--ephemeral`, successful process completion and returned verdict; ephemeral reviews have no persisted rollout.
The self-review adapter accepts at most 512 KiB of UTF-8 diff text. An oversized diff skips the
cheap review and repairs, then opens with an explicit incomplete-review note requiring human
review of the full diff. It is never reported as clear. Unknown input and failed reviewers still
stop publication. `build-safeguards.test.mjs` covers oversized ASCII and multibyte diffs, the exact
byte boundary, and **rejects nonzero reviewer exit with clear findings** / **rejects timed-out
reviewer with clear findings**. The unit gate includes these deterministic adapter tests.
Codex repairs reuse the fresh run's routed model, effort, sandbox, cwd, writable roots, network and
temporary-directory configuration. JSONL logs append across repairs; completion reports include
all turns and the latest final message. **uses full by default and resumes the original builder
within the cap** defends the production wiring, and **builds fresh and resumed argv with identical
routed configuration and directory grants** pins configuration parity.

The delivery wrapper's publication guarantees are defended where it publishes: **opens no PR and
settles a failure when the self-review is unavailable** / **…when the repair gate is red**. A diff
that overflows the bounded read gets the same incomplete-review note as an oversized one (**publishes
the incomplete note when the net diff overflows the bounded read, and reads it hardened**). The
builder can write its lane's git config, so every self-review diff read uses the shared lane pins
(`lane-git-hardening.mjs`) with external diff drivers and textconv off (**never runs a
builder-planted external diff, textconv or fsmonitor command**). A clean filter cannot be switched
off, so Codex's worktree read refuses a checkout that defines one (**refuses a checkout that defines
a filter driver before any worktree read runs it**). The reviewer verdict may be bare or in exactly
one fenced block, with prose around either; anything else is invalid, including a second `findings`
object outside the chosen fence (**rejects mixed fenced and unfenced verdicts** and its variants).
Notes reach the PR body as a
code block, with `<`, `>`, `@`, `#`, `GH-` and `://` swapped for look-alikes: no links, images,
issue references, mentions or machine markers. A blank or malformed `WE_BUILD_*` value is unset and
never turns a safeguard off (**%s=%j keeps the standard default**). With default settings a
Claude-executed delivery self-reviews once instead of running converge and parks `review:pending`
(**with default build settings, a Claude-executed delivery self-reviews once, skips converge and parks
review:pending**). That park replaces only the label-on-green fallthrough: a label the escalation score
asks for still wins (**with self-review on, %s parks at least as strictly as without it**), and an
incomplete self-review parks `review:human`. Codex repair-turn failures and a red repair gate reject the
build (**a real codexDirectTask rejects when %s**). A review run never self-reviews, resumes or gates itself (**a review run never
self-reviews, resumes or gates itself**).

`finalGate` changes the default of every `verify-lane.mjs` mode, including `request` and the
dispatched verify child, so a lane's marker means the same gate however it was requested. Only
`full` replaces the default selection; an explicit `--gate` always wins (**finalGate=%s runs the
whole unit tier only when full**). The full gate is still the default gate: its clean green feeds the
green ledger and the marker keeps the diff's changed files (**a default verify under finalGate=full
records the green ledger and the changed files**). Codex resolves its gate from the same policy
(**a real codexDirectTask with WE_BUILD_FINAL_GATE %s runs the policy gate**); `full` and `related`
need `scripts/verify-lane.mjs`, so a sibling-repo `--dir` without it gets the named failed outcome
`gate-unavailable` (**%s gate in a checkout without verify-lane is a named unavailable failure**),
refused before any Codex spend (**refuses --gate=%s in a checkout without verify-lane before any Codex
spend**), and must pass `--gate=standards` or `--gate=none`; a plateau-app worker brief does that
itself. A dispatched verify child also recognizes a default gate the requester stamped under the
other `finalGate` (**a child under finalGate=%2$s recognizes a default gate stamped under %1$s**). Briefs that append the checklist (fix, ci-heal, the dispatch
tick, the delivery v2 brief and its resume prompts, Codex) do it through `appendBuildRequirements`,
which appends it once and never to a brief that already has it (**brief composers carry the
checklist exactly once**); `worker-brief.mjs` places it inside its own template. Codex callers opt out of self-review with
`--no-self-review` (or `selfReview: false`). With `--json`, a completed run exits 0 and the report
carries its result, so machine callers keep their contract; text mode exits 1 on a failed run or red
gate.

### Review seat timing

Review-pr run records retain `seatTimings` per attempt: seat, lens, provider, model,
ISO `startedAt`/`finishedAt`, verdict and findingsCount. Parallel seats persist at launch
and settlement, before declared-order reduction; retries retain separate start instants.
Extra-seat groups share their model call's instants. The speculative red team retains its
model call times through finish/discard, excluding sink wait and the subsequent re-check.
A cancelled call has no observed finish. `node scripts/operations/review-seat-timing.mjs`
reads the existing runs folder without migration or writes; `OPERATION_RUNS_DIR` overrides
it. `--since=<iso>` selects runs by earliest seat start. Incomplete runs are shown but
excluded from median, nearest-rank p90 and the >5-minute early-change share denominator.
Legacy runs without seat observations are omitted; absent times are never reconstructed.

### Scope-only prepare re-validation

The builder may send an individually dispatched `prepare-stale` card through a light
re-validation before full preparation, only when the hold says scope changed (age
holds still require full preparation). `prepare.lightRevalidate` defaults to true;
`prepare.lightRevalidateMaxDiffLines` defaults to 400. Both use the prepare policy
cascade and source logger, with `WE_PREPARE_LIGHT_REVALIDATE` and
`WE_PREPARE_LIGHT_REVALIDATE_MAX_DIFF_LINES` environment overrides.

The prepare runner supplies the existing card sections and the scope diff from
`preparedAgainstSha` to the pinned main base to Codex sol at low effort. The worker
must return JSON `{ "verdict": "still-valid" | "needs-reprepare", "reason": "one line" }`
and leave the checkout unchanged. Only `still-valid` allows the runner to append
`revalidated: <reason>` and refresh the sanctioned stamp. Missing evidence, invalid
answers, disabled policy, and diffs above the cap use full preparation. A worker
that changes files, HEAD, or hooks is refused. The worker runs in Codex's `--review`
read-only sandbox with no network; that sandbox is the guard for edits deep inside
collapsed ignored directories such as node_modules. As a second check, a fingerprint of
the gitignored entries git lists (content for files up to 1 MiB, mode/size/mtime for
collapsed directories, so only adding or removing a direct child shows there) is
compared after the run. A change escalates for a human because a discard does not
restore ignored files.
Re-stamps use the existing verified
card-only prepare PR lane; the builder waits for the stamp to land on main before
building. Light candidates are excluded from grouped prepares so each verdict
covers exactly the card and diff inspected. No direct write to main is permitted.

Regression coverage must pair dispatch eligibility with age-stale and policy-disabled
false cases, and exercise light candidates in both group-lead and group-member positions.
Drive each read-only refusal guard independently (card text, HEAD, hooks, ignored files, and numstat),
asserting discard and no stamp, commit, or PR. A failed stamp after `still-valid` must
retry full preparation with the original dispatched provider, model, and effort; the
result's scorecard and PR attribution follow whichever worker completed preparation.
The light worker bypasses the router, so it applies the router's admission itself: a
critical miss on its exact provider/model/prepare triple, an active provider quota hold,
or an unreadable trial history skips it for full preparation by the dispatched worker.
Prompt evidence uses the shared `fenceUntrusted` helper and `FENCED_DATA_RULE`; test
closing-tag injection in both the card and diff, including mixed case and whitespace.

## Drain CI pre-stage

The drain caches non-CI gate dispositions for accepted pending heads carrying `ready-to-merge` in coordination storage,
bound to repo, PR and head. Green check events may consume this preparation before listing;
head, label, body/base changes and TTL expiry require the full fast drain. So do the live fields the full
classifier reads that move no cached signature: a `CHANGES_REQUESTED`/`REVIEW_REQUIRED` review decision,
`mergeable` other than `MERGEABLE`, and a merge state other than `CLEAN`, `UNSTABLE` or `BLOCKED`. The required
set is GitHub's queue-required checks plus the drain's own `--check` (`prestageRequiredChecks`): a failed selected
check is never prepared, and the green event re-checks the `--check` it was invoked with. It reads that check
through the same full read as the listing (`resolveRequiredCheck`, past gh's 100-context rollup cap); a failed
full read falls back. Every required
context needs its own successful row before enqueue; missing, pending, cancelled and red
contexts never authorize enqueue. A newly failed optional CodeQL check also vetoes admission when
`drainBlocksOnCodeQL` is enabled. Red-team evidence and the complete comment thread are re-read at enqueue;
the cache never substitutes for live release-label or red-team authorization. `checking` alone is ineligible,
including at the event wake boundary. Cached admission also reads the live fix claim before admission and
again inside the locked enqueue callback: a claim acquired while waiting for the lock must still veto enqueue.
`enqueuePrestage` owns that in-lock re-read (`fixClaimHeld`), the cascade's pre-landing steps (`beforeEnqueue`:
the review-coverage notice and the stacked-PR retarget) and the post-enqueue ledger facts (`recordLanded`,
the same recorder the cascade calls after a confirmed enqueue: exemption, restamp, drain-hold release); it
refuses the shortcut when any of them is not wired.
Check-event marks lack required-context identity and head SHA: preserve pending wakes on non-success marks,
then let the live required-check read drop red preparation. Coupled candidates, manifest-carrying heads and branches requiring preparation
keep the full cascade. Keep pre-stage tests separate from ordinary classification tests:
preparation may evaluate the remaining gates while CI is pending, but must leave the real
merge cascade before any enqueue. Regression home: `scripts/lib/__tests__/drain-prestage.test.mjs`.

Pre-stage regression contracts (PR #5480): every enqueue entry point must cover throwing mutations
(including required-workflow, conflict and unreadable-state failures). A shortcut refusal drops its cache
and falls back without installing backoff that hides the error from ordinary cascade recovery. Keep
table-driven coverage of every GitHub check conclusion at the `enqueuePrestage` boundary (not only at
preparation), missing release labels, evidence added after
preparation, optional CodeQL failures, coupled candidates and branch preparation. Include claims acquired
after preparation, unreadable claim readers, and exceptions propagated through an async lock. The CLI fixture must
assert pending manifest candidates cause no head writes or review writes, including a stale acceptance.
The provisional `merge` disposition is used only to evaluate gates: collision healing, manifest rebuilding,
review-label provisioning, clearance carry, baseline/ledger writes, parking and skip comments must suppress
writes for `prestagePendingCi`; the actual merge set excludes these candidates.

Source-contract tests for review writes must follow `candidateDryRun` and assert that it includes both
`DRY_RUN` and `prestagePendingCi`. Queue fixtures must record membership only after a successful enqueue
response; recording a refused mutation as queued masks the ordinary recovery attempt with an idempotent success.

Prevention follow-up owed by this review: add an enqueue-call lint that recognizes both enclosing
try/catch and callbacks protected by `enqueuePrestage`. It must flag unprotected `mergeStrategy.enqueue`
calls without treating the protected callback as an uncaught call. The throwing-entry-point regression
contracts above are the immediate guard; the repository-wide lint remains separate tooling work.

The green-event shortcut must honor the full drain's resolved `--repos` / `--this-repo`
selection and exact `--label` / `--base` filters before consuming preparation. The listing and the
shortcut share one selection predicate (`operatorSelects`), so a new filter cannot reach only one path.
CLI regressions must pair excluded scopes (WE#42 under `--repos=frontier-ui/frontierui`, including the short
repo alias, cached main preparation under `--this-repo --base=release`, and cached `ready-to-merge`
preparation under `--label=other`) with matching scopes that still enqueue without listing. Excluded
repo/label/base scopes preserve preparation. A green mark that arrives while its PR's fast drain runs
must wake it again after that run (`enqueue-on-event.test.mjs`, "pre-staged green events").

## Review scratch disk retention

An eligible review juror (its tools include `Bash`, its `probeRepo` exactly matches
`CONSTELLATION_REPOS.we.slug`, and `probePr` is an integer from 100 to 999999) gets one
`/private/tmp/rev<PR>.<random>` probe directory per `judgeSpawn` call, reused across retries.
After input and lane validation, successful allocation redirects `TMPDIR`, `TMP` and `TEMP`
and appends `PROBE_DIR_RULE` to the mandate; `.we-probe.json` records run, lens, PR, repo,
session and creation time (absent run/lens are explicit nulls). Allocation failure or
ineligibility preserves the existing environment and mandate; attribution-write failure
retains the directory and redirect with a run-identifying diagnostic. When the review has
ended, after its last attempt and however it ended, it removes the two copies it made there,
`tree` and `tree2`, and nothing else. In any doubt both stay: the process and open-file listings
(`ps`, `lsof`) must be whole, every process of this user must have a readable working folder,
and none may work in the directory, hold a file under it or carry it as `TEMP`. A process of
this user that runs as another one (a terminal's `login`) counts only if it started after the
review did. Folders are compared by inode and device. Each copy is moved into a private folder
beside the directory, checked to be the same folder, and then removed. The clean-up never changes
the review's result, and the result waits at most 30 seconds for it. A process that sits
elsewhere, holds nothing there and shows no environment (a macOS system program) is not seen.
The directory itself stays, with its marker, logs and probes: the review process never deletes it
or registers it for exit/signal cleanup; that belongs only to the tmp-hygiene sweeper, after its
separate holder-detection and activation gate. A review process that is killed leaves its copies.

**One tree for planted errors.** A reviewer of a web-everything PR that has a shell and a scratch folder runs all its planted errors one at a time in one active tree, counts a result only when that tree passed a check against its own saved clean state at the pinned head commit before the error was planted, and may replace a tree that cannot be put back exactly once; it stops planting errors only when the replacement cannot be put back either. The active tree is `$TMPDIR/tree`, or `$TMPDIR/tree2` once that exists; each has its own saved state, `tree.clean` or `tree2.clean`. The only setup difference allowed is a link named `node_modules`, saved with its target. A tree left by an earlier attempt without a saved state cannot be used. The commands are in `PROBE_TREE_SCRIPT` in `scripts/lib/judge-spawn.mjs`, and `probe.log` in the scratch folder records each start, end and check.

Every audit-log append must succeed before a command is accepted or announces `CLEAN` or
`TESTS ENDED`; an append failure refuses with exit 97. Repair logging, then use `back` to
recover and repeat the affected run; an unrecorded start or end never counts. `end` accepts
only exit codes 0 and 1, the two that finished tests give. Every other code means that the tests
did not run to their end: 75, 124 and 125 from the heavy-admission queue, 126 and 127 from the shell,
128 and more for a stopped runner. Return with `back` and repeat the error. Of two starts at the
same moment at most one is accepted. All commands hold the same scratch-local `probe.lock`
from before reading the audit log until their final append, so a racing check cannot authorize
a second run. Lock contention refuses immediately; after a crash, confirm the old helper has
stopped before removing its stale lock. Missing, empty or unreadable logs refuse all commands
after a saved state exists, including `back` and saving a replacement tree: restore the complete
audit history before continuing. The hermetic `failed audit-log writes
refuse every command without accepting a result` and `end refuses real runner-launch
failures without counting the error` tests in `judge-spawn-probe-dir.test.mjs` cover these
closed paths. The saved clean state records ignored directory entries, file and directory
permissions, file content hashes and symlink targets without following links. Added, deleted or
changed ignored content, or a changed permission on it, is a leftover (`back` does not restore
it), including retargeted dependency links under both `node_modules/` and `node_modules` ignore
rules. The named ignored-content, ignored executable-mode, lost-log and check/start race
regressions exercise the real prompt script; one of them starts a run just before the lock is
taken, and its mutation row moves the log read above the lock. Anywhere in the tree outside
`.git`, the saved state also lists empty folders, folders without owner read, write and execute,
and files without owner read and write, because `git status` shows none of them. Not covered:
access lists, extended attributes, modification times, git settings or index flags that hide a
change, the contents of `.git`, and files behind the `node_modules` link. Each refusal line in `PROBE_TREE_SCRIPT` must have a mutation row that makes a named
guarantee fail; the test suite checks that the mapping covers every refusal line.

**A reviewer's copy shares its disk space.** `scripts/review-copy.mjs` fills an empty `git clone --shared` from the review lane: files with the same
content id are block clones (APFS copy-on-write), git hashes every one of them in the copy against the head commit and writes
those that differ, so a changed lane never changes what is judged. If block clones fail, git writes the files in full and the
last line says `IN FULL`; `judge-spawn` repeats each such line in the output of the review run. A reviewer needs
nothing from GitHub: the lane already holds the pinned head. The tool overwrites and removes nothing.

Review seats use independent shallow pinned checkouts: a released lane's objects cannot be
borrowed safely across reset/GC. Own the scratch immediately after allocation, clean failed
setup as well as the run's `finally`, and register catchable signal/exit cleanup. SIGKILL and
host crashes require the health-watch backstop. Ephemeral review paths bypass the persistent
backlog index to avoid a full snapshot for every seat.

Signal cleanup stops seats before deleting their checkouts. Direct-task wrappers receive
SIGTERM so their handlers can kill the models' separate detached process groups; cleanup
waits for wrapper close. After ten seconds, a stuck wrapper and its observed descendants
(including detached model groups) receive SIGKILL, with one further second to observe close.
Unknown descendant observation or failure to close retains scratch for recovery. The outer
timeout follows the same stop path. Re-check jurors are tracked too. Repeated signals cannot
interrupt that wait or start another seat. Speculative cancellation holds new seats only
until the cancellation finishes; process termination permanently stops further launches.
A synchronous process exit requests shutdown and retains any checkout whose stop cannot
be awaited. Retention survives callers' `finally` blocks for the health-watch sweeper.
Ownership metadata lives at the sibling `<scratch>.owner.json`, outside the pinned worktree,
so a tracked `.we-review-owner.json` cannot block checkout or forge the owner PID. Normal
cleanup and the sweeper remove the sibling metadata together with its checkout.

Each health-watch tick sweeps `we-review-seat-*`, `we-red-team-recheck-*`, and
`we-overlay-dispatch-smoke-*` older than
`config.json`'s `tmp.reviewSeatTtlMin` (120 minutes), preserving live owner PIDs and process
working directories. Allocation and recovery share the review prefix constants. Busy cwd
observation runs once only when an expired candidate needs it; unknown observation preserves
checkouts. It also caps all
`we-backlog-index-*` files together at `tmp.backlogIndexMaxMb` (2048 MiB), oldest first.
Sweep logs include counts and bytes freed. Symlinks are never traversed.
The `disk-space` smell probes available space on the checkout's writable data filesystem:
warn below `health.diskFreeMinGb` (30 GiB), critical below 10 GiB. It opens immediately,
notifies in shadow mode, and sends an opening event through the needs-you feed's serialized
publisher. Host, subject and opening time identify each event, including reopenings within
the same minute. Fixture state roots and dry runs never publish these events.

### Tests-first delivery settings

Prepared open cards must replace the Acceptance scaffold's `TODO: a command` with executable
acceptance, one `[A<n>] Executable` line per guarantee. Unprepared cards remain exempt. Builders
run and record failing acceptance tests before implementation, make their first commit contain
only those new or updated tests, and report the named tests' red-then-green results. Reviewers
map every stated Acceptance guarantee to a named test and report missing mappings as findings.

`build.requireExecutableAcceptance`, `build.redFirst`, and `build.guaranteesMapToTests` default
ON. They resolve through the shared policy cascade: standard → platform → repository
(`scripts/settings/tests-first.json`) → environment (the `WE_BUILD_*` names documented there),
with each source logged. Dispatch strips disabled brief sections. The verify step's first-commit
check applies to build lane branches and delivery leases on local `main`, and warns if no test was added or updated; this advisory
cannot prove a red run. Git-read errors are reported as unknown rather than evidence of compliance.

## GitHub App daemon fallback probes

A `gh api graphql` call that carries an `o` or `r` field is refused before any token is chosen; callers name the repository with `owner` plus `name` (or `repo`), and `n` stays free for a PR number.
Cover equals-joined short options (`-f=o=x`, `-F=r=x`) and boolean clusters in both parser and generated-shim tests, with a different ambient `GH_REPO`; strip only the option separator, preserving literal leading equals signs in field values.

Daemon auth uses a 30-minute refresh lookahead (interactive callers keep 10 minutes).
Keep the legacy App cache fresh while it remains the last role fallback; its best-effort
refresh must not change the selected role, applied token provenance, or recorded outcome.
The standalone gh shim recognizes `WE_GH_DAEMON_CALLER` and launchd labels under
`com.we.` / `com.plateau.`. A daemon cache miss gets one synchronous refresh CLI attempt
(90-second timeout), then refuses personal auth by default, including after an App 401.
`gh-app-shim.test.mjs` names this boundary in `bounds on-demand refresh and refuses
after timeout`: intercept the refresh spawn, assert `timeout: 90000`, return
`ETIMEDOUT`, and assert refusal with zero real-gh invocations. No wall-clock wait is needed.
`github-app-auth-env.test.mjs` checks `refreshes legacy after the role applies,
without replacing role outcome` for successful and failed legacy refreshes with minted
and cached role tokens, including
caller/shared status writes and the selected role token's source, installation and SHA-256 hash.
Install the daemon refusal shim before reading keys/caches or refreshing tokens, including
when no App is configured. If installation fails, stop before the daemon tick runs.
The pass daemon and await-verify loop must propagate `GithubAppAuthGuardError` even
though they tolerate transient refresh failures. Replay first-refresh and later-refresh
installation failures with `daemon-gh-guard-refusal` in the daemon soak registry.
Only an inherited `GH_TOKEN` with matching `WE_GH_AUTH_TOKEN_HASH` is trusted as App auth
for github.com. Host flags, repository/URL arguments, `GH_HOST`, `GH_REPO`, and git
remotes or implicit gh configuration naming other hosts refuse by default, even with a fresh public-host App cache;
enterprise credentials and stored logins have no validated provenance here. Conflicting
host hints are handled conservatively. Explicit personal-fallback allows still apply.
Positional repository targets use the same host parser as `-R`, including single-label
`enterprise/owner/repo` and `git@enterprise:owner/repo`; relative REST paths remain public.
Check repository selectors in short-option bundles too (`-cRhost/owner/repo`), and
source repositories in create templates and sync sources. Known content options consume
their attached values; clone destinations and asset paths remain local arguments.
Built-in aliases (including `repo new`) use canonical argument rules. Cover clone `-u`
and repository branch/source option values before classifying positional targets. An
enterprise selector after a boolean bundle must still reach the host parser;
keep the command's boolean shorthands aligned with the supported CLI options.
URL text in bodies, titles, and API fields is content rather than a target host.
Unknown aliases, extension execution, and ambiguous URL-valued options refuse by default;
their command expansion cannot prove which credential gh will select. Short flag arity
must be resolved per command (for example checkout `-q` is boolean, API `-q` consumes jq).
`ghAuth.personalFallback` resolves default → platform → tool →
`WE_GH_AUTH_PERSONAL_FALLBACK`; refusals and explicit allows name the effective source.
The shim file is shared by every caller of a checkout, so it carries only the file policy;
the shim reads `WE_GH_AUTH_PERSONAL_FALLBACK` from each caller at run time. A daemon's shim
directory must be the first `PATH` entry, even when an inherited `PATH` lists it later.
Interactive shells retain their inherited-auth behavior. Dispatched shim settings carry
the daemon marker even for XPC-only parents and when session spawning does not inherit
the parent environment.
Daemon settings construction must throw on a missing binary or failed shim write;
returning no settings would leave the dispatched session outside the refusal boundary.

Exercise these paths with synthetic cache entries, fake gh/refresh executables, isolated
homes and ledgers, and injected minters. Cover `chalbert/web-everything` via `-R`, REST
paths, and a real temporary clone's SSH origin: each selects the worker installation for
canonical owner `web-everything`. Run the touched `gh-app-shim`, `github-app-auth-env`,
`github-app-per-owner-routing`, and `github-auth-policy` suites through heavy admission.

Drain CLI fixtures with fake `gh` binaries use `scripts/__tests__/fixtures/daemon-app-env.mjs`
to seed fresh synthetic App caches under their disposable home. Keep personal fallback refused:
the real guard and per-owner routing must still run before listing, freeze, or merge assertions.
Each fixture invocation also needs a fresh throttle ledger, even when it reuses a home:
fake merges consume the real per-minute write budget and can make later scenarios wait.
The synthetic CLI fixture gives fake writes a larger budget: a three-repo drain provisions
42 labels before merging, exceeding the production budget of 40. Keep accounting and the
auth guard enabled. App-enabled soak worlds must use numeric installation IDs in their
owner map and rotate both the legacy and per-installation caches together; otherwise the
guard cannot route the refreshed token and an expiry probe becomes an unrelated auth refusal.
On an App-token rejection, keep gh's original stderr before the daemon refusal diagnostic,
so callers that read the first error line still report GitHub's actual cause.
The simulator binds its synthetic `sim-token-1` to matching App-token provenance; its fake
GitHub still owns revocation checks. Never enable personal fallback globally in test setup.

### Adoption evidence and compact terminal output

The adoption matrix is read-only evidence and fails closed. Logged revisions must be full object IDs; probes
use a sanitized Git environment (no inherited `GIT_DIR`-style variables, `GIT_NO_LAZY_FETCH`,
`GIT_NO_REPLACE_OBJECTS`, no prompts), run only at a verified repository root, and treat a shallow or unreadable history as
unknown, never as a definitive "no". Corrupt log lines, bad timestamps or refs, unreadable logs or settings, and gaps in
clone discovery mark the snapshot incomplete. Reads are bounded (1 MiB log tail, 50 refs, 20 clones, 500 Git calls) and
omissions are reported as truncation. Clone paths must be absolute. The drain target is the code clone from the
prototype-load settings, not the plist's data clone; tests inject those settings. Matrix and PR table cells strip
Cc/Cf controls and are width-capped; table mode keeps the truncated-listing warning.


Recovery retries must spend their allowance in the head-bound red-team status before the model call.
Keep `retryCount` when writing running/finished statuses: a failed scorecard append is not evidence
that no model ran. Exercise both review-job admission and the shared runner with an append failure,
then verify that a later planner and admission pass refuse another call even after cooldown.
Cross spent counts (1 and greater), bare/object `ran` and `resumed` results, and zero/one/multiple
seat rows in planner and shared-runner regressions. An empty store must never restore a spent retry;
the shared `redTeamStatusWithoutRun` predicate must reject it before placeholder classification.

Policy-clear carry must bind the source acceptance and policy-clear SHA to the trusted re-stamp's
declared `from`, with its `to` equal to the live head. Reuse numbering-carry's `restampRecord` parser.
Keep a three-head regression: acceptance A, acceptance B, clear B, re-stamp A-to-C must not publish
or sync labels; changing only the declared source to B permits carry. Missing or malformed provenance
must also refuse carry. Never infer the declared source from comment order alone.

Retry admission uses an exclusive-create `<status-basename>.retry-1` marker before the model call.
An existing marker refuses with `retry already admitted`; never roll back another worker's status
or remove the marker on failure. Inspect the head-bound evidence before operator recovery.
Interleave two admissions after both read the old status and assert exactly one model call.

### Red-team disposition precedence

`red-team-disposition.test.mjs` pins all ranked pairs in both temporal and input
orders, alongside shared-reader regressions for carry, repost, per-key blocks and
legacy holds. Keep the oracle independent of `DISPOSITION_PRECEDENCE`.
The pure resolver consumes validated live rulings; the thread adapter owns trust,
head/result binding, carry eligibility and ceremony validity. Compatibility notes
beside the table are deliberate: later indexed gate holds retire older releases,
unindexed legacy holds do not. Operator blocks outrank clear-human regardless of
recency; recency breaks ties only within a rank. Clear-human clears only keys
the block does not name. A `NOT sent back` line is an ordinary hold even
inside an operator-block record. Preserve these fixtures when changing liveness;
rank alone cannot describe the historical wire protocol.

## Fixer lane HEAD and lease probe

`fix-run.mjs` retains the `holder` returned by `lane-pool acquire --json`; the ambient
session is not proof that a later lease belongs to the fixer. It checks the on-disk
`.git/.lane-lease` and exact PR head before starting the agent, preserves launcher
merge preparation, and checks ownership again before staging and pushing. Only an
owned, clean lane can be fetched/reset to the pinned PR SHA; recovery rechecks the
lease and HEAD. These checks detect takeover but do not make the allocator atomic.

Merge preparation rechecks the pinned PR head and holder after provider resolution,
immediately before merge, and immediately before either clean or resolved-conflict
merge commit. Drift refuses recovery and mutation, including aborting a merge in a
lane whose head or holder changed. Each merge commit's first parent must equal the
original pinned PR head before its SHA can authorize an agent launch or push.
Inject head and holder changes during provider resolution, fetch and merge preparation
in `fix-run-lane-head.test.mjs`; also reject missing or unexpected first-parent evidence.

Repeated-finding scope resets recheck the original pinned HEAD and acquired holder
immediately before `applyScopeReset`, with lane recovery disabled. Inject holder or
HEAD drift and missing/unreadable lease evidence during awaited provider resolution;
assert refusal before `merge-tree --write-tree`, `read-tree`, replay, commit or push.
Keep an unchanged-head/holder case that reaches the real reset path.

Keep disk-backed lease tests that omit the `readLease` injection: valid and foreign
markers, missing files, malformed JSON, missing holders, JSON null, and read errors
must exercise the production reader at `.git/.lane-lease`. A worktree marker is not
ownership evidence. Use a directory at the marker path for a deterministic read
error, including under root. After an agent leaves edits, change or remove its lease
and assert refusal before file reads for staging, index writes, commit, push, re-arm,
or lane release. Pair these cases with identical edits under an unchanged lease
that reach staging and push, so an inert fixture cannot prove the guard.

For a read-only observation, run
`node scripts/operations/fix-run.mjs --probe-lane-head --lane-path=<absolute lane path> --pr=<PR> --holder=<original acquired holder> [--repo=owner/repo]`.
The probe prints the observed lease, HEAD, current GitHub PR head and pure
`laneHeadCheck` decision. Omitting `--holder` refuses ownership rather than treating
the current occupant as ours. Git optional locks are disabled, so status does not
refresh the index. The live PR head may have advanced since an incident; compare
against the SHA the probe actually reports. Regression files: `fix-run-lane-head.test.mjs`,
`fix-run.test.mjs`, and `fix-run-borrow-dies.test.mjs` under `scripts/operations/__tests__/`.

## Forge worker reservations and Git gates

The fixed Forge wrapper discovers `slot-K` directories and matching system users;
client concurrency settings never define server identities. Pool prepare reserves
`forge-exec-K` through finish using an ops-protected `worker-active-K` directory
bound to run ID and nonce. An interrupted command leaves the reservation closed
until shutdown is confirmed. Age and an empty UID scan alone never authorize
reclamation: acquisition, prepare, execution, and finish hold shared leases on
persistent per-slot `.worker-active-K.writer` inodes. Pruning holds exclusive
leases through scanning and deletion and proves UID process absence before
removing a reservation.
Cancel-finish clears a stale `executing` lock only with both proven UID emptiness and
an `lstat` mtime age at least the hard max runtime, measured with the injected clock.
Before that bound, even successful UID cleanup retains the lock and requires an operator
to stop the reserved UID; failed cleanup also retains it past the bound.
The root supervisor requires reservation evidence and rechecks it under its own shared lease;
a forked child retains that lease through UID drop and closes it before task exec.
Only reservations declaring `writerGuard: 1` participate; historical or uncertain
reservations require operator cleanup. Missing, unreadable, malformed, or incomplete
reservation identity preserves all expired receipts and caches; a known run without
identifiable dependency-lock evidence preserves caches while unrelated receipts
can still expire. The prune tests cover empty historical reservations and resume
age pruning after operator removal. Never unlink writer guard files.
The worker-pool suite pauses a holder before launch, runs the real prune program
against an empty UID inventory, and proves a second controller cannot launch as
that UID. It also tests pruning winning first and refusal at each writer entry.
Hosts without pool directories retain the legacy UID and its own writer guard.
Only `testRoot` fixtures without `testWorkerIdentity` or `testSlotStat` use the
same-UID harness. Production and either explicit isolation injection enforce
worker identity, private groups, slot ownership and identity uniqueness. Pair
injected identities with matching slot stats unless the fixture sets real slot
ownership. Choose synthetic IDs relative to the operator, so host accounts cannot
mask the intended refusal. Model a distinct non-root receipt owner in prune
handoff probes even when tests run as root; otherwise a missing transfer passes.
The privileged fixed wrapper owns metadata operations; tasks and rsync run only
as the reserved UID. Slot roots are ops-owned with the worker's private group
and mode 0710 (traverse only); run containers remain operator-owned. Only work
and sibling trees belong to the worker. Receipts remain ops-only. Worker-owned
0700 slot roots from the earlier pool layout are refused until setup is redeployed.

Every worker ownership handoff opens each component relative to pinned directory
descriptors with `O_NOFOLLOW`, validates ownership, and uses `fchown`. Recursive
handoffs reject hardlinks and hand directories over after their children. Never
use path-following `chown` beneath a worker-writable parent, even for root-owned
children: owning the parent permits replacement of any child entry. Keep the
`forge-ownership.test.mjs` adversarial fixtures in the scoped gate. Its required
Linux test uses actual distinct UIDs through passwordless python sudo to attempt
work/container replacement during prepare and checks the other slot's ownership;
macOS cannot establish that cross-identity proof and skips it explicitly.

Git gates receive hash-bound logical Mac HEAD and per-entry `tracked` evidence
from Mac `git ls-files` in manifest v2. Older manifests (including warm bases)
are refused; rebuild bases or use local/full shipping rather than infer tracking.
Forge fetches current `origin/main` and the exact manifest-bound Mac HEAD from
the fixed public HTTPS origin with a credential-free environment, even when
that object is already cached. Its detached HEAD must equal the Mac SHA. It
stages exact tracked snapshot bytes and deletions, leaves Mac untracked leaves
untracked, and creates no snapshot commit. Unfetchable/unpublished HEAD or failed
Git setup returns protected `started:false`, `reason:git-head-unavailable` evidence;
the client falls back through Mac admission without retrying remote execution.
The separately installed wrapper advertises `gitWorktree:2`; clients refuse v1
(the historical base-HEAD behavior) before rsync and use local admission.
Snapshot inventory pins deletion evidence to that HEAD and refuses HEAD drift
before prepare. A warm base only saves hash-verified file transfers and dependency
work; its SHA/ancestry never defines Git scope. Pin both real guards
(`scanDiffBranchCoverage` and `validateUntrackedDerivedArtifacts`) against
materialized local-bare-origin fixtures, including Mac HEAD behind public main
with working tier bytes equal to main, both full and delta shipping, unavailable
HEAD, and Git setup failures with cached objects. Replace only public transport
in hermetic tests; never contact a developer remote or the network.
No Mac Git configuration, credentials, or verification marker path crosses SSH.
Verification marker authorship stays in the Mac gate driver and requires a
confirmed protected receipt. Run the scoped Forge tests through heavy-admission;
never execute setup in a development lane.

The run-scoped temp allocator canonicalizes its base before creating fixtures: macOS's
`/var` alias must not reach descriptor-relative snapshot copies, which reject symlink
ancestors. Preserve those production no-follow guards; test the allocator with an explicit
symlink alias rather than teaching the copy code to follow links.

Warm manifest reuse requires conservative Git stat evidence: disabled `core.trustctime`,
`core.checkStat=minimal`, or enabled `core.fsmonitor` (including a hook path) requires
`full-scan`. Unreadable or incomplete config evidence also requires that fallback.
Use `git ls-files -f -v -z` for index flags: fsmonitor-valid entries become lowercase
only with `-f` and must be hashed. The fast-manifest tests pin restored-mtime edits
and fsmonitor-valid entries; the offload tests require every final leaf to be read
and hashed when reuse is unavailable.

Git metadata setup runs entirely under an operator-owned 0700 temporary parent;
publish `.git` only after the final privileged Git command. A root-owned `.git`
under worker-owned `work` can still be renamed and replaced by that worker.
Never run privileged Git in `work`, or trust it through `safe.directory`; trust
only the protected clone and warm mirror, and disable `core.fsmonitor` as well
as hooks. The ownership tests substitute a real executable fsmonitor repository
at `update-index` and include a positive payload control. A required Linux test
uses root and an actual worker UID, proving that UID cannot reach the protected
metadata and its substituted config never executes as root; macOS skips this
cross-UID proof explicitly. Cross-UID fixtures that use absolute worker paths
must have traversable ancestors: changing only the fixture root's mode does not
grant traversal through Vitest's private 0700 run root. Allocate those Linux
fixtures under the system shared temporary directory with a privileged
`TemporaryDirectory` supervisor that cleans up on success, failure and child
timeout; keep shared ancestor permissions unchanged. The executable fsmonitor
positive control must still run as the actual worker UID before the attack.
Exercise Git's ownership checks with
`GIT_TEST_ASSUME_DIFFERENT_OWNER` and a mirror with only `origin/main`
(an unborn bare `HEAD` is normal for the warmer). Active base pins must remain
ops-owned and readable by the ops warmer even when the pool wrapper creates them
as root; pin creation and ownership changes stay inside the shared base guard.
### Single-pid process identity evidence

`scripts/lib/proc-identity.mjs` exposes `record` (canonical, null-free identity capture)
and `probe` (positive-evidence tri-state checks). UID remains a captured filter, not
a key for `probe`; legacy `liveness` and `sameIdentity` retain their UID comparison.
Live-process fixtures must supply Linux cmdline and namespace links as well as stat/status.
For an exited Linux leader, `probe` uses stat plus a bounded task census without reading
the namespace link (which can disappear at exit): all exited tasks plus an unchanged
task-ID set in a final census prove dead; any live task yields `unknown` with
`zombie-leader-live-tasks`. Changed, duplicate, unreadable, incomplete or over-budget
censuses yield `unknown` with `evidence-unavailable`; retry or inspect manually.
An initial task-directory `ENOENT`/`ESRCH` can also mean hidepid concealed live workers:
require independent absence confirmation (readable boot ID and signal-zero `ESRCH`)
before returning dead. Test both directory errors with signal-zero success, `EPERM`,
`EACCES`, and other failures (unknown), alongside confirmed absence (dead).
Race fixtures must include a worker spawning a live successor before its own stat is
read as Z/X/x, and a same-count task replacement. Reordering an unchanged set must
still permit dead. `record` still requires the namespace
link to capture a complete identity. Model removed evidence with a read error, not
an empty successful output or ENOENT: those can be positive absence evidence. Exhaustive
subset tests cover both absence and exited-task death as well as live and reused keys.
Race fixtures must change the second per-PID stat read: a changed start time or parent
PID makes `record` fail and `probe` return `unknown`, both with
`identity-changed-during-read`. Exercise each field separately and together so removing
either comparison is detectable. A second-read transition to Z/X/x keeps the captured
identity recordable when evidence is complete; `probe` must consult the task census,
returning dead for all exited tasks or unknown for a live task, never alive.
Linux `listGroup` fixtures must also provide `/proc/self/mountinfo`: a visible leader
does not prove that procfs exposes other users' group members. Require one full procfs
mount at `/proc`, with hidepid absent or explicitly zero, and unchanged mount evidence
before and after the census. Hidden, missing, malformed, unreadable or oversized mount
evidence yields unknown; retry or inspect the mount configuration manually. Keep a
visible-leader/hidden-member regression alongside the omitted-leader case.
The real-host cases require permission to execute `ps` and read the boot UUID on macOS;
a sandbox denying either operation produces unknown and cannot certify those cases.
## Optional early review and delayed fix push

`review.startBeforeCi` admits an early review only with `hasGreenLedger` evidence for the exact
head. Keep ledger IO in the reconcile/publish shells and skip it when disabled. The existing
red-main hold runs before CI-heal caps; test it with a PR behind main (`aheadByOnMain > 0`),
since a PR already containing main has its own failure. `fix.pushAfterCi` waits before the
agent so completed CI failures enter that same repair's fenced context. Its push boundary uses
the same first-held deadline; unreadable evidence waits until the bound, whose fallback is a
normal push. Inject the clock, sleep and checks; reads must be at least 30 seconds apart.
Claude repairs mark verify directly, so the verify harness must apply the same gate to both
early and green-verdict pushes. Persist its previous head and first-held time independently of
verify retries, retain the waiter on read/write failures, and log the timing policy's source.
`await-verify-pass-push-after-ci.test.mjs` and the `claude-fix-push-after-ci` soak scenario cover
this path with injected CI reads, including the bounded fallback when evidence is unavailable.
Completed previous-head failures must reach the fixer in a shared untrusted-data fence before
either push path runs. Persist the handoff and pending delivery together; retain the inventory
across busy/failed resumes and same-session re-marks until the repair push succeeds. A delivered
resume waits for a new mark; exhausted delivery retains the record for operator recovery.
Exercise busy, paused and failed delivery across multiple ticks with both push policies:
zero pushes until delivery and a subsequent re-mark, then a push of the follow-up commit.

## Archive-only host retention (R217)

`scripts/lib/archive-retention.mjs` uses the run store's shared directory resolver without triggering
legacy migration; `OPERATION_RUNS_DIR` wins. Tests use temporary source, Drive and stamp roots.
Run the archive-retention and archive-retention-tick fixtures through heavy admission. Real `tar`
creation/listing proves the happy path; injected post-bundle changes prove truncation, size/count
mismatch and concurrent-source protection. The archive destination has no built-in default: it must come from WE_ARCHIVE_DRIVE_ROOT or archive.driveRoot in the operator-owned platform preferences file, be an absolute, control-free path to an existing real directory, and a missing, invalid or tracked-layer destination retains every source with zero archive, state or source writes. Archive retention replaces its destination with `[archive-drive]` in results, daemon events, error text and cascade source lines (bundles use `[archive-drive]/<kind dir>/<name>`), preserving every other policy value and source layer and keeping the real path for internal use only. Never create a local
fallback archive or remove originals when Drive verification fails. An oversized scan retains all
sources and asks the operator to split the source or inspect and raise the scan bound. Stale lock
recovery requires operator inspection, never automatic lock stealing. Archives have no expiry.
The CLI defaults to both kinds; `--dry-run` creates no archive or stamp. Settings live in
`scripts/settings/archive-retention.json` and resolve through the shared policy cascade with sources
included in results and logged by the CLI/health-watch. Host health ticks invoke both kinds; fixture,
dry-run and redirected ticks skip retention. Each kind serializes with a lock and uses a 24-hour stamp.

A durable per-kind manifest beside the stamp records source-relative paths, size, mtime and
identity/ctime for verified bundles, scoped to the source and Drive paths. Retained unchanged
sources are skipped even after stamp expiry; changed sources and session companions remain eligible.
The manifest is read under the invocation lock and atomically replaced after bundle verification,
before source removal or stamp publication. Dry-run reads it without writing state. Invalid or
oversized manifests fail closed and ask the operator to inspect or restore the manifest; the read
and write limits are 128 MiB and `maxFiles` entries. Regression fixtures cross stamp expiry for both
kinds, change size/mtime or restore mtime after a same-size edit, and retry failed verification or
manifest publication. Existing bundles from before manifest tracking cannot be deduplicated by it.

The archiver's invocation lock serializes archivers only; it does **not** exclude run-store or
Claude writers. A stat/unlink pair cannot safely reclaim a mutable source. Source removal therefore
requires the injected `withSourceWriterExclusion(path, criticalSection)` provider to exclude **all**
writers, including already-open file descriptors and atomic replacements, throughout final identity
verification and unlink. The provider must await the critical section and leave it uncalled when
exclusion is unavailable. No production provider exists for Claude's external transcript writers;
the CLI and daily health-watch archive but retain originals, report `filesRetained` and an operator
fallback, and claim zero reclaimed bytes. Do not enable reclamation with a policy flag or quiet-time
heuristic. The operator must arrange actual writer exclusion before reclamation can be wired in.
Regression tests append in the final-stat/removal interval, hold an open transcript descriptor, test
unavailable exclusion, and queue a cooperating writer through the same exclusion used by removal.

### Security condition test shape

Every new bypass-widening condition needs one negative test per conjunct. Security
checks must not be hidden behind `!testRoot` guards; inject identity, ownership,
and other system evidence so hermetic tests exercise the production checks.

Security review checklist: for each new `localFallback(` call site under
`scripts/readiness/`, require a named negative test that reaches that call site,
asserts no remote dispatch, and checks the fallback reason. For a guard after a
wait, occupy capacity, change the evidence during the wait, and release capacity;
pin the expiry boundary and reservation cleanup as well as the refusal.

Standards-conformance review checklist: when remote execution consumes a gate's
output string to detect incomplete inputs, require a producer-side test that runs
the gate's emitting code with a skipping checker and asserts the warning. Test
stdout and stderr, successful non-skipping output, and failed checker output;
injecting a string only into the remote consumer does not cover the producer.

Writer guards shared by root cron and operator controllers must stay on one
private inode owned by the operator. Test first-use creation and migration of
existing root-owned guards, retaining mode 0600 and inode identity. The worker-pool
suite models ownership transfer on unprivileged hosts and includes a Linux/root
integration case that runs prune as root then reserves every slot as the operator.

### Remote diff coverage inputs

Legacy remote coverage fixtures must create the ignored `coverage/coverage-final.json` locally,
then assert its manifest digest and snapshot bytes. Preserve source mtimes through staging
and full shipping so the freshness guard retains local semantics; warm delta assembly
recreates mtimes. Compare coverage scope with an explicit `DIFF_COVERAGE_BASE`, including
a clean HEAD whose changes exist only relative to that base. Invalid refs fall back locally.

The tracked `.claude/agent-memory` bridge is verified against its index blob and
projected from `agent-memory-src/` into regular snapshot leaves. Require `MEMORY.md`
and the complete target corpus; reject unsafe links or incomplete inputs before
transfer. These projected inputs require full shipping.

For legacy remote `check:standards`, observe both output streams for skipped gates,
`no-scope`, and `ENOENT`. A matching protected completion receipt permits a failed
remote result to fall back through local admission; an invalid receipt keeps the
result unconfirmed. The single standards input parity test in `remote-exec.test.mjs`
compares local and shipped discovery of the base, coverage report, and memory index.

## Probe worker timeout teardown

Worker timeout promises allow at most one second for `worker.terminate()` before
rejecting. A synchronous native call such as `execFileSync` can prevent termination
from settling: every timeout-path termination wait needs a separate hard deadline.
Reserve the timeout outcome first so late message, error and exit events cannot
replace it. Await normal shutdown within the grace period so callers can tear down
safely; after the deadline, unreference the blocked worker and reject with the original
timeout error. Shutdown remains best effort after this bound; the worker may survive
until its native call returns or its owning process exits.
`scripts/conveyor/__tests__/probe-worker-lifecycle.test.mjs` covers pending, rejected
and synchronously throwing termination for both runners, plus a real probe blocked in
`execFileSync`. The `probe-worker-termination-blocks-timeout` daemon soak break runs
the equivalent real sweep worker case. Keep these bounded-wait cases when changing
timeout teardown; awaiting termination without a secondary deadline must fail them.

## Forge manifest reuse

`forge-fast-manifest.test.mjs` compares Git-based reuse with a full byte manifest and spies on
file reads. Git status is not sufficient byte evidence for filters, encodings, index flags,
or concurrent writes: hash those leaves normally, and use fresh stat/mode and base blob-size
checks before reuse. Also bind the warm SHA-256 to verified base Git blob bytes: a dirty
warm snapshot followed by a same-size clean reversion must hash the current leaf. Blob
read failures trigger full scans; blobs above the reader limit use normal leaf hashing.
Outside dependency/Git internals, ignored test-shaped files force local fallback, including
files under wholly ignored build directories: Git ignore evidence does not prove exclusion
from the test runner. The named
`refuses runnable scripts/build tests ignored by …` cases cover `.gitignore` and
`.git/info/exclude` for full and delta manifests; `remote-exec.test.mjs`'s
`falls back before transport for a whole-directory ignored test` table pins remote refusal.
Run this fixture and the affected Forge tests through heavy admission.

`forge-manifest-parity.test.mjs` checks full and delta inventories against an independent
filesystem oracle, including hostile `GIT_*` environments, omitted tests, memory bridges,
and replaced file identities. Mutation proofs remove each binding or walk guard separately
and restore it before the next run. Transport fixtures must ship every test-shaped leaf
they create; exact rsync lists and dependency-cache digests include those leaves. Keep
fixture-only Git metadata outside the worker snapshot (or remove it after client manifest
construction), since the runner rejects extra directories.

Stub SSH reachability in manifest-refusal fixtures and reject later transport calls;
real host availability must not decide whether a filesystem guard is exercised.

The named `refuses missing tracked leaves without explicit deletion evidence` table
must cover both Git inventories that retain a missing leaf and inventories that omit
it. Failed, thrown, malformed, truncated, absent, wrong-path and non-deletion evidence
must report `manifest-worktree-mismatch` before prepare or transfer, in full and delta
builds. The `deletion-evidence mutation gate` imports isolated in-memory copies of
the client and removes each cross-check (d) guard independently, including the whole
check; the same bad inventory must escape only in the mutant. Production files are
never rewritten by these probes, and a missing mutation target fails the test.

For named Node filesystem imports, fault injection in an in-memory mutation suite must
load its unchanged control through the same native loader as its mutants. Vitest's
transformed named imports can retain earlier bindings despite `syncBuiltinESMExports()`.
`pr-stall-live-safety.test.mjs` pairs each passing control contract with a failing mutant
assertion, including evidence appended after planning and refusal to persist intent.

Keep direct bound-exec missing-cwd cases and the delta builder's default-cwd case.
Row 13 configures a side-effecting fsmonitor hook: require its sentinel to stay absent
and pin `-c core.fsmonitor=false` on every manifest Git command after binding.

Remote discovery may overlap reachability, HEAD and base discovery, but drain every
speculative process before returning fallback. `buildManifest` always lists ignored files
fresh after base-manifest retrieval; ignored tests created during retrieval must still
refuse admission (`forge-offload.test.mjs`). Capture all base lstat metadata before diff/status, attributes
and index flags. Metadata capture uses at most 16 workers and drains failures before
full scanning. Manifest timing substages appear inside the existing stage report;
`inventory-walk` includes `hashing` (do not add those two counters). SSH and rsync
share multiplexing options only after checking a short, owner-only 0700 directory;
unavailable, unsafe or overlong control paths retain ordinary SSH.

## Worker cancellation during module loading

Never terminate a worker while its ESM graph is loading: Node 22 can abort the entire process in
`AsyncModuleExecutionFulfilled`. The verify watchdog disarms its shared deadline before cooperative
shutdown, and `verify-lane` awaits its exit before emitting the final verdict, including timeout and
spawn-error paths. Keep the escape sweeps intact when the deadline already fired.

`bounded-child-tree-kill.test.mjs` uses subprocesses with delayed ESM
imports to exercise cancellation without taking down the test runner on a native loader regression.
Eval worker bootstraps must support inherited `--input-type=commonjs` and `--input-type=module`;
use dynamic imports for dependencies shared by both modes. Keep both caller modes in the watchdog's
heartbeat shutdown matrix, including live handles, in-flight imports and fired deadlines.
The named `hashes Git-clean … leaves` table covers every sensitive attribute:
`filter`, `working-tree-encoding`, `ident`, `text`, and `eol`, asserting actual leaf
reads and equality with full hashing. Include an identity encoding as well as a
byte-transforming encoding so base-blob size/hash checks cannot mask a missing
attribute guard. Same-size hidden-edit cases pin uppercase `S` (skip-worktree),
lowercase `h` (assume-unchanged), and lowercase `s` (both flags).


## Forge synchronous import closure

Keep the Forge runner, client, telemetry, warmer and limits modules free of top-level
`await` throughout their static import graph. Put async CLI execution inside the
guarded async wrapper used by `forge-exec-run.mjs`. The `Forge synchronous module loading`
cases in `forge-client-controls.test.mjs` use native Node require to check that importing
each module succeeds without executing its CLI, including the limits dependency.

## Forge prewarm claim boundary

`forge-prewarm.test.mjs` exercises real private trees and marker files. Model a foreign UID
through injected `lstat` results so ownership refusals run without root. Cover each pool/base/tree
owner and writable-directory check, private tree permissions, marker ownership/mode/link count/type,
and exact SHA/digest marker bytes. Rejection before claim must leave the source intact; verification
failure after rename must remove the destination without following links or exposing its permissions.
The success case observes mode 0700 during verification, inode preservation and single consumption.

Keep the runner reconstruction cases in `forge-offload.test.mjs`: they compare the complete input
digest and overlay/deletion results before worker commands run, including file-to-directory,
directory-to-file and nested deletion, while preserving unchanged prewarm inodes. When changing
these guards, check representative mutations for ownership, marker evidence, private verification,
failure cleanup and parent-directory removal through the heavy-admission queue. Temporary Vite
transform configs can substitute mutations without editing the working implementation.
## Live operator routing fixtures

The shared Vitest setup sets `WE_CAPACITY_READERS=off`: default capacity observations and
the legacy Codex threshold see unknown usage, without reading host rollouts, usage files,
scorecards or rate ledgers, and ignore shipped operator readings. Inject `readers`/`quota`
for capacity cases; pass a private `env` without the switch to test persisted fixture evidence.
Production readers remain enabled unless the switch is explicitly set.

Review-seat roster fixtures must cover scoped added seats as well as exact keys. Use
`rosterForKey` at every lookup: exact settings-backed contracts win, and other `review-seat:`
keys return the shared added-seat roster by identity so provider caps still apply. Pin primary
and fallback rejection, unchanged preference bytes, and default-zero versus explicitly enabled caps.

`dispatch-routing-policy-io.test.mjs` covers rejecting schema-valid live overrides with no usable
route, retaining the last-good policy and applied-event state, and recovering on a valid edit.
The reader and writer share the route probe and provider caps from `scripts/lib`; keep that
validation ahead of reload events and snapshot mutation. Atomic writer fixtures must assert
unchanged bytes and no leftover scratch/lock files on refusal, including a failed rename.
`dispatch-routing-policy.test.mjs` pins unlisted lens and extra-juror roster identity, rejects
lookalike operation names, and checks last-good retention and recovery for unsupported scoped overrides.
The named `preserves preferences and removes scratch and lock files when rename fails` case in
`routing-override.test.mjs` injects a native rename error in an isolated child, checks the scratch
payload and held lock before failure, and proves cleanup permits the next write.
`routing-overrides.test.mjs` covers the routing reader's last-good snapshot across repo edits and
operator `routingOverrides` changes, including clearing and one event per applied change.
`routing-override.test.mjs` exercises the declared CLI and atomic preference writer with a temporary
`WE_PLATFORM_PREFERENCES_FILE`; never point write tests at the operator's real preferences.
The red-team live-reload case injects `io.readRoutingPolicy` and keeps CLI, quota and reservation
checks in the selection path. Explicit provider selection enables a default-zero provider with a
finite daily cap only when its env cap is unset; explicit env caps (including zero) remain binding.
Clearing restores the repo/env defaults on the next pass. The preference writer holds the shared
file lock across the full read-modify-write; overlapping writer fixtures must preserve both updates.
Non-judged operation declarations may use `provider` and `model` as real inputs. On judged
operations those names remain reserved juror controls; undeclared juror flags still fail closed.
Repo platform files must ignore `routingOverrides` and warn, even when the operator file has no
override; only the operator file (or its explicit replacement) can supply them. In added-seat
fixtures, enable Gemini for one seat and leave other seats inherited or with Gemini fallbacks:
only the enabled seat may use the default-zero provider. Check both synchronous and rejected
event writes: neither may prevent applying or clearing a validated policy. Agy Sonnet aliases
must resolve to an effort-suffixed catalog ID; historical persisted IDs remain readable.
Provider-disable regressions must reach `decideDispatchRoute` with an inherited task such as
`bugfix`, as well as concrete task routes and both prepare branches. Constrained inheritance
refuses with a request for an explicit provider/fallback; it must never delegate an unchecked
provider choice to the evidence router. Added review seats may retain inherited evidence selection
when their supplied candidate list excludes every disabled provider and the critical-work gate is
open. Test missing and unfiltered lists, a closed gate, and mandatory/work routes to keep that
exception confined to added seats. Review settings seats accept only Claude and agy
adapters: test rejection through the CLI before a preference write and retention of last-good
settings during live reload. Disabling the optional agy advisory seat must still allow review
initialization; exhausting a mandatory seat's routes must fail validation.

## CI-heal check evidence (R272)

Check names and required rosters match exactly, including case: a passing `TEST`
never clears a failing or missing required `test`. Only status and conclusion values
are case-insensitive; CodeQL and hold-gate names retain their exact identity.
Every row for a required name must classify green under the shared check-state
predicate. Any failed, cancelled, stale, unfinished, unknown or unreadable row blocks
successful admission, even beside a success. No source tier, workflow run, attempt,
id or timestamp can discard evidence. Compatibility exports `latestAttempts` and
`latestRollupAttempts` retain all rows without ranking or mutation.
The regression suites retain timestamp, metadata, source-tier, undated and input-order
scenarios and require mixed evidence to fail closed. CodeQL failures always block
`not-a-ci-break` and gate-only excusal, including when CodeQL is outside the required
roster and the drain's CodeQL switch is off. A merge-gate name is excusable only when
every non-green row is positively classified as a review hold; each row is classified
independently, so one held job cannot excuse another job's failure or unfinished state.
The escalation CLI reuses `excusePrMergeGateHolds` for head-bound hold evidence, with
`prChecksOptions` supplying hermetic readers. A failed PR or roster read permits recording with a warning; an unreadable merge-gate verdict or freeze read still permits `needs-human` with a warning, but keeps the red-check refusal for `not-a-ci-break`.
Classification errors, including malformed rollup identities, propagate to the CLI's error handler and abort
before any escalation comment is posted. The read-error fallback never catches refusal classification.
`ci-heal-escalation-mark.test.mjs` pins both preflights and both CLI outcomes with nameless evidence beside a required failure.
## Remote client import failures

Importing a host-selected remote client executes its top-level code. Neither an import exception nor
a missing or non-callable `runRemote` export establishes that remote work never started: preserve
exit 124 and the operator instruction to confirm termination before retrying. Changes to this boundary must run
`scripts/readiness/__tests__/heavy-admission-remote-client.test.mjs` and
`scripts/readiness/__tests__/heavy-admission-remote.test.mjs` through the host heavy-run queue.
Only the real host preferences file may select `heavyAdmission.remote.clientPath`; fixtures use
`loadAdmissionPolicy({ home })` for this trust boundary, never an env-selected executable path.
An env-selected preferences file keeps its other settings but strips this leaf after last-good fallback,
logs the ignored path with bounded diagnostics, and uses a separate policy cache key from host selection.
Keep the named regression **refuses local rerun when import starts work before throwing**: it observes
an initialization side effect before the throw and requires exit 124 without local fallback.
Also keep **refuses local rerun when import starts work before a missing runRemote export**: it
observes initialization before export validation fails and requires the same refusal.

Remote override provenance runs after client invocation as a detached, best-effort task. SHA lookup
uses asynchronous Git so it cannot block the execution timer; neither its one-second bound nor the
100 ms persistence bound belongs on the client path. The never-resolving SHA/event regressions require
client invocation and success before advancing fake time. Provenance assertions must await background
writes explicitly while preserving once-per-process logs and change-only events.
Identify path changes with the persisted SHA-256 `pathKey` of the raw resolved client path plus the SHA;
sanitized display paths can collide. Legacy state without `pathKey` emits fresh provenance once, while
event details keep only sanitized paths and SHAs.
The real CLI drains tracked provenance only after the remote decision, for at most 1500 ms, with
an unref'd timer cleared on completion. Set the remote exit code before awaiting so natural exit
also preserves nonzero results. Keep native CLI regressions for fast event/state persistence and
never-settling provenance both with and without another live handle; fake timers separately prove
the drain cap, oversized/invalid budget clamping, timer cleanup, and removal of settled tasks.

The persistence deadline cannot cancel a filesystem open blocked on a FIFO. Before reading override
state, use `lstat` to reject symlinks and special files, and skip reads above the 4096-byte cap.
Open descriptors with `O_NONBLOCK | O_NOFOLLOW` where supported and verify the descriptor is regular.
Publish through an exclusive sibling temp file plus rename, checking the destination is still absent
or regular before replacement. Unreadable or special state skips persistence while the client runs.
The native FIFO regression in `heavy-admission-import-boundary.test.mjs` must let its subprocess exit
naturally under a timeout: observing the client result alone misses a live, abandoned filesystem request.
For the default override event append, resolve the destination with `daemonEventsPath`, then open it
with `O_WRONLY | O_APPEND | O_CREAT | O_NONBLOCK | O_NOFOLLOW` (guard optional flags). Check the
opened descriptor with `fstat` and write only to a regular file, always closing it. A path `lstat`
before a blocking append leaves a swap-to-FIFO race that the persistence timeout cannot cancel.
Skip errors and non-regular destinations without recording the pair as emitted; injected event
writers retain their IO seam. Keep the existing parent-directory restriction. Compare the emitted
JSON line byte-for-byte with `appendDaemonEvent` for the same input and timestamp.
Keep the separate native daemon-events FIFO case, including client success and absent pair state,
alongside symlink, directory and invalid-parent cases and real missing/existing regular-file writes.

## Admission imports and daemon closures

Heavy admission is imported by review, promotion, self-sync and smoke machinery. A computed import
anywhere in its static closure makes those consumers fall back to treating unrelated code as relevant.
Keep the host-selected client loader command-only: `remote-client-import.cjs` is required lazily at
remote execution, outside that static closure and Vitest's ESM transform. Preserve the bundled client's
relative resolution when `clientPath` is unset. Location-only event consumers import `handoff-path.mjs`,
not the handoff CLI with its Git publishing dependencies; the CLI re-exports the same path function.
`heavy-admission-import-boundary.test.mjs` proves the complete closure, actual bundled execution for
unset settings, lazy adapter loading in native Node, and real override event/provenance writes.
Run it alongside the remote-client, daemon closure/staleness, live-smoke and shape wiring regressions
through the host heavy-run queue; do not weaken their complete-closure assertions.
## Manual daemon pass (R247)

`node scripts/operations/run.mjs manual-daemon-pass --daemon=review --pr=123 --repo=owner/name --reason="daemon unavailable"`
runs one existing single-PR dispatch from the module's checkout, resolved from `import.meta.url`
independently of the caller's working directory. It reuses
`assertOperatorCliFresh` with automatic fallback disabled so a manual pass cannot silently move
to another checkout. The event and PR comment identify the executing checkout HEAD as `sha`.

Review uses `dispatchReviewByMode`; red-team uses `dispatchReviewJob({ redTeamOnly: true })`,
which owns the existing seat dispatch, result writing and gate application. Both belong to the
review daemon for health admission. A healthy, non-quarantined daemon refuses unless
`--force-while-healthy` is supplied. Unknown health or corrupt quarantine evidence refuses even
with that flag; restore the daemon-status readers before retrying.
Dispatch leaves `root` to the shared dispatcher's module checkout default, as the review daemon
does. Its lane-checkout refusal still applies; run from an up-to-date control clone when refused.

Fix refuses with “no entry point”: `reconcile-fix-dispatch.mjs#dispatchFix` requires the prepared
daemon plan and `fix-run.mjs#runFixCli` requires a session, ref and prompt file;
`runReconcileFixDispatch` sweeps a repository. Verify also refuses: `verify`/`createChecksRunner`
accepts a checkout, the verify daemon calls `verify-dispatch.mjs#runVerifyDispatch` to scan pools,
and `runLaneGate`/`createVerifyGateJobs.launch` require prepared lane/head/marker evidence.
Neither daemon exports a single-PR entry point accepting repo/pr. These refusals remain explicit until their owners
expose reusable entry points; do not reconstruct daemon planning in this operation.

Admitted passes post a manual R247 PR comment only after dispatch returns, so dispatch refusals
(including the real job/session lane-checkout guard) leave no comment. Every sink attempt, including
freshness/health/no-entry-point refusal, appends one `manual-daemon-pass` JSONL event using the
shared handoff event path (`WE_DAEMON_EVENTS` overrides it in tests). Events retain `at`, `kind`,
`repo`, `pr`, `daemon` and add `ts`, `reason`, `sha`, `result`. Invalid CLI arguments are rejected
by the generated declaration/parser before the sink runs. The effect is non-idempotent, so an
indeterminate run must be inspected before starting a new pass. Focused proof lives in
`scripts/operations/__tests__/manual-daemon-pass.test.mjs`; operation enumeration and declaration
map coverage live in `runner-freshness.test.mjs` and `http-adapter.test.mjs`. `scripts/codemap.mjs`
discovers script modules dynamically and has no hand-maintained operation list.

## Raw red-team recovery witnesses (#7537)

Recovery fixtures persist the panel read as a `review-pr` run and inject the scorecard store;
`status.loopPayload` is deliberately truncated. Bind abandonment to raw writer bytes and seat/run
evidence, then test mutations before queued admission. Never normalize the status in a reader.
Inject raw witness/probe failures directly for liveness refusals; do not infer them from normalized drain flags.
Only a raw `running` writer can infer an interrupted failure from a single failed seat and no result.
A dead `queued` writer with an existing failed seat and no result must refuse planning, abandonment and admission
without spending either marker; test null/missing results and zero/missing retry counts alongside running recovery.
The dead-owner and skip-settlement breaks are discovered from disk and run with `vitest.soak.config.ts` using the shared repo registry.
Status-write claims record the holder's PID, birth time, host and PID namespace. The recovery-witness
fixtures cover reused PIDs in abandonment and every ordinary status write, live and unreadable
identities, initialization grace, legacy numeric claims, and post-move identity verification.
The dead-owner soak includes a 24-hour-old claim whose numeric PID is alive but whose birth time
belongs to a dead owner; recovery must dispatch and publish exactly once. Preserve the numeric
first line for older writers. Legacy claims with a live PID and no birth time remain protected;
inspect the owner before manually removing such a claim, since age alone cannot prove it dead.
## Forge coverage timestamp parity

Remote transport stubs must answer the worktree-binding probe before inventory or SSH;
use `fixtures/forge-bound-git.mjs` in injected-Git fixtures so transport-failure tests
reach their intended run/finish branch. Keep their exact dispatch and no-local-rerun assertions.

Legacy coverage report rewrites must restore the timestamp captured from the open source file.
Re-reading the staged timestamp and converting it again can truncate another microsecond,
making coverage older than a source with the same original mtime. The absolute-path coverage
table in `scripts/readiness/__tests__/remote-exec.test.mjs` pins equal fractional mtimes and
compares staged nanoseconds before its `cpSync` transport loses sub-millisecond precision.

## Forge tracked-symlink parity

Forge projects stage-0 index symlinks to regular files; it never ships or follows a
symlink during transfer. The link's working bytes must hash to its index blob OID,
all parent and target directories must be real directories, and the target
must stay inside the repository and contain tracked content. This rule applies to
every path, including the memory and skills bridges. Untracked, changed, unmerged,
escaping or incomplete links refuse with `unshipped-symlink`. Cyclic projections
also refuse; expanding links share the walk's count/byte limits and report
`manifest-walk-limit` when those limits are exceeded.

Apply the path policy to every projected leaf, including nested aliases and normalized
`node_modules` components. Excluded aliases refuse with `unshipped-symlink` in full
and delta builds. Only the exact `.claude/skills/` and `.claude/agent-memory/` prefixes
are exempt from the dot-directory exclusion; their remaining path components still
must pass policy. The named policy-excluded tracked-alias table includes credential,
dot-directory, NFKC and invisible-character variants and checks refusal before transport.

Manifest refusals keep the reason code separate from `detail`: the offending path
relative to the checkout, decoded as lossy UTF-8 and kept on one line. Preserve
this detail through verification wrappers and remote fallback; heavy admission
logs it with the shared `oneLine` sanitizer and bound.

Symlink-detail fixtures must use valid manifest byte paths: invalid UTF-8, tabs,
ESC, DEL and Unicode line separators can exercise lossy decoding and sanitization,
but LF/CR are rejected by `pathParts` before the inventory symlink check. Keep
separate negative cases for LF/CR that assert rejection before filesystem inspection.

Projected entries retain their regular `sourcePath` and link evidence for staging
reverification. Delta manifests always transfer projected leaves, including unchanged
ones: their alias paths have no corresponding regular Git blob for digest assembly.
Keep the full/delta filesystem oracle, negative admission cases and staging-swap
case in `forge-manifest-parity.test.mjs`, plus the real manifest/stager/worker fixture
in `remote-exec.test.mjs`. Run these and the affected fast-manifest/offload suites
through the host heavy-admission queue.

## Forge ignored leaves under tracked directory links

Ignored non-test regular files under a tracked directory link's source are omitted
at both ordinary and projected paths. The filesystem cross-check uses the fresh
ignored byte inventory; it still refuses untracked symlinks, missing projections
for non-ignored regular files, and policy-excluded source leaves, even when ignored.
`forge-manifest-parity.test.mjs` rows 20–25 and 31 cover those boundaries for full and
delta manifests, including ignored runtime JSON beside a `node_modules/.bin` symlink
and the earlier `ignored-test-file` refusal. Row 20 omits ignored runtime data at the
excluded `.claude/skills` alias only when the leaf is not source code and the remainder
after the link prefix is not policy-excluded; row 31 retains omission parity through an allowed alias.
Check every projected alias before skipping an ignored leaf, including nested link
projections: a non-test source can become a test under `tests/`, or acquire an
excluded component. Rows 26–30 pin those refusals and benign nested omissions for
full and delta manifests. Alias expansion shares the filesystem walk's limits and
refuses with `manifest-walk-limit` (local fallback) when that budget is exhausted.


## Forge ignored test discovery

Git ignores and Vitest discovery do not establish that a file is unused. A selected
`a.test.mjs` can import an ignored `b.test.mjs` even when filename filters, config excludes,
workspace selection or include patterns omit `b.test.mjs` from `globTestFiles(filters)`.
Static imports, re-exports, dynamic imports and imports through helpers all need the
dependency bytes at execution time. Discovery alone is insufficient evidence for omission.

Full and delta manifest admission therefore retain `ignored-test-file` local fallback for
every ignored test-shaped file outside dependency/Git internals. The independent filesystem
walk also refuses unshipped tests (`unshipped-test-file`) and ignored leaves projected into
test paths by tracked directory aliases (`unshipped-symlink`), including nested aliases.
No discovery result, argv, environment, warm base or retry exempts those checks. Until
dependency inclusion can be established, use local execution through heavy admission.
The refusal names the path; no remote prepare, transfer or execution follows it.

`forge-test-selection.mjs` remains a bounded diagnostic of test entry points, separate from
manifest admission. Its native child resolves the lane's Vitest and physical cwd, mirrors the
CLI environment prelude and closes discovery without running tests. Its 60-second SIGKILL
deadline, 4 MiB output bound and conservative error handling do not prove dependency closure.
Keep the real-Vitest regression showing that an ignored dependency executes despite being
absent from discovery, along with full/delta and pre-transport refusal tests for all import
shapes and the filesystem/alias checks. Invalid environments continue to retain manifest
refusal without launching discovery. Warm bases export tracked Git entries only, and policy
exclusions still refuse test-shaped entries.

A credential-named alias is refused like any excluded path. The one exemption is the
`.claude/agent-memory/` bridge's exact image of a tracked `agent-memory-src/` source-extension
file that itself passed the public-blob check; any other credential-named alias still refuses.
Full/delta memory-bridge regressions also require index membership, matching public and index
blobs, and matching working bytes. A deleted source contributes neither a source entry nor an alias.
Review each exemption conjunct against a named fixture or an explicit upstream invariant.
The projection's index, source-classification and source-entry checks repeat source-admission
invariants: a credential source must pass the public-blob checks before entering the projection
corpus. Do not claim independent mutation coverage for those redundant checks from a test
that already refuses at source admission.


## Post-accept advisory shadow evidence

`review-loop-policy.test.mjs` exercises invalid settings with advisory-only findings, concurrent
ledger writers (including separate Node processes), malformed persisted rows, and later loop
observations. Accept-time `loopsAfter: null` means unmeasured; only later `kind: loops` observations
supply measurements. A numeric accept-time count seeds the per-accept measurements; only higher
counts advance the latest value per repo/PR/head. Equal or lower explicit replays append nothing,
and historical replay rows cannot lower the report or the next run's count. The named accept-count,
persisted-replay, and interleaved-accept probes in `review-loop-policy.test.mjs` pin these guarantees.
`review-loop-cli.test.mjs` compares every live effect against mode off for an
advisory-bearing accept, including settings and recorder failures.
Persisted observations lock beside the ledger for at most two seconds. A busy/orphaned lock
reports a shadow miss and preserves live review; an operator can inspect the writer and remove
an orphaned `.lock` before retrying the observation.

## Post-accept advisory replay probes

The shadow advisory ledger uses recorded order, unique accepted-head identities, and a per-accept
set of measured run IDs. Persist a run marker even when no earlier accept exists; otherwise a
restart can turn an old run into a later run against a newly accepted head. Historical accepts
also fence their own head when migrating to run markers. Probe partial fanout writes followed by
a later accept and restart, concurrent duplicate and distinct runs, and duplicate or inconsistent
persisted rows. The report and recorder share the replay reducer so skipped rows cannot suppress
a valid replacement or inflate measurements. Keep these probes in the three review-loop-policy,
review-loop-cli, and review-pr-io test files.


## Post-accept advisory production ratings

The CLI records later verdict ratings after the loop recorder has established the run marker.
`advisory-rating` rows name an earlier would-card accept and reuse its repository/PR/head identity.
Match cited findings with `roundCardsFindingsFingerprint`; without a valid path, require a stable
finding ID rather than the fingerprint's prose fallback. Replay and the writer share this identity
helper and the recorded-order boundary. Deduplicate by accepted head, finding identity, impact,
and verdict across runs. Both confirmed and plausible broken ratings have production writers;
only confirmed ratings increase `laterBroken`, while plausible ratings feed `unconfirmedBroken`.
The CLI regression compares all live effects with mode off and exercises replay and writer/logger
failures. Policy and persisted-IO probes cover refusal, lock ownership, and concurrent deduplication.

The auto-discovered `post-accept-advisory-shadow-replay` soak scenario drives the production
review loop with in-memory runs, ledger IO and effect sinks. It replays an accepted head and
a later reviewed head, compares off/shadow/on live effects, distinguishes confirmed from plausible
broken ratings, and injects writer and logger failures without contacting GitHub or changing Git.

## Review label body-file checkout regression

Keep staging `root` separate from the label child's `cwd`: `--cwd` reaches the sinks through
`resolveOperation`. Test checkout A staging against checkout B's `bodyFileRoots`, with a separate
temp root so a host-temp fixture cannot hide the mismatch. The `review-label-body-child-cwd`
soak break probes the real sink to decide fix presence and checks private-copy cleanup. Its replay
and the unit regression inject hermetic IO via `resolveOperation`'s `sinkFactory`; only the
operation builder supplies `cwd`, so removing that forwarding must fail their existing assertions.

## Verdict-ledger contention regression (R365 fix 2)

`verdict-ledger-io.test.mjs` uses local bare origins and real rejected pushes to
exercise repeated push races. Its injected monotonic clock models slow attempts
without sleeping on the host; the legacy-delay witness exhausts eight attempts,
while yielding at least one measured attempt duration lets the writer land.
Keep the real rejection assertions alongside the clock model: simulated elapsed
time alone is not evidence of a Git failure. Exhaustion still refuses clearing
rows, and the F4 diagnostics retain a bounded first-line Git cause.
## Persisted pending and queue retention

Every new persisted pending/queue file needs a documented TTL or maximum entry count and a named test
that exercises expiry or capacity. Bound consumer work on historical files too, before expensive probes.
Test terminal cleanup separately from successful delivery, preserve concurrent replacement identities,
and reach throwing emitters before asserting retry retention. Overlay adoption uses a seven-day TTL and
128 entries per clone; terminal loader outcomes remove their own registration nonce.
An adoption-during-wait cleanup test must observe a persisted pending record during at least one
polling sleep, then adoption and cleanup; immediate adoption alone does not exercise the wait path.

For new operation refusal branches, use table-driven cases for every bad-input detail and invalid numeric
shape, and assert the operator-facing fallback text. Pair state producers with a consumer integration test;
test failed persistence warnings explicitly so callers cannot promise an event that was never tracked.

## UID scanner idle proofs

An absent UID does not guarantee an idle result from a shared host's `/proc`: repeated process
churn or unreadable credentials deliberately retain reservations. In `forge-exec-run-reap.test.mjs`,
keep the live host busy probe, but pin the idle probe's PID listing to the test process and read
its real status file. Inject process churn, unreadable entries, and settled scans separately to
verify the production scanner's fail-closed behavior without relying on host quiescence.

## PR sweep invariant replay (R437)

`scripts/conveyor/__tests__/pr-sweep.test.mjs` covers the all-open-PR shell, state clocks
independent of `updatedAt`, dependency ordering, and alert-backoff migration. Backoff is
explicit in `prSweep.alertBackoffMinutes`; omitted settings retain legacy one-shot callers.
Dependency annotations are report-only and scoped to one repository. Markdown quotations,
fences and inline code do not create dependency edges. The four incident shapes are replayed
with injected readers in `pr-sweep-invariant-four-cases.soak.test.mjs`; run that file with
`--config vitest.soak.config.ts` through heavy admission (the unit config excludes soak files).

PR dependency edges require the target in the same repository's current open-PR listing.
The named blocker-removal regression in `pr-sweep.test.mjs` keeps the textual annotation
unchanged while removing the target, then proves the dependent regains a stall episode and alert.
The named cross-repository number-collision regression lists the same dependent number in
two repositories, with its blocker open only in one and absent or merged in the other.
Both listing orders must preserve the other repository's stall episode and eventual alert.
Its same-repository control uses
`Blocked by: #6244`; dependency phrases accept an optional colon, still excluding quoted
examples and references split across lines.

`prSweep.deadlineMinutes` accepts either a positive scalar for every action budget or a
per-action map. The settings-to-evaluator contract cases in `pr-sweep.test.mjs` exercise
both shapes from tool and environment settings, including effective deadlines and provenance.

When the invariant digest producer is enabled, its owner-signal failures must mark the shared digest incomplete.
`pr-stall-digest.test.mjs` exercises the real sweep and feed publisher across an owner-read
failure, recovery, and a later confirmed PR removal: incomplete evidence preserves the open
invariant item, while a complete listing may clear it.

Dependency extraction uses Markdown block structure to exclude indented code and lazy
blockquote continuations as well as fences; inline code retains the conservative exclusion
for unterminated spans. The indented/quoted-example sweep regressions prove these examples
cannot suppress a stall episode. Empty diffs take precedence over dependency waits in the
action, deadline, violation, legacy report, and digest while preserving dependency metadata.
The four-case soak keeps a live blocker on its empty-diff fixture to pin that precedence.

Legacy sweep/detector rows retain their original shape unless dependencies, empty-diff
precedence, or configured alert backoff require enrichment. New invariant rows carry their
own metadata; the feed serializer omits extensions absent from a legacy item. An explicit
sweep-off or digest-false pass preserves detector-only behavior: agent listing failures do
not make the independent detector incomplete, while enabled invariant producers still
preserve published items when ownership cannot be read.

The named `mode=off`, `digest=false`, and `enabled invariant producer` cases in
`pr-stall-digest.test.mjs` seed a real detector feed item before an owner-read failure.
With independent PR/detector reads succeeding, the disabled producers allow complete
passes to clear the stale item; the enabled producer preserves it as incomplete evidence.
The tests also require the detector digest to remain enabled, excluding disable-time
clearing as a false-positive proof of detector completeness.

## Shard split-retry evidence

`verify-shard-run` retries incomplete inventory once in at most two halves to surface
failures. The first TIMEOUT, NOT-RUN, or FAIL half
keeps its status (TIMEOUT/NOT-RUN exit 124). Otherwise, observed failure evidence
makes the shard FAIL (exit 1). The shard settles PASS (exit 0) only when every half
passes with exit 0, no signal, and complete inventory; the halves together cover
exactly the shard's files; and every assertion in every reported retry file is
`passed`, with no observed failure, infrastructure exit, or load deferral.
Missing assertions and pending/skipped/todo assertions keep it UNSETTLED,
as do missing or oversized half reports, load deferral, or an unresolved exit 75.
Every other retry outcome is UNSETTLED (exit 75). Retry output and
failure details remain visible, and each shard contributes one final result.
Admission forwards child exit codes, so exit 75 cannot prove the command never ran;
nonzero exits other than 75 are failure evidence even without inventory, and
cannot be cleared by passing retries. Exit 0 or 75 with missing inventory remains
unsettled-eligible in the absence of failure evidence. Ordinary complete remote
failures can be cleared by a complete passing confirmation: local in the shard wrapper,
a second Forge job in ordinary phases (Mac fallback only when Forge is unreachable).
Incomplete shards retain failure evidence, including
a complete remote failure or nonzero exit followed by incomplete local confirmation
and passing split retries.
Infrastructure
exits retain their classification, and UNSETTLED retains `verify-unsettled` only
when the caller supplies no failing-test identities (`failureDetails.tests` is empty
or absent); an empty collector object or progress summary is not a test failure.
Exit 75 with recorded failures stays red and does not authorize confirmation
in either path. Ordinary remote phases confirm a reported remote exit 75 without
failures on Forge because the nested admission wrapper can use it for deferral. The shard wrapper owns its
own confirmation and retry, so its terminal UNSETTLED result is never confirmed
again by verify-lane. Signals, watchdog timeouts, unknown run locations, and
reported local failures still prohibit remote confirmation.
First-attempt passes are unchanged. The scoped regressions live in
`scripts/lib/__tests__/verify-shard-run.test.mjs`; run them through heavy admission.
The cross-path confirmation policy is pinned in `verify-remote-routing-shard.test.mjs`,
and `verify-lane.test.mjs` exercises exit 75 without FAIL output through the real CLI.
Child report identities re-emitted as FAIL lines must strip C0/C1 controls and Unicode
line separators; the hostile-input table checks the resulting failure collector entries.
When changing an existing test's expected verdict, disclose the behavior change in
the PR description so reviewers can distinguish a policy change from a regression fix.

Persistent GitHub 5xx soak fixtures must account for both retry ladders: `withListRetry`
repeats the list read three times, and each attempt can sleep again in `gh-throttle`.
The `smoke-github-outage` break pins `WE_GH_LIST_BACKOFF_MS=5,5` and
`WE_GH_JSON_RETRY_BACKOFF_MS=5` before the daemon forks. This preserves exhausted,
fail-closed reads across reconcile and dispatch smoke passes within the unchanged
90-second tick bound; shortening only the outer list backoff does not suffice.

## Lane release preservation guard

`lane-pool release` checks HEAD and every local branch against the branch tips the pool's canonical
origin lists right now (`ls-remote` checked against the primary checkout and run outside any repository, so a
helper planted in the primary after the check never runs; `ops/*` excluded) after known-litter
cleanup and salvage. No local `refs/remotes/*` ref is proof: stale, forged and symbolic-alias tracking
refs all still refuse. A listed tip the lane has not fetched triggers one hardened fetch before refusing.
That fetch is object-only: it writes into a fresh `refs/release-verify/<nonce>/*` namespace (no
`FETCH_HEAD`), which it deletes again without dereferencing, so it never writes a lane-controlled ref.
A symbolic ref under `refs/remotes/origin/` other than the ordinary `origin/HEAD` alias refuses before
any fetch (the salvage fetch too), and if any local branch, the stash or HEAD moved during the fetch,
release refuses naming the ref instead of recomputing the proof.
Each snapshotted ref kind has a named mutation scenario: a branch moved or deleted, a detached HEAD moved,
HEAD switched to a twin branch, and the stash moved or dropped. The snapshot also records every stash reflog
entry, so dropping an older entry while the tip stays refuses too (its own row). Rows whose move hides the work
then release with no fault, so only the movement check kept it; the other rows still refuse on that retry.
An unresolved origin or an unreadable listing refuses; every named pool in a fixture therefore needs
its primary checkout (a sibling of the reference) so release can resolve that origin.
The listing checks the primary's config with a primary-only rule: ordinary extra remotes (`upstream`, a fork)
and operator auth/signing keys pass; URL rewrites (`insteadOf` / `pushInsteadOf`) and any remote named like the
canonical origin URL still refuse. Salvage transport (`fetchHeads`, `push`, `remoteSha`) keeps the stricter lane rule.
Tracked changes are read with `--ignore-submodules=none`, and assume-unchanged / skip-worktree entries
are compared by executable mode and content, so index flags and submodule-ignore config cannot hide an edit
or a chmod. Past 1000 flagged entries the check fails closed; flagged links and gitlinks are reported, never trusted.
Every evidence read drops inherited git config env first (`GIT_CONFIG_PARAMETERS`, `GIT_CONFIG_COUNT/KEY/VALUE`,
global and system config), so a caller's `core.fileMode=false` cannot hide a chmod. Tests pass such env through
`runPool`'s `extraEnv`. The refusal's preservation command pushes to the canonical origin URL, not the lane's
own `origin` remote, which the lane can rewrite.
Known limit: other entries still trust the index stat cache, so a lane that hand-rewrites `.git/index`
with stat fields matching an edited file reads clean. Release does not refuse that shape yet; the
bounded content check is #8143. Tests must not promise refusal for it until that lands.
A lane whose `.git` is not a real directory, carries a `.git/commondir`, or does not resolve its git dir and
common dir to its own `.git` refuses before any release work (config scrub, litter cleanup, salvage push,
evidence reads): those redirect refs, objects and config to another repository, so every later step would
read or write the wrong one. `--discard` does not override it; it is listed with `reason: 'git-dir-redirected'`.
Its tests also run with recovery on, with an ahead commit and litter present, and assert no salvage ref, no
salvage record and the litter kept; a control case shows the same spy sees an un-redirected lane's salvage.
The 1000-entry hash bound is pinned by tampering only the last, then only the first, of exactly 1000 flagged
entries (each refuses by name), and by 1001 flagged entries failing closed.
Untracked files deliberately do not block release: the guard covers tracked changes only.
URL-based salvage may leave no tracking ref: only its verified
remote SHA is an additional exclusion, and unrelated local branches still block release. Tests that
intentionally release tracked edits or unpreserved commits must pass `--discard` explicitly; `--force`
only overrides ownership. Unreadable or oversized Git evidence keeps the lease and names manual
inspection or deliberate `--discard` as the operator fallback.
A work refusal exits 1, names each kept lane in `--json` (`kept: [{ pool?, lane, reason: 'unpushed-work', details }]`)
and journals a loud `release-refused` line. A failed card save does the same with `reason: 'card-salvage-failed'`;
a lane hold stays exit 0 (it journals `hold-refused`) but is listed with `reason: 'held'`. Tests pin the exit code,
the `kept` list and the journal line. Callers that ignore the exit code (the drain's release-on-land,
a launch-failure un-reserve, the reaper) do not yet read `kept`; that caller-side work is #8142.
Canonical-origin isolation fixtures must assert refusal and an unchanged lease when the owning pool's
origin is unresolved. Reclaim fixtures with rejected salvage must first assert that reaper release
refuses, then explicitly discard the lease to exercise reclaim on unpreserved work. The card-filer soak
likewise checks that unreadable status keeps the lease before testing a deliberate discard.

## Author-stamp repair daemon wiring

PR author logins from `gh pr view` can carry `app/`, while GraphQL edit editor logins do not.
Normalize only the PR author by removing one leading `app/` and comparing case-insensitively.
The review daemon must explicitly pass `restoreStamps: sweepAuthorStamps` to hold reconciliation,
including with shared PR reads: an injected listing otherwise suppresses the default stamp sweep.
Keep daemon wiring tests hermetic by inspecting the passed function without invoking it;
the stamp and hold-reconcile suites exercise the repair through injected IO.
Every default restoration read (listing, live body, history, pre-write body) goes through
`createMqLiveReader`, so the smoke read memo (`WE_GH_READ_MEMO_DIR`) can never serve the pre-write
comparison a cached body. The regression drives the real `gh-throttle` memo with a fake `gh`.
Hold reconciliation's default PR state, review and comment readers (`createLiveHoldReaders`) strip
the memo too, because `readLiveState` is re-read right before each label write.

### Author-stamp restoration evidence

`author-stamp-restore` fixtures must preserve GraphQL editor `__typename` alongside
`login`: `app/X` PR authors match only `Bot` editors, and plain `X` authors match only
`User` editors. Missing or unknown types refuse. Historical bodies must be plain
snapshots; a hunk header, word-diff token (`[-`, `-]`, `{+`, `+}`), or HTML in any snapshot
refuses the whole history without writing. Every occurrence of `authored-by-actor:`
must belong to a complete marker occupying an entire unindented line outside a code
fence, with only optional trailing whitespace. Exercise malformed markers in an
otherwise eligible oldest author snapshot, without an earlier forgery masking the
refusal; keep the pr-land final standalone marker as a positive case. Refusal directs operators to inspect
the complete GitHub history manually; never turn ambiguous delta text into a stamp.

## Bounded review run scans

Review evidence scans stat candidates before parsing, read them by mtime descending (equal mtimes by
ascending id, for drain and recovery alike, so both read the same window), and parse at most `runs.scan.maxParses` (standard default 300) per read, including historical/recovery fallbacks.
The setting resolves through the shared standard/platform/tool cascade; `scripts/settings/runs-scan.json`
leaves the tool value unset so platform preferences apply. No environment override is added.
The shared finder continues from its cursor; it never retains a folder of payloads. Exhausting the
budget before completion returns `{ok:false, reason:"scan-capped"}` and logs the limit/source. The
enqueue gate, status labels and recovery scheduler hold on unknown evidence. A confirmed break
recorded in the PR's comments still takes precedence: the gate returns its send-back hold and the
status labels mark the PR `red-team:blocked`. Past the red-team deadline, unknown evidence never
counts as "no run": it is neither re-requested nor enqueued by the operator override, and it holds
with its reason named. Inspect omitted run
records before deliberately raising the limit. Genuine folder exhaustion still means no match.
Choose both head-specific and any-head matches by read-step `startedAt`, never file mtime.
A record is written after its read step starts, so its mtime is an upper bound on that start.
The scan therefore stops early, well below the cap, once every unread record was last written
more than 2 s (`RUN_MTIME_SLACK_MS`) before the exact-head match started: none of them can be a
newer run. A match whose start cannot rule out the omitted records still holds as `scan-capped`.
With no exact-head match in a capped window, a carried head still resolves through the any-head
query once the newest same-PR run started after every omitted record was written, and a head with a
status file also needs every omitted record written no later than that status. An unreviewed head
holds: past the cap, the absence of an exact-head run cannot be proven.
Recovery's carry fallback reuses the same scan, so one recovery read stays inside one parse budget.
When recovery's own exact-head query is capped, it reads that carry fallback before holding: a
carry the drain can settle from the scan is returned as carry evidence with no newest run (which
recovery never treats as owed); any other capped answer still holds as `scan-capped`.
Equal starts retain the drain's ascending / recovery's descending ID tie order. A start-less
same-PR run last written before the selected run started is older and ignored; any other start-less
run among two or more returns `run-start-missing` and holds. A single run needs no ordering and
remains usable without a timestamp. A newer unfinished attempt holds as `review-unfinished`.
A verdict-less run that run-store calls terminal (nothing pending or in flight) and that has not been
written for an hour (`ABANDONED_REVIEW_AFTER_MS`) is abandoned: it is neither evidence nor unfinished,
so a crashed re-review cannot hold a PR forever. A run waiting on a pending step or effect is never
abandoned, and neither is a rewound resume (`resumeOf`), which the review loop may still finish.
Unreadable records still throw, never skip.

Review discovery first tries the bounded `<runs-dir-name>-review-index.json` sidecar beside the
resolved runs directory. The run-store writer updates it fail-soft under a file lock; drain's complete
open-PR context advances persisted per-id verification (50 review records total per tick). Partial
backfills are staged, never published. Indexed payloads still pass the same PR/head, ordering and
unfinished-review checks. Missing/corrupt/unverified/overflowed hints take the original bounded scan;
`scan-capped` still holds. Indexed payload read attempts and the fallback share one
`runs.scan.maxParses` budget (standard default 300), including failed reads; cached indexed payloads
count once.
The drain and recovery find a PR's runs by name in the live runs directory. A record may be left
unread only when those names exceed the scan budget, and only when the full backfill has read it,
found it belongs to another PR, and its file identity (device, inode, size, change and birth time,
modification time) is still the same. A record of this PR, and any new, changed or unverified record,
is read. A left-out record that changes or goes away during the scan restarts it once, then holds.
Index bounds are 512 PR keys and 32 ids per key. The index file is at most 4 MiB. The backfill
progress file (`.backfill`) and the side files are at most 8 MiB each, and the store at most 24,000
records. A list longer than 1,000 rows moves beside the index into `.files-open`, `.files-full` or
`.verified`, and the index keeps its digest. Failed-append markers live in `.poison/`; more than
1,000 of them are recorded as one digest. These files must be regular files. Per-PR
overflow becomes an empty sentinel, forcing fallback instead of silently discarding a review.
On a persistent backfill error or overflow, inspect omitted records manually; the index cannot clear
unknown evidence. The scoped regressions are `review-run-index`, `drain-red-team-evidence`,
`stream-filter-runs`, and the settings layout test `settings-files`; use heavy admission.


## Refused referral reviews re-read standing rulings

A `stageVerdict` refusal has consumed its confirm and has no `pending` step. Preserve that
shape in `reviewRunEvidence`; live thread evidence must stay outside its durable projection cache.
Before releasing or rewinding this refusal, re-derive `mandatoryReferralState` through
`liveReferralState`, requiring every saved pending finding key in the same run/head record.
Reason tokens such as `author-stamp-missing` (`PENDING_REASON_TOKENS`, the one set `attempted`,
`count` and this check share) name no finding: the empty
live pending list answers them, so an unstamped PR body still resumes once every finding is ruled. Missing
records, partial rulings, malformed comments, unreadable cards and subject mismatches keep it
blocked. A comment timestamp alone cannot prove a ruling stands. Reuse `mandatoryReferrals`
rewind so the sink, reducer and acceptance gates still decide the resulting verdict.
`review-ruling-resume.test.mjs` covers explicit and automatic resumes without new jurors,
and the closed paths; run it and the referral-hold suites through heavy-admission.


## Suspended mandatory-referral handoff (R746)

A `review-pr` run pending an effect at `mandatoryReferrals` is incomplete panel evidence,
but a recorded referral ruling on its unchanged head can wake that exact pending effect.
`review-ruling-resume.test.mjs` covers in-place replay, unchanged effect keys, no new panel,
and the separate `RESUME_MAX_ATTEMPTS` budget. Do not route existing `resumeOf` persistence
retries through this path: they retain their original retry accounting.
The judge facts reader observes the shared run store; hermetic facts fixtures must inject
`findSuspendedRuns`. `suspended-referral-run.test.mjs` covers the bounded scan and window
cascade; judge facts IO tests cover durable per-run alert claims and ruled-finding suppression.
Alert claims never expire automatically: uncertain publication requires operator inspection
of `referral-judge-alert-claims` in the shared runs directory, rather than a liveness probe.


## Audit path grammar integration

Audit verdicts use `audit-path.mjs`: a report outside the strict grammar is protected, even
when no configured glob names it. Malformed configured protected patterns abort settings
loading. Keep valid-path shipping controls separate from rejected-pattern fixtures; the
legacy permissive parser's prose-wrapped shipping cases conflict with this strict grammar.

## Shared clone owner election and deferred-mutation retries

`daemon-clone-single-owner.test.mjs` pins live-key election using stable string ordering,
reader-clock heartbeat ages with a 30-second future-skew bound, and monotonic persisted epochs.
Election and rebuild execution share a coordination mutex, independent of the reader/writer
locks. A live local process retains that fence through a paused event loop; a provably dead
process permits reclamation. Unknown lock liveness or corrupt/exhausted epochs defer rebuilds;
the operator must inspect and repair coordination evidence before rebuilding resumes.
`daemon-rebuild-request-failures.test.mjs` distinguishes explicit rebuild failures from neutral
job/lock outcomes, including persisted request retention. `daemon-self-sync-mutation-due.test.mjs`
requires failed/refused mutations to remain pending and retry on the next tick; only a completed
mutation enters handled-ID state. Run these and the affected lock/self-sync regressions through
`node scripts/readiness/heavy-admission.mjs run -- npx vitest run <scoped files>`.

## Live-owner watch import ordering

`createLiveOwnerWatchIo` loads dispatch and overlay module roots sequentially. These roots share
circular dependencies: starting them together with `Promise.all` deadlocks vite-node evaluation
before adapter construction. Keep the portable IO cases in `pr-live-owner-watch.test.mjs` at the
default timeout; injected dispatchers and lock identity probes keep their exercised IO local.
Load the real manual dispatcher and review job sequentially in the portable IO suite's bounded
`beforeAll` hook. The adapter tests share that production graph, including the job-side head
refusal cases; cold transforms must finish before the first adapter's five-second test budget
starts. Keep assertion timeouts unchanged and do not replace the real job dispatcher with a stub.
The fixture statically imports the real review-job module during collection and supplies it through
`loadReviewJob`. Keep that cyclic graph out of per-test dynamic loading; the head-change cases reuse
the same module and still exercise the production dispatchers with a fake job spawner.
Collect the review-job, manual-pass and reconcile-pass graph with static fixture imports so the
first review adapter case does not spend its five-second deadline on cold Vite transforms.
Retain the production lazy imports and the real dispatcher head-change refusal assertions.

Stalled living owners escalate to a rate-limited NEEDS-YOU event; activity age never proves death
or permits claim takeover. The portable IO regressions exercise production evidence, planning,
and admission for fix/build/review owners, retaining the live/unknown admission hold and checking
that fresh owners and unknown evidence cannot trigger takeover. The feed-tail regression uses
more than 2 MiB and spies on the actual read to pin offset, requested length, returned bytes, and
exclusion of the partial leading record.

Live-owner review recovery must use `runReconcilePass` admission with the complete comment
thread before the manual single-PR launcher. Re-arm comments, rather than the displayed round
label, carry the durable attempt budget. The manual launcher drops `expectedHead` on the review
path, so the watch IO hands it a loader that pins `expectedHead` and the resolved dispatch mode
on `dispatchReviewByMode`; the red-team path forwards it to `dispatchReviewJob` already. Session
mode has no job-side head pin, so review recovery refuses in that mode. The
`job refuses a head changed after the manual precheck` cases drive the real manual launcher and
job dispatcher with a job-side head that moved after the precheck, and assert no launch. Unknown
build-claim metadata blocks ownership classification; lease expiry alone never proves that its
owner is gone.

The decision log and smell state stay inside the 2 MiB read cap: the log is read as a byte tail
that must reach back past the one-hour dedup window (else it fails closed), and smell-state keys
older than the longest notify window are pruned on write. The hook-gap log is unpruned and written
by other sessions, so the self-audit tail-reads its newest records (byte and record caps) and says
so in its summary, rather than holding every pass once the log outgrows the read cap. The health
probe forwards only the tick budget to the bounded child, less a fixed start-up margin, and skips a
tick too short to leave one. That keeps the budget checks inside the kill timeout. It does not
bound the work after an intent record: with acting enabled, an action admitted near the end of
the budget can still be killed between `intent` and `did`, leaving a one-hour dedup hold with no
`action-failed` notice. This is a disclosed residual while acting is off by default; reserving
execute time before the intent write is owed before acting is enabled. Mode, `actEnabled` and
thresholds resolve in the child's own cascade, so health defaults never override a
settings-file or platform opt-in. The opt-in regression drives the real probe and child launch
and reads back the env the child received.

Live-owner watch ships report-only (R876): `actEnabled` defaults false regardless of mode.
The policy cascade logs its value and source; an explicit settings boolean true or
`WE_LIVE_OWNER_WATCH_ACT=1` opts in, and invalid policy closes acting. The pass keeps
would-do records and emits head-bound `no-live-owner` feed events (60-minute dedup),
system smells, and the self-audit line. The IO execution choke point refuses all mutations
before constructing action adapters, including red-team claim abandonment. Acting fixtures
must opt in explicitly; disabled-path tests cover each action kind even in mode on.
## Pinned-hook checkout roots

Pinned guard code must resolve operated-checkout paths through `scripts/lib/hook-root.mjs`,
independently of its source location. The launcher sets `WE_HOOK_ROOT` to the real Git toplevel
of its cwd; an unresolvable root denies. Keep direct-execution checks and resource imports tied
to `import.meta.url`. Direct calls retain the script-parent root.
`scripts/hooks/__tests__/hook-root.test.mjs` probes primary/lane protection, seeded daemon
paths and lint scope through the real launcher using isolated primary/worktree fixtures under
`TMPDIR`. The launcher tests execute the configured settings wrapper from linked worktrees
and clone lanes with replaced lane launchers and guards, proving dedicated-clone execution,
lane-root propagation and fail-closed denial when clone evidence is missing or incomplete.
Private scripts revisions and the sync/publication mutex protect delayed imports during
scheduled reset/clean; their lifetime is the owning guard invocation.

The launcher requires an empty porcelain status (including untracked files), HEAD equal to
`refs/remotes/origin/main`, and, when `WE_GUARD_ORIGIN` is set, an exact origin URL match.
All Git calls and the child guard receive an environment with every `GIT_*` variable removed;
other environment variables survive. Sync removes working-tree write bits after publication
and restores owner write access before refresh. Permissions discourage edits; launcher checks
remain mandatory. Launcher/sync tests cover dirty tracked and untracked files, divergent or
missing main refs, origin mismatches, hostile Git overrides and read-only refresh/late imports.


## Recovering a red-team result whose check was never published

The already-reviewed-head recovery in `review-red-team-on-skip.mjs` can publish a missing
head-bound check without dispatching another seat. Read trusted check evidence before planning
and again at publication; unreadable or existing runs never authorize replacement. The guarded
writer uses the same sealed-result disposition as drain finish publication, so a posted comment
cannot clear a stored break or unsealed result. Keep regression cases in
`review-red-team-on-skip.test.mjs` and `red-team-check-run.test.mjs`, including the second daemon
pass after success and an existing run appearing between reads. Run those files through heavy admission.
For no-result `not-owed` settlement, test trusted `clear-human` actor=operator provenance for exactly the live head and check publication before settlement.
Any holding seal blocks no-result `not-owed` planning and publication, the stored-review `clear` settlement and a re-stamp `carry` (live and carried-from head): unreadable, unsealed, legacy hold, or stored confirmed breaks (comments never lift it here). Test each shape, plus a seal that changes after fresh settlement planning, with no check or pending-label settlement and an operator-visible diagnostic. An absent seal or an empty break list still settles.
The seal is read from every source in hand (`storedSealRefusal`): the seal reader, the status the planner already read, and a fresh status re-read at each publish boundary (not-owed, clear, carry). Test a holding or unreadable seal that only the status carries, with the seal reader seeing none.
Wrong/missing/garbled head markers, other actors/authors, unreadable evidence and later holds keep the human-look skip; all policy-clear guards still apply.
Legacy bare `ran` recovery seals from already-read comments even with `red-team:clear`; test seal failures and non-legacy unsealed results.
Sealing never posts a comment, and the guarded publisher re-reads sealed evidence so stored breaks still block publication.
Immediately before recovery's POST, re-read the live head, sealed disposition and check fact.
Exercise late breaks/unsealed status, head moves with trusted result comments still present, and
runs arriving after the final absence read. Post-write verification must use the policy-clear
yield/correction path for concurrent held runs, including another policy-clear writer's yield.

## Red-team gate catch-up regressions

`scripts/lib/red-team-gate-catchup.test.mjs` pins send-back-only retry nomination,
including sent-back records and round-cap reopening. Card-only plans stay with the
in-job path, including failed card records. Its co-located path is explicitly included
in `vitest.config.ts`; the usual scripts glob only discovers `__tests__/`.
The failed-send-back soak replays the real apply gate with injected IO. Run both through
heavy admission; the standalone soak test uses `vitest.soak.config.ts`.

Any operator ruling or release record excludes the whole result from catch-up, even
when another finding remains open. Ambiguous records and unreadable or incomplete
dispositions nominate nothing and remain with the operator path. Automatic cap reopening
requires the same verified standing-ruling scope as apply; unreadable scope credits no
automatic grant. Unknown gate failures stop the result key and attempt one
`red-team-gate-stuck` publication for operator review.
## Delivery-flow policy preview (PR1)

`scripts/lib/delivery-flow.mjs` owns the standard class globs and ordered stage table.
`resolveDeliveryFlowPolicy()` uses the shared policy cascade: standard → platform →
repo `scripts/settings/delivery-flow.json` → JSON `WE_DELIVERY_FLOW`. Top-level keys
(including the classes object) replace whole; flows resolve per class through the
same cascade. Invalid stage lists drop only that class's value in that layer,
retaining the next valid lower layer. The required build/review spine is restored.
Protected classes (guard, merge, review, label, daemon) keep their standard order
and globs and require design; overlays can add globs or append new classes after
the protected prefix. A protected flow without design is invalid.
Only design accepts model, effort, timeoutMin and approve=false; other stages have
no setting consumer yet. Unsupported/unknown/empty or oversized scope selects guard;
narrow or repair the scope to recover its normal class. Unreadable layers retain
lower layers; an exception in the choke point returns the standard guard flow,
including design, and logs delivery-flow-unreadable once per failed call.

`node scripts/operations/run.mjs delivery-flow --scope=we:scripts/hooks/**` (or
`--num=<card>`, optionally `--json`) previews stages and provenance using compute
steps and memory-only run storage. It never executes stages. PR1 has no dispatch
consumer: the reader guard pins the only import to the show IO shell, reserving
dispatch-lane IO and the deliver-item wrapper for PR2. The delivery-flow*.test.mjs
suites cover all classes, mixed scopes, unsupported syntax and size bounds, cascade
replacement/provenance, invalid stages, mandatory spine restoration, reader failure,
and the real read-only CLI. Run them through the host heavy-admission queue.

Lease overlap intentionally retains an ancestor fallback for disjoint file/glob
pairs. Delivery classification refines `scopeEntriesOverlap` with the same module's
`globsMayIntersect` automaton; otherwise `scripts/**/merge-queue-*` captures
every scripts file. Keep both helpers shared; do not write another glob matcher.

### CI-held record resume budgets

CI-held record retries have two independent bounds: the label effect’s `unknownAttempts`
and the run’s `recordEffectResumeAttempts`. Project both through `reviewRunEvidence`
and check the shared `RESUME_MAX_ATTEMPTS` before planning a resume. Old raw runs without
a resume counter project zero; projections missing that evidence cannot prove eligibility.
Test the last eligible resume, exhaustion, and an exceeded budget against both the planner
and the driver; exhaustion must preserve the `review-unfinished` escalation. Explicit-resume
test argv must omit input flags (`--pr`, `--repo`), or parsing refuses before the replay guard.

Both saved counters must be non-negative safe integers. Only an absent raw run resume
counter defaults to zero; persisted null (including JSON-serialized NaN) is malformed.
Keep malformed CI-held evidence identifiable so explicit resumes also reach the shared
counter validator. Planner regressions must escalate `review-unfinished` without dispatch;
automatic and explicit driver probes must refuse without touching the run or label sink.

Automatic and explicit CI-held record resumes share one preparation guard: check both
retry budgets, re-read live acceptance clearance with `filed: true`, and force the label
sink’s strict CI gate even after timing settings change. Exercise both entry points with
revoked clearance and pending-to-green CI; refusal must leave the saved run untouched.

Persist `ciHeldRecord` before retrying the label effect: a subsequent pre-write refusal
(for example spawn EAGAIN) replaces its latest error. The saved provenance must keep
automatic discovery and explicit resume behind both guards and both retry budgets.
Exercise pending CI after timing settings change, revoked clearance, green completion,
and budget exhaustion after that intervening failure. Unknown pending outcomes remain
non-replayable; CI-held provenance does not establish that a write was never applied.

## Drain freeze read recovery

The named failed-cache-replacement regression seeds a clear, observes a live freeze while replacement fails, then forces a transient read before TTL expiry. Failed writes remove old evidence and block reuse in-process even when removal fails; only a successful cache write restores eligibility.

`freeze-last-good.test.mjs` exercises transient-read retries and persistent successful reads with an injected clock, sleep and temporary cache path. Reused evidence must keep its original fetch timestamp: rewriting it during reuse would let an outage extend a cached clear indefinitely. Expired, future-dated, corrupt or missing evidence holds the line. Permanent errors never reuse the cache. `freeze-unreadable-hold` retains the `red-main-hold` skip kind and `redMainHold` flag so pass-level admission and PR-comment suppression still apply. Run these tests through heavy admission.
## Canonical audit admission regression fixtures

Keep the default canonical checker in producer integration tests and replace only filesystem and
Git effects. Exercise both `open-pr` and direct `pr-land`, including dry runs, with a docs-only
changed-file list and missing evidence; refusal must precede publication. First-open fixtures need
an unpublished local head, an exact-head pass, and another head's fingerprinted history: fingerprint
the resolved local SHA without fetching the unpublished lane ref. A failed diff or main fetch still
refuses. Include valid JSON negative records with invalid timestamps or contradictory findings next
to an older pass, plus carried and waived paths; malformed records require repair before re-auditing.

## Canonical audit before opening PRs

`open-pr` and direct `pr-land` require the canonical codex-audit JSONL evidence, including in dry runs
and for docs-only changes. They resolve the local PR source to a full SHA and use the shared canonical
evaluator and origin/main coverage check. The record file comes from the same settings the audit writer
reads (`scripts/settings/prototype-load.json` beside these scripts), never the target checkout's, so
sibling-repo PRs work. WEAKENED requires a `ruledWeakened` waiver matching ref, full SHA and findings
exactly, from the same layers `prototype-load` reads: those settings, platform preferences, or the
operator ops store (`ruled-weakened-add`). Another head cannot supply the audit.

The card filer accepts only `ok === true`, `code === 0`, first verdict line `NOT WEAKENED`, and no
subsequent bare `WEAKENED`; stderr does not affect admission.

## Bounded red-team probe fairness

`scripts/lib/__tests__/red-team-dispatch-queue.test.mjs` pins a default of six probes per
repository per tick and a hard ceiling of 50. Invalid caps (including strings, fractions,
negative values and values above 50) use six; see `invalid configured cap %s falls back
to six actual probes` and the `invalid probe cap` cases for file, operator and direct input.
An unreadable or invalid operator policy uses the stricter of the valid file cap and six
(invalid or missing file caps count as six), while disabling capacity raises. See
`unreadable operator store restricts file cap %s to %i actual probes`.
Unreadable/unparseable settings files and a throwing floor loader still disable probes;
see `%s settings disables probes and logs settings unreadable loudly` and
`a throwing floor loader fails closed to zero probes, never the default six, and logs loudly`
in `skills-src/conveyor/__tests__/review-daemon-red-team-floor-refresh.test.mjs`.
The valid operator `redTeamQueue.maxProbesPerTick` leaf overrides the settings-file value.
Zero explicitly disables probes. Historical
two-probe rotation fixtures explicitly set their cap to two. The tests also pin
least-recently-probed turns persisted as optional `lastProbeTurn` entry fields.
Keep historical entries without the field loadable, reject malformed turns, and
exercise five still-blocked entries across three ticks with a reload between ticks.
Probe selection must preserve runnable FIFO admission and distinguish waiting for
a probe turn from disabled probes and runnable capacity holds.
Newly blocked entries (including runnable entries with an old turn) must join the
tail using the same overflow rebase as probe admission. Keep a probe's current turn
when it stays blocked. Replay two new planner skips per tick alongside four blocked
heads across restarts, and bound repeat probes by `ceil(blockedCount / 2)` ticks;
new arrivals must never overtake heads already waiting in the rotation.

The queue regression and `red-team-queue-stale-eviction` soak break replay live-state
maintenance across restarts. Terminal PRs are evicted even when stale planner candidates
still list them. Changed live heads are re-keyed in place with attempts and blocks reset;
unreadable evidence keeps entries, logs the failure, and defers admission. Reconciliation
runs inside the dispatch transaction so a thrown runner rolls back eviction and re-keying.
Planner skips retain the existing bounded, fair probe rotation.
Partial inventories never sync, enqueue, evict or re-key candidates: only known blocked
entries with a live OPEN read matching the stored head may be probed, using head-bound
refusals and raw PRs from those reads. Runnable entries wait for a complete inventory.
Only the PR reader's inventory or truncation errors enable this recovery; other failures skip it.
The `red-team-probe-cap-starvation` soak break reopens ten blocked entries between
ticks and requires multiple probes in one tick and all ten within two default ticks;
its `fixPresent` presence probe matches source text only. The separate `run()` scenario
executes queue behavior, including invalid-cap fallback and partial-inventory safety.
Presence detection alone is not evidence that the behavior works.

Acceptance claims must name a repository-qualified test file, case and expected assertions.
When documenting an invalid-input default, link the case that pins the actual fallback.
For this probe-cap change the mapping is:

| Acceptance | Contract test and assertions |
| --- | --- |
| Cap 10, absent cap, invalid caps, cap zero | `scripts/lib/__tests__/red-team-dispatch-queue.test.mjs`: `%s setting 10 probes all ten blocked entries in one tick`, `setting absent defaults to exactly six probes among ten blocked entries`, `invalid configured cap %s falls back to six actual probes`, `%s setting 0 disables probes and retains blocked entries`; assert actual probe identities/counts and retained membership for zero. The `invalid probe cap` group also covers raw/direct inputs. |
| Unreadable operator policy | Same file: `unreadable operator store restricts file cap %s to %i actual probes`; assert zero stays zero, three stays three, ten/fifty become six, and both capacity raises stay disabled. |
| Partial inventory | `skills-src/conveyor/__tests__/review-daemon-partial-list-red-team.test.mjs`: `partial inventory probes only live matching blocked heads while retaining entries and refusing unknown and draft PRs`; assert exact probe identities, matching raw heads, unchanged queue membership/head/attempt state and exclusion of closed, changed, unreadable, runnable and unknown PRs. `partial inventory host admission fails closed when %s` covers denied, null and throwing host reads; `partial inventory paused ticks retain all entries without probing` and `other list failures do not enable partial inventory probing or enqueue unknown PRs` pin the remaining guards. |
| Two default ticks over ten synthetic heads | `scripts/conveyor/soak/breaks/red-team-probe-cap-starvation.soak.test.mjs`: `ten blocked red-team heads receive probe turns within two default ticks`; `run()` requires all ten identities across persisted reloads. This does not establish production timing. |
| Live PRs after load | **PLANNED, not executed:** `specified accepted PRs receive head-bound probes within two post-load daemon ticks`, described below. |

The deployment verification `specified accepted PRs receive head-bound probes within two
post-load daemon ticks` is required after load. Record the deployed revision and UTC load
boundary, then the start/end boundaries of the first two complete review-daemon ticks for
`web-everything/web-everything`. Record each live head SHA for #7155, #7153, #7158, #7156,
#7149 and #6945 at load. By the second tick's end, require a queue `probe` log with that
PR identity and `head=<sha>` for every one of the six. Record the tick index and UTC probe
time for each identity; missing probes, missing boundaries, changed heads or unreadable
evidence leave the check unverified and require a new observation window. Save the six-row
record with the PR's fix evidence. A synthetic soak pass cannot satisfy this live check.
The `red-team-queue-verdict-evict` break also replays decided-head eviction: use
`isPublishableRedTeamResult(redTeamForHead(...))` over complete trusted comments,
then require readable carry/status/outbox evidence with no settlement owed and a
confirmed completed check (success or failure). Missing checks, unfinished carries,
unpublished carried checks, pending labels and unreadable evidence keep recovery queued.
Readable live fixtures must supply `comments: []` when no result exists; missing
comment evidence retains the entry and defers admission. Decided heads must stay
evicted when stale planner candidates return, including the card-only bypass.
Run the soak `.soak.test.mjs` with `--config vitest.soak.config.ts` through heavy admission.

## Timeout evidence synchronous worker pool

`timeout-evidence-pool.mjs` runs the unchanged collector once per red PR per pass,
with bounded child process groups and serial fallback for unavailable worker results.
`ci.timeoutEvidenceConcurrency` defaults to 4; 1 preserves the serial path, and
`WE_CI_TIMEOUT_EVIDENCE_CONCURRENCY` overrides the setting (valid range: 1–8).
`timeout-evidence-pool.test.mjs` uses the production worker and a local gh executable
to exercise throttle parity, exit markers and process-group cleanup.
Each detached group carries a watchdog with a pool-deadline-plus-five-second lifetime.
Planner SIGKILL/SIGTERM regressions wait for two real stub-gh workers, kill the planner,
then inspect non-zombie process-group members and the exact pool directory. A SIGSTOP
case keeps the planner alive to exercise the watchdog's independent lifetime bound.
The planner subprocess import uses Node's URL implementation, independent of the DOM
test environment. It waits at most three seconds for both gh stubs and their child PIDs
before atomically renaming the readiness record; the parent polls for at most eight
seconds and includes bounded planner stderr and exit details in readiness failures.
Liveness checks inspect `ps` states: absent processes and zombies are acceptable;
EPERM alone never proves termination. Unverifiable group cleanup propagates through
enrichment without serial fallback. Temp-directory removal is always attempted;
removal failures are logged without changing the result or cleanup error.
Run these tests with `reconcile-pass.test.mjs` through heavy-admission on a host
permitting process-group signals and process inspection.

The timeout-evidence pool fails closed before spawning: planner and worker probes mkdir
the throttle root and attempt to acquire/release a real sync slot. Machinery errors or
failed release after acquisition select serial evidence reads; a busy slot or timeout is
healthy and preserves worker admission. Worker probe failure exits before calling gh.
Worker fixtures use a scratch `WE_GH_THROTTLE_LOCK_ROOT` and explicit throttle cap so
host traffic and inherited capacity settings cannot change whether workers launch.
Probe refusal may emit no stderr: assert forwarding against worker stderr file sizes
captured before cleanup, with an explicit empty-file case that forwards nothing.
The pool is capped
by the live throttle cap. Result/stderr degradation cancels all active groups with the
same verified cleanup before serial fallback, and workers exit inside fail-open warnings
before the throttle can continue ungated. Named pool regressions cover zero-launch
planner refusal, zero-gh worker refusal, both degradation signals and cap bounds.


### Reconcile CLI timing diagnostics

Buffer planner-step timing lines at the reconcile CLI boundary and publish them only
after the whole pass succeeds. Suppressing only the throwing step is insufficient:
a successful earlier step can displace the failure summary used by live-smoke
classification. The CLI timing regression covers a failed read after a successful
step and successful JSON output; the GitHub-outage soak must hold as
`smoke-env-unavailable` without writing a smoke rejection.
Operator prototype-load waiver tests live in `scripts/operations/__tests__/ruled-weakened-store.test.mjs`.
Use an injected HOME and filesystem: the append-only ops store lives under
`~/workspace/.operations/coordination/ruled-weakened.jsonl`. Tool, platform, then ops entries
share the ref/full-SHA/ruling de-dup key; unreadable ops evidence warns and grants nothing.
The declared `ruled-weakened-add` CLI uses an array field with `repeatable: true` so each
`--finding=<string>` appends one verbatim value in order; ordinary array flags still take JSON.
Review lane setup uses one hardened environment for the config scrub, origin validation and fetch.
Global and system config point at the same temporary empty file, system config is disabled, and
inherited indexed config and config-source overrides are removed before applying the hardening
pins. The empty file is removed on success or failure. Before scrubbing, reject effective
`fetch.fsck.*`, `transfer.fsck.*`,
`receive.fsck.*`, and `fsck.*` keys, including worktree and include/includeIf config
(`git config --includes`, without `--local`): object-checking pins do not override severities or skip lists.
An unreadable check refuses fetching; only status 1 with empty output proves no matches.
Lane setup then reuses `scrubRiskyLaneConfig` before fetching, so removing include directives
cannot hide prohibited fsck settings from the check.
Retained `origin.uploadpack` and
`origin.vcs` must never select a command: fetch only the validated repository's explicit SSH URL,
with the lane-pool transport pins (`protocol.ext.allow=never` and
`--upload-pack=git-upload-pack`), plus `submodule.recurse=false` and `--no-recurse-submodules`:
populated submodules retain their own unscrubbed remote helpers. `review-job-fetch-security.test.mjs` uses real local repositories
and marker-writing helpers, proves the hostile fixtures execute through a remote-name fetch,
then exercises the production SSH URL without networking and verifies the marker stays absent.
Any scrub read/removal failure refuses fetching and records an infrastructure failure requiring
lane inspection/repair. Only the scrubber's intentionally retained exact origin keys are exempt.
SSH transport failure surfaces directly; there is no HTTPS fallback. The job suites
cover unreadable/oversized config, inherited global and lane URL rewrites, no fallback, and terminal failure labels.

Operator prototype-load waiver tests live in `scripts/operations/__tests__/ruled-weakened-store.test.mjs`.
Use an injected HOME and filesystem: the append-only ops store lives under
`~/workspace/.operations/coordination/ruled-weakened.jsonl`. Tool, platform, then ops entries
share the ref/full-SHA/ruling de-dup key; unreadable ops evidence warns and grants nothing.
The declared `ruled-weakened-add` CLI uses an array field with `repeatable: true` so each
`--finding=<string>` appends one verbatim value in order; ordinary array flags still take JSON.


## R986 I1 probation core (production wiring pending)

`scripts/lib/daemon-rebuild/probation.mjs` is a pure transition core, not a running
probation service. At adoption, `freezeProbation` takes the complete registered roster
for one clone and `readClosure(daemon, sha)` snapshots at proven-good and adopted heads.
A snapshot is `{ complete: true, files: { repoRelativePath: gitBlobId } }`; include
all imported files. Unknown, incomplete, empty or unreadable snapshots owe proof.
The core copies and validates each closure's files before the next `readClosure` call;
readers may reuse their result object or files map without changing earlier evidence.
An unknown or ambiguous roster refuses adoption: the operator must recover the roster.
`owed` stays fixed for this adoption. `recordProof` stores independent daemon records;
boot and completed tick evidence must name that daemon, agree on its PID and adopted
head, and show process start at/after adoption with a later completed tick. Callers
must obtain boot evidence from that daemon's process record, not from a sibling or
from the wrapper's first tick time. `evaluateProbation` passes only with all owed
records, or immediately for a known empty owed set. Non-owed evidence is a no-op.
Each entry uses the same sanitizing boundary to recursively capture enumerable data
properties and reject accessor descriptors without invoking getters or setters, including
when `records` precedes `owed` in key order. Validation and decisions use only the frozen
plain copy. State and evidence restored from JSON contain no accessors.
The boundary catches read/copy errors, rejects cycles and functions (except the separately
captured injected closure reader), memoizes aliases, and does not execute `toJSON`.
Copying is limited to 100,000 properties/array slots per entry.
Oversized input follows the same closed path; recover a bounded roster or state
before retrying, and treat an identity return from adoption as a refused adoption.
It preserves invalid values such as `undefined` and `NaN` for the validator rather than
silently dropping unknown fields or coercing values through JSON serialization.
Unreadable adoption options return the original options; readable but invalid rosters
still throw the operator recovery error. Unreadable proof/state input is a no-op for
`recordProof`; validation reports invalid state and evaluation stays pending.
A recorded proof returns a fresh frozen copy, so
mutating restored (for example JSON-parsed) state, a getter or a hidden key cannot
discharge another daemon. A no-op still returns the caller's own input object.
Legacy single-record state cannot promote; it requires operator recovery.

The probation tests adapt the WIP adoption clock/heads and invalid-tick cases. The
self-sync test uses the WIP injected rebuild/lock/closure fixture as a core consumer;
it does not establish production probation integration. Remaining wiring: enumerate
clone registrations, read both import closures by SHA, persist adoption and daemon
boot/tick records under a shared mutation lock, and advance proven-good only on pass.
No rollback, boot counting or probation deadline policy ships in this I1 core.

`scripts/conveyor/soak/breaks/probation-accessor-snapshot.mjs` replays the operator's
shared-files-map, records-getter-popping-owed, interacting-getters and throwing-boot probes against the real
core. Its soak wrapper is automatically registered by the breaks directory discovery.
The shared-map case pins an earlier repair; the records getter and top-level boot getter
reproduce the failure at `41aaa588c39397fc7ad7eca7f63e9bf5fa041483`. All accessor cases now
also require zero getter calls, including nested evidence.
At `a19d094c84a838c161105da3296c3558467fc319`, interacting `records` and `owed` getters
remove `review` and return `pass`. Rejecting accessors returns the original state untouched,
keeps both daemons owed, calls no getters, and returns `pending`.
These pure-core probes do not establish live daemon integration or merge compatibility.
## GitHub Actions job-log readers

Use `ciJobLogApiArgs` or `readCiJobLog` from `scripts/lib/gh-ci-log.mjs` for fixer-evidence and CI-heal job-log reads, with the caller’s existing throttled exec wrapper and output limits. Every successful helper read returns the whole raw job log, including passing steps, with `filtered: false`; logs without escapes remain byte-identical. The shared transport permits ANSI bytes; display callers retain their own control-character cleanup. The transport never filters the log or requests step metadata. Builder-draft recovery separately uses job-step metadata to attribute `firstError`, including untimestamped continuations; it never promotes a passing-step error from the whole log into a repair target. Without a nonempty failure annotation or a diagnostic attributable to a failed step, recovery reports `unattributed` and does not reserve capacity, dispatch repair, write retry state or escalate. Published summaries and no-detail placeholders never substitute for attribution; unreadable log or metadata requests abort recovery. Its whole-log fixer context still comes from the shared CI-heal context pack. Finding-producing readers remain on their `origin/main` transport, deferred to the follow-up **finding-producing log readers on gh 2.104**. The timeout classifier’s `reconcile-pass.mjs` plain raw reader and `fix-facts.mjs` plain/raw and `readLog` paths use `ciJobLogApiArgs` for raw logs only; JSON reads retain their existing arguments. Newly readable escape-coded whole-job logs cannot establish timeout eligibility without failed-step attribution: the collector returns `{ eligible: false, reason: 'timeout-evidence:unattributed-job-log' }`, leaving CI-heal available. The complete passing-step timeout/deployment-failure regression in `ci-log-unreadable.test.mjs` pins this refusal across all four reader modes. Non-timeout log-read errors still return `{ eligible: false, reason: 'log-unreadable' }`. The structural regression in `scripts/lib/__tests__/gh-ci-log.test.mjs` checks both `scripts/` and `skills-src/`, pins this raw/JSON split, and explicitly allowlists the remaining deferred finding readers; new bypasses are forbidden. In the mixed `reconcile-pass.mjs`, the main-fixed signature reader and timeout classifier are separately pinned.

Only explicit `filtered: true` provenance may supply a failing-test list. For whole-job logs (`filtered: false`) or missing provenance, both fixer renderers report `unknown (unfiltered log)` and fence an ANSI-stripped tail as context; passing-step `FAIL` fixtures and errors must never become repair targets. `ci-log-evidence.mjs` caps tails by UTF-8 bytes and lines, retaining the end of even an oversized final line and directing the fixer to inspect the full log when truncated. Strip ANSI before timestamp ownership matching too: a coloured passing-step timestamp must end failed-step ownership. Context-pack, fix-run, operator prompt and builder-draft recovery tests pin these guarantees.

A failed log read is `log-unreadable`: it refuses evidence-based mechanical reruns while ordinary bounded repair remains available. Actual request timeouts stay unknown and retry. Escape errors remain `{ eligible: false, reason: 'log-unreadable' }`; the named follow-up does not change that mapping in this slice. `ci-log-unreadable.test.mjs` supplies an escape-coded passing-step timeout plus an unrelated deploy failure and asserts plain argv, one failed log read, no retry and no eligibility across the direct, facts-disabled, facts-enabled and facts raw-API paths. Unreadable logs retain the readable-failure repair route. In particular, bounced CI-heal entries must still reach `ci-heal-pr-dispatch` and its unsettled-worker, unconfirmed-accounting and per-head loop hold/park guards. `ci-heal-pr-dispatch.test.mjs` exercises each refusal with real planner output; `ci-log-unreadable.test.mjs` pins routing parity and preserves the existing joined fixer for trusted current-head review findings, including the log evidence reason in its brief. Helper, context-pack and builder-draft recovery regressions cover whole-log context and unreadable evidence.
## Review job exit evidence

Review-job diagnostics use `diagnostics/<slug>.exit.json` and `diagnostics/<slug>.ended.json`,
a subdirectory beside the live `<slug>.json` records so no valid slug can collide. Exit markers
are usable only for the ended pid; SIGKILL cannot leave a marker. Keep missing/stale
marker, redaction, bounded-tail and diagnostic-write-failure regressions in the scoped
review-job and review-daemon suites.

## Required-check evidence contract (PR1)

`resolveRequiredChecks` ships without production callers. Its acceptance tests build
job/head-bound hold annotations inline; no caller or hold-classifier change is required.
Every required name needs its own evidence, a live/cache roster, an exact head and
`rowsComplete: true`. Missing or false completeness returns `unknown`; neutral/skipped
conclusions fail unless the exact name is in `optionalNames`.

The fetch tests prove completeness only from matching connection counts, valid nodes
and `hasNextPage: false`, and preserve the commit read head independently of the PR head.
Legacy hydration reads at most ten batches of twenty heads. Unreadable, truncated or
overflow evidence remains incomplete for retry on a later tick or operator inspection;
an incomplete refresh preserves previously observed failures. Retry by exhausting
pagination or explicitly reading every required name before attesting completeness.


## PR1 audit: malformed rows, human holds and unavailable rosters

`pr-list-paged.test.mjs` pins success beside null, empty and unknown-type nodes in both
orders: mapping retains a nameless unknown row, marks the connection incomplete, and
prevents a green legacy summary (which rejects the malformed identity). Strict resolution
returns `unknown`. The open-PR fetch regression also proves that such an incomplete refresh
preserves an already observed failure. Retry the read on a later tick or inspect the evidence
before admission; never discard malformed nodes to obtain a green summary.

`check-state-predicate.test.mjs` requires the shared `humanReviewOnlyHold` guard for each
job/head-bound merge-gate hold source: IDs must be a nonempty subset of the human-review
hold gates and include `review-hold-labels` or `review-acceptance`. Candidate-label-only
and other incidental holds retain failure. Empty or malformed required rosters always
return `unknown` with `roster-unavailable`, including persisted options containing the
removed `allowEmptyRequiredNames` override and evidence with an observed merge-gate failure.
## Stuck trace isolation

The stuck-trace node:test fixtures inject both operations and the event sink. Keep
`fileURLToPath(import.meta.url)` resolution inside the default child runner: the digest
fixtures import modules through data URLs, where eager file-path resolution fails.
The digest and merge watcher share the watcher receipt directory; when overriding
its state directory, pass that directory as the digest’s `traceStateDir` too.
When exercising production branches with fully injected IO, stub `VITEST` and
`WE_UNDER_TEST` to empty strings and assert `isUnderTest()` is false. Vitest 1.x
stringifies `vi.stubEnv(name, undefined)` to the truthy string `"undefined"`, which
keeps the isolation guards active and can make negative-path assertions vacuous.
Restore the environment after each case; retain the production isolation guards.

## Antigravity binary maintenance

`scripts/operations/__tests__/agy-upgrade-check.test.mjs` injects command execution,
child spawn/kill, time, filesystem and attention publication. No real agy or brew
runs. Its timeout probes assert exact child PID SIGKILL and completion without a
close event; output overflow also kills the child. The persisted dead-health
probe checks both model families, malformed/future/expired records and normal
quota fallback. Keep the two maintenance JSON files excluded from the legacy
root quota scan: malformed optional health must not become a quota parse error.
The run lock serializes scheduled ticks; a killed checker requires operator
inspection and removal of its leftover lock before maintenance can resume.

## Binary maintenance hold regressions

Keep binary health/cache under the evidence directory's `binary/` subfolder; root JSON names remain legacy quota observations. Test unreadable health as a closed hold, recovery followed by an identical outage through the real attention publisher, and refused child kills at every maintenance step with reporting before lock release.

Register binary maintenance's exclusive lock in `LOCK_HOLDERS` in `scripts/lib/audit-settings.mjs`.
The source scan in `scripts/operations/__tests__/audit-verdict.test.mjs` requires every lock holder
to stay on the protected audit floor, so concurrency findings block publication.
## Capability dispatch boundary audit (2026-11-18)

Capability admission belongs to the first write/launch of each repo's dispatch path,
never to constellation roster selection. Capability-off and unknown repos retain evidence
reads, cancellation/dequeue, escalation/hold reconciliation, owed-result flushes, timeout
recovery and release/cleanup. The operator sees a refusal and can enable the capability
or handle the held action manually. No refusal consumes a scope-refresh attempt.

The audited lander (`scripts/merge-ai-prs.mjs`) action inventory is:

- `enqueueWithSameHeadGuard`: same-head branch refresh/update, CI restart, enqueue.
- `announceAndRetargetBeforeLand`: green-event coverage publication and stacked-PR retarget;
  the enqueue itself independently admits through the helper above.
- `runRenamedPrRefresh`: renamed-card/evidence-conflict branch refresh and resulting CI.
- `healNnnCollision`: collision repair push and resulting CI (dry-run probe stays read-only).
- `rebaseDropManifest`, then `rebaseDropContent`: manifest/content rebuild pushes, collision
  renumbering, resulting CI and acceptance restamps; one admission before either rebuild.
- `refreshApprovedHead`: shared admission before `refreshApprovedHeadChecked`, covering
  `mergeQueueGate`'s carrier/sibling prechecks and candidate freshness, required-workflow
  recovery and stale-merge recovery. Refresh can push or rerun CI; a refusal returns a
  failed refresh and cannot restamp acceptance.
- `sweepQueuedHashCards`: dequeue stays available; injected `prepare` admits before
  branch numbering/rewrite/push.
- `runCardGroupPass`: group reconciliation stays available; injected `form` admits before
  a combined branch push, PR creation and its result publication.
- Candidate cascade: admission after successful fresh revalidation, before freshness
  recovery, land/coverage stamps, retargeting, branch preparation, direct merge/enqueue
  and confirmed-land result/ledger publication. Already-merged cleanup remains available.
- Local post-land writers: admission before detached `handOffDrainFollowup`; refusal also
  prevents inline branch sync, hash repair, numbering/resolve push and derived-artifact
  push. Stranded-sweep discovery remains available in dry-run mode; its apply/push is held.
  Queue evidence probes and follow-up bookkeeping remain readable.

The audited review daemon (`skills-src/conveyor/review-daemon.mjs`) action inventory is:

- Scope-bloat recovery: admission before refresh/push, attempt recording and marker publication.
- Recovery red-team callback: admission before result-label sync, gate catch-up CI rerun,
  queued/unqueued review-job launches and their publication.
- Ordinary review: admission before review job/session launch and round/result tagging.
- Convert-advisory: admission before the targeted judge and note/label publication,
  including dry-run judging and already-converted label repair.
- Prep-review: admission before the review stage; refusal runs its existing `off` mode,
  preserving stale-label/owned-hold cleanup while suppressing judges and review publication.

Other branch-touched dispatchers audited: `reconcile-fix-dispatch.mjs` admits before MQ
failure refresh/push/rerun, idle restack, fresh/resumed/routed fixer launches and notices;
`review-dispatch.mjs` plans/admit before wrapped or background reviewer launch;
`ci-heal-pr-dispatch.mjs` admits before healer launch/publication while timeout reruns and
flushes stay available; `promote-draft-pr-dispatch.mjs` admits before ready/promotion;
`orphan-fix-round.mjs` admits redispatch while rearm/escalation stays available;
`load-flake-reverify.mjs` admits redispatch before merge-main/push and redispatch publication,
and saved-fix push before pushed-result/rearm publication. Obsolete/exhausted holds still end.

Regressions live in `merge-ai-prs-capability.test.mjs`, `review-daemon.test.mjs`,
`prep-review.test.mjs` and the dispatchers' existing capability suites. The structural
`capability-dispatch-only.test.mjs` pins admitted boundaries and rejects roster filtering.
Run affected files through heavy-admission; test effects are injected, never live forge writes.
Dispatching fixtures, including soak scenarios, must use registered repo identities with
the required capability. An injected dispatch callback still passes through capability
admission; keep unknown identities for tests that assert refusal.

## Review index completeness proof

Appending a review id is only a discovery hint. Trust requires a completed backfill's
`completeThroughMtimeMs`, stat-only id/mtime/file-identity snapshot, rebuilt PR keys, and acknowledged
create-only poison markers. Listing or open-set changes retain verified id/mtime/file-identity
and ownership rows; requeue changed/new ids and drop removed ids. An unreadable or mismatched
candidate aborts the batch without publishing completeness, persists verified progress, and
records a blocking id with a 60-second retry cooldown. Other ids advance during cooldown;
completeness remains unpublished until every blocking record is verified or removed. Failed appends poison the whole sidecar independently of its write lock; only a
complete rebuild acknowledges those markers. Readers stat the current listing before parsing
indexed ids. Unknown or rewritten unindexed ids require strict record identity verification
(at most 20 reads, sharing the evidence scan budget); unrelated PR ownership permits the hit.
Same-PR, unreadable or over-bound unknown evidence, missing watermarks, unreadable listings
or new poison markers force the unchanged bounded fallback. File identity also detects atomic replacements with
unchanged mtimes when marker creation fails. Even an older/coarse mtime cannot hide an unknown id.
Oversized snapshots retain the bounded scan and its scan-capped
HOLD; inspect omitted runs manually. Optional backfill side effects, including argument and
directory resolution, must return the drain context unchanged on exceptions.
For every bounded-read risk, the test plan must name a regression counting actual read attempts
or asserting the read range, including the default shared budget across repositories. Inject a
failure after a successful staged read to prove no partial completeness can be published.
Index verification payloads may serve the bounded fallback only after rechecking the file
identity captured before the read (mtime, device, inode, size, ctime and birthtime). Changed
identities discard cached payloads and read errors; fresh attempts still consume the shared
parse budget. The unchanged one-read fallback and unchanged-mtime atomic-replacement cases
in `review-run-index.test.mjs` pin both reuse and stale-cache refusal for drain and recovery.
Both backfills must count payload attempts before calling the reader and retain that count
outside staging, so aborts, listing churn and failed persistence cannot refund the shared
50-read drain budget. The `%s backfill preserves payload spend after %s` cases and the
`an aborted open-PR backfill leaves only the actual remainder after %s` drain cases pin this
accounting. The open pass receives at most 25 of the shared 50 reads; unused reads go
to the full pass, which always has at least 25 reads when the open pass obeys its cap.
Unknown spend exhausts the open allocation, preserving the full pass's reservation.
The repeated saturated-tick regression in `merge-ai-prs-review-backfill.test.mjs`
pins full-pass completion without exceeding the shared budget. The bounded evidence scan and scan-capped HOLD
remain the fallback until a later tick can complete discovery.
Keep the lost-append, poison, complete-hit, churn, cooldown, budget and wiring regressions in `review-run-index.test.mjs`, run alongside `drain-red-team-evidence.test.mjs`
through heavy admission.
## Fast-drain round listing and live target refresh

Catch-up children share the `--listing-snapshot` round file. Its default TTL is 60 seconds;
`WE_FAST_DRAIN_LISTING_SNAPSHOT_TTL_SEC` retains the existing override. Publication time starts
the TTL after the cold listing completes. Rows retain both PR number and head OID; the target
row is replaced wholesale by a live read, so checks/body from an old head never carry forward.
The writer stores the resolved default branch with the rows; readers reuse it in process. A
historical snapshot missing the branch is upgraded under the same lock without listing again.

Waiters retry while the writer owns a live heartbeat lease up to the unchanged overall
180-second default deadline. At expiry they log an exact live-listing fallback
without publishing over the writer's shared snapshot.
The shared clone-lock primitive reclaims a dead PID or stale lease; the next writer refreshes
the snapshot. Lock IO failures defer to the next pass with an explicit error rather than
launching independent live listings.

Round rows are candidate evidence only (`complete:false`), including within the 60-second TTL.
Ordering context always re-lists live pages to discover newly opened blockers and implementation
siblings, including context-only constellation repos. Candidate repos reuse `readLiveRows` and
its hydrated heavy-field cache/shared host seed; cached fields require a matching live head and
`updatedAt`. Default-branch reuse avoids a second branch read without substituting cached rows
for live sibling discovery. Eviction reuses live context rows, or re-lists when reconcile is off.
The target always comes from `readTarget` and passes through `resolveListedChecks`, never the
snapshot's cached target row. Missing target readers throw instead of returning cached rows.
The existing drain gates and enqueue-time live revalidation run unchanged.

`fast-drain-round-lock.test.mjs` covers concurrent single-flight, a waiter within the 180-second deadline,
exact live fallback at the overall deadline despite a heartbeating writer,
stale-writer takeover, lock failure, historical branch upgrade, branch failure, TTL bounds,
oversized/incomplete/foreign evidence, target head invalidation, snapshot exclusion from live context, and
a live target replacing a stale cached target with a different head and red check.
Run it with `fast-drain-scope.test.mjs` and `merge-ai-prs.test.mjs` through heavy-admission. Keep `listing.*` phase timers for
comparison against daemon observations; fixtures prove IO counts without live GitHub calls.

Drain heavy-field hydration uses the shared ordered pool at width six. Keep seed/freshness and
cache assembly shared with the synchronous reader; a failed or incomplete heavy read rejects
the whole listing. Join outstanding reads before retrying so retries cannot exceed the pool
bound. Async listings need `withListRetryAsync` to observe rejected reads. Default-branch names
are static per process, with concurrent round/listing lookups sharing one pending read; gate
evidence still comes from live reads. The `listing hydrates heavy fields with bounded concurrency`
tests in `pr-list-paged.test.mjs` and `merge-ai-prs.test.mjs` cover these guarantees.

## Drain read-migration fixture imports

Load the drain/adoption graph with static imports during collection in
`proc-read-migration-74b.test.mjs`, as the reaper fixture does in `proc-read-migration-74c.test.mjs`.
Dynamic imports of that cyclic graph can remain unresolved in the Vite runner, even when awaited
sequentially. Keep fake executable PATH setup in `beforeAll` and all large-output/failed-read
assertions inside the original per-test deadlines; increasing the setup timeout does not resolve the import stall.
## Ready-candidate adoption during overlay churn

`rebuildClone` keeps phase waits in a non-enumerable `timing` record to preserve existing result
equality. The rebuild CLI explicitly serializes it for detached jobs; `daemon-rebuild-early-timing.test.mjs`
checks the legacy shape and runs the actual CLI subprocess to verify timing transfer into the job result.
Do not reconstruct CLI serialization in the test: removing the producer's timing serialization must fail it.
Adoption latency remains in adoption state.

`daemon-rebuild-ready.test.mjs` exercises adoption with real Git ancestry: newly registered
refs and descendant advances remain pending after adoption, and the next adopt-only tick
must return `needs-build` with a different plan. `ready-candidate-adopted-partial` is an
open-kind rebuild alert emitted after successful adoption only when pending refs exist.
A candidate containing a removed ref is refused as `overlay-no-longer-wanted`, even when
another overlay contains its tip; `pr-merged`/`in-main` removals retain their existing wanted
handling. Each wanted tip must equal or descend from the candidate's tip. Preserve the independent
live-applied omission, build-provenance, smoke, forced-record and canonical-audit gates.
Preserve `overlaysBefore` as a veto for omitted live tips: the regression for a live overlay
retired during planning must reject its omission and preserve HEAD.
Run this file and `daemon-rebuild-events.test.mjs` through heavy admission. This adoption
rule does not reset overlay main-sync parking or add retries for parked overlays.


## Static selection edges and replay (affected-only CI S1)

`related-test-selection.mjs` shares forward and reverse edges for imports, aliases,
spawned script paths and literal reads. Its source-wide path scan is conservative:
ambiguous literal expressions can add tests. Sibling aliases retain their textual
key and match a tracked vendored counterpart when available; they do not read sibling
repositories. CI uses the unlimited `ci.selection.maxTestsInCi` setting; local
`relatedMaxTests` stays caller-owned. Truncation carries `partial: true`.
Untruncated selection retains changed-file targets for `vitest related` and adds graph-reachable
tests: regex discovery is supplemental, never proof that all valid imports were parsed.
Require every changed target in the tracked inventory; an absent target (including a
committed deletion) forces the full suite.

`selection-replay.mjs` compares import-only and static selection on the current tracked
tree. PR diff test paths are only related-test proxies. Supply `--evidence=relative.json`
with failing/related test lists to assess misses; absent evidence is labelled incomplete.
A historical miss cannot be attributed to the parser merely because it happened:
probe the actual imports. The current merge-gate-hold-class test is a direct importer
and is reached even with all new static edge kinds disabled. The named test
`preserves the observed merge-gate-hold-class direct imports, including multiple named imports`
in `scripts/lib/__tests__/related-test-selection.test.mjs` passes all three switches as `false`.
Review lens: every “even with X disabled” claim must cite a test that explicitly disables X.


## Shadow dependency tracing (S2)

Append ` --import="file:///absolute/repo/scripts/ci/dep-trace.mjs"` to existing `NODE_OPTIONS`
and set `WE_TRACE_TEST` to the repo-relative test file and `WE_TRACE_DIR` to an artifact directory.
Node 22 uses `module.register` plus a loader message port; synchronous exit drains pending loader edges.
Use an absolute `WE_TRACE_DIR`. Each process emits `trace-<pid>.json` with `truncated` and `incomplete`
flags; merge with `mergeTraces` into `{ tests, incomplete }`, then replay via
`scripts/readiness/trace-coverage.mjs trace-map.json misses.json [static-selected.json]`.
The tracer is observe-only: it never rewrites a `child_process` call or the environment.
Each patched call reaches Node with the caller's exact arguments and receiver.
A child whose real env (`options.env || process.env`) lacks this `--import` hook in `NODE_OPTIONS`,
the same `WE_TRACE_TEST`, a `WE_TRACE_DIR` resolving to the same directory, or the same
`WE_CI_SELECTION` marks the evidence `incomplete`. A trace without the flag also counts as incomplete.
A non-Node child also marks it `incomplete`: `execSync` and any `shell` option (a shell runs first), a
command whose realpath is not the running Node binary (a bare name is looked up on the child's PATH; a
relative or empty PATH entry is unknown), `fork` with a non-Node `execPath`, and a Node child whose args,
`execArgv` or `NODE_OPTIONS` carry `--run`, `--permission`, `--experimental-permission`, `--check`/`-c`,
an env or config file flag (`--env-file`, `--env-file-if-exists`, `--experimental-config-file`,
`--experimental-default-config-file`) or `--experimental-sea-config`; a non-array `execArgv` is unknown.
URL getters are trusted only as captured from node:url at load. Patched built-in array and string
methods are not guarded, and script arguments are scanned as flags (a safe over-flag); carded as `x7m3x86`.
`Worker`, `ChildProcess.prototype.spawn` and `process.execve` are neither traced nor flagged; carded as `xlh3igo`.
An inheriting child is judged by the live `process.env` at call time. Args arrays over 65536 entries and
path buffers over 65536 bytes are not read and mark the trace `incomplete`. A `file:` string is a URL only
for loader edges; to `fs` it is a literal path, and a URL object converts from its hostname and pathname.
Node reads every caller value again, so the tracer never runs caller code: options, env, args and path
values are read by descriptor, and a getter, a Proxy or an object env value (whose `toString` would run)
is left to Node untouched and marks the trace `incomplete`. Only node:url's own `URL` getters (also
inherited by happy-dom's `URL`) and the intrinsic `Uint8Array` getters are read. The `env getter read once`
and `execSync cat` real-child cases and the `never runs caller code` cases pin this.
Callback `fs.readdir` (and other callback/stream read paths) is not wrapped; carded as a read-path gap.
Incomplete evidence keeps its observed edges, but a result it does not show is `traced: null`
(unknown), never `false`. The replay prints `incomplete: true` and warns on stderr.
`execSync` is wrapped separately because it bypasses the exported `spawnSync`. Hook detection splits
`NODE_OPTIONS` on spaces only, as Node does (a tab is not a separator).
Not observed (no edge, no flag): stream, file-descriptor and `FileHandle` reads, and a child killed
by a signal or a `spawnSync` timeout (no exit hook, so no trace file, while the parent's trace still
reads complete). These are carded as `xo73a24`.
Omitting static evidence prints `staticEvidence: "not supplied"`; static and additional counts
are `null` (unknown). An explicit empty static list means known zero static coverage.
Tracing stays shadow-only. The edge cap applies per process; a cap warning means incomplete evidence:
rerun with a larger `ci.selection.trace.maxEdgesPerTest` before interpreting coverage.
Inject filesystem/child-process objects for tracer edge tests and exercise loader hooks directly.
Runtime contract regressions in `scripts/ci/__tests__/dep-trace.test.mjs` also launch isolated Node children:
captured stdout/stderr must accept a synchronous 65536-byte write after loader registration, and
`spawnSync`/`execFileSync` must accept frozen options. A table case runs frozen options, a `Buffer` cwd,
`env: {}` and promisified `execFile` both traced and untraced and asserts identical exit and output.
A `NODE_OPTIONS=--input-type=module` parent must run an `env: {}` CommonJS child unchanged and report
`incomplete: true`. Bound these children by timeout and output size, load the suite's test-cache
child tracer in its no-op mode (`WE_TRACE_FILE=''`) so it cannot rewrite their env, and remove their
temporary trace directories after each case.
Review lens: each settings catch fallback needs a named test forcing the loader to fail,
including malformed input and valid overrides. The `honours fallback settings after loader failure`
cases in `scripts/ci/__tests__/dep-trace.test.mjs` exercise startup's fallback directly.
Review lens: the child-process wrappers must never throw where unwrapped Node would not. Every `cwd` form
Node accepts (string, `Buffer`, file `URL` from any realm) resolves; any other value goes to Node unchanged
for Node to judge. A non-string `NODE_OPTIONS` is stringified. A deleted working directory makes
`process.cwd()` throw; tracing then resolves absolute paths only, and a relative child `WE_TRACE_DIR`
is incomplete. The child env is read with `for…in`, skipping undefined values, and falls back on a
falsy value, as Node does. The `hands Node the exact caller arguments`, `accepts a … cwd`,
`never throws`, `keeps an … cwd` and `flags incomplete evidence` cases pin this.
## Workflow-protection review admission

The `required-admission-gates-deadlock-review` soak probes the hold classifier and unchanged
planner together using a rollup with `detailsUrl` and no check id. Workflow protection needs
head-bound job evidence and the failed evaluation step; unreadable evidence, another failed
step, and real CI failures retain CI ownership. Keep fix detection behavioural, including
negative cases, rather than matching planner source text.
## Live review seat policy (R1077)

`review-seat-caps.test.mjs` covers live `review.seatDailyCaps` reads through the shared
policy cascade, injected settings IO, invalid layers and legacy environment precedence.
`review-red-team.test.mjs` exercises the launcher with both builder companies, unknown
builder evidence, `review.redTeam.routeByBuilder=false`, daily-cap fallback and a raced
reservation. Keep the pinned-head co-author read ahead of routing; the scratch checkout
is created only after provider selection. Standard daily caps are Codex 80 (the tool
settings explicitly raise it to 600), agy-gemini 0
(off; operator opt-in through `review.seatDailyCaps.agy-gemini` or `enabledProviders`), agy-claude 10 (red-team emergency only). Codex builders prefer agy-gemini;
if disabled or capped, use Codex and log same-vendor acceptance. Claude builders prefer
Codex, then agy-gemini at cap. Unknown builders and `routeByBuilder=false` retain policy
routing among the ordinary providers. Log each cap fallback, including reservation races.
Never choose agy-claude by default: only exhaustion of both ordinary providers' budgets
permits the logged emergency route. Exhausting even the emergency budget retains the
existing cap hold. Tests cover emergency selection, all budgets exhausted, and missing
CLIs with ordinary budget left (no emergency).

Pin historical cap-warning fixtures to their original cap. Provider-unavailable fixtures
need explicit positive provider budgets: cap checks precede CLI probes, and a zero cap
marks the result retryable rather than a completed unavailable-CLI result.
Red-team routing fakes inject `readSeatSettings` with empty tool/platform layers when
asserting standard caps, so live settings cannot change their budgets. Keep cap source
labels aligned with the settings cascade and assert the final skipped log contains the
returned budget refusal, while retaining reservation-count and no-launch assertions.

R1077 audit: builder preference stays within the resolved policy chain or inherited
red-team roster; operator routing overrides win, and policy model/effort validation
still runs. Exhausting an explicit chain refuses dispatch rather than inventing a
route. `ai-routing-red-team-sites.test.mjs` retains the cap/quota refusal cases and
covers builder policy models, efforts, operator precedence and disabled fallbacks.
Explicit settings zero defeats `enabledProviders`; unreadable or malformed seat
settings warn and use repo defaults, including Gemini's disabled default.

Red-team admission checks the resolved model against the same Carbon promotion guard
as execution before reserving budget. A positive Gemini cap alone does not promote
Carbon: builder, policy and AI-overlay routes retry the remaining allowed providers.
Keep fixtures for unpromoted fallback, promoted Carbon, non-Carbon Gemini aliases and
an operator chain with no permitted fallback. Historical budget-race fixtures must
explicitly promote Carbon so they continue exercising reservation denial.
## Overlay main-sync interrupted test evidence

A heavy-admission test timeout or killed process is incomplete evidence even if it left a green
report. Retry the same chunk once with a distinct report path; a second interruption fails closed
with the structured cause ahead of the cleaned diagnostic tail and asks for operator review.
Remote termination unconfirmed remains a skip, including on the retry. Ordinary test failures
retain the failed-file flake reruns and plain-main comparison. The killed-run soak proves the retry
by executing an injected killed-once, then green runner; its presence probe uses behavior, not source markers.
Stop text in stderr cannot classify an ordinary exit (0 or 1) as interrupted. Retry an interrupted
attempt only when neither stdout nor stderr (ANSI stripped) nor partial JSON contains red evidence.
TAP `not ok`, Vitest `FAIL`/`×`/`✗`, positive failed summary counts, and failed JSON rows (including
extra files and unnamed assertions) block immediately with the interruption cause, `attempts: 1`,
and failing names preserved in the diagnostic tail. A green retry cannot erase an observed failure.
Vitest's `Unhandled Errors`/`Unhandled Rejection` headers and `Errors N error(s)` summaries also
block retry in either output stream. Only ENOENT at the initial report stat is absent evidence:
an existing report that cannot be read, parsed or structurally validated, or exceeds 8 MiB, blocks
the first attempt with the report failure in the diagnostic and an operator-review escalation.
Keep ordinary flake rerun identity/count coverage checks unchanged. Run `overlay-main-sync-rerun.test.mjs`,
`daemon-rebuild-overlay-main-sync.test.mjs`, and the killed-run soak through heavy admission.
## Carbon review admission and complete escape evidence (Slice A)

Carbon shadows require both `WE_REVIEW_SEAT_CAP_AGY_GEMINI > 0` and
`WE_REVIEW_SEAT_CAP_CARBON_SHADOW > 0` (default 1; malformed values refuse).
The daemon plist currently sets the Gemini cap to 0: operators must explicitly raise
it to enable Carbon shadows. A refusal records `agy-gemini seat cap 0` or
`carbon shadow seat off`; it never retries or reserves budget. Other Gemini models
retain their provider cap.

Non-shadow Carbon seats require `shadowSeats.antigravity.promoted === true`
(default false; environment `WE_REVIEW_SHADOW_AGY_PROMOTED=true`). Only the
orchestrator flips promotion after the manual ruling on ten agreeing PRs. The setting
resolves standard → platform review → tool review.json → environment and logs provenance.
The Carbon probation entry tracks shadow trials only; pinning Carbon never auto-seats
an advisory reviewer. Unpromoted non-shadow Carbon is refused, leaving Gemini unseated
by default. Historical counted-seat fixtures must explicitly supply promotion.

`review-shadow-model.test.mjs` covers both launch switches, malformed overrides,
manual promotion and the unchanged shadow path. `agy-review-juror.test.mjs` requires
`read_file` to name a nonempty direct string path under a path-like key, contained
by realpath in the juror lane (including symlink checks). Missing, scalar, array,
nested-only and escaped parameters void the run. Other read tools retain their rules.
Every nonempty transcript line must be an event object; an answered juror must end
with a `result` object whose status is `SUCCESS`. Empty, whitespace-only, unrelated,
non-object and incomplete transcripts void the run for incomplete escape evidence.
Successful fixtures supply realistic tool events and a successful terminal result;
never relax the evidence rule to accommodate an empty fixture. Refused evidence
requires a fresh run with a complete transcript before its answer can count.
## Owed CI rerun execution

The review daemon executes its planned `ci-timeout-rerun` rows independently of fixer seats.
Keep `owed-ci-rerun-executor.test.mjs` in the scoped gate with the timeout dispatcher and review
daemon suites. Cover oldest-first cap, non-fatal effects, an unknown-freshness (offline) checkout
refusing reruns, and executor refusals carrying `why` so logs never read "(no reason given)".
## Review CI fixture provenance

Gate fixtures that inject a complete head-scoped check/status read use
`scripts/lib/__tests__/helpers/complete-check-rows.mjs` to retain the array API
while attesting `rowsComplete` and `rowsHead`. Direct planner PR fixtures carry
these fields on the PR. Keep deliberately incomplete/wrong-head cases raw so
they continue exercising refusal. The review facts store contains completed check
runs only, without legacy statuses or pending runs; it cannot attest a complete
check read. Its gate tests inject the live fallback and assert its decision and
call cost rather than manufacturing completeness for the store.

`runReconcilePass` also hydrates short rollups without this provenance. Its injected
PR fixtures must carry both fields when modeling a complete read, including fixtures
shared with ruling tests and stand-down or stacked-PR soak replays. Leave missing or
incomplete evidence explicit when testing hydration and recovery; a green rollup alone
must still invoke the injected check reader.

Soak worlds enable the paged snapshot reader with a private `WE_PR_SNAPSHOT_DIR`
under each world's cleanup root. Vitest's flattened-list fallback cannot attest
check completeness. Replays that simulate a push must also model a complete read
on the new head before expecting a recovery review.
Scenario ticks run without the production daemon's sleep, so these worlds pin
`WE_PR_SNAPSHOT_TTL_MS=0` and `WE_PR_SNAPSHOT_STALE_OK_MS=0`. Each read still uses
the paged reader and validates completeness, but immediate follow-up ticks see
verdicts and pushes rather than cached pending labels. A failed fresh read must
remain unreadable instead of falling back to the previous snapshot.

The shared CLI GraphQL page fixture must include the commit `oid` and contexts
`totalCount`/`pageInfo`; a flattened `gh pr view` response alone never attests
completeness. Pre-stage's targeted reread and operator landing use the complete
check/status reader before forwarding provenance. Preserve the pre-stage
incomplete/wrong-head matrix and operator unreadable-status refusal.
The ordinary drain's fresh merge revalidation also hydrates from the complete
check/status reader; its flattened `gh pr view` rollup is insufficient. The
pre-stage CLI suite pins unreadable check-run and commit-status refusal before
enqueue, alongside the successful ordinary cascade and cached pre-stage paths.

Hermetic ordinary-drain CLI shims use `scripts/__tests__/fixtures/complete-check-read-fixture.mjs`
to serve the complete paginated check-run and legacy-status endpoints from their PR database.
The real reader supplies provenance only after both reads. The helper refuses unknown heads
and absent rollups, preserves failing/pending/wrong-head rows, and leaves targeted freshness
reads to the caller. A flattened PR view alone must never acquire completeness metadata.

The shared in-process pre-stage ports must serve both complete REST endpoints and the
unreadable-endpoint overrides; keep async `run()` calls awaited in transplanted CLI tests.
Queue-owned BEHIND revalidation retains its bounded GraphQL rollup read after REST hydration.
That reader attests `rowsHead` only after validating the commit identity and exhausting the
connection; retention consumes that provenance rather than deriving it from `headRefOid`.
`merge-ai-prs.test.mjs` pins absent/other-head retention refusal alongside the bounded-read cases,
and `reconcile-core.test.mjs` pins incomplete/other-head refusal even with review-owned red holds.

CI-heal escalation's default reader also hydrates through `readReviewChecks` before judging
gate-only red. Its transport fixtures serve both paginated REST endpoints, without adding
provenance to flattened PR facts. Keep default-reader regressions for green tests plus a red
review gate and incomplete/unreadable responses from either endpoint; the latter must report
unknown via the existing read warning rather than claim CI is green.
Reconcile hydration preserves complete current-head snapshots even at or above 100 rows.
Its fallback uses the same paginated check-run and commit-status reader, carrying that
reader's provenance through normalization. The required-checks pass suite and the
`review-ci-ignores-incomplete-rows` soak cover preservation, successful hydration and
unreadable feeds; bare injected arrays still cannot attest completeness.
External agy review jurors bound silent launches with `review.externalJurors.firstOutputMs`
(default 120000; 0 disables). A silent kill records `provider-unresponsive` and uses the
existing quota evidence store's root for a hold across every backend, for `cooldownMs`
(default 1800000). Advisory skips retain the window and cooldown in their summary;
mandatory skips and an unmet `minNonClaudeSeats` block on infrastructure. New runs seat
the fifth juror through `advisorySeats.antigravityReview` (default off), independently of
probation; a saved run retains its roster. Regressions: `external-juror-liveness.test.mjs`,
`review-pr.test.mjs`, and `agy-juror-first-output.soak.test.mjs` (the latter uses the soak
Vitest config). Run only the affected files through heavy-admission.

## Event fast-drain context freshness

Local `--only --from-green-event` context may reuse full shared-snapshot rows only through
`cacheOnly: true` (normal TTL/dirty rules, even when stale-ok is configured). A lean live
open inventory owns membership. Its GraphQL pages use the full listing’s query ordering, connection
parser and `assertInventoryComplete` guard; counts must stay stable, unique row count must equal
`totalCount`, and no next page may remain unread. Partial pages, errors, duplicates or count drift
fall back to full listing. Number, head and updatedAt must match before snapshot reuse. Missing
or changed rows and dependency/couple/overlap/card-group components are read fully live.
Unknown inventories or related evidence fall back to the original full listing with one
`fast-drain: context fell back to full listing (...)` diagnostic. The full hydrated listing must
also call `assertInventoryComplete` before hydration or cache reuse; a short fallback throws into
the existing list retry/unreadable path and cannot authorize enqueue. Keep the real CLI regression
where both lean and full pages return one PR against `totalCount: 2`.
Both `WE_FAST_DRAIN_CONTEXT=live`
and `WE_FAST_DRAIN_LISTING=live` restore the original listing. Default-branch hints use a separate
in-process map, round metadata, then a host-wide one-hour atomic cache under
`~/.claude/conveyor/default-branches`. Test processes require an explicit
`WE_DEFAULT_BRANCH_CACHE_DIR`. Neither cache nor parent metadata can authorize merge/enqueue.
Every admission requires a live default-branch read in the child process, with successes retained per repo/process,
after synchronous listing/context pages finish (prestage verifies before enqueue). Failure defers and is evicted
after settlement so later watch passes retry; concurrent callers share each in-flight attempt.
Keep same-reader recovery coverage for synchronous throws, rejected promises and unreadable responses;
the drain verdict must hold after failure and admit after a successful retry.
Live evidence overrides hints and rewrites the cache. Parent round metadata preserves the original
live observation timestamp; a retained branch never receives fresh evidence timestamps. Branch-only
records never count as complete PR listings. Keep branch-change, failure, and read-order probes.
The node:test regression and soak also support the existing Vitest runner; run either through
heavy-admission, with only the affected files.

The shared drain classifier and merge revalidation refuse missing, undefined, null or empty default-branch
evidence; pure callers have the same closed default. Valid-admission fixtures must supply the verified branch
explicitly and include a readable PR base. An unreadable base fails closed globally in this shared authorization
predicate, including full-list fallback; invalid full context rows fall back to full listing before gates.
CLI shims must answer `repo view --json defaultBranchRef --jq .defaultBranchRef.name` separately from
label-memo repository URL reads. The stateful fake reads its configured branch on each invocation and preserves
fault injection for this verb. Prestage cache assertions must use the world fixture's returned `slug`, so the
test reaches the enqueue guard even when its repository identity changes.
## Antigravity advisory seating and unavailable-provider evidence

`external-juror-liveness.test.mjs` pins `advisorySeats.antigravityReview=probation` to the
old unset-env model-probation check, forced on/off and environment precedence. Antigravity
graceful skips require an existing explicit `fallbackDecision` skip decision; absent, unknown
or `none` evidence must propagate validation and tool-denial errors. The #3481 replay in
`review-pr-io.test.mjs` checks that unset-env probation retains unruled referral holds.

## Forge pool grow failure fixtures

`forge-slots.test.mjs` executes setup's account/directory preparation and final
enable transaction with host IO stubbed. New directories use `.disabled-slot-N`:
old and new runners discover only `slot-N`. Sudoers is prepared privately and
published only after the installed runner verifies every target UID's egress.
Keep failure cases before runner replacement as well as during final publication;
restoring an old refresh timer must never make the staged slots discoverable.

## Verify failed-file recovery

`verify.retryFailed` (`scripts/verify-settings.json`, env `WE_VERIFY_RETRY_FAILED`) defaults to 1,
accepts 0–10 attempts, and logs its effective value/source. Zero retains the historical
`isolatedRetry` policy. Positive values retry up to three failed files per Vitest/scan/guard
phase, including edited files, using serial workers and the phase's scaled timeouts. `isolatedRetry=off`
disables all retries; `isolatedRetry=timeouts` permits only timeout-only failure inventories, including
on later attempts. These restrictions also apply to scan and guard retries. A complete
failure inventory and a JSON report proving the original failing assertions passed are required;
missing, skipped, or incomplete execution never clears red. Every duplicate of an original full test
name in that exact file's retry report must pass; a passing namesake cannot mask a skipped test.
Oversized/incomplete inventories stay red: fix the failures or run a fresh verify. The recognized full-unit default separates tests
from standards; opaque explicit combined commands retain their verdict. Recovered files appear in
marker `flakes` and the advisory coordination-root `.operations/test-flakes.jsonl`; merge CI is unchanged.
Full-unit recovery requires a runtime read proving the target checkout's `test:unit` is exactly the
heavy-admission `vitest run` script with neither `pretest:unit` nor `posttest:unit`. Missing, unreadable,
malformed or oversized package evidence leaves the full gate opaque. Scan retries retain the original
command's environment assignments, including `VERIFY_SCAN_FILES`; an unrecognized assignment or shell
shape refuses recovery. Both refusals retain red: fix the failures or run a fresh verify.
`verify-retry-context.test.mjs` covers package evidence and an untracked deterministic scan violation.
## Urgent prototype verification

`node scripts/operations/run.mjs urgent-verify --sha=<full sha>` requires a clean checkout at
that SHA. It reads CI's unit shard matrix, uses the current time-balanced covered/nocov assignments
and npm-script Vitest arguments, and runs each group sequentially through heavy admission before
`check:standards`. Unknown workflow/command layouts refuse; repair the runner or wait for CI.
Admission exhaustion stops the run without an outer retry loop. Only this runner appends full-suite
green/red receipts to `~/workspace/.operations/coordination/urgent-full-green.jsonl`.

`prototype-load --urgent --reason=<at least 10 characters>` prefers passing CI, otherwise requires
the latest exact-SHA receipt to be full, green, current-shard-count and at most two hours old.
Its signed steps must start with `fetch-main-history`, `install-fui`, `install`, then match the current CI unit plan in order, followed by coverage,
hostPaths, integration and standards. Before selecting or binding a test suite, any completed
exact-SHA check-run with failure, cancelled, timed_out, action_required or startup_failure vetoes
urgent loading. An unreadable raw check-runs response still requires the signed receipt.
Other admission gates remain in force; merging still requires real CI. Urgent admissions append
`prototype-load.urgent` events to `~/workspace/.operations/coordination/urgent-loads.jsonl`.
`urgent-verify.test.mjs` and `prototype-load.test.mjs` cover runner authorship, closed paths,
later-red supersession, event logging and the unchanged non-urgent CI gate. Run via heavy admission.

The first local step runs the workflow-pinned `sh scripts/ci/fetch-main-history.sh` in the checkout; a failure signs a red receipt before any suites. Historical green never disables verdict timeouts: after green, persist `nonGreenSince` on the first current non-green read and apply the 6h escalation / 24h unload deadlines from that observation. Loads that never passed retain their load-time deadline. A recovered green clears that episode clock and its six-hour escalation deduplication; a later non-green episode can escalate again.

## Urgent local verification receipts

FUI sibling verification requires its origin to normalize to `https://github.com/frontier-ui/frontierui`
(HTTPS and Git SSH forms are accepted) before fetching or installing. Signed receipts bind `fuiRepo`
as well as `fuiSha`; old receipts without the origin require fresh verification or passing CI.
The urgent sweep reads all check-runs (maximum 100, exact count and unique IDs required) and settles
green only after every run completes and all required runs succeed. Pending unrelated runs keep the
load eligible for later failure detection. Legacy green settlements without `checksComplete: true`
are rechecked; incomplete or oversized evidence escalates to NEEDS-YOU for manual inspection.
Malformed, incomplete, oversized or duplicate-ID evidence never authorizes CI-failure unloading, even with a possible bound failure. Escalate that possible failure once per tracking ID and keep monitoring; the 24h verdict expiry still unloads.

Urgent verification mirrors CI coverage artifacts under ignored `coverage-shards/`; clear this directory before a run and copy each covered shard before the next overwrites its report. Receipts require the runner-owned private HMAC key and the loading checkout’s normalized origin. A completed failing CI gate always refuses urgent loading; old unsigned receipts require a fresh verification or passing CI.

The urgent gate mirror pins every `run` text in `test-shard`, `coverage-merge`, `host-paths`,
`integration`, `test`, `standards` and `changes`, with job-specific setup commands and exact occurrence counts.
Extra validations require a local runner update, including otherwise familiar setup commands.
Checkout sources and paths are pinned: WE uses the event checkout without a ref/repository override; FUI uses `frontier-ui/frontierui` without a ref override. When CI adds
validation, update the mirror before issuing local receipts; unknown run steps refuse with
`unreadable-ci-gates`. Keep the real-workflow acceptance and per-job unknown-step regressions
in `urgent-verify.test.mjs`.


Urgent verification derives the required CI job closure from `test.needs`, including transitive
dependencies; unknown jobs or changed install commands require a mirror update or passing CI.
It verifies the clean FUI sibling against its fetched default branch, then admits FUI install/build
and checkout install before suites. Signed receipts include `fuiSha` and both install steps; older
receipts require fresh verification. Child environments are allowlisted with CI markers explicitly removed so host admission cannot be bypassed, and the signing key is read
only after the suite pipeline stops. `urgent-sweep` is one bounded pass (32 loads, 100 checks per SHA);
the orchestrator schedules it. Its durable settlement ledger prevents repeat handling and stores a
`sweep-cursor` before each batch so pending or unreadable loads cannot starve later entries.
Cursor records never settle a load; older ledgers without a cursor start at the beginning. Completed
failures in any check-run on the SHA, regardless of job or app, open a once-per-tracking-ID NEEDS-YOU escalation through
`land-advance-escalations`; unreadable/oversized evidence and legacy records without registrations
require operator repair or manual unloading. Settlement identity includes the load tracking ID, so a reload
starts fresh. Check failures authorize removal only for the GitHub Actions app and jobs in the configured
`test` needs closure, with each suite bound to that workflow run on the exact SHA. Validate complete,
bounded check pages before acting. Select only the latest check ID per app, check name and suite (including workflow rerun attempts), as in `testCheckEvidence`; a newer success supersedes its own older failure, while another suite or shard cannot.
Unrelated app/workflow/job failures never authorize removal or green monitoring; they remain tracked
with a durable failure-escalation receipt. The 24h verdict expiry still permits unloading.
Unknown workflow or required-job
evidence stays tracked and requires operator inspection; the existing verdict expiry still applies. Green loads are checked every pass while their clone/ref remains in the shared overlay
store, including historical time-complete receipts. Only confirmed absence ends monitoring; corrupt
overlay state escalates and stays tracked. A failed registration command can leave a persisted overlay:
the loader writes a registration-failed note only after the shared overlay reader proves clone/ref
absence, and the sweep honors that note only after confirming absence again. Present or unreadable
registrations retain monitoring. Keep these paths in `prototype-load.test.mjs` and `urgent-sweep.test.mjs`.

Action signatures also pin exact `if`, `env` and `continue-on-error` values, including their absence.
A changed checkout condition or action environment refuses with `unreadable-ci-gates`; update the
mirror or wait for passing CI. The real workflow and every action's context mutations are covered
in `urgent-verify.test.mjs`.

Urgent retirement requires both the matching load and a persisted `unload-decision` from
`urgent-sweep-state`, read under the overlay lock. The sweep writes this decision before removal;
write failure leaves the registration intact. Decisions bind tracking ID, clone, source ref/SHA
and registration ref/SHA, with either an exact-source-SHA completed failure or a `ci-expired`
decision at least 24 hours after loading. A load record alone never authorizes withdrawal.
Urgent withdrawal reuses explicit `--remove`'s `proveOverlayWithdrawal` guard under the add lock:
cached stacked dependents or live ancestry to another registration refuse removal. Unreadable
dependent evidence also refuses; inspect the stack before unloading manually. Fetch the target
as well as each potential dependent before comparing ancestry: urgent clones may lack the target's objects.
Missing, unreadable, mismatched, future or incomplete decisions refuse; inspect CI and repair the
ledger or unload manually. The production decision reader shares the 4 MiB ledger bound and
archive fallback. Decisions are authorization records, not unload settlements: refused removals
retain the decision without emitting an unload event. Historical settlements retain their existing
adoption handling. Keep these guarantees in `urgent-sweep.test.mjs` and
`daemon-overlay-replace-retire.test.mjs`.

The CI mirror also pins each run step's directory, environment, shell, condition and error policy,
and refuses job run defaults, environments and containers. A context change requires updating the
mirror or waiting for passing CI; command equality alone cannot authorize an urgent receipt.
Health-watch schedules `urgent-sweep-tick.mjs` every five minutes, persisting `urgentSweep.lastAttemptAt`
even on failure. `scripts/settings/urgent-sweep.json` controls the interval through the policy cascade
(`WE_URGENT_SWEEP_INTERVAL_MINUTES` is the environment override). Fixture, redirected and dry-run ticks
skip host urgent loads. Errors are logged and recorded as probe errors without interrupting the tick.
Keep cadence, persisted-stamp and fail-soft wiring regressions in `urgent-sweep-tick.test.mjs`.
The lane-scan boundary guard also pins `runUrgentSweepTick` by module/export identity and exactly one
health-watch invocation. Keep sweep IO in the tick module and register new reviewed tick entry points
in both helper inventories without exempting them from the call-site guard.

Absent registrations removed by another actor also require ancestry proof: settle only when HEAD
excludes the urgent SHA or a freshly fetched `origin/main` contains it. Historical
`settled-unregistered` receipts without `ancestryVerified` resume monitoring. Persist the first
observed absence in `monitoring-unregistered`; while unmerged code remains in HEAD, keep reading
CI and raise one NEEDS-YOU per tracking identity on failure or after 15 minutes. Unloading an
already absent registration cannot repair that running build. Unknown ancestry/fetch evidence
escalates and stays tracked. The urgent sweep suite pins both settlement proofs, grace/deduplication,
later CI failure, legacy receipt migration, and bounded injectable Git IO.

## Urgent unload adoption

An urgent CI removal persists `unloaded-pending-adoption` before emitting its unload event and
escalation. It remains tracked until the registration is absent and Git in the daemon clone proves
`git merge-base --is-ancestor <failed-sha> HEAD` exits 1. Only then write `unloaded-adopted`.
Historical `settled-unloaded` receipts resume adoption checks using their removal timestamp.
Unknown ancestry or timestamps escalate and stay tracked. After 15 minutes from removal, a HEAD
still containing the SHA with no registration raises a separate last-good-build NEEDS-YOU packet,
deduplicated through a persisted flag per load identity (including tracking ID). Later passes still
check adoption. Keep grace, adoption, legacy receipt, closed-path and dedupe regressions in
`scripts/operations/__tests__/urgent-sweep.test.mjs`; run it and the conveyor tick suite via heavy admission.

Unload receipts checkpoint `unloadEventSent` and `unloadEscalationSent` separately after each
successful sink write. Failed notifications retry on later sweeps even after `unloaded-adopted`,
and do not prevent adoption checks or the other notification. A failed progress write allows
redelivery (event delivery is at least once); escalation IDs stay stable. Legacy `settled-unloaded`
receipts already followed both notifications; pending/adopted receipts missing progress retry them.
Named fault-injection tests cover each sink failure and each progress-write interruption.


## Urgent sweep guarded withdrawals

Urgent CI failure and expired-verdict unloads use `retireRegistration` with the library-only
`urgent-failed` mode after `recoverDrops` for the clone. Pass the loaded registration SHA
(`registration.sha`, which may differ from the source SHA) and the observed full entry snapshot.
The normal retirement proof still runs; only `unique-commits-not-on-main` and `pr-open` keep
verdicts may authorize urgent withdrawal, with a matching tracking record, SHA and exact live tip.
Pinned, edge-resolution and unreadable keep verdicts still refuse. Check the registration
`edgeResolution` explicitly before overriding a keep verdict: the planner can return `pr-open`
before inspecting its approved edge. Keep regression cases for changed
entries, moved/unreadable tips, the lock and
persisted drop intent at interruption, and recovery confirming or restoring the drop. The mode
never creates operator retirement evidence. Both CLI `recover-drops` and sweep recovery use the
same locked library helper; recovery failure must prevent retirement and unload receipts.

### Audit-waiver compaction and host preference bounds

New audit waivers belong in the ops JSONL store; legacy platform/tool waivers remain readable.
The audited-tip gate uses the same union as prototype-load. Pruning retains entries on lookup errors;
run `node scripts/operations/ruled-weakened-prune.mjs --dry-run` before applying compaction.
The CLI uses remote heads and local commit objects against `origin/main`; refresh those objects
separately before pruning. New recorder entries carry a repository ownership key derived from
the selected checkout's origin. Pruning only removes entries with that same key; foreign entries
and legacy entries without ownership survive even if their branch is absent or collides with a
local branch. Origin aliases conservatively retain entries, and an unreadable origin retains all.
Legacy ownership is never inferred from a branch name or retroactively assigned by replay;
inspect the original repository before manually retiring those entries.
Host platform-preference reads default to 2 MiB, independently of other
bounded reads. An oversized file names its path and byte count; prune waivers or set
`WE_HOST_OVERLOAD_PREFS_MAX_BYTES` to an explicit larger bound and retry.

Waiver append and pruning share the ledger writer lock, keyed by the store parent's realpath
and filename. Pruning holds it from the initial read through git probes and atomic replacement;
lock contention refuses mutation with retry guidance. The process-interleaving regression in
`scripts/operations/__tests__/ruled-weakened-concurrency.test.mjs` pauses pruning after its snapshot,
proves a concurrent append waits, then verifies the new ruling survives compaction.

Pruning also retains a waiver when either its recorded or current-head net-diff fingerprint is
unavailable. The prune CLI regression injects each missing fingerprint separately and forces
compaction of another entry, proving the retained ruling survives the rewrite. Unknown carry
evidence is distinct from two readable, unequal fingerprints, which still drop a stale waiver.


The repo-owned `scripts/operations/ruled-weakened-record.mjs` replaces approval replay in the
external handoff recorder. Run it from the target repository: it checks current origin heads
with one bounded `ls-remote` lookup and permits older approved heads only with the shared
net-diff carry proof. Approvals supply rulings and `findingsHash` (SHA-256 of
`JSON.stringify(findings)`); the latest canonical WEAKENED audit supplies verbatim findings,
and WITHDRAWN requests veto recording. Replays deduplicate `(repository, ref, sha, ruling)`
inside the append/prune lock. Unreadable evidence refuses writes; inputs above 16 MiB require
archiving old records before retrying. Hermetic recorder proofs live in
`scripts/operations/__tests__/ruled-weakened-record.test.mjs`.

Prototype-load requires a fix-ready record carrying the waiver's ruling and verbatim disclosure
before admitting a canonical WEAKENED audit. A waiver alone refuses and names
`scripts/operations/fix-ready-record.mjs` as the recovery step. These regressions live in
`scripts/operations/__tests__/prototype-load.test.mjs`.
The recorder, store and load gate share the handoff R-number shape, including one lowercase
letter suffix such as `R1063a` and combined rulings joined by `+`.


Carry recording must persist the proof consumed by admission. The recorder's injected
`carries(entry, head)` returns the proven net-diff fingerprint (not just `true`); the CLI
returns it only after the shared `carriesAcross` comparison succeeds. The store accepts and
preserves this optional 64-hex fingerprint, while legacy entries without it remain readable
and malformed fingerprints refuse validation. Exact-head recording also saves available proof
for future rebases. A replay can enrich a duplicate missing that proof only after the current
head, canonical audit and approved verbatim findings validate again. The locked store rewrite
preserves the original approval timestamp, findings and repository ownership; repeated or stale
snapshots do not add duplicate rows. The recorder tests cover readiness before and after an
unchanged rebase, legacy replay, changed code and cross-repository pruning through the real store.
The named `recorder-to-load same-diff waiver
admission` regression records an old approval through the real append/read store path, then
loads the equivalent live head with matching carried fix-ready evidence. It also rejects changed code
and changed canonical findings; an added-count assertion alone does not prove usable carry.
## Review capability admission at maintenance boundaries

Same-tick draft promotion and follow-up cards can start work before ordinary review dispatch.
Test their capability refusals independently. Overdue send-backs, including mixed send-back/card
plans, remain safety maintenance for capability-off and unknown repos. Catch-up must reach the
live gate, record the send-back, and refuse only the card launch. Keep admission at the live
gate's card-launch boundary because it re-reads evidence after the tick snapshot. Pin both queue
modes and verify that card refusal cannot repeat an already recorded send-back.
Saved-fix admission precedes lane acquisition and branch verification; retain the final pre-push
check because verification may outlive a capability change. Refusal must not consume an attempt.

## Concurrent added review seats

Added-seat evidence uses the loop read sink with `review.extraSeats.concurrent` (standard true,
platform → tool → environment `WE_REVIEW_EXTRA_SEATS_CONCURRENT`; the job logs value and source).
The extra-seats kill switch still wins. The single-shot `run` command remains speculate then finish.
A speculative pass writes reservations before calling providers, and writes comparison rows only
against the final pinned loop head. Bounce, park, infra block, missing input, failed pass, moved
head, and final-head skip discard spend without a sequential rerun. The red team and added seats
share the sink when both start; only its owner removes it. Job-summary timings include `loopMs`,
`seatsMs` (pass duration when available), `seatsConcurrent`, and total wall time including settlement.
Scoped regressions live in the review-extra-seats and review-job-speculative-red-team tests; the
`added-seats-concurrent-head-binding` soak break decides fix presence by executing both head cases.

Discarded added-seat quota rows retain each call’s `finishedAt` (falling back to `startedAt`),
so settlement order cannot let an older clean call clear a newer exhaustion hold.
`review-extra-seats-discard-quota-order.test.mjs` covers both timestamp sources and append orders,
including a newer clean call clearing an older hold. Replaying an old discarded call must not
re-arm the probe interval; a fresh exhausted call does.
## Forge tracked-at-HEAD manifests (S1)

`remote.manifest` defaults to `legacy`; `tracked` binds shipped regular files to the
pinned HEAD blob and executable mode. Resolve it from the standard and platform preferences
only; checkout settings and `WE_HEAVY_ADMISSION_REMOTE_MANIFEST` cannot override it, even
in private pools. The policy log includes its source.
Tracked runs use a full inventory so warm-leaf reuse cannot bypass the boundary.
Tracked transport is always rsync: Git bundles contain history outside the validated
leaf manifest. Git-dependent tests refuse with `bundle-local`, including needsGit
routing with a cached bundle capability and the host-overload route. Tracked rsync uses
the same route plus full-selection proof as legacy bundles: a readable pure-test filter
can also select a Git-dependent test by substring, and must fall back locally. Record the refusal
in the manifest log before local execution. Presync resolves the same canonical policy
as admission and skips tracked or manifest-related fail-closed policies before any Git,
SSH, rsync, lock or cache-state operation. Its legacy delta behavior is unchanged.
The explicit remote CLI may force enablement only when manifest policy has not failed
closed; retain and log the canonical refusal reason when entering local admission.
Tracked admission refuses external client overrides before importing them: an older
installed client may ignore the manifest option. The built-in client enforces the boundary.
Coverage is never shipped in tracked mode, including `coverage/coverage-final.json` when
ignored, untracked, staged or committed. Structure validation cannot bind coverage counters
to genuine execution or HEAD. Commands that consume coverage input (`check:standards` or
an explicitly supplied `DIFF_COVERAGE_BASE`, the existing standards/Git-input signal) refuse
with `coverage-local` and run locally, even if the report is absent. Ordinary test commands
omit the report without reading it. Generating coverage with `--coverage` does not itself
consume a local coverage report. Legacy coverage inclusion, portability rewriting and
full-ship selection remain unchanged.
Sibling snapshots keep their existing index-based selection and identity checks; tracked
runs bind every shipped sibling file's bytes and executable bit to the sibling's pinned HEAD
tree, independently of the index and `core.fileMode`. Mode or content mismatches refuse as
`dirty` before the final sibling status check. They also apply the path+oid size exceptions
and binary allowlist, and count sibling bytes
against the main manifest's total cap. Size/type refusals keep their manifest reason and
are logged; operators can run locally or review a path+oid size exception.

`remote.manifest` comes only from the canonical host preferences path, including when
`WE_PLATFORM_PREFERENCES` redirects other settings for a private pool or test. Inject `home`
into `loadAdmissionPolicy` to test that path without reading the real home file. Missing,
unreadable, oversized, malformed or structurally invalid canonical evidence disables remote
execution for every caller, with a policy source explaining the local fallback. A valid,
existing canonical object without `remote.manifest` uses the standard manifest default.
Direct `ENOENT` also fails closed, including after a previously tracked policy's cache expires.
Remote-capable fixtures must inject an existing canonical preferences file via `home`.
Neither CLI enablement nor last-good settings may override that manifest refusal.
The shared `loadAdmissionPolicy` resolver is
the only canonical manifest source for admission, the explicit CLI and presync. Failed reads
are retried on the next call; they never use the redirected manifest or a cached last-good
host manifest. An invalid
platform manifest value disables remote execution with a policy source explaining the local
execution requirement, even if private tool/environment settings enable remote execution.

Every tracked refusal and every legacy shadow verdict appends metadata only to
`~/.plateau/forge-manifest-refusals.jsonl`; `FORGE_MANIFEST_REFUSALS_LOG` overrides the path.
`buildManifest` takes an explicit `shadow` option, default false. `runRemote` selects
it once from the original options, before `bindGit` wraps the executor, and carries
it through delta assembly and full retries. Shadow evaluation runs only when the
caller supplied no executor, filesystem or inventory (`listFiles`); injected callers
retain the legacy exec/fs call sequence.
`FORGE_MANIFEST_SHADOW=0` disables the default-on shadow for costly trees. Logging and
shadow failures never alter legacy admission. Tests must point the log at their temp root.
The real-Git `runRemote` regression replaces only SSH/rsync executables on PATH and
asserts a completed legacy run still ships an untracked file while logging its
shadow refusal; the injected-executor case compares calls against shadow disabled.
`forge-manifest-tracked.test.mjs` exercises local fallback without remote dispatch,
HEAD hashes, size bounds, binary extensions, coverage omission and setting provenance.
`heavy-admission.test.mjs` covers canonical manifest authority and invalid-policy local execution.
For the non-UTF-8 refusal-log case, inject the raw Git inventory record: filesystem
sandboxes may deny creating such filenames before the manifest code can observe them.
The `forge-manifest-untracked-shipped` soak break uses the real manifest builder in a
temporary Git repository. Run these scoped tests through heavy admission; the soak
file needs `--config vitest.soak.config.ts`.
### Orchestrator quarantine authority

`resolveOrchestratorAuthority` reads repo `authority.redMainQuarantine` from the discovered
`scripts/settings/orchestrator-authority.json` and platform `orchestrator.authority.redMainQuarantine`
through `readPlatformPreferences().prefs.orchestrator` using only its default paths. Missing current
platform or operator files deny authority; absent optional legacy files are allowed. Unreadable or
invalid platform evidence still denies authority. Authority reads validate raw JSON in every platform
file (including legacy files) before merging: duplicate object keys, including escape-equivalent names
and repeated parent blocks, deny access even when a later file or the repo grants it. Fix the ambiguous
file to restore an explicit grant. Repeated names in separate objects and punctuation inside strings
are valid. The repo reader uses
`readSettingsChecked`: duplicate ownership or read taint denies authority even over a platform grant.
For this explicit authority grant, platform wins over
repo in both directions; only boolean `true` grants access, and invalid values deny it. There is
no authority environment override, including platform-file path overrides. Tests inject
`platform`/`tool` or the `readFile` IO seam instead of redirecting the authority files.
The resolver logs the effective value and actual source through the shared policy diagnostics.

The IO writer and CLI add/remove/prune resolve authority; pure quarantine functions receive
`orchestratorAuthority` explicitly. Keep owner validation, TTL limits, and actor audit records
on the same path as operator and safety-net writes. `setMode` and `setFixPrs` remain limited to
the safety net and operator even with orchestrator authority enabled. The authority settings tests cover closed
defaults and conflicting layers; quarantine tests cover validation and removal; the IO test
verifies persisted events and commit messages against a temporary local Git origin.

## Negative review-run proofs

`headNeverReviewedFromRuns` proves absence through `readNamedCandidates`, independently
of the full-review index. Archive evidence, archive claims, unreadable listings or
records, malformed evidence, and missing/non-40-hex subject heads retain the
hold. Every candidate, including ids named for other PRs, is read and validated with
`assertReviewRunEvidence` on a cache miss. Payload repo/PR determines relevance
regardless of the filename's PR; corrupt or unreadable unrelated records refuse proof.
Independently list the directory before and after parsing: any review-like JSON file
omitted by candidate discovery refuses proof unless its payload validates as another
`review-*` operation (such as `review-prep` or `review-ledger-check`). These share the
run store but are unrelated operations: validate their run-record schema, payload ID,
and operation matching the filename prefix under the same parse budget, summary cache
and file-identity checks before excluding them. An omitted `review-pr-*` filename
still refuses proof. Malformed or unreadable unrelated records,
invalid filenames and mismatched IDs or operations retain the hold.
Known `.abandoned.json` tombstones and
temporary files ending in `.tmp` remain excluded. Operators must inspect and repair
omitted or malformed evidence before retrying. An unfinished review on an older head
permits a fresh full review (R640); any live-head review prevents this proof.

A process-local summary cache binds each directory/id to mtimeMs, ctimeMs, device,
size and inode; a difference in any field forces a fresh read and validation.
Read exceptions retain the current hold without caching a failed summary; the next
scan retries even when metadata is unchanged. Returned payloads rejected by scanner
validation remain cached as invalid for that identity. The transient-read regression
in `redteam-pending-settle.test.mjs` covers repeated EMFILE failures and full-review
dispatch recovery for PR, prep and ledger-check records without settling red-team pending.
Only cache misses consume `runs.scan.maxParses`, resolved through the shared settings
cascade. Reaching the limit returns false while retaining verified summaries for the
next tick. Operators can wait for subsequent ticks, inspect omitted evidence, or
explicitly raise the setting; a partial scan never authorizes a dispatch. Rewritten
records are reparsed. Before returning true, re-read the candidate snapshot and
recheck every candidate's file identity; changed or unreadable evidence returns false.

Keep the ten Tier-1 regressions in `redteam-pending-settle.test.mjs`: over-400 legacy
success and live-head refusal, unreadable heads, unrelated malformed records,
other-PR payload validation and cached reuse, bounded cache resumption, rewritten
identities (including ctime/device), omitted review filenames, listing races,
null candidate discovery, and planner cooldown/formal-review/publishability holds.
Prep fixtures cover valid coexisting records, malformed/unreadable payloads, ID/operation
mismatches, shared budget resumption, cache invalidation, and the real-file default
scanner dispatching a full review while preserving the pending red-team label.
The `unrelated %s run-store records` tests cover ledger checks and a future operation
through the same validation path. The real-file default scanner also includes a
persisted ledger check. `cached %s candidate rewritten during final snapshot refuses
proof` warms the cache for PR, prep and ledger-check records, changes metadata only
at the final identity sweep, and asserts refusal without rereading the payload plus
eviction of the stale summary. This isolates the final sweep from the parse-time check.
Keep index integrity/backfill tests in `review-run-index.test.mjs`; index corruption,
poison, overflow or eviction alone no longer determines the never-reviewed proof.
This proof only permits a full review. Red-team release still requires the unchanged
reader's finished acceptance on the live head.

## Forge sweep partial work

`forge-exec-sweep.mjs` shares `slots.scanEntryBound` (integer 1000–1000000, default 200000) between
slot and presync tree inspection and proven-tree removal. Entry-bound exhaustion
preserves the tree and reports `partial` with an operator fallback to raise the
bound or stop writers and inspect manually. Depth limits and filesystem errors
remain refusals. `slots.maxRunDirsPerTick` (integer 1–10000, default 200) counts only
reclaimed directories (would-reclaim in dry-run) across sorted slots and legacy
directories. Fresh, reserved, live-record and oversized trees do not consume this
budget. At the bound, inspection stops and unexamined candidates carry over with
a reclaimed/remaining partial note. Invalid bounds use defaults and report
`default (invalid budget value)` provenance. Partial work alone exits zero with a stderr
warning. Unreadable reservations refuse and preserve the entire affected slot.
The sweep unit suite and `forge-sweep-scan-bound-refusal` soak pin these guarantees.
## Runtime infra recovery identity

Context-less infra records need explicit `groupMembers` evidence (`[]` proves an ungrouped
dispatch); historical absence is unknown and requires operator repair of the original dispatch
context or stored membership. Recovery unions context and stored members so neither source can
shrink admission. Keep the runtime-admission unit cases and infra-retention soak replay covering
unknown identity without budget changes, and successful subprocess output without a PR as a
retained infra retry with an attempt bump.

Hash-only recovery admission must resolve `bornAs` from the canonical backlog by card number,
including every numeric group member. Production dispatch payloads contain `itemSpecPath` but
omit aliases; neither that path nor a persisted alias may authorize a different card. Pin both
the daemon retry and child resume boundary with the production payload shape. Missing cards
cannot supply an alias; ambiguous, malformed, oversized or unreadable identity evidence holds
recovery for operator repair. Re-read identities before publishing, alongside fresh settings.

The slow infra-retry soak must inject a stored entry with explicit group membership and
an admission policy through `withRuntimeAdmission`. Require a child call and `timedOut: true`;
an empty store or admission refusal cannot prove the child deadline works. Its fix-presence
probe recognizes both the original child timeout and the remaining pass budget. Use the
injected clock for modeled delays; the daemon unit suite retains the real process-tree check.

## Expectation babysitter replay (S1)

`stuck-prs.test.mjs` tests the separate observe-only detector through heavy admission.
Its captured sweep daemon lines are fixtures, not live-head attestations: R-d requires
an explicit current-head binding; the original unbound #7112 human-hold line stays
unknown. The CLI reads one open-PR batch and 8 MB log tails. Tail/list caps warn the
operator to inspect omitted history/PRs. NEW-cause receipts reserve before append;
failed appends, abandoned locks and capped receipts require manual inspection.

Run `npm run test:unit -- scripts/conveyor/__tests__/pr-expectations.test.mjs` through
heavy admission. Replays require all three scratch paths: `--events-file`,
`--evidence-file`, and `--state-file`; `--as-of` requires those paths too. The events
file is both input and the scratch miss-event sink. Evidence fixtures use the
explicit head-bound contract documented in `pr-expectations.mjs`. Missing or capped
evidence remains unknown. Miss receipts reserve before append to prevent duplicate
emission after restart; a failed append or abandoned lock requires operator inspection.
Delivery is at most once, so a crash after reservation but before append can lose a
miss event. Failed reservations never append; successful appends followed by a save
failure never retry. The fault-injection tests pin both boundaries and the event's
complete facts/response contract. Live logs use a 16 MiB tail, skip an unfinished
last append, and retain observed current-head actions in state across log rotation.
Malformed complete lines still make evidence unknown. Historical PRs outside the
open/tracked set are ignored; terminal PRs retire after a complete evaluation.
Existing queue entries suppress enqueue timers, including after a dequeue/requeue.
The `expectation-live-event-history` soak replays producer events through the live pass.
The `expectation-check-verdicts` soak checks that a completed head-bound red-team
check settles its verdict after the pending label clears, while unit and review-gate
checks leave review-started unmet. Unit regressions cover every accepted completed
conclusion, review-gate name variants, and a real review dispatch as a positive control.

## Review-run filename discovery (R1099)

`review-run-names.fs.test.mjs` covers 6,000 real files, full-scan parity across PR-keyed names,
legacy parsing, in-place corruption, shared parse budgets, filename churn, archive
claims and age-gated archives. Run it with `review-run-index.test.mjs`,
`drain-red-team-evidence.test.mjs`, `archive-closed-review-runs.test.mjs`, and
`red-team-skip-settle-r622.test.mjs` through heavy admission.

`writeRun` validates keyed filename/payload identity before atomic publication.
Archiving keeps keyed filename/payload PR mismatches live in `kept.mismatch`,
including dry-run proposals. `archive-closed-review-runs.test.mjs` covers old
mismatched files, matching numeric/string PRs, claim-time mismatch rollback,
and CLI mismatch counts and IDs. Legacy IDs retain their existing behavior.
Discovery lists every review-pr ID without name-based exclusion, using the ordinary
scan order, parse cap and liveness bounds. Every examined candidate is
parsed; keyed ID, operation or PR disagreement holds through fallback. Compare
names around parsing, retry once on churn, then use the bounded scan and HOLD.
Claims or a nonempty target archive require operator restoration before absence
can be proven. Archives default to closed/merged terminal records at least 14 days
old under `archive/review-pr/<owner>/<repo>/<pr>/`; race fixtures explicitly use
`minAgeDays: 0` to exercise fresh-record claims. The probe CLI is
`scripts/review-run-probe.mjs --probe <repo>#<pr> [--head=] [--runs-dir=]`.

Filesystem mtime fixtures must restore numeric seconds (`mtimeMs / 1000`), not a
`Date`: Date truncates fractional milliseconds and cannot verify unchanged mtime
at sub-millisecond precision. The retained JSON index sidecar is expected; the
filename contract removes journal JSONL and seals, not the existing index writer.
## CI-only PR opening (R1086)

`pr-land --verify=ci-only` is restricted to open modes and observed host saturation.
It ignores the local finish marker and reuses the deferred disclosure/body-sync and exact-SHA
CI `test` label gate. Unknown CPU/load evidence and memory-only admission refusals cannot
authorize it. Audit records live in `verify-ci-only`, separately from `verify-green`;
`WE_VERIFY_CI_ONLY_LEDGER_DIR` explicitly selects an audit directory for fixtures.
The scoped `scripts/lib/__tests__/verify-ci-only.test.mjs` exercises these boundaries.
Broad verify selections (including unknown/empty diffs and source deletions) run `npx vitest run`
with the repo config plus mandatory unscoped `node scripts/check-standards.mjs` on a known unsaturated
host, independent of checkout npm scripts. Admission must succeed: a timeout refuses this fallback
instead of running unslotted. The always-run guards also run and require an executed-file inventory;
a missing guard keeps verification red. Idle evidence requires successful admission and measured
positive load or valid CPU idle/threshold readings; unknown-load and non-load refusals stay unknown.
Inject `saturation` in `resolveDefaultGate` fixtures; pin historical blocked cases to a saturated host instead of probing
live capacity. Push defaults still require `shrink`; opt-out and oversized targets still refuse.
## Open-pr preflight

`open-pr --check` collects audit, review/PREP enforcement and pre-push blockers without publishing, filing cards
or writing bypass receipts. `pr-land-preflight.test.mjs` runs the actual CLI with gate/forge ports replaced and
records push/create/card effects. A real refusal uses the same checkpoint. PR-limit refusal is a check-only
blocker hint: a real open evaluates capacity after pushing and leaves the ref pushed when refusing.
Park opens ready for review; draft-promotion still handles older drafts.

Check mode fetches origin main before evaluating canonical audit evidence. A failed fetch reports
`main not refreshed: <reason>` and refuses even when local evidence would pass against stale refs.
`open-pr-audit-gate.test.mjs` covers both refresh outcomes, aggregation and an unconfirmed check child.
## Between-tick rebuild launch probes

`daemon-rebuild-force-adopt.test.mjs` distinguishes strict readers from between-tick launch
ownership: only `launchOnly && asJob && !adoptOnly` with early/recovery provenance leaves
the force watch untouched. Inline strict evidence refusals still probe health and execute
owed rollback, including refusals during reader validation before preparation. Assert the
`state-unreadable` result and unchanged unrelated corrupt bytes alongside the rollback;
between-tick refusal cases preserve the watch bytes and running head even when rollback is owed.

`daemon-rebuild-early-launch.test.mjs` runs with Node's test runner and also registers with Vitest.
Its hermetic `withSelfSync` probe drives the injected watcher timer between ticks, with real job-store
queue tests and no Git/network children. `daemon-rebuild-early-timing.test.mjs` advances separate
reader-lock, planning, smoke-slot and smoke clocks so planning/smoke time cannot masquerade as queue wait.
The early-launch setting is off by default; `daemon-rebuild-settings.json` `earlyLaunch.entries`
opts in an entry such as `health-watch.mjs`. `WE_DAEMON_REBUILD_EARLY_LAUNCH=0|1` overrides enablement;
`WE_DAEMON_REBUILD_EARLY_DEBOUNCE_MS` overrides the trailing debounce. Missing or oversized event
history defers to tick-start. The declared self-sync rebuild path must resolve to job mode;
`WE_DAEMON_REBUILD_AS_JOB=0` or an inline setting prevents early launch. The watcher only queues a job; ready candidates still adopt at tick boundaries.
`launchOnly` must run the shared adopt-only preparation with `readyOnly: true` before queuing, so sticky
rejections and smoke retry/backoff refusals still apply. `daemon-rebuild/__tests__/rebuild-job.test.mjs`
checks persisted refusal state through real preparation with controlled Git IO, including clean admission.
Early admission and timed recovery use `readRebuildStateStrict`: only ENOENT is empty state.
The declared schema requires every top-level slot, with explicit null for an unused slot.
For present records the admission inventory is: adopted head/inputsKey/mainSha/applied/at;
inProgress pid/host/startedAt/prevHead/target/inputsKey/mainSha/applied/verified; quarantine
prevHead/reason; unverified head/prevHead; building token/pid/host/startedAt/target/inputsKey/path (adoptOnly is optional);
held reason/since/updatedAt; rejected inputsKey/reason/at. Backoff retryAt/attempts and
harnessBroken/externalOnly/envLoad/dispatchSmoke booleans are typed when present. retryAt may be null;
transient rejection flags require a date. Legacy env-timeout holds may omit retryAt.
busySkippedTrees/forceUnverifiedTrees contain strings; smokePassed entries require key/tree/passedAt;
pinnedNotified is a string-valued map. Applied entries require ref/sha and a nonempty string for any pinnedFrom.
Strict ready pins require sha and pinnedFrom to be distinct full 40-hex SHAs.
Record readers validate shape; locked adoption separately proves the registered ref/PR,
exact held remote tip, latest rebuild-authored second-parent adopted SHA and audit membership.
Malformed records or unreadable proof refuse as `state-unreadable`, preserving evidence.
A readable record with expired proof is discarded as `ready-pin-stale` before any match,
including exact/same-tree matches, so a new smoke can proceed. Moved tips, retired overlays,
changed HEAD and revoked audit membership must not become permanent tick-start holds.
The real-Git table in `daemon-rebuild-ready.test.mjs` covers tip, registration and HEAD churn;
the pin-provenance table retains every audit/history refusal at the adoption boundary.
`daemon-rebuild-audited-tip.test.mjs` advances main while audited A is retained with
`pinnedFrom` naming unaudited B. Ready-pin proof must accept A's evidence and reject
missing A evidence even when B is audited. The `rebuild-evidence-compatibility` soak
replays adoption of that prepared candidate with no extra smoke and excludes B's content.
Ready records require prevHead/tree/passedAt/kind/forced and adopt.finalSha/inputsKey/mainSha/applied.
Fallbacks also require forInputsKey/dropRefs/failed, with ref/sha/pr on each drop (pr may be null).
Optional diagnostic ready metadata remains typed when present.

The job fixture injects EACCES/EIO and corrupt JSON, and a recursive table deletes and mistypes
every required field, asserting refusal, untouched bytes and no job. Historical incomplete files
are deliberately refused until operator repair; the legacy reader retains its compatibility behavior
for consumers outside a rebuild scope. Producers preserve legitimate legacy field absence rather than admission
inventing defaults. The pre-lock strict state read is an early refusal filter only. Launch-only
preparation re-reads and validates state under the clone write lock, using that locked snapshot
for every check; an unreadable locked read refuses as `state-unreadable`.
The ready snapshot still passes through `admissionEvidence`; missing handoff refuses.
The early/recovery race tests publish rejection, hold, lease or corrupt state between admission
and lock acquisition, assert the second strict read holds the lock, and verify newer evidence
survives refusal. Interrupted-rebuild bookkeeping defers to tick-start. Clean admission remains covered.
Between-tick admission never takes
a transient build lease, avoiding a second read-modify-write during lease release. An up-to-date
ready-only probe also leaves ready cleanup to the next tick: the fixture plants corrupt ready evidence
during planning and asserts that the indirect cleanup reader neither rereads nor deletes it.

The launch-path fallback audit covers state, prepare, rebuild, rebuild-job, recovery and
overlay-adoption. Rebuild-state coercions are confined to the legacy reader; strict validation
covers prepare's recovery/array/map/backoff defaults. Ready adoption and its lazy overlay-event-log
reader cannot run in launch-only admission: a ready snapshot defers immediately. Consumed-job and
finished-result bookkeeping use the strict precheck snapshots (including the finished-job roster);
later result/ready probes remain strict. Between-tick launches return before the wrapper's
best-effort pending-adoption notifications and force-watch. Remaining settings defaults choose
bounded standard policy; Git/process proof defaults retain holds or deny mutation; diagnostic
and best-effort logging defaults do not authorize launch or erase persisted evidence.
Job admission also strictly reads pending adoptions before job bookkeeping. Any `state-unreadable`
refusal logs the repair requirement and skips pending-adoption notifications/rewrites, including at
tick-start; the mixed overdue/malformed-record fixture asserts that the wrapper preserves file bytes.
Only explicit `launchOnly: true`, `asJob: true` early/recovery launches outside adopt-only skip
best-effort wrapper notifications and force-watch, including after successful queueing. Tick-start and unknown launch sources retain force-watch health checks and rollback
even when carrying `launchOnly: true`; strict early/recovery provenance defers them
also for inline and adopt-only callers.
Both rebuild soak wrappers also require an unconditional positive test, so a behavioural `fixPresent`
regression cannot turn the protected behaviour into an expected failure.

Timed rebuild recovery is covered by `daemon-rebuild-recovery.test.mjs` (Vitest)
and the `rebuild-held-recovery` soak break. Environment timeout
backoff lives on `state.held`, leaving candidate rejection semantics intact. Legacy holds
without a deadline derive one from `updatedAt`/`since`; invalid timestamps stay held for
operator repair. Recovery settings use the shared policy cascade and the detached job
queue retains its in-flight guard before considering any recovery trigger.
Recovery uses the existing rebuild minimum interval (including jitter), even after a ready-recorded
job; a `still-rejected` adopt-only result never launches recovery. The overdue threshold must be
at most 15 minutes (the default); settings may only shorten it, and oversized settings clamp
to that maximum and log the originating policy layer. The unit fixture drives the real ready-only rebuild through a
timeout and a later passing smoke on unchanged inputs; the soak fixture checks queueing only.


### Detached rebuild evidence policy

Evidence refusals emit exactly one `rebuild-failed` coordination event with reason
`state-unreadable` for every launch provenance, including between-tick launches.
The event never authorizes pending-adoption or rebuild-state rewrites. Keep the
fault/provenance matrix in `daemon-rebuild-events.test.mjs` and the request-failure
ledger regression in `daemon-rebuild-request-failures.test.mjs` in the affected gate.
`withSelfSync` uses the strict state reader for quarantine checks: ENOENT allows a
normal tick; read, parse or shape errors visibly skip with `state-unreadable` and
preserve the file. A rebuild returning that reason also skips before restarting
or ticking. `daemon-self-sync.test.mjs` pins these holds and real daemon loggers.
Its maintenance descendant assertions accept a reaped PID only when `kill(pid, 0)`
returns ESRCH; live PIDs still require the existing `ps` stopped/zombie proof, and
permission failures never count as proof of exit.

Early watcher jobs carry `early`; both timed env-timeout retries and overdue-registration
recovery jobs carry `recovery`. Only the ordinary tick-start launch carries `tick-start`.
`rebuildClone` uses strict evidence for early/recovery launches; ordinary tick-start and
inline rebuilds retain compatibility readers unless `WE_DAEMON_REBUILD_STRICT_EVIDENCE=1`.
Keep fleet-wide strict validation opt-in until captured, anonymised deployment files have
passed replay; the current writer-contract corpus is synthetic, not a fleet capture.
The strict async scope covers indirect legacy consumers as well as prepare, smoke, lease renewal,
cleanup and ready publication. Keep evidence entry points connected to this scope when adding
readers; do not add a child-specific permissive fallback. Only ENOENT means empty, including after queue admission and after waiting for the preparation lock.
The build lease lives in the strictly validated rebuild state. Ready, pending adoptions,
overlay registry/events, starvation, force request/watch, conflict wakes and pending drops
also refuse malformed or unreadable evidence; only ENOENT is absent. Writes revalidate evidence
before replacing or deleting it. Refusal requires operator repair of the persisted evidence.
For deployment schema incompatibility, `WE_DAEMON_REBUILD_STRICT_EVIDENCE=0` restores legacy
evidence readers for ordinary tick-start and inline rebuilds, including job admission and
the `withSelfSync` state check. Compatibility logs `strictEvidence=false` with source
`default` or `env`. Missing and invalid switch values retain the compatibility default.
Early/recovery provenance remains strict, even with this override; unknown provenance also
remains strict. Launch-only admission is strict even when provenance is omitted.
Tick-start compatibility ignores corrupt job records and treats unreadable consumed/results
as empty/null, preserving the legacy adoption and queue paths. Strict job-store refusal
reports `state-unreadable` and preserves bytes instead of reporting a live job.
Force-watch rollback safety and ready adoption
proof remain enforced. `evidence-readers.test.mjs`, `daemon-rebuild-early-launch.test.mjs` and
`daemon-self-sync.test.mjs` exercise the switch at each entry point.
`daemon-rebuild/__tests__/review-compatibility.test.mjs` tables torn job/consumed/result
evidence across tick-start, early and recovery, absent/disabled/enabled strict mode,
all documented early/recovery overrides, and nonzero-jitter recovery spacing.

**Evidence publication standard:** never use `writeFileSync` directly on a complete
JSON evidence document parsed by a strict reader. Use `writeJsonAtomic` (validated
same-directory temporary file then rename), or an equivalent existing atomic writer.
This includes the consumed-job ledger and job result sidecars. Atomic publication
prevents partial reads; it does not replace the existing locks for read-modify-write
state or serialize multiple ledger writers. Append-only event logs keep their own protocol.
`daemon-rebuild/__tests__/evidence-readers.test.mjs` tables both provenances against each reader
and corrupt JSON, EACCES and wrong shapes, at entry and after waiting for the write lock,
asserting unchanged bytes. It also pins indirect legacy-reader inheritance and late ready
corruption before publication/cleanup. The recovery suite pins both recovery launch origins
and successful strict-child smoke/ready publication. Real CLI child probes prove entry refusal before Git IO for every launch provenance.


Strict early/recovery preparation defers these mutators to tick-start: index-lock
unlink; interrupted/unverified recovery state writes and rollback; quarantine reset;
`finishPendingSwaps` (registration removal, events, swap deletion, needs-you reports);
`healWrongBranch`; `ensureSafeToMove` (claim/store recovery); `repairCloneRefs`;
sidecar pruning; `detectOverlayStale`; `persistStackBases`; conflict-wake mark/clear;
pin-notice, hold and up-to-date state writes; `kickAutoRebase`; registration removal
and overlay events; ready cleanup, forced-watch transitions and ready/skip-unrelated
finalization. Alert-file appends, wrapper pending-adoption rewrites/notifications,
force-watch checks/rollback, and starvation writes also defer. Fetch and deterministic
plan object creation remain part of rebuilding; admission never claims a lease, while
the detached child may claim its actual build lease before smoke. If an abandoned
lease still records a candidate path, the child returns `readonly-job-mutation-due`
(`abandoned-build-cleanup`) and leaves the lease intact for tick-start cleanup.
The actionable-swap fixture asserts registry, event, swap and abandoned lease bytes
survive child preparation, then proves ordinary preparation removes the candidate.
The `rebuild-evidence-compatibility` soak also checks removal of the real Git worktree
registration after an early claim defers, and tick adoption despite torn job sidecars.


### Tick-start pin and evidence security

`daemon-rebuild/__tests__/pin-provenance.test.mjs` checks the exact per-ref audit gate
membership of pinnedFrom, lowercase 40-hex syntax, revoked and other-ref evidence,
and unconditional ready pin history proof before adoption. Never replace the gate with a truthy or
format-only pin check. Tick-start defaults to the same strict record readers as early/recovery;
`evidence-readers.test.mjs` tables child and inline entry/locked refusal for malformed,
wrong-type, wrong-shape and EACCES evidence, preserving pending notifications and bytes.
Legacy records may omit backoff fields, env-timeout retryAt and lease adoptOnly.
Force-watch health checks and owed rollback still run outside between-tick launches
before strict admission reads, even when unrelated admission evidence refuses. Only
the watch record is required for that bounded scope. Corrupt ready/state evidence
must neither suppress rollback nor be erased or replaced with empty evidence: use
the intact watch's last-good target with the locked, clean-tree rollback helper when
normal finalization cannot preserve those files. Admission afterwards still refuses
adopt/launch with `state-unreadable` and emits its failure once. Preserve arrival health
checks for newly installed watched builds without counting an existing watch twice.
An in-memory owed rollback still refuses a second force request during that call,
including when the watch merely confirms HEAD is already at last-good; preserve
the existing request-consumption test alongside rollback-before-admission ordering.
Keep isBetweenTickLaunch and the once-per-tick watch tests; the force-adopt matrix
covers corrupt ready, rebuild state and pending adoptions, including owed rollback
and byte-preserving between-tick refusal.


### Persisted rebuild producer compatibility

Strict rebuild schemas must accept the records production writers leave on disk, without
adding plan evidence. A force watch can store only `lastGood.head`; its rollback through
`finalizeRebuild` writes swap/adopted records without `inputsKey` or `mainSha`. Interrupted
recovery can promote those unknown adopted plan keys as null. Pre-fix swap records omit
`verified`; recovery treats that absence as unsmoked and rolls back before rebuilding.
Keep those fields typed when present and keep head/swap identity, timestamps and applied
evidence mandatory. Production holds always write `since` and `updatedAt`: complete a
hand-written fixture missing them instead of making the validator permissive.
`rebuild-job.test.mjs` covers producer-shaped round trips and wrong types;
`daemon-rebuild.test.mjs` proves absent-verification rollback with real Git;
`daemon-rebuild-force-adopt.test.mjs` proves head-only force-watch rollback.

The result writer emits `reason: null` when child output has no reason. Strict job
admission accepts that value, consumes the terminal job once and reports `no-result`;
other non-string reasons and corrupt JSON still refuse without consuming evidence.
Keep round-trip coverage over absent, undefined and null child fields in
`daemon-rebuild/__tests__/rebuild-job.test.mjs`.

Environment-timeout holds record `inputsKey` and `target`. A changed value bypasses
the old plan's deadline and resets its attempt count if smoke times out again.
Legacy holds keep their deadline unless a recorded identity proves the plan changed.
`daemon-rebuild-recovery.test.mjs` covers input-only and target-only changes through
early admission, plus unchanged and legacy deadlines.

Legacy overlay registries may omit audit metadata and clone identity; overlay refs
remain required and present fields remain typed. Audit events may omit a single ref
(for example `auto-rebase-swapped`); per-overlay consumers must match their own ref
before using an event as evidence. Aggregate discard notices retain their full schema.
`evidence-readers.test.mjs` replays legacy shapes and production state, ready, pending,
registry and event writer output through `validate`, preserving file bytes. Its corpus
is reconstructed from writer contracts; captured deployment files can extend it.
The `rebuild-evidence-compatibility` soak replays null-result consumption, legacy
registry/events and changed-plan admission through the durable queue. It also publishes a
real smoke-passed pinned ready candidate, advances the overlay tip, and requires tick-start
to discard it, smoke once and adopt a fresh build. The job tests
snapshot the entire state directory on early/recovery lock contention and successful
preparation, including starvation evidence; tick-start remains the positive control.

Simulator runtime snapshots must also carry `.githooks/pre-commit` with its executable
mode: real lane provisioning verifies the tracked, runnable guard before handing out a
lane. The rebuild soak scenarios exercise this prerequisite through actual provisioning.
For real-process teardown assertions, signal-zero ESRCH proves the descendant was reaped;
other results still require the process-state check so live or unreadable processes never
count as stopped.
Cold imports of whole daemon module graphs belong in bounded suite setup (`beforeAll`),
so the skipped-tick assertion retains its own deadline under a busy runner.

Ready-candidate discard escalation writes an aggregate overlay event with `need`,
`target`, `reason` and `refs` (possibly empty), rather than a single `ref`. Exercise
`reportDiscardedCandidate` and `appendOverlayEvent` together when validating that shape;
missing or wrongly typed identity/audit fields still refuse without changing bytes.
Pin proof is checked under the preparation write lock before adoption. After the verified
reset, write guards continue to validate record shape, allowing adopted-state writes and
ready cleanup even if a registration or remote tip changes. The pin verifier also recognizes
an exact target with a matching durable verified swap or adopted record; its tests cover
both transitions and missing, corrupt, mismatched and revoked evidence.
The real-Git ready-adoption test asserts `readyToAdoptedMs` from the recorded pass through
preparation and the post-reset adopted-state writer. Shipped-setting tests use the real JSON:
early launch stays disabled with empty entries and health-watch, and env-timeout delays are
exactly 10, 20, 40 and 40 minutes with no environment or tool overrides.

## Shadow-only static selection edges

`scripts/lib/static-selection-edges.mjs` measures comment-stripped imports, alias imports,
and literal spawn/read paths without changing gate selection. An optional `selectTests`
callback adds a `shadow: { tests, partial }` field; it never changes `mode` or the existing decision.
In `--measure` only, `WE_STATIC_EDGES_SHADOW` or `WE_DIFF_TEST_SELECTION=1` enables this
diagnostic and records `shadowEscaped` failures outside its test list. Each source has a
512 KB UTF-8 input cap: oversized files are skipped; oversized or unreadable evidence
sets `partial: true` only for changed files. Unknown files always widen static reach. Treat partial output as incomplete
measurement requiring inspection, never as proof of coverage or an input to a gate.
## CI workflow self-test (ci-self.yml)

An edit to `ci.yml` is never run by its own PR: the ruleset pins the workflow from main. Before a
`clear-human` on a workflow edit, run `gh workflow run ci-self.yml --ref <branch>` and cite the green
run id in the clearance comment. `ci-self.yml` is manual dispatch only and calls the branch's own
`ci.yml` (`workflow_call`), so checks are named `self / <job>` and never satisfy or shadow the required
`test`, `smoke` or `daemon-soak`. GitHub only dispatches a workflow that exists on main, so this works
after the first merge. `scripts/ci/__tests__/ci-self-workflow.test.mjs` parses the YAML to keep the
contract (triggers, local call, no required-name collision). Merge-gate enforcement is a later card.

## File-item card publication replay

Keep validated card content and the UTC batch date in the persisted publication payload.
Test warning stops through the CLI with a JSON-round-tripped run store: publication stays
retryable on `--resume` while the guarded write and queue effects remain applied. Read
NUL-delimited Git paths without trimming; leading whitespace is part of the path.
For an existing daily batch, validate its diff from the shared main ancestor, not
from the moving `origin/main` tip. Cover independent main advancement and a lane refresh
between two same-day publications.
## Lane reset safety probe regressions

`lane-pool-acquire-reset-probe-failed.test.mjs` uses a PATH Git shim activated after fetch
to isolate the reset-time status/ahead probes. Cover both transient recovery and persistent
refusal, and assert no checkout/reset/clean follows a failed probe. The bounded process
reader wraps the original stderr in `ProcReadError.cause`; preserve that stderr (or the
spawn error message) in probe diagnostics rather than reporting zero counts as proof.

## Async drain worker CLI fixtures

The in-process merge drain harness ports `node drain-gh-async.mjs <bounds> <gh args>`
through the real synchronous throttle to its fake gh function port. Preserve the serialized
timeout and hard child kill signal, drain caller attribution and read-memo exclusion when updating this seam.
Unknown subprocesses still fail the harness even when a best-effort reader catches them.
`merge-ai-prs-listing-dedupe.test.mjs` covers successful listings and worker failure with
the CLI's `gh-error` exit; `merge-ai-prs-prestage.test.mjs` covers paged heavy reads and enqueue gates.
Use `keepAliveScript` for the hung-gh timeout fixture in `drain-gh-async.test.mjs` so it
stays anchored to the test runner with a maximum lifetime if timeout cleanup is interrupted.
The async drain executor uses SIGKILL for gh timeout termination, including when callers omit
the signal or request a soft signal: synchronous child waits otherwise remain blocked when gh
ignores that signal. Keep the worker alive through child reaping and throttle-slot release.
The parameterized soft-signal regression checks elapsed time, child exit and slot cleanup with
real subprocesses; the existing explicit-SIGKILL case pins the hydration callers' behavior.
## File-item batch history and warning coverage

Existing batch validation must use the advertised remote main commit without updating the lane's
tracking refs, and inspect every batch commit, including reverted additions. Refuse merge ancestry
and unknown main evidence with the preserve-lane-and-retry warning. Keep stale and refreshed lane
baselines, hidden side-parent history and oversized history evidence in `file-item-card-branch.test.mjs`.
Its parameterized Git environment test supplies every scrubbed repository, object and index override
and checks the intended origin, lane index and decoy repository. Its sixty-second publication check
measures filing through remote visibility against a local bare origin; live remote latency still
requires an observation outside the hermetic fixture.

Every new exported effect primitive, guarded throw and CLI stop value needs a named test in its
sibling unit suite. Map each PREP-listed test file to a changed test or explain the existing coverage
in review evidence. For retryable warnings, `effect-executor.test.mjs` must defend the non-idempotent
refusal and safe replay; `cli-adapter.test.mjs` must defend warning stops, fallback text and credential
redaction in JSON and text output. These checks are deliberate contract pins when the behavior already
exists; the stale-baseline and reverted-history cases must discriminate the publication repair.
## Pinned merge-drain leaf fixtures (R1105)

CLI fixtures exercising gates after the test-gaming scan must provide a resolved
commit matching the listed head, a merge-base, numstat and a readable unified diff.
Use `scripts/__tests__/fixtures/pinned-leaf-diff-fixture.mjs` for synthetic
`lane/leaf-N` backlog-only PRs; an always-failing Git diff now exercises the
incomplete-evidence human hold instead of the downstream gate.
For fixtures with arbitrary branches, workflow files or cross-repo couples, use
`pinned-pr-diff-fixture.mjs` with rows from the same PR database as fake `gh`.
Keep full commit IDs consistent across listings, live reads, check runs and saved
refresh records. Resolve the diff at the listed head when a capped commits read
or a later push intentionally makes the commits tip or live head differ.

## Journal stale-remover scheduling

The validation/unlink regression in `scripts/lib/__tests__/delivery-policy.test.mjs`
releases the replacement writer when the stale unlink completes. Waiting for the
first writer's whole append can exhaust its lock budget if the second writer owns
the replacement. Cover that acquisition order with a worker barrier after the
generation guard releases, for both normal capacity and a single remaining record.
At the size limit, assert exactly one append and the matching journal identity;
either writer may win unless the fixture explicitly orders acquisition.
## Live-owner adapter fixture imports

Load the manual dispatcher, review job and reconcile graph during collection in
`pr-live-owner-watch.test.mjs`. The real review adapter imports these modules even
when dispatch and reconcile IO are injected, so a cold transform otherwise consumes
the first case's five-second deadline. Reuse the collected modules in head-change
and job-refusal cases; retain injected launch IO, assertions and per-case deadlines.

## Lane eligibility: absent checkout versus failed probe

`lane-pool-acquire-growth.test.mjs` covers both a removed lane directory and a removed
`.git` entry: skip those candidates without blocking bounded growth or touching the
remaining files. Only ENOENT proves absent metadata. Existing checkouts with failed
status/history/ahead probes remain ineligible and block growth/recovery; keep the
negative cases in `lane-pool-acquire-skips-unpushed.test.mjs` alongside this coverage.
That suite also publishes a fresh free-list hint before removing the directory or `.git`,
then checks bounded growth with and without `--no-reset` and absence of quarantine evidence.
The `lane-acquire-skips-unpushed` soak break replays the vanished-hint case through the real CLI.

The private deadline replay in `lane-acquire-default-wait.mjs` executes the production
acquire loop in a VM. When that loop adds a dependency, update the replay's context too:
import pure policy helpers and inject private IO for lease/history checks on growth and
recovery candidates. Keep explicit output bounds on Git and CLI children in soak replays.

## Label timeline and clearance race fixtures

Label timeline fixtures keep GitHub's opaque node `id` for deduplication. GitHub GraphQL's
LabeledEvent/UnlabeledEvent expose no `databaseId`: pin their supported query selections and
exercise timestamp/connection-order fallback with opaque IDs. The planner can also accept numeric
`eventId` from other inputs. Exercise missing/non-decimal event IDs and reversed removal/re-add
arrays: latest selection and clearance baselines must use the same order.
Clear-human fixtures advance or fail the live head read during each ledger append and assert
that no subsequent write occurs. New undelegated approval rows bind to their witnessed head;
persisted rows without `headSha` retain legacy behaviour. Scoped regressions live in
`pr-label-mirror.test.mjs`, `review-set-label.test.mjs`, and
`delegated-approval-binding.test.mjs`; run them through heavy admission.

The `record-verdict` transport takes the operator-approved head explicitly as
`--expectedHead=<full 40-hex head SHA>` alongside `--operatorInstruction` for `--to=clear-human`.
It never infers clearance authority from a saved review or a newly read head.
`scripts/operations/__tests__/record-verdict.test.mjs` covers request validation;
`scripts/operations/__tests__/record-verdict-cli.test.mjs` drives both CLI adapters through
staging the JSON request. The applier carries that pin to `review-set-label` as `--expect-head`.
## Per-topic notes

`pr-live-owner-watch.test.mjs` imports the manual dispatcher, review job and reconcile
graph statically during collection. The first `review-dispatch` case otherwise loads
these roots inside its five-second deadline, even when dispatch and reconcile IO are
injected. Keep the production adapters exercised with injected effects and retain the
original test deadlines and head-pinning assertions; avoid charging cold module loading
to the first adapter case.

## S1b shadow accuracy evidence

The static shadow returns per-file unknown evidence: unknown tests always join the selection, and unknown sources add every test reaching them. Ambiguity alone is not partial; only changed unreadable, oversized or deleted modules make the graph partial. Unchanged unreadable or oversized files remain unknown, widen reach, and appear in `unknownFiles`/`reasons` without setting partial. Literal paths anywhere in a source add edges. Existing full-suite classifiers and untracked/deleted non-test paths without importers escalate the shadow to full; listing failures do likewise. Symlinks and paths outside ROOT are never read. Test filesystem admission separately from parser bounds: oversized metadata must cause zero source reads, while exactly-at-cap files remain readable. Measure rows bind `head` (40 hex) and `base`, and record shadow mode, unknown count, selected/total tests and reasons; full shadow mode has no `shadowEscaped` tests. Sorted repo-relative `staticTests` preserves pure edge reach (including unknown widening) before escalation; measure rows record `staticTestCount` alongside `totalTests` and `mode`, and `shadowEscapedStatic` measures failures outside that reach even in full mode. Missing static evidence yields null counts/escapes. None of these fields changes the real decision; `staticTests` is diagnostic only.

## Conflict watcher CLI contracts

The conflict watcher's `runConflictWatchCli` is shared by its executable guard and PR snapshot
contract. Set `cliMain` in `prFileContract` for callable entries so repeated argv checks reuse
the loaded graph. Resetting the entire daemon graph twice inside the CLI test exceeded its
60-second deadline on a coverage shard. Keep the file/standalone output comparison and zero-GitHub
assertions intact; consumers without callable entries retain the fresh-import path.

## Orphan exclusions precede stand-down answers

The fix-dispatch orphan guard must reach `runReconcilePass` before R123 enrichment,
which can reserve and post an operator answer before dispatch rows exist. Adapt
dispatch predicates to PR numbers (`number` or `prNumber`); do not depend on labels
at this boundary. Keep excluded PRs in the plan with their original unanswered
comments and retain the later dispatch filter. `reconcile-pass.test.mjs` exercises
the real auto-proceed writer with injected IO: the excluded PR gets no thread read,
reservation or post while a non-excluded PR receives an answer.
`reconcile-fix-dispatch.test.mjs` covers both exclusion forms and the empty no-op.
## Bounded verify selection and ceiling recovery

Verify gates execute explicit sorted test files, including complete graph selections. Graph failures,
empty lists and oversized argv use changed tests plus direct importers clipped to `relatedMaxTests`,
then the named `alwaysRunTests` suites. An empty union skips the test half; never emit unfiltered Vitest.
`WE_VERIFY_ALWAYS_RUN_TESTS` unset, empty (`''`), or whitespace-only inherits the configured
guards and their provenance. It cannot disable guards. To deliberately disable the named
guard suites, set `"alwaysRunTests": []` in the verifier's tool settings file
(`scripts/verify-settings.json` in the checkout running verify-lane, not the target cwd).
Fixtures should pass a fixture-local settings file to `loadVerifySettingsFile` rather than
relying on an empty env override. This disables only named guards; selected tests still run.
A nonblank env override must be a valid comma-separated list of test paths. Empty entries,
including a trailing comma (`a.test.mjs,`), reject the entire override and retain configured guards.

For a PR changing a `WE_VERIFY_*` default or env normalization, the test-plan checklist must
include a repository-wide reference search (for example `rg 'WE_VERIFY_ALWAYS_RUN_TESTS'`)
across tests, scripts and docs. Include every test that sets the affected variable in the
verified set, even when it does not import the resolver directly; record the search and
selected test files in the PR evidence.

Explicit related gates share the selector; `--gate-uncapped` is an audited exemption.
A related gate stamped by an older dispatcher (`--run --passWithNoTests --testTimeout=N --hookTimeout=N`)
converts to a capped gate keeping its stamped timeouts; any other unknown option is still refused.
Missing timeouts on such a stamp mean factor 1, so the host's factor is not added; the converted gate
shards exactly as the default would, so it is still recognized as the default gate.
Gate ceilings get one capped retry tied to lane, head and killed job. Detached jobs settle in
`verify-gate-job.mjs`, so recovery must cover that consumer as well as `verify-dispatch.mjs`'s
in-process sweep. Persist the retry identity in job input to dedupe the enqueue-before-marker crash window.

## Build-priority named-file allowlist fixtures

The shipped `scripts/settings/build-priority-scope.json` has `allowedFiles: []`.
An empty array is valid settings evidence and refuses every scope with
`allowlist is empty; add the file by a reviewed settings PR`. Missing or unreadable
settings, a missing key, non-array values, non-string entries and inexact paths
still refuse as invalid evidence. Tests needing listed files must inject
`readScopeSettings` with an explicit allowlist; real Git reader tests commit their
own settings blob and pin it with the card snapshot. Never depend on a shipped seed.

Runtime scope protection imports the immutable vocabulary from `guard-path-floor.mjs`
and the matcher from `audit-path.mjs`. The audit settings resolver and verdict engine
remain inert. Keep the import-graph assertion in `build-priority-set.test.mjs` alongside
the repository-wide inertness check in `audit-verdict.test.mjs`; protected module names
in `guard-auditor-roots.json` are path data, not module dependencies. The existing audit
exports re-export the shared vocabulary and matcher so their callers keep the same API.

Settings-registry migration checks use the key roster in the immutable original metadata
fixture. Compare historical declarations and rendered bytes within that roster; keep the
live inventory and committed-document drift check responsible for subsequently added keys.
## Provider rotation shadow (PROV-AB S1.2)

`provider-rotation.test.mjs` and `provider-rotation-shadow.test.mjs` cover the pure engine and the
post-append observer; run them with `run-scorecard-store.test.mjs` through heavy-admission.
The shared routing catalog is IO-free so validating rotation does not import a settings reader.
The shipped policy remains shadow with Carbon unpromoted. Go-live option A is inactive data;
neither its activation flag nor its allocation thresholds participate in routing.

Rotation and live dispatch use separate model allowlists: a rotation catalog entry does not authorize
a live adapter identity. Review draws need a known lens; key lenses (policy additions plus the three
built-ins) need a complete, catalog-valid builder arm. A builder-family assertion never substitutes
for that arm. The observer preserves dispatch identity (red-team stays key), shape and capacity
eligibility; any refusal records `crossVendor.ok: false` without changing the actual route.
Malformed `mode: on` policies refuse; absent policies and off/shadow preserve the legacy route.
Keep the Carbon-alias test promoted with a cross-vendor builder and assert successful live security
routes before inspecting their safeguards. Negative controls must fail when `carbon-high` is removed
or those live routes are replaced by null; the S1.2 audit repair exercised both controls red first.

Merge-path checklist answers (this slice observes seat selection and has no gate authority):

| Checklist | Boundary and negative evidence |
| --- | --- |
| 1 Producer identity | The existing scorecard validator remains the producer boundary. The named shadow invariance test compares stored bytes and actual identities. Shadow picks never become trusted statuses or routes. |
| 2 Present vs absent | Missing, malformed, oversized or invalid policies log refusals; absent capacity or builder evidence refuses picks. Tests cover the real file reader and no eligible cross-vendor arm. Oversized policy fallback: operator repairs the file to at most 256 KiB. |
| 3 Ordering | Lines append in observation order. Timestamps are telemetry; no ordering comparison grants admission. The multi-kind test asserts one line per append. |
| 4 Read/write races | Policy and capacity snapshots are observations, never write-back or admission evidence. Real-reader and thrown-draw tests prove failures cannot change the stored dispatch. |
| 5 Head binding | This observer grants no verdict and performs no head-based action. Subject and handle come from the appended run; existing dispatch head checks remain authoritative. Invariance tests cover actual routes. |
| 6 Round/run binding | Each line carries that row's handle and subject; no success joins or clearing actions exist. The multi-kind test pins attribution. |
| 7 Fail-open catches | Pure picks return refusals without catches. Only post-append telemetry catches errors; unreadable-policy, thrown-draw and failed-append tests prove it cannot affect dispatch. |
| 8 Write ordering | Scorecard append succeeds before logging; no dedupe receipt suppresses retries. Failed-sidecar tests preserve the append result. |
| 9 Crash windows | A lost sidecar line loses observation only. It cannot leave a gate open; failed-sidecar tests exercise the same boundary. |
| 10 Credentials | No remote write or credential selection is added; only a local JSONL append. Invariance tests exercise the complete hook. |
| 11 Environment | No new shell, Git or worker launch. Existing capacity readers keep their own hardened IO. Hermetic real-reader tests inject platform paths and observations. |
| 12 Exemptions | Unknown lenses, case variants and kind/lens mismatches refuse; required cross-vendor seats cannot be disabled by policy. On-mode logging refuses. Named tests cover these paths. |
| 13 Liveness | No agent process is launched and no verdict is recorded by the observer; thrown-draw tests preserve the completed run. |
| 14 Simplicity | One stateless append hook and one append-only sidecar; no retry machinery, markers or second scorecard rewrite. Byte comparisons and one-line-per-run assertions enforce the boundary. |
- [Testing topic notes and authoring guidance](testing/README.md)


## Test timing ownership

The scheduled bot refresh (`.github/workflows/ci-timings-refresh.yml`, currently weekly)
owns `scripts/ci/test-timings.json`. PR authors adding unit tests or soak breaks should
leave that file to the bot. Files without entries in that shared sharding map get their
suite's median stored timing and still land in exactly one shard.

When moving a test from unit to the blocking integration suite, leave its old unit
timing to the bot too. Timing freshness checks require discovery in either blocking
suite until the next refresh removes that unit entry; a file excluded from both suites, or a
deleted test without the line described below, still fails freshness validation.

To delete or rename a timed unit test, add a line to `scripts/ci/removed-tests.json` in the same pull request,
`"<old path>": {"reason": "<one line>", "replacedBy": "<test that now covers it>"}` (`null` if the tested code is gone),
and leave the timing list alone. The check refuses a line whose file is still there, lacks either part, leaves the
repository or, while the old path is still timed, names a replacement that no blocking suite finds. Such a line may stay after the bot drops
the timing. The list must be a plain file with each path once. The merge gate still holds
a pull request that deletes a test file for a person to look at.

Every tracked test file must be run by a suite of CI, or be named with a reason in `NOT_RUN` in
`scripts/ci/__tests__/shard-assign.test.mjs`. A test file is a file or a link with a test name, or a file with a
line that declares a case among the files the check reads: JS and TS files, files inside `__tests__/`, and files with
`.test.`, `.spec.` or `.tests.` in the path. Markdown outside `__tests__/` is not a test file. Links are not read (one
with a test name counts by its name), and neither are other files.
A `via` entry requires a top-level side-effect import (`import './cases.test.mjs'`) in the file a suite runs.
Imports with bindings receive no credit: the TypeScript runner can erase unused values as well as types.
The inventory also checks that each counted suite has its command in `.github/workflows/ci.yml` or
`live-tests.yml`, with neither the job nor step set to `if: false` (including `${{ false }}`). It checks the
package script's runner/config too. This is a contract for the current commands, not a shell or Actions
expression evaluator; reviewers still compare changes to other conditions and shell control flow.
A line in `removed-tests.json` does not stand in for that. `null` has to work while the old path is still
timed: the bot measures `main` and drops a timing only after the deletion has landed.

The check does not prove that the tested code is gone, or that a named replacement covers the same things, so
a reviewer compares renames and new `NOT_RUN` entries with the diff. A hold in the merge scan remains
follow-up work (#8760).

The inventory check's named regressions in `scripts/ci/__tests__/shard-assign.test.mjs` pin these guarantees:
`via import syntax` rejects apparent imports in templates and type-only declarations;
`via imports survive the runner transformation` runs TypeScript wrappers with the actual unit runner config
and checks registration through side-effect, unused default, named, namespace, and mixed type/value imports;
`inventory suites have enabled workflow commands` checks both workflow files and refuses missing steps,
replacement commands, disabled jobs/steps, unexecuted command arrays, and changed package scripts;
`matches NOT_RUN paths case-sensitively` rejects a stale entry and reports the differently cased test as unaccounted for;
`timing discovery requires exact path case` checks suite selection, removal entries and replacement paths.
`reads the list only as a plain bounded file, with a plain refusal` and
`refuses a list with a key that stands twice` assert full refusal messages so input text cannot be appended unnoticed.
When changing a guarantee, name its regression test in the PR description.

Added and renamed soak tests need neither a shared timing entry nor a timing sidecar
for PR admission. The scheduled refresh currently updates unit timings and preserves
existing soak timings; new soak tests use the median fallback until measured data
is added by a bot refresh. PR authors do not supply timing metadata.
The named test `assigns an unknown file exactly once using its suite median` in
`scripts/ci/__tests__/shard-assign.test.mjs` defends the fallback weight and unique assignment.
The precheck reads `git diff --name-status -z`, preserving Unicode, quotes, tabs,
newlines, backslashes and trailing spaces in filenames. Rename/copy scores include
Git's padded forms such as `R095` and `C075`; only destination paths count as replay
evidence. Type changes are modifications. Unmerged/unknown statuses refuse only for
daemon-soak paths; unrelated files do not supply replay evidence. An unavailable or
malformed diff still refuses admission: restore the base/source commits or resolve
the unsupported records and retry. This fail-closed diff policy is independent of
timing ownership.
The PR-open soak precheck also requires break coverage for daemon-scope bug fixes as
before. The balance diagnostic still requires measurements for every file before
claiming measured balance; it is not a PR admission requirement.

Before changing an admission gate, compare each PREP acceptance line with the net
behavior change. Every new refusal path needs explicit authorization in the card;
keep a deterministic test for admission without timing metadata so a separate
measurement policy cannot silently reintroduce per-PR timing work.
