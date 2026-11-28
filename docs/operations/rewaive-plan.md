# Re-waiver planning

`scripts/operations/rewaive-plan.mjs` prepares an advisory plan after a waived
head moves. Every new head still requires its own full audit and operator
approval. A request never supplies approval or admission.

For isolated replay, `runPlan` and `runCli` accept `exec` and `readFile` adapters.
The read adapter covers audit settings, platform preferences, audits, approvals,
and the request log, so fixtures can exercise the production loader without
reading host evidence.

## Malformed waiver evidence

A request-log line may be reported without blocking the planned ref only when
the shared reader parses the entire JSON object, directly or through its existing
bounded raw-newline rejoin, and its complete top-level `ref` identifies another
ref. Decode JSON escapes before normalizing: strip a trailing parenthesized
description, trim whitespace, and strip `refs/heads/`. This normalization also
applies to withdrawal matching for unscoped callers.

Truncated or unparseable lines always block, including
`{"ref":"lane/unrelated","sha":`. A missing, non-string, newline-containing,
or empty normalized ref cannot establish attribution and blocks. Never append
guessed bytes to damaged evidence or infer attribution from raw text.

Rejoining consumes at most four physical lines and establishes attribution only;
a rejoined record never approves or revokes a waiver. Fully parsed invalid
records with a complete different ref may produce an advisory warning. The
planner retains their physical line numbers in `malformed`; a blocking warning
refuses with its line or span in the detail. Unscoped readers keep every damage
warning blocking. Unreadable and oversized evidence retains the shared reader's
restore-readability or archive-and-retry guidance. A missing request log retains
the existing absence semantics and grants no waiver.

Verifiable framing/checksums and ownership or installation of the external
handoff writers remain separate future work. This change does not invent a
checksum format or install writers.
