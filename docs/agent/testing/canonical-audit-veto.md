## Canonical audit unusable-negative veto

For the live head, an accepted-question record whose base differs from the head vetoes
canonical admission when its findings are not an array of strings, or when `findAudit`
rejects a WEAKENED or conflicting verdict. An older usable decision on that base cannot
hide it. The result is `{ok:false, reason:'weakened'}` and the loader stops before adding
an overlay. Append a valid re-audit to repair the evidence before retrying.

A usable prior-question WEAKENED still vetoes when an unusable current-question record
suppresses it in the full ledger. A passing audit on another base cannot hide it.

Only a well-formed decision selected by `findAudit` from the later ledger entries for
the same head and base clears the veto. Ledger order decides supersession; timestamps
still undergo `findAudit` validation. A prior-question decision cannot clear a
current-question candidate. Expired and unknown question hashes never supply a veto.
Malformed own findings can neither pass nor qualify for a ruled exception. Usable ruled
WEAKENED audits remain admissible, and carried-head rules remain unchanged.

`scripts/operations/__tests__/prototype-load.test.mjs` covers evaluator decisions and
loader refusal with injected filesystem, Git, clock and policy fixtures. Preserve its
waiver and carry tests and the mirror pins in `audit-verdict.test.mjs` and
`codex-audit.test.mjs`; run them through heavy admission with `testing-notes-advisory.test.mjs`.
