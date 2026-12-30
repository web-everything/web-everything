---
kind: story
size: 2
status: open
scope: ["we:conformance-vectors/press-area.vectors.ts"]
dateOpened: "2026-12-30"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use] from web-everything/web-everything#8229 (head 12fe61872)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8229 (reviewed head `12fe61872583d03013425a5d2ca36b3e5c64c549`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:conformance-vectors/press-area.vectors.ts:297` — (failing-input, degraded) The warning cases assume a glyph width that the harness contract does not require.
   - Scenario: Run less-than-twenty-four-wide with permitted font metrics: a 24px line box, '14' measuring 22px wide, and '7' measuring 11px wide. With the specified 6px gap, PA-3 and PA-5 leave areas 25px and 30.5px wide, both 44px high. Neither requires a PA-4 warning, so a conforming implementation returns reports: [] and fails the vector's mandatory warning expectation. The shared setup also affects numbers-in-a-line-are-a-note and told-once-after-changes. Constrain the word measurements or construct spacing that guarantees an area below 24px.
   - Class: correctness-in-normal-use (basis: The harness contract constrains line height to 20–24px but does not constrain glyph widths. A read-only geometry probe confirmed widths of 25px and 30.5px for these permitted measurements. This is a deterministic contract counterexample, not a browser reproduction.)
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
