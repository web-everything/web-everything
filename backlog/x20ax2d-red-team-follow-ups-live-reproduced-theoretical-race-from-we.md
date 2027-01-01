---
kind: story
size: 2
status: open
scope: ["we:scripts/gen-wrapper/genWrapper.mjs"]
dateOpened: "2027-01-01"
tags: []
---

# Red-team follow-ups [live-reproduced, theoretical-race] from web-everything/web-everything#8316 (head 2f8c19431)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8316 (reviewed head `2f8c194318d255156d899f5c529404d047103bc8`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/gen-wrapper/genWrapper.mjs:703` — (edge-case, degraded) Pending definition subscriptions retain discarded elements indefinitely.
   - Scenario: Mount and discard wrappers for a tag whose definition remains pending, such as after its lazy import fails. Each whenDefined reaction captures its element, retaining the detached element and its subtree until registration occurs. Repeated mounting accumulates retained elements. Discarded elements should become collectible even when the tag is never registered.
   - Class: live-reproduced (basis: A Node GC probe of the emitted handler with a registry-held unresolved Promise retained the discarded element through a WeakRef. Removing the new subscription allowed collection under the same probe. The indefinite retention assumes the tag remains undefined; browser heap behavior was not separately measured.)
   - Also class: theoretical-race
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
