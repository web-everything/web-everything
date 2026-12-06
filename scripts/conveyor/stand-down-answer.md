# Answering a fix agent's stand-down

Only an explicit operator instruction authorizes this ceremony. The orchestrator relays the operator's
answer verbatim with we:scripts/conveyor/stand-down-answer.mjs; it must not invent an answer or invoke the
ceremony autonomously. Like the `clear-human` ceremony in we:scripts/review-set-label.mjs, the comment
records the named actor, channel, and explicit instruction. Attribution is a recorded assertion; the
posting principal is authenticated by GitHub and checked against the existing automation/operator identities.

Operator ruling R123 additionally authorizes the bounded CI recovery cases documented in
we:scripts/conveyor/stand-down-auto-proceed.md. That automation uses the same builder and strict parser;
judgment questions still require an explicit operator answer.

The CLI requires a PR, `--repo`, nonblank `--reason`, `--actor` (GitHub login), and `--channel`. It reads
comments and posts one machine-marked answer targeting the latest unresolved terminal stand-down's
comment ID. No unresolved stand-down means refusal. A repeated invocation after the answer is visible
refuses unless a different unresolved escalation exists. A failed or ambiguous write is never retried
automatically: inspect the thread before retrying. Concurrent invocations are not serialized by GitHub;
the orchestrator must run this ceremony once per explicit instruction.

## Head-commit evidence

Whenever a legacy (unnamed-head) stand-down needs head-change or re-arm evidence, read the head
commit's committer date directly for the exact live 40-hex SHA, never from a commit list truncated
at 100. A lapse still requires a trusted author, a non-superseded hold, lapse-on-new-head enabled,
holds-across-heads disabled, and a date strictly later than the stand-down; no recognized reason
is required. A superseding ordinary `rearm-review` answer requires an already-answered legacy
hold at `status:answered-waiting-fixer` and a readable head date at or before its timestamp
(equality allowed). Answering an unresolved hold needs no date, except the one lazy read a
leftover or release check needs. `--no-code-owed` continues to
refuse headless targets. Named-head holds keep SHA identity and need no date lookup.

The shared `head-commit-date.mjs` reader requires injected execution and clock functions, a
positive integer PR number, and a validated explicit owner/name. Enrichment callers that omit the
repository resolve the checkout repository before calling the reader. The reader lowercases the
SHA, reads `git/commits/{sha}`, verifies the response SHA, then re-reads the PR's live head through
the same executor. Both calls have a 60-second timeout and a 1,048,576-byte output cap. Success is
`{ ok: true, value }` with a canonical ISO date; failures return `{ ok: false, reason }`, or `null`
for an invalid repository. Consumers must check `ok` before using the date.
Unreadable, malformed, mismatched or moved-head evidence means no lapse and no re-arm. A missing
head date keeps the sweep PR with `headCommittedAt: null`; the stall sweep records the missing
evidence and makes the whole pass incomplete, with no actions. Operators must inspect unreadable
evidence and rerun after it is restored.

Committer dates are author-controlled. Dates beyond the injected clock plus five minutes are
refused, including invalid clocks or tolerances. Back-dated commits can still satisfy legacy
re-arm eligibility, as already possible for shorter PRs; strong ordinary-answer head binding
remains the LEGACY-ANSWER-HEAD-BINDING follow-up. Immediately before posting a legacy superseding
answer (and before returning a preview), re-read the live head again and refuse a changed or
unreadable head. The unbound comment still has a residual gap between that final read and post.

### Explicit release of a re-recorded stand-down

