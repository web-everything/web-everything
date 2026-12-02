## Red-team owed after a trusted accept

A red-team pass is owed on head H when the stored review for H has verdict `changes` and the PR thread holds a trusted accept for H, proven from fresh reads by `trustedAcceptOwesRedTeam`. Anything unreadable means not owed by this rule, and the existing hold stands. The rule never clears, settles or removes a label. It only turns "skip, keep holding" into "run a red-team pass".

**Trusted accept, exactly.** `trustedAcceptOwesRedTeam({ loopPayload, comments, reviews, labels, head })` returns `true` only when every check below passes. Any throw returns `false`.
1. `isRealHead(head)` (red-team-skip-outcome.mjs:22: a 40-hex string).
2. `loopPayload.verdict.verdict === VERDICTS.CHANGES`, exactly. Any other verdict, or a missing or non-object verdict, is `false`. Other verdicts keep their current paths: ACCEPT, NEEDS_HUMAN with the R895 operator ceremony, and PREVENTION_OUTSTANDING through `judgeAccepted` at :700.
3. `loopPayload.carriedFrom == null` and `loopPayload.findings.read.netBasis.rev === head`. The stored review ran on exactly this head and is not a carry.
4. `provenAcceptance({ comments, reviews, labels, head }) !== null` (review-red-team-on-skip.mjs:295-308, unchanged). That function requires all of these:
   - `comments` is an array and every body is a string;
   - `reviews` is an array, so the formal reviews were readable;
   - `laterReviewHold(reviews)` is false. It is called with no accept time (on-skip :297; accept-carry-forward.mjs:486-509), so ANY formal review whose state is not APPROVED, DISMISSED or PENDING refuses, at any time, including a historical COMMENTED or CHANGES_REQUESTED review. A reviewer whose latest decisive review is CHANGES_REQUESTED also refuses;
   - `labels` is an array. Each entry is a string or an object with a `name`, and every resolved name is a non-empty string (on-skip :298-299). The names include `review:accepted`;
   - `latestAcceptRecord(comments, reviews)` (accept-carry-forward.mjs:525) has `sha === head`, `laterVerdict === false` and `laterBodyDerivedHold === false`. Its author must pass `isTrustedMarkerAuthor`: the automation or operator logins (marker-authorship.mjs:144). Any comment after it that is not a recognised machine shape counts as a later verdict, whoever wrote it;
   - the accept body starts with `✅` and is not itself a later-verdict body;
   - no later-verdict body (`isLaterVerdictBody`: changes requested, re-arm, stand-down, CI-heal escalation, review paused, drain park) comes after the accept, by list position or by `createdAt`.
5. `publishableClearGuard({ labels, acceptance, comments, reviews, settlesPending: true }) === null` (:313), where `acceptance` is the record from check 4. This refuses any `review:*` label other than `review:accepted`, any `review-status:*` label, `red-team:blocked` and other red-team status labels except `red-team:clear`, and stranded re-stamp records. `red-team:pending` is allowed.

The planner may dispatch only with no status writer, recorded seat, completion or in-flight pass. The job independently re-proves the accept using its injected executor for the head, labels, complete comments and complete formal reviews. Every read sets `throttle.noMemo: true`. Missing readers, read failures and head moves preserve the refusal.

Only that job sets the in-memory `loopPayload.trustedAcceptHead`. The shared owed policy accepts it only on an uncarried `changes` review whose pinned head equals the lowercase 40-hex flag. The stored review is never rewritten; the flag travels in the queued and finished red-team status payload and across the runner's JSON boundary.

For the first pass, admission checks `noRedTeamStateRefusal` before recovery and repeats it under the status writer's `.retry-claim` lock through `recordRedTeamStatus`'s `admissionGuard`. The guard re-reads writer bytes, seats, the newest review and both retry/redispatch markers. Any writer, seat, marker, unreadable witness or changed evidence hash refuses before a status, publication hold or retry marker is written. The writer hash check runs first. A failed admission releases the claim and leaves evidence unchanged.

A finished flagged pass with one failed seat may take the existing single retry. Recovery binds its saved flag to the identical newest review (excluding only the flag), the same head, no carry, no completed seat, and unspent retry/redispatch markers. Both current `failed` and legacy `ran` failure results qualify. The job re-proves live acceptance before admission; a later hold or unreadable acceptance evidence refuses. Admission repeats the failed-seat and review binding under the status claim before spending the durable retry. The original stored review stays unchanged; a second failed attempt cannot retry again.

The planner, job, policy, status claim and runner regressions live in `review-red-team-on-skip.test.mjs`, `review-job-red-team-only.test.mjs`, `review-recovery-witness.test.mjs` and `drain-red-team-evidence.test.mjs`. They cover machine notices after acceptance, later holds, spoofed accepts, complete unmemoized reads, admission races and unchanged historical dispositions. Fixtures use temporary stores and injected external IO. Dead flagged queued/running passes remain held because their newest stored review is unflagged; recovery of such a run is outside this rule.
