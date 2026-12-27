---
kind: story
size: 2
status: open
scope: ["we:src/_includes/block-descriptions/input-family.njk"]
dateOpened: "2026-12-26"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use] from web-everything/web-everything#8121 (head c21dc3507)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8121 (reviewed head `c21dc35072df6688352bffbc7561905b8723969a`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/_includes/block-descriptions/input-family.njk:21` — (edge-case, degraded) Allow native focus changes when a field becomes disabled
   - Scenario: Render a text field, focus it, type 'ada', then change disabled to true. IN-7 requires focus to stay after any attribute change, but IN-8 requires native disabled behavior, which removes focus. The supplied model returns focused='field' and sent={}, masking this contradiction. Limit the preservation guarantee to changes compatible with native behavior and cover dynamically disabling a focused field.
   - Class: correctness-in-normal-use (basis: Disabling a focused field during submission is ordinary form use. The new rules impose conflicting requirements for that sequence; an in-memory probe confirmed that the model preserves focus while treating the field as disabled. No browser implementation failure is claimed.)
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
