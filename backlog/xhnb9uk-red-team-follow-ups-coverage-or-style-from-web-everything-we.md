---
kind: story
size: 2
status: open
scope: ["we:conformance-vectors/__tests__/record-story.fixture.ts"]
dateOpened: "2026-12-28"
tags: []
---

# Red-team follow-ups [coverage-or-style] from web-everything/web-everything#8153 (head d02cd34e0)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8153 (reviewed head `d02cd34e022378e5365a05f406312fe660faff0e`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:conformance-vectors/__tests__/record-story.fixture.ts` — (failing-input, degraded) The conformance model exposes values marked with hidden: true.
   - Scenario: Render a row with at="2026-03-02T09:00:00Z", who="Ada Kerr", and properties.absence={at:{hidden:true},who:{hidden:true}}. A Node probe returned the readable timestamp, its machine-readable value and Ada Kerr. RV-1, inherited through RO-10, explicitly accepts hidden:true and requires those values to be hidden. The supplied cases exercise only reason:"hidden", so this incorrect model passes them.
   - Class: coverage-or-style (basis: Reproduced directly against the new test fixture. This establishes a conformance-model and vector coverage defect; runtime disclosure was not tested.)
   - Claude's re-check: demonstrated break
2. `we:conformance-vectors/__tests__/record-story.fixture.ts` — (edge-case, degraded) Date-only intervals bypass end validation and duration reporting.
   - Scenario: Render a row with at="2026-03-04" and until="2026-03-02". The model returns ends={} and accepts the reversed interval, although RO-2 requires an end before its start to be unreadable. With at="2026-03-02" and until="2026-03-04", it returns took={} instead of reporting the duration. RO-2 explicitly permits date-only values for both attributes; the supplied interval cases use timestamps exclusively.
   - Class: coverage-or-style (basis: Both outputs were reproduced with read-only Node probes of the new fixture. The defect concerns supported date-only inputs missing from the conformance cases and their model.)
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
