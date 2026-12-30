---
kind: story
size: 2
status: open
scope: ["we:scripts/lib/codex-model-routing.mjs"]
dateOpened: "2026-12-29"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from web-everything/web-everything#8182 (head 7cc99f609)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8182 (reviewed head `7cc99f6098067992933fedd82d3dd3bd02e44fe2`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/lib/codex-model-routing.mjs:54` — (failing-input, degraded) Dropping extra identity placeholders weakens the pre-commit guard
   - Scenario: [withheld: failed the secret scrub]
   - Class: live-reproduced (basis: Ran the production guard main function and codexStartEnv with injected git identity reads. The parent returned exit code 1 with PLACEHOLDER; the filtered child returned 0. No commit or filesystem mutation was performed.)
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
