# Re-waiver planning

`scripts/operations/rewaive-plan.mjs` prepares an advisory plan after a waived
head moves. Every new head still requires its own full audit and operator
approval. A request never supplies approval or admission.

For isolated replay, `runPlan` and `runCli` accept `exec` and `readFile` adapters.
The read adapter covers audit settings, platform preferences, audits, approvals,
and the request log, so fixtures can exercise the production loader without
reading host evidence.

## Malformed waiver evidence

The shared reader rejects duplicate JSON keys at every depth, comparing decoded
keys. It can reconstruct a raw newline inside a string using at most three
following physical lines. A reconstructed record supplies attribution only.

Refs use the shared `bareRef` normalization: strip a trailing parenthesized
description, trim whitespace, then strip one leading `refs/heads/`. An attribution
ref must then satisfy Git ref-format rules (allowing bare branch names), using
printable ASCII only: no control characters, spaces, `~ ^ : ? * [ \\`, `..`, `@{`,
`//`, components starting with `.`, components ending in `.lock`, or leading or
trailing `/` or trailing `.`. Raw control characters in the decoded ref also
prevent attribution. Withdrawal matching uses the same normalization for every
caller.

Only exact `withdrawn:true` or `ruling:"WITHDRAWN"` markers can revoke a key.
To prevent silent ignoring of damaged withdrawals, keys and ruling/action values
are also checked for `withdr` or `revok` hints after NFKC normalization, case
folding and removal of whitespace, format characters, underscores and hyphens.
Hints supply damage evidence only; they never become valid withdrawal markers.
Classify each nonblank line:

- **A — revoke a key:** a directly parsed plain object with a strict ref and
  40-hex SHA, with either `withdrawn:true` (even with another ruling) or
  `ruling:"WITHDRAWN"` with no `withdrawn` key. Existing timestamp rules apply;
  an unusable timestamp revokes indefinitely.
- **B — ignore silently:** a directly parsed plain object with unique keys and
  no withdrawal hint, a nonblank string ref and ruling, and an exact 40-hex SHA.
  Complete free-form requests and legacy refs such as `PR 7079` remain supported;
  requests grant nothing. Missing/invalid SHA or ruling is damage, even without
  a marker.
- **C — block one ref for every SHA:** any remaining object whose ref passes
  `strictRef`, including invalid requests and withdrawal hints. Reconstruction
  supplies attribution only.
- **D — block all:** unrecoverable parsing failures, duplicate keys at any
  depth, non-object records, and remaining damaged records without
  a strict ref. Never guess attribution from raw text.

The planner refuses every unrepaired D line and every unrepaired C line for
the planned ref. Other C lines retain only physical line numbers in `malformed`
and grant nothing. Refusals name the line span, class and repair command, never
line contents or another line's ref. An advisory diagnostic with no line number
also refuses. Unscoped readers filter all affected waivers, even when their
caller only logs warnings.

Unreadable and oversized evidence retains the restore-readability or
archive-and-retry guidance. A missing request log retains existing absence
semantics and grants no waiver. Parsed `withdraw:true`, `revoked:true`,
`Withdrawn:true`, and `action:"revoke"` records are damage even alongside an
otherwise valid request. Arbitrary typos that contain neither recognized hint
and still satisfy the request shape remain free-form requests; this is not a
closed request-key schema. Historical line 493 is class A: its
`withdrawn:true` marker revokes even though its ruling is not `WITHDRAWN`. It
must not become an ignored request. Ref normalization remains `bareRef`, as
defined above.

## Append-only repair and withdrawal

The declared operation is:

```sh
node scripts/operations/run.mjs waiver-log-repair --line=N --expect-sha256=H
node scripts/operations/run.mjs waiver-log-repair --withdraw --ref=lane/name --sha=FULL_SHA
```

Repair reads the current log inside the shared ledger-append lock. It accepts
only a C or D span's first line and SHA-256 of that span's exact UTF-8 bytes,
including internal CRLF/LF separators but excluding its final line separator.
It appends exactly `{"ruling":"WITHDRAWN","ref":R,"sha":"*","repair":{"line":N,"sha256":H},"at":ISO}`.
R is the strict C ref, or `"*"` for D. No historical bytes are changed. A stale
hash, invalid form, missing log, oversized input or failed lock refuses.
A missing final newline is completed before appending the repair record.

Only an exact, directly parsed repair record matching the current prior damage
span and its ref lifts that span's block. It revokes every waiver for R (or all
refs for `"*"`) approved at or before `at`, including undated waivers. Normal
waiver approvals after `at` are admitted; repair itself grants nothing. A forged
or stale repair cannot clear damage. The withdrawal mode accepts only a
canonical bare strict ref and an exact lowercase 40-hex SHA, and writes one
exact `WITHDRAWN` record with an injected/current ISO timestamp. Mixed repair
and withdrawal arguments and unknown fields refuse before any append.

No external handoff writer is installed. Operator withdrawals should use this
operation instead of hand-typing markers. A new head still needs a fresh audit.
