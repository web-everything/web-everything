---
kind: story
size: 3
status: open
scope: ["we:scripts/lib/constellation-boundary.mjs", "we:scripts/lib/__tests__/constellation-boundary.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Extend the existing deterministic Node-oracle test table with an absolute main pointing inside th… (from web-everything/web-everything#8067 review)

Filed mechanically by the unattended review loop (#2749) — every finding below reduced web-everything/web-everything#8067's review (reviewed head `24039ae26906af3ab5145e02d322fdd728590e94`) to prevention-outstanding by naming a guard neither captured nor filed:

1. `we:scripts/lib/constellation-boundary.mjs:124` — Extend the existing deterministic Node-oracle test table with an absolute main pointing inside the temporary repository, asserting the collected target equals require.resolve.
2. `we:scripts/lib/constellation-boundary.mjs:365` — Add a deterministic test named “rejects oversized files before reading any bytes” that instruments file reads and asserts zero reads of the oversized source; run it in the existing test gate.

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
