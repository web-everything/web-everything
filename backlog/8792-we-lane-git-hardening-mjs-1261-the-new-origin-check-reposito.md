---
bornAs: xa687gi
kind: story
size: 2
status: open
scope: ["we:scripts/lib/lane-git-hardening.mjs"]
dateOpened: "2027-01-01"
tags: []
---

# we:lane-git-hardening.mjs:1261 The new origin check (repositoryOf / otherRepository / originDrift) takes some ssh address (web-everything#8170)

1. `we:scripts/lib/lane-git-hardening.mjs:1261` — The new origin check (repositoryOf / otherRepository / originDrift) takes some ssh addresses for a folder inside the lane. A lane holding a symlink of that name passes as the pool's origin while git fetches from another host.

Operator card follow-up for web-everything/web-everything#8170 (head 5f4b8327b28957ddb29eea348f3e11ffb0a33f32).

Not worse than main (R903): Main (eed1e5b3) has no address check: refreshLane in we:scripts/lane-pool.mjs, lines 1749, 1767 and 1812, fetches origin from whatever address the lane holds and resets to it, for any pool and without a link. This request closes that for every pool whose origin is not a local folder.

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
