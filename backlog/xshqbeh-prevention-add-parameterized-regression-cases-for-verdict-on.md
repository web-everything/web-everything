---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/review-job.mjs", "we:scripts/lib/red-team-gate.mjs", "we:scripts/review-set-label.mjs", "we:scripts/operations/__tests__/review-job.test.mjs", "we:scripts/lib/__tests__/red-team-gate.test.mjs", "we:scripts/__tests__/review-set-label.test.mjs"]
dateOpened: "2027-01-02"
tags: []
---

# Prevention — Add parameterized regression cases for verdict-only and findings-only replacements, each assertin… (from web-everything/web-everything#8397 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/operations/review-job.mjs:375` — Add parameterized regression cases for verdict-only and findings-only replacements, each asserting red-team-not-owed and no runRedTeam invocation.
2. `we:scripts/operations/review-job.mjs:376` — Make the test an it.each over {verdict changed, findings changed} and {planning read, admission guard}. For the class: a mutation check on changed guard lines that fails when removing one compared field reddens no named test.
3. `we:scripts/lib/red-team-gate.mjs:824` — Run the existing damaged-field and repeated-field cases in we:red-team-gate.test.mjs over both field names with it.each. For the class: a mutation check on changed guard lines in the gate files.
4. `we:scripts/review-set-label.mjs:2433` — Share one arrivals table between both clearance paths, so each arrival is tested on each path. For the class: a mutation check on changed guard lines.
5. `we:scripts/lib/red-team-gate.mjs:886` — File a card to refuse clearances without the digest once the PRs cleared before this merge have landed, with a test that turns the present 'as before' case round.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8397@65a4899eefc919c99737237c1575b85e36faeac9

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
