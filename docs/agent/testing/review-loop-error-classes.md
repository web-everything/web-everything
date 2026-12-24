## Review-loop CLI error classes

`scripts/operations/review-loop-cli.mjs` owns the diagnostic contract for review-loop
failures. `ERROR_CLASSES` is exactly `auth`, `network`, `usage-limit`, `rate-limit`,
`not-found`, `parse`, `publish-held`, `publish-void`, and `unknown`. Public error output contains
only `<site>:<class>` and a correlation id, never the raw error message. The full
message belongs only in the private debug log, opened with mode 0600. An unsafe or
unwritable log produces a named diagnostic refusal without exposing its contents.

`classifyErrorClass` applies these rules in order:

1. Read `notApplied` and `message` inside the classifier's guarded `try`. A throwing
   getter cannot establish proof and never escapes the classifier.
2. Only strict `notApplied === true` together with a string `message` starting
   exactly with `review held:` yields `publish-held`; exactly `review void:` yields
   `publish-void`. Prefixes are case-sensitive and allow no preceding whitespace or
   text. A truthy non-boolean flag does not count. This proof check precedes regex
   matching, so a proven refusal retains its publish class even if its suffix
   contains `timed out`, `404`, `401`, `Bearer`, or `rate limit 429`.
3. Otherwise the regex order is `usage-limit`, `rate-limit`, `auth`, `not-found`,
   `network`, `parse`, then `unknown` when nothing matches. `usage-limit` is only
   the provider's own sentence `You’ve hit your usage limit` (either apostrophe);
   a plain rate limit stays `rate-limit`. For example, a plain
   `Error('review held: CI timed out')` remains `network`; the recorded fence
   messages without `notApplied: true` remain `unknown`.

Both publish classes are failures: exit code 1, `stopped: 'effect-halted'`, and
`classifyReviewLoopOutcome` maps them to `blocked-on-infra`. They grant neither
acceptance nor retry permission. Only the existing CI-held saved-verdict resume
can authorize a retry, subject to its head, clearance and attempt-budget checks.
Session-pin refusals and `effect deferred: job deadline near: before publish checks`
have no publish prefix and retain their existing classification.

A verdict pinned to a non-empty `reviewedHead` may publish only when the live head
equals it at publication time. Missing or unreadable live-head evidence refuses
publication. The existing degraded-basis exception remains: `reviewedHead === null`
with `to !== 'accepted'` publishes without a head check. With `to === 'accepted'`,
it refuses as `review void: missing reviewed head`. No publish or resume flow is
changed by these diagnostic classes.

`scripts/operations/__tests__/review-loop-cli-error-class.test.mjs` pins strict
proof, regex fallback and precedence, throwing getters, the fixed class list, and
secret redaction through the driver and private log. Its existing source scan
continues to prohibit raw-message output. New classifier message reads carry the
`// error-class-allowed` annotation.

`scripts/operations/__tests__/review-halted-run-no-verdict.test.mjs` replays synthetic
versions of the recorded CI-held and moved-head run shapes through
`runReviewLoopOnce`. It also pins the absence of review credit after
`VERDICT_GRACE_MS`, same-head-only resume, a moved-head refusal at a resumed record
step before writes, and both sides of the unpinned-verdict exception. Fixtures
inject IO, policy, clock, repo identity and cwd; they read no production run records.

Live proof remains owed after deployment: first confirm the daemon contains the
build commit, then correlate a `drive-run:publish-held` or `drive-run:publish-void`
job log line with the matching private-log correlation id. Observe that run for
at most three CI-held resumes or 24 hours, whichever comes first, and record
whether the same-head verdict posts, remains held, is voided on a moved head, or
exhausts its named retry budget without posting. If no refusal occurs within
48 hours of deployment, retain the replay evidence and report live proof as
outstanding. Unit replay alone does not establish daemon deployment or publication.
