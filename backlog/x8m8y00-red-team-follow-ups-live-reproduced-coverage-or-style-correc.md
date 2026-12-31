---
kind: story
size: 2
status: open
scope: ["we:conformance-vectors/__tests__/relative-time.fixture.ts"]
dateOpened: "2026-12-30"
tags: []
---

# Red-team follow-ups [live-reproduced, coverage-or-style, correctness-in-normal-use] from web-everything/web-everything#8225 (head ca4ae891d)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8225 (reviewed head `ca4ae891d628329578049a926a328a0d2a9cd177`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:conformance-vectors/__tests__/relative-time.fixture.ts:176` — (edge-case, degraded) Malformed times crash the new reference model.
   - Scenario: Render at 2026-06-15T12:00:00Z with datetime='2026-06-15T11:60:00Z' and inside='fallback words'. readMoment returns NaN, and formatting throws RangeError instead of retaining the fallback, returning no moment, and warning under RE-1. Invalid seconds and offsets also crash. Using the same malformed value as from crashes instead of counting from now and warning under RE-6.
   - Class: live-reproduced (basis: Executed runVector in memory after erasing TypeScript annotations. Reproduced RangeError for invalid minutes, seconds, offsets, and from. This failure concerns the new test model, not a deployed browser implementation.)
   - Also class: coverage-or-style
   - Claude's re-check: demonstrated break
2. `we:conformance-vectors/__tests__/relative-time.fixture.ts:345` — (failing-input, degraded) The valid-datetime mutant contradicts the required UTC observer.
   - Scenario: The existing blank-T/colonless-offset case contains only valid zoned datetimes. The model's 'gives the time element the text as it stands' mutant preserves those strings and is required to fail moment. However, the harness contract requires the driver to return moments normalized to UTC. Preserving '2026-06-15T13:56:00+02:00' therefore produces the expected '2026-06-15T11:56:00Z'. A driver following the contract cannot reproduce this mandated mutant failure; valid equivalent datetime serialization should pass.
   - Class: correctness-in-normal-use (basis: The contradiction affects an existing vector and mandatory faulty-sample expectations. A Node probe confirmed the model marks the raw offset representation differently even though the required UTC normalization makes its observation identical to the passing model.)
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
