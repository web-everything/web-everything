---
kind: story
size: 2
status: open
scope: ["we:scripts/lib/review-red-team-on-skip.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use] from web-everything/web-everything#8009 (head baa568b05)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8009 (reviewed head `baa568b059a387af6d7614dbd02d9eb9be2fa60f`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/lib/review-red-team-on-skip.mjs:930` — (edge-case, degraded) A stored seal prevents recovery of a dead clearance publication-resume job.
   - Scenario: Clear an exact-head needs-human review, complete its red-team seat, and fail result-comment publication. The finished pass retains sealedBreaks, including an empty array for a clean result. Start its publication resume, then terminate that job after queued admission. With the clearance still valid, a completed seat, and a proven-dead owner, readSeal returns a non-null object. This branch consequently omits operatorClearedHead, so recovery returns 'newest review does not owe a pass' and escalates instead of resuming publication. Subsequent ticks remain stuck. It should resume the existing compl
   - Class: correctness-in-normal-use (basis: Failed publication followed by an interrupted resume requires no concurrent writer or attacker. The status writer preserves seals across queued rewrites, and the separate publisher requires finished status. An isolated in-memory probe of the actual recovery function confirmed that withholding this flag produces skip, while supplying it produces resume. Full integration tests were unavailable because checkout dependencies are missing.)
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
