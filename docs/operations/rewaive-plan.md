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
ref still starting with `refs/` is rejected; no second prefix is stripped.
The ref must then satisfy Git ref-format rules (allowing bare branch names), using
printable ASCII only: no control characters, spaces, `~ ^ : ? * [ \\`, `..`, `@{`,
`//`, components starting with `.`, components ending in `.lock`, or leading or
trailing `/` or trailing `.`. Raw control characters in the decoded ref also
prevent attribution. Withdrawal matching uses the same normalization for every
caller.

A withdrawal claim is exactly an object with a `withdrawn` key, or
`ruling === "WITHDRAWN"`. No case folding, Unicode normalization, substring
matching or edit distance applies to this marker. Classification follows this
ordered table; the first match wins. Blank physical lines are skipped. Rejoining
uses the current physical line and at most three following lines, counted as one
logical record. Physical-line, skipped-blank and logical-record counts are distinct.

1. **D — block all:** parsing with unique decoded keys fails after bounded
   reconstruction, including duplicate keys at any depth, or the result is not
   a plain object. Never guess attribution from raw text.
2. **Rejoined:** if any consumed physical line parses independently as any JSON
   value (object, array, string, number, boolean or null), classify D so
   reconstruction cannot swallow an intact record.
   Otherwise classify **C** with a strict ref, **D** without one. Reconstructed
   records supply attribution only; they never become A or B.
3. **Direct with marker:** **A — revoke (ref, SHA)** only with a strict ref,
   40-hex SHA, and either `withdrawn:true` (even with another ruling) or
   `ruling:"WITHDRAWN"` with no `withdrawn` key. Otherwise C with a strict ref,
   D without one.
4. **Direct without marker, strict ref:** **B — ignore** only with a 40-hex
   string SHA and an absent, null or string ruling. Extra keys are free. These
   requests grant and revoke nothing, even for the planned ref; a string ruling
   is not approval evidence. A missing, null or invalid SHA, or a ruling that is
   an array, object, number or boolean, is **C — block every SHA of that ref**.
5. **Direct without marker, other ref:** a non-empty string ref failing
   `strictRef` is B (legacy free-form requests cannot equal a strict planned
   ref). A missing, blank, non-string or normalization-to-empty ref is D.
   In particular, `" (description)"` and `"refs/heads/"` have unknown refs;
   they cannot use the legacy free-form exception.

All C keys and A revocations use the unchanged `strictRef` result, including
`bareRef` normalization. A planned ref or waiver-entry ref failing `strictRef`
is refused. The legacy-request exception applies only relative to strict refs.

A records accumulate by maximum time per (ref, SHA). An invalid or missing `at`
revokes indefinitely; indefinite revocation outranks every dated revocation in
any encounter order. No later record of any class clears an A revocation or a
C/D block. These preserve the origin/main timestamp semantics.

The planner refuses every D record and every C record for the planned ref.
Every plan result includes `malformed: []`. Each damaged record contributes
`{source:"waiver-requests", line, endLine, kind, ref, blocking}` in encounter
order. Physical line numbers start at 1, count blank lines, and count CRLF as
one separator; `endLine` is inclusive. `kind` is `syntax`, `invalid-record`, or
`split-record`; reconstruction always uses `split-record`. Class D has
`ref:null` and blocks; class C uses its normalized ref and blocks unless the
planner supplied a different strict ref. Class A revocations and class B
requests are not malformed entries. Other C records grant nothing.

The shared loader optionally forwards these diagnostics without changing its
array result or unscoped defaults. Warnings from every other source still
refuse. Refusals name the line span and class, never raw line contents. An
advisory warning without a matching structured diagnostic also refuses.
Text output renders diagnostics and escapes C0, DEL and C1 controls as visible
`\uXXXX` sequences. Unscoped readers filter all affected waivers even when
their caller only logs warnings.

Missing, unreadable and oversized request logs block all waivers. Refusals name
`handoff/waiver-requests.jsonl` relative to the operations repository and the
cause class, without exception messages or contents. Restore-readability and
archive-and-retry guidance remains visible. No partial scan is accepted.

This guarantee covers the supported damage model: truncation, interleaving and
raw newline splitting. A deliberate hand edit of a withdrawal's marker or ref
is out of model (card `xa8zmkj`). Authenticated log integrity remains deferred.
This slice ships only the reader; no repair operation or
external handoff writer is installed. A new head still needs a fresh full audit.
