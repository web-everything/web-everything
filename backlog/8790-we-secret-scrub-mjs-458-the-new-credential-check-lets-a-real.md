---
bornAs: x624qk0
kind: story
size: 2
status: open
scope: ["we:scripts/lib/secret-scrub.mjs"]
dateOpened: "2027-01-01"
tags: []
---

# we:secret-scrub.mjs:458 The new credential check lets a real private key through when the file already held a PEM (web-everything#8301)

1. `we:scripts/lib/secret-scrub.mjs:458` — The new credential check lets a real private key through when the file already held a PEM header: the value it compares with the base is only the `-----BEGIN ... PRIVATE KEY` header, never the key body.

Operator card follow-up for web-everything/web-everything#8301 (head 5014d45868a81846b454cdfde67b877b59bd6dad).

Not worse than main (R903): On main (9a74960a) the changed-file loop of we:scripts/check-standards.mjs looks for no credentials at all; the call at line 1627 is new with this request. Main therefore lets through everything this check misses, and nothing main refuses gets through here. With the committed setting report, no review is left out because of the check.

## Acceptance

- [A1] **Executable** — TODO: a command that fails before this item lands and passes after.

Hint: a card that loosens a refusal needs two Must lines — what happens on error (refuse), and every input kind besides source code (docs, config, data) that the loosening must still treat cautiously.

Hint: For any receive or write endpoint, specify the body-size cap, rate limit, CSRF/origin check, and protection against abuse of state-resetting triggers; mirror each in the port test plan, or explain why it does not apply.

## Non-goals

- [N1] TODO: what this item deliberately does not do — or `n/a: <why>` when nothing is excluded.

## Edge cases this change must handle

One line per class: either the handling, or `n/a: <why>`.

1. **Untrusted text** — TODO: the handling, or n/a: <why>.
2. **Truncated reads** — TODO: the handling, or n/a: <why>.
3. **Shared state files** — TODO: the handling, or n/a: <why>.
4. **Fail closed** — TODO: the handling, or n/a: <why>.
5. **Identity scoping** — TODO: the handling, or n/a: <why>.
6. **State over time** — TODO: the handling, or n/a: <why>.
7. **Who wrote it** — TODO: the handling, or n/a: <why>.
