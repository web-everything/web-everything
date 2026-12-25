---
kind: story
size: 2
status: open
scope: ["we:src/_includes/block-descriptions/router.njk"]
dateOpened: "2026-12-25"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use] from web-everything/web-everything#8064 (head 74b57b258)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8064 (reviewed head `74b57b258397f2fef1ad269074c1d4a3994332d8`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/_includes/block-descriptions/router.njk:900` — (failing-input, degraded) The language-change procedure permits cache keys that omit language.
   - Scenario: Cache a fresh English greeting under ['alice', 'greeting']. Switch Alice's language to French and apply the prescribed steps using account-prefixed keys, clearPrefetched(), and navigation. The resource cache still contains the fresh English entry, so the loader can return 'Hello' instead of fetching 'Bonjour'. clearPrefetched() does not empty that cache. For language-dependent data, require language in the cache keys or a new empty provider.
   - Class: correctness-in-normal-use (basis: The procedure explicitly applies to language changes but permits account-only cache partitioning. A fresh cache hit survives router invalidation; this failure requires neither concurrency nor an attacker.)
   - Claude's re-check: demonstrated break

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
