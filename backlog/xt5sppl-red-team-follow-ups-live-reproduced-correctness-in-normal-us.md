---
kind: story
size: 2
status: open
scope: ["we:scripts/lib/card-queue-check.mjs", "we:scripts/operations/land-prevention-card.mjs"]
dateOpened: "2027-01-02"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from web-everything/web-everything#8367 (head a3e8ce9ea)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8367 (reviewed head `a3e8ce9ea986d72a2031b78b178dc94b0d994f32`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/lib/card-queue-check.mjs:43` — (failing-input, degraded) Invalid UTF-8 is reported on the wrong line
   - Scenario: Pass we:backlog/9999-token-example.md with bytes Buffer.concat([Buffer.from([0xff]), Buffer.from('\nClean second line\nClean third line\n')]). The invalid byte is on line 1, but cardQueueFinding reports unsupported-text-encoding on line 4, which is empty. String(content) replaces the invalid byte before findingLine re-encodes its prefixes, so none reproduces the encoding failure and the search returns EOF. Preserve the original bytes when locating encoding errors so this input reports line 1.
   - Class: live-reproduced (basis: A read-only in-memory probe evaluated the checked-in helper bodies with the production credential scanner and observed line 4 for this input. Decision rendering was not exercised.)
   - Also class: correctness-in-normal-use
   - Claude's re-check: demonstrated break
2. `we:scripts/operations/land-prevention-card.mjs:608` — (edge-case, degraded) Prevention-card jobs discard the actionable refusal reason
   - Scenario: File a story titled 'Guard the token check', size 3, scope we:scripts/a.mjs, with digest 'Refuse ' followed by ghp_ and twenty a characters. The new check correctly returns a safe reason identifying a GitHub token on line 12, but fail logs only 'FAILED at card-text — unclassified'. The CLI failure handler also applies failureKind and returns before printing the result, so the process log never exposes the line, rule, or suggested correction. Surface the already-sanitized card-text reason so operators can diagnose the rejection.
   - Class: live-reproduced (basis: A read-only probe evaluated the checked-in landPreventionCard body with its queueStopReason helper and production credential scanner. It returned the detailed reason while emitting only the unclassified log. The CLI handler likewise reduces this reason through failureKind.)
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