`--release-for=<answerId> --preview` inspects an existing head-bound no-code rearm-review
answer. No parse-valid operator answer may follow it, even one naming a nonexistent record, and its
head must equal the live head. Alternatively, `--disposition=rearm-review --no-code-owed
--releases=<id>@<sha256>[,<id>@<sha256>…] --preview` inspects a pending answer. The two
pending-answer form remains preview-only. To release, the Orchestrator alone, under R1012
and the operator's explicit instruction, runs `--release-for=<answerId>
--releases=<id>@<sha256>[,<id>@<sha256>…]`, first with `--preview`, then without it.
Exactly one separate trusted `<!-- conveyor-stand-down-release:v1 -->` record is posted;
the answer itself is unchanged. This CLI does not enforce the Orchestrator's identity.

Candidates come from the strict unresolved-record indices, oldest first, before the
named terminal record. Each must be an allowlisted author's unbound stand-down with a
durable id and timestamp. The verified live head's commit date must be at or before that
timestamp, and the latest fix claim before it must prefix the live head. The answer must
be a no-code rearm-review answer bound to that head and naming the trusted head-bound
terminal record. Between the candidate and target there must be no trusted fix-begin,
review verdict, rearm or no-change marker, no-code receipt, head-bound terminal record,
accepted operator answer, or parse-valid release record. Unknown or unreadable evidence
makes a candidate ineligible. There is no implicit cover.

Each row includes the lowercase SHA-256 of
`JSON.stringify(span.map(c => [String(c.id), c.body]))`, with both endpoints included.
Ids must be normalized GraphQL node ids; the complete REST reader performs this
normalization. Missing ids or non-string bodies refuse the digest. Body edits and
deletions change it; author and timestamp metadata are not hashed. Eligibility still
checks that metadata separately.

The canonical release record binds the answer's id and exact body SHA-256, the named
stand-down id, the full live head, and each released id with its span digest. Its actual
poster must be allowlisted; `viewerDidAuthor` alone never authorizes it. A release counts
only after that answer, with no parse-valid operator answer between them. Later answers
after the release do not revoke it. Every evaluation recomputes both content bindings;
an edit or deletion in the span or to the answer voids the release. Deleting an intervening
answer can make a release valid again, as with existing answer precedence.

Release runs always replace the view's comment list with a complete paginated read,
proved against GraphQL totalCount and unique ids (at most ten 100-row pages; a full final
page refuses). A failure names the complete-thread error; inspect the full thread before
retrying. One lazy, SHA-verified head-date read supplies candidate evidence; failure leaves
all candidates ineligible. Labels must be complete; red-team blocked or pending refuses.

The JSON includes `commentsComplete`, `eligibleReleases` (id, eligibility, first refusal
reason, digest), `releasesFlag`, and `leftover`, with no answer body. Eligible id/digest
pairs form E. A supplied `--releases` must equal E as a set; empty E refuses. Flags accept
1–20 unique ids with lowercase 64-hex digests. After subtracting E from the real reader's
unresolved indices, any leftover refuses and names its ids: the PR would stay held.

Before a releasing write, a fresh `labels,headRefOid` view and another complete comment
read must match the first live head, ordered comment ids, exact bodies and label name set.
Eligibility and leftovers are recomputed from that fresh thread, including metadata.
A changed or unreadable read refuses; re-run the preview against the current PR. The
final record must leave no unresolved stand-down through the real hold reader.

The planner re-evaluates releases on every complete thread read. The executor repeats
the hold check inside its existing lock, after no-code admission and before the receipt
and claim check. If an unbound hold remains it reads the verified head date once and
recomputes; unreadable evidence or a remaining hold refuses before any receipt or rearm.
Release eligibility is independent of `fix.standDownHoldsAcrossHeads`; that setting
governs automatic lapse only. Missing head-date evidence retains the hold. Currently the
production planner omits that enrichment when the setting is on, so releases then remain
held pending STANDDOWN-RELEASE-HOLDS-ACROSS-HEADS-ENRICHMENT.
An edit after the executor's check can still permit one review-label transition; the
next planner tick holds again. Receipt read-back hold checks and recovery after a spent
receipt are separate follow-ups. This release clears no review or merge gate.

Ordinary answers and previews likewise run the real unresolved reader with the pending
answer before returning or posting. A leftover refuses without writing. Short threads
retain the ordinary view read; a view with 100 or more comments requires the same complete
read before target selection. A date is read lazily only if an unbound leftover needs it,
sharing the existing legacy head-date lookup (at most one per invocation). Existing
reader exclusions and ordinary preview JSON remain unchanged.

Optional `--disposition=rearm-review` clears earlier fix claims and the reviewed-head baseline when a trusted
answer names the latest terminal stand-down in the fix window. A trusted `--no-code-owed` answer records the
live head H; the first trusted fix-begin after it consumes eligibility and, only if its sha prefixes H, is the
answered resume and not an empty round, so review re-arms pinned to H; any later claim or stand-down first
counts that resume as a claim, so a pushed change still re-arms and an unchanged head requires a fresh answer.
Legacy headless answers and plain rearm-review answers grant no resume exemption. A changes verdict clears it.
The answer may be posted by the human operator or relayed on their explicit instruction by an allowlisted
automation identity. Each stand-down can be rearmed only once; stale or nonexistent targets grant no exception.
`--preview` runs identical validation and prints the typed JSON result and exact body without posting a comment.
A new trusted stand-down after a later fix-begin reopens the answer window for that newest stand-down,
even on the same head. Plain rearm-review answers clear the current round once; later claims still count.
Unrelated or nonexistent targets and other answers do not grant this exception.
`--disposition=close-superseded` retains its existing close behavior.
A rearm-review answer resolves only the stand-down it names, with or without `noCodeOwed` and an answer head.
An earlier stand-down it does not name stays held except an explicitly listed, content-bound release,
even if headless or proven to be on the same head; there is no implicit cover. The other exclusions above (trust, concurrent-author pause, watcher and advisory
supersedes, plain-answer newest-wins, the conditional head lapse) are unchanged.

The bare `--no-code-owed` flag requires `--disposition=rearm-review` and records an explicit boolean
ruling in the answer and its visible body. It closes the open fix round as no-change and re-arms review,
even when two earlier plain rearm waivers exhausted the verdict window's cap. It must name the latest
stand-down, consumes no waiver, and cannot be replayed to clear later fix claims. The CLI refuses it
while `red-team:blocked` stands (a security fix is owed), when labels cannot be read completely,
and while `red-team:pending` stands with a verdict owed or in flight on the named head: the PR is
accepted, a red-team result comment names the head, or the red-team status store has a file for the
head, cannot be listed, or is empty. A pending label with none of these is pre-verdict and does not
refuse; absence counts only when the store directory is listed and holds other status files but none
for this head. The planner decides on labels and thread and writes nothing; the mechanical rearm
reads the stored status before its receipt and again after it, before the rearm runs, and refuses on
either. The release mode keeps its refusal on any `red-team:pending`. The fixer resume path
(`noCodeOwedAuthorization`) still refuses on any `red-team:pending`.
Only one cap override is available per changes-verdict window. After it is spent, both a fresh answer
and a retry superseding an ignored answer refuse before posting; a new changes verdict resets it.
The CLI uses the reader's `rearmWindow().wouldHonour(answer)` for both paths. A failed mechanical
attempt with a trusted receipt has the explicit replacement exception described below.
The deterministic test `rearm-review succeeds after a cap-blocked no-code-owed answer` in
we:scripts/conveyor/__tests__/stand-down-answer.test.mjs verifies the answer-to-command workflow,
including the successful `review:pending` label write and durable re-arm comment through local GitHub IO.
This test does not replace the post-load live proof owed on #7321.

The predicate in we:scripts/conveyor/stand-down-answer-core.mjs requires a trusted `author.login`, an
exact versioned record, and a later answer targeting the specific stand-down. A quoted marker, unrelated
comment ID, outsider's body, or `viewerDidAuthor` alone cannot clear the hold. Other unresolved stand-downs
remain terminal except an explicitly listed, content-bound release. No review label, round cap, lifecycle field, or other refusal is cleared by this ceremony.

we:scripts/conveyor/reconcile-core.mjs treats that answer as the third supersede predicate. It carries the
ruling through we:scripts/conveyor/reconcile-fix-dispatch.mjs into fresh and resumed fix prompts before
the work instructions. The original answer is retained byte-for-byte in the structured record and brief;
HTML comment delimiters are escaped in the visible quote so quoted marker text stays inert.

## Stall sweep envelope

The sweep requires explicit `prs`, `now`, `unreadable`, `liveJobs` and `drainSkips` evidence.
Missing completeness or liveness evidence never proves an empty list. A missing required field
refuses the entire pass with `snapshot unreadable (<field>: missing)`; malformed fields and PR rows
also mark the pass incomplete, with no restart, dispatch or GitHub write. Restore the named evidence
and rerun the sweep before taking action.

Only absent `repos` defaults to `[]`. Other optional fields retain their existing defaults;
present undefined, null or invalid values refuse the pass. `standDownLapse` accepts only scalar
`on` or `off`. `holdOptions` is copied as a plain object permitting only an own `cardReadable`
function, preserved by identity. Accessors and unknown option keys refuse without invoking getters.

## Fix-agent stand-down head

A fix agent's terminal stand-down (needs-judgment, conflict or gate-red) run from the fix brief passes
`--head` with the PR head from `git ls-remote` when that lookup succeeds, meaning it exits 0 within a fixed
20-second bound on the lookup alone and its first field is exactly 40 lower-case hex; otherwise, including
on timeout, the stand-down is posted unheaded and the rest of the exit (completion report and fix-end)
runs exactly as before. Stand-downs suggested by daemon-built resume or appended prompts are out of scope
of this rule.

## PR description handoff: live case #3181

After merge, from the WE checkout, the orchestrator should run this exact command on the operator's
explicit instruction (not run during implementation):

```bash
answer_cli=we:scripts/conveyor/stand-down-answer.mjs
node "${answer_cli#we:}" 3181 --repo=web-everything/web-everything --reason="Scope correction is fine but must be careful to going against goal and decision and escalate if needed" --actor=chalbert --channel="Codex chat"
```

Command entry point: we:scripts/conveyor/stand-down-answer.mjs. Operator answer dated 2026-09-30.
The ruling allows a prepare to add, replace, or narrow card scope provided it does not contradict the
card's goal or a ratified decision it depends on. Such a conflict escalates. Lifecycle fields stay locked.

Live proof must show the single attributed answer comment targeting #3181's stand-down, the next fix-daemon
pass re-dispatching #3181, and the actual fix prompt carrying the quoted ruling verbatim. Then inspect the
fixer's diff and gate result: it must implement the allowed scope correction, preserve lifecycle locks,
and escalate contradictions with the goal or ratified decisions. Local tests and the simulated daemon soak
are not that live proof. If another independent refusal blocks dispatch, report that refusal rather than
claiming the answer path has proved end-to-end recovery.

## Follow-ups

Copy the command and live-proof checklist above into the eventual PR description. No PR is opened by this
job. The #3181 live ceremony and observation remain intentionally pending until after merge.

An explicit `--disposition=rearm-review --no-code-owed` ruling is executed mechanically: the conveyor takes a cross-checkout PR lock, reads the complete thread and fresh labels inside that exclusion, posts one durable receipt, and invokes the existing head-pinned rearm writer without launching a fixer. Only observed writer labels confirm success. A receipt spends the ruling even if the child crashes or cannot confirm. A later trusted changes verdict, fix-begin, or changed head retires that ruling and resumes ordinary planning; the old answer is never passed to a fixer.

The promote-draft executor attempts at least one `rearm-no-code` row per pass even when its phase budget is spent.
Deferred promotions and rearms share circular PR order for the next-pass cursor, so recurring promotion
failures and rearm lock refusals still allow later rows in both queues to receive attempts.

For pending admission, promote-draft reads stored status before the receipt and re-checks head-pinned
labels, receipt-thread markers and status after confirming the receipt, inside the same no-code lock.
A refusal after the receipt spends the answer; inspect the failed handoff and issue a replacement answer.
The interval from that re-check to the child's label write remains: a concurrent queue admission would
require a new accept in that interval. The drain still requires a recorded red-team result for the head;
the rearm does not authorize a merge.

The no-code ceremony requires a readable head on the named stand-down, including replacement answers.
For a legacy headless stand-down, record a new stand-down with the current head before answering it;
the CLI refuses the unsupported answer before posting. Already-posted headless rulings remain held
until superseded: later trusted verdicts or claims and removal of `review:changes` retire them.
A changed head also retires them when the latest trusted claim (or the verdict if there is no claim)
in the pre-answer window supplies the earlier head. That fallback never authorizes a rearm.

If the original window still carries `review:changes`, a spent ruling requires an operator to inspect the failed handoff and post a replacement answer naming the same earlier stand-down. A held ruling has an explicit exit: clear the red-team hold, restore readable evidence, answer the newer unresolved stand-down, or post a replacement answer naming a stand-down with the current head. A lock with unknown ownership requires operator inspection; proven process death permits recovery, while a live holder has no expiry-based takeover. Planner branches that `continue` on a held state must document such an operator exit; superseded windows must fall through to ordinary planning.

After inspecting a receipted failure, invoke the same `--disposition=rearm-review --no-code-owed`
ceremony with the new explicit instruction. The CLI records `supersedes` for the latest ruling without
requiring `status:answered-waiting-fixer`. Each replacement grants one attempt and needs its own receipt
before another replacement. The receipt must name the prior answer and the current full head. Missing or
untrusted receipts, an intervening stand-down, fix claim, changes verdict, successful rearm or no-change
marker, or a moved head refuse recovery. This exception does not replenish the shared writer's waiver
or cap-override budget. Full and abbreviated stand-down SHAs use the same case-insensitive prefix match.

Regression coverage: `superseded no-code ruling does not hold a red-team fix` in
`scripts/conveyor/__tests__/no-code-rearm.test.mjs` combines retirement with both red-team holds;
`receipted replacement preserves consumed writer budgets` in
`scripts/operations/__tests__/promote-draft-pr-dispatch.test.mjs` exercises the actual writer's
exhausted waiver and cap-override refusals. The same file's `post-receipt ... permits exactly one
extra review through the actual writer` cases pin the accepted late-evidence window and its one-attempt bound.

Once a call has passed its entry check and planned, the executor's rearm half always attempts its first planned entry, even when the phase deadline has already passed, because the planning step alone can outlast the budget. Later entries are deferred only when the deadline has passed or the tick yields for adoption; the adoption yield also stops the first entry. A failed first attempt still counts. Every entry passes the same in-lock checks (honoured answer, receipt, head, claim). After a positively observed rearm, if `review-status:stood-down` is on the PR and the thread has no unresolved stand-down, the executor removes the label, re-reads the thread, and puts the label back if a stand-down is now unresolved or the thread is unreadable. A failed removal call is reported and never counted as cleared. Label clearing is best-effort: a crash or failed restore can leave the display label missing, but the stand-down comment stays the record that holds the PR.
