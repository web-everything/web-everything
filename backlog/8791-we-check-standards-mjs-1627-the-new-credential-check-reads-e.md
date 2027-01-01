---
bornAs: xrqotki
kind: story
size: 2
status: open
scope: ["we:scripts/check-standards.mjs"]
dateOpened: "2027-01-01"
tags: []
---

# we:check-standards.mjs:1627 The new credential check reads each changed file only as UTF-8, so a token in a UTF-16 fil (web-everything#8301)

1. `we:scripts/check-standards.mjs:1627` — The new credential check reads each changed file only as UTF-8, so a token in a UTF-16 file passes, while the privacy scan in the same loop decodes UTF-16 and compressed content.

Operator card follow-up for web-everything/web-everything#8301 (head 5014d45868a81846b454cdfde67b877b59bd6dad).

Not worse than main (R903): On main (9a74960a) the changed-file loop of we:scripts/check-standards.mjs looks for no credentials in any encoding; the call at line 1627 is new with this request. The privacy scan after it still gets the raw bytes as on main. With the committed setting report, no review is left out because of the check.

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
