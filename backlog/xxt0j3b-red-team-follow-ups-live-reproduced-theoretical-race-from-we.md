---
kind: story
size: 2
status: open
scope: ["we:scripts/gen-wrapper/genWrapper.mjs"]
dateOpened: "2026-12-26"
tags: []
---

# Red-team follow-ups [live-reproduced, theoretical-race] from web-everything/web-everything#8099 (head 9d2ccfc8a)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8099 (reviewed head `9d2ccfc8a71c885a6dc8d44e58b132413249b9df`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/gen-wrapper/genWrapper.mjs:537` — (edge-case, degraded) An unrelated prop’s numeric value causes the wrapper to overwrite a listener’s edit.
   - Scenario: Declare writable properties in order min, value, delay, initially 0, 50, 0. The min setter clamps value upward; the value setter clamps against min; delay is independent. Render with min=60,value=70, then min=60 alone. Enable a one-shot listener that sets value=85 when min is written. Render with min=80,delay=85, then render with no props. The changed effect finishes with value=50; it should preserve the listener’s 85, as the pre-change effect does. Comparing against every supplied prop misidentifies the listener’s value as wrapper-owned solely because it equals delay.
   - Class: live-reproduced (basis: A read-only, in-memory probe executed both versions’ emitted property effects with stubbed React hooks and Node’s TypeScript stripper. The pre-change effect preserved 85; the changed effect produced 50. This requires no concurrency assumptions.)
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
