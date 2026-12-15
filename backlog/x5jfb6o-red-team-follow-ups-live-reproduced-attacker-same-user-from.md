---
kind: story
size: 2
status: open
scope: ["we:scripts/privacy-fulltree.mjs"]
dateOpened: "2026-12-15"
tags: []
---

# Red-team follow-ups [live-reproduced, attacker-same-user] from web-everything/web-everything#7860 (head 589604dc0)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7860 (reviewed head `589604dc0cf97254dbc317518960c7ba05f85e8d`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/privacy-fulltree.mjs:240` — (edge-case, degraded) Literal filenames can collide with redacted path labels, merging findings from separate files.
   - Scenario: Create files named names/home/fixtureperson and sha256:e2b4feef4872da2bedcb62ddd80bcd305e5a838cfcff1e3791d35aa203ea85ab, each containing /home/fixtureperson. The first filename hashes to the second filename. Both receive the same output label, and record aggregates their home-path findings into one row with count 2, although each file has only one hit. Preserve distinct raw-path identities during aggregation and use an unambiguous output representation for literal versus hashed paths.
   - Class: live-reproduced (basis: Reproduced by invoking scanPrivacyFullTree with an in-memory Git fixture through its existing process ports, supplying correctly hashed commit, tree and blob objects. All five blobs were read with no incomplete reasons; the resulting inventory merged the two files' findings. The scan still fails, so this degrades inventory attribution rather than bypassing enforcement.)
   - Also class: attacker-same-user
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
