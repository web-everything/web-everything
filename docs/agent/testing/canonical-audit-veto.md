## Canonical audit unusable-negative veto

For the live head, reuse each base's decision from `findAudit` over the full
lower-cased ledger. Never select a second decision from one row or a suffix.
An accepted-question record is in play unless its base equals its head; an
unparsable timestamp uses the existing hash-expiry check. Unknown and expired
question hashes stay out of play.

Malformed findings (anything except an array of strings) always form a veto
candidate, including on the selected decision. A non-selected WEAKENED or
contradictory record is also a candidate. Only a well-formed full-ledger decision
appended after that candidate clears it; otherwise refuse with `weakened`.
A hidden prior negative therefore cannot be cleared by a suffix-only prior pass.
Current-question precedence, carried heads, usable ruled WEAKENED decisions and
base coverage retain their existing checks. To clear a veto, append a usable
current-question re-audit for the exact head and base.

`prototype-load.test.mjs` pins both parked-round repros, all 584 generated ledgers,
malformed findings, loader refusal before registration, and legitimate re-audits.
