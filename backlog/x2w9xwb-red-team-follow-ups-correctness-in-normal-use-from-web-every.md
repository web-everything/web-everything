---
kind: story
size: 2
status: open
scope: ["we:scripts/lib/repo-profile.mjs"]
dateOpened: "2026-12-14"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use] from web-everything/web-everything#7841 (head acb66f0b3)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7841 (reviewed head `acb66f0b3bfd21a33ca0ddf6e41089a8dc6a46f1`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/lib/repo-profile.mjs:244` — (edge-case, degraded) Unknown-prefix scan falsely clears preserved multi-path entries
   - Scenario: Scan an open card containing scope: ["we:src/** we:src/* outside:we:src/a.mjs"]. The production normalizer preserves this entry because its two WE globs overlap. deliveryLocusForScope splits only on commas, sees the leading we prefix, and misses outside. Consequently, unknown-prefix-scan reports cleared: true with no flagged items. It should report outside and exit unsuccessfully. Dispatch still refuses through the older glob check, but misses the new typed unknown-prefix refusal.
   - Class: correctness-in-normal-use (basis: Node probes confirmed that the preserved entry produces keys ['we'] without unknown, and dispatch throws the older glob error. The scanner's false clearance follows from its direct use of that missing unknown field. Full scanner execution was unavailable because gray-matter is not installed in this checkout.)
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
