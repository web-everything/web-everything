---
kind: story
size: 2
status: open
scope: ["we:src/plateau/data/data.css"]
dateOpened: "2027-01-01"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use] from plateauapp/plateau-app#442 (head eaf19ffab)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#442 (reviewed head `eaf19ffab6cdf3ff2904b1d9bf02f48ac20120be`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/plateau/data/data.css:163` — (failing-input, cosmetic) Linked figures lose the new small-mark styling
   - Scenario: At desktop width, render Sessions with a partial reading containing one working session. tiles creates the “at least” mark directly inside .pl-num, but openTiles calls openName, which wraps those contents in a link. The resulting .pl-num &gt; a &gt; small.pl-fig-mark matches neither new direct-child selector. The mark therefore misses the intended 13px normal-weight styling and the figure misses white-space: nowrap. Both rules should also apply after count links are added.
   - Class: correctness-in-normal-use (basis: Confirmed by tracing tiles through rightNow, openTiles, and openName. Positive session counts normally receive this link wrapper. The added test checks tiles without wrapping; browser rendering was not run because dependencies are absent.)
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
