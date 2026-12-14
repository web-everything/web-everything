---
kind: story
size: 2
status: open
scope: ["we:scripts/lib/testing-notes-manifest.mjs"]
dateOpened: "2026-12-14"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from web-everything/web-everything#7851 (head 741397f88)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7851 (reviewed head `741397f8896ca6ec61897cc2e146c53233e69965`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/lib/testing-notes-manifest.mjs:43` — (failing-input, degraded) Valid Markdown fences do not protect embedded headings from splitting.
   - Scenario: Call planSplit(Buffer.from('intro\n## Real\n~~~md\n## Fenced\n~~~\n## Next\n')). It produces preamble, real, fenced, and next fragments, cutting the fenced code block between files. It should produce only preamble, real, and next, retaining the complete code block in real. Indented fences and longer backtick fences containing shorter fences also reproduce the error.
   - Class: live-reproduced (basis: Read-only Node probes against the checked-out module reproduced all three cases. The scanner only toggles fence state on three backticks at column zero; it does not track fence character, indentation, or delimiter length.)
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
