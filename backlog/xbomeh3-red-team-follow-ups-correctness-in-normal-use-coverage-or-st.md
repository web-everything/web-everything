---
kind: story
size: 2
status: open
scope: ["we:scripts/operations/land-prevention-card.mjs", "we:scripts/lib/card-queue-check.mjs"]
dateOpened: "2027-01-02"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use, coverage-or-style, live-reproduced] from web-everything/web-everything#8367 (head 26adb92e1)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8367 (reviewed head `26adb92e1b4b5d956ef6937af8e6a87c97d55d54`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/operations/land-prevention-card.mjs:608` — (failing-input, degraded) The detached filer discards the new safe refusal reason
   - Scenario: File a story titled 'Guard the token check' with digest 'Refuse ' followed by 'ghp_' plus 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4'. The new check returns a safe explanation containing the rule and line, but the CLI reduces it to 'card-text: unclassified' and exits without printing the returned result. The detached job's log therefore omits the promised explanation. It should preserve this already-sanitized diagnostic.
   - Class: correctness-in-normal-use (basis: Executed the production CLI function in isolation with an injected response matching the new card-text failure. It exited 1 and logged only 'card-text: unclassified'; the explanatory reason remained solely in its return value. Full module execution was blocked by missing dependencies.)
   - Also class: coverage-or-style
   - Claude's re-check: demonstrated break
2. `we:scripts/lib/card-queue-check.mjs:77` — (edge-case, cosmetic) Invalid UTF-8 is attributed to the final line instead of the offending line
   - Scenario: Call cardQueueFinding with path 'we:backlog/x1abcde-token-check.md' and bytes Buffer.concat([Buffer.from([255]), Buffer.from('\nsecond line\nthird line\n')]). The invalid byte is on line 1, but the finding reports line 4. Converting the buffer to a string replaces the invalid byte before findingLine scans prefixes. The diagnostic should identify line 1 or omit an unknown line.
   - Class: live-reproduced (basis: The production credential-check branch returned unsupported-text-encoding with line 4 for these exact bytes. Unused renderer imports were replaced with fail-fast stubs because dependencies were unavailable; none was called.)
   - Also class: coverage-or-style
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
