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

A withdrawal claim is any object with a `withdrawn` key, or a string ruling
that, after NFKC normalization, retaining letters and uppercasing, contains
`WITHDR` or is within edit distance two of `WITHDRAWN`. Classify each line:

- **A — revoke a key:** a directly parsed plain object with a strict ref and
  40-hex SHA, with either `withdrawn:true` (even with a ruling such as `R1085`)
  or exactly `ruling:"WITHDRAWN"` with `withdrawn` absent or true. Existing
  withdrawal timestamp rules still apply.
- **B — ignore silently:** a directly parsed object with no `withdrawn` key,
  a nonblank string ruling that makes no withdrawal claim, and a 40-hex SHA.
  Its ref is unchecked because it revokes nothing. Free-form rulings such as
  `WEAKENED` and historical refs such as `PR 7079` remain ordinary requests.
- **C — block the attributed evidence:** a uniquely parsed object making no
  withdrawal claim, with a strict ref, but reconstructed or with a bad SHA or
  ruling. Block its ref/SHA key if the SHA is valid, otherwise the whole ref.
  These blocks cannot be superseded by a later approval timestamp.
- **D — block all:** every other damaged or ambiguous line, including duplicate
  keys, unparseable or non-object records, invalid attribution refs, and any
  withdrawal claim that fails A. Damage revokes waivers for every caller.

The planner refuses every D line and every C line for the planned ref, even
when its SHA differs from the basis. Other C lines retain their physical line
numbers in `malformed` and grant nothing. Refusal details name the blocking
line or span. Unscoped readers still warn about every damaged line and now
filter all affected waivers themselves, even if a caller only logs the warning.
In particular, historical `withdrawn:true` rows carrying a ruling revoke too.

Unreadable and oversized evidence retains the shared reader's restore-readability
or archive-and-retry guidance. A missing request log retains the existing absence
semantics and grants no waiver. A byte flip that leaves a valid ref remains
outside this attribution contract (card `xa8zmkj`).

Verifiable framing/checksums and ownership or installation of the external
handoff writers remain separate future work. This change does not invent a
checksum format or install writers.
