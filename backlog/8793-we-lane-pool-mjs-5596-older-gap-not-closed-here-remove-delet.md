---
bornAs: xdzs1vk
kind: story
size: 2
status: open
scope: ["we:scripts/lane-pool.mjs"]
dateOpened: "2027-01-01"
tags: []
---

# we:lane-pool.mjs:5596 Older gap, not closed here: remove deletes a lane whose .git/modules holds the only copy o (web-everything#8170)

1. `we:scripts/lane-pool.mjs:5596` — Older gap, not closed here: `remove` deletes a lane whose `.git/modules` holds the only copy of a submodule's commits, although the new comment says no switch of `remove` deletes a lane with another repository in it.

Operator card follow-up for web-everything/web-everything#8170 (head 5f4b8327b28957ddb29eea348f3e11ffb0a33f32).

Not worse than main (R903): On main (eed1e5b3) cmdRemove in we:scripts/lane-pool.mjs, lines 5324 to 5380, checks leases and borrowers and nothing about nested repositories: it deletes this lane too, and also one with a filled submodule, which this request keeps.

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
