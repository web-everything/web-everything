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

The planner refuses every D line and every C line for
the planned ref. Other C lines retain only physical line numbers in `malformed`
and grant nothing. A damaged span stays blocking until an operator restores or
archives the waiver request log. Refusals name the line span, class and
restore/archive fallback, never line contents or another line's ref. An advisory diagnostic with no line number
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

An in-repo repair/withdraw writer is a separate later step (WAIVER-LOG-REPAIR).
