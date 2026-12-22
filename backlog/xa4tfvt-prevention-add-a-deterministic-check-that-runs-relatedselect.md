---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/repo-scan-tests.mjs", "we:scripts/lib/__tests__/repo-scan-tests.test.mjs"]
dateOpened: "2026-12-22"
tags: []
---

# Prevention — Add a deterministic check that runs relatedSelection with the committed we:verify-settings.json o… (from web-everything/web-everything#7923 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/repo-scan-tests.mjs:271` — Add a deterministic check that runs `relatedSelection` with the committed we:verify-settings.json over the real tracked graph for each dependency promised by a selection-based deferral, and fails if the deferred test is missing. For this hub, either add the test to alwaysRunTests or state in the reason that we:check-standards-rules.mjs changes are left to CI.
2. `we:scripts/lib/repo-scan-tests.mjs:266` — Extend 'deferred entries name real tests and carry a reason' so that any reason claiming related or dependency selection must quote a test title that exists in the named file. Bring the existing entries into line or grandfather them explicitly.
3. `we:scripts/lib/repo-scan-tests.mjs:266` — Extend the 'deferred entries name real tests and carry a reason' test in we:scripts/__tests__/repo-scan-tests.test.mjs: when a reason claims dependency selection, require a cited test name that exists in the named file, with the existing uncited entries grandfathered in an explicit shrinking list.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7923@19dc02b7710ef142ffe3a66114c0d31597eef1b1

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
