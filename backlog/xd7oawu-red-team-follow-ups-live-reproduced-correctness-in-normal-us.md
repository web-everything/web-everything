---
kind: story
size: 2
status: open
scope: ["we:src/_data/blocks/router.json"]
dateOpened: "2026-12-24"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from web-everything/web-everything#7970 (head 800f2910c)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7970 (reviewed head `800f2910c282b56dbd4da6d99297a06230a4f8fb`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/_data/blocks/router.json:28` — (failing-input, degraded) The public Custom Elements Manifest still omits entry and describes routes as read-only.
   - Scenario: Read the manifest referenced by we:package.json's customElements field, select the we-route-view declaration, and look up entry. Both the attribute and property are absent; routes also retains its old read-only description. Manifest consumers therefore cannot discover the newly documented surface. Regenerating we:custom-elements.json should expose entry and the updated routes description.
   - Class: live-reproduced (basis: A read-only Node probe followed we:package.json's customElements reference and observed both missing entry records and the old routes description. we:scripts/gen-cem.mjs projects these changed source fields, but its committed output was not updated.)
   - Also class: correctness-in-normal-use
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
