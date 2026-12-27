---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/merge-ai-prs.mjs", "we:scripts/lib/merge-gate-ci.mjs", "we:scripts/__tests__/merge-ai-prs-net-diff-computation.test.mjs", "we:scripts/__tests__/merge-ai-prs.test.mjs", "we:scripts/lib/__tests__/merge-gate-ci.test.mjs"]
dateOpened: "2026-12-26"
tags: []
---

# Prevention — Add a deterministic test named 'uses a 64 MiB buffer by default' in we:scripts/__tests__/merge-ai… (from web-everything/web-everything#8117 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/merge-ai-prs.mjs:4121` — Add a deterministic test named 'uses a 64 MiB buffer by default' in we:scripts/__tests__/merge-ai-prs-net-diff-computation.test.mjs that calls netDiffExecIn without an override and asserts the maxBuffer passed to execFileSync equals 64 * 1024 * 1024; include it in the normal test gate.
2. `we:scripts/merge-ai-prs.mjs:6840` — Make the shared fake git port throw ENOBUFS when stdout exceeds the caller's maxBuffer (default 1 MiB). Every whole-pass test then enforces the real limit.
3. `we:scripts/merge-ai-prs.mjs:4132` — Add a case to 'is held from the first byte above what the review reads' with `labels: []` and a one-line docs diff above the limit, expecting park, review:human and humanRequired true.
4. `we:scripts/lib/merge-gate-ci.mjs:199` — Move the hold into one shared scoring helper used by both the drain and merge-gate-ci, and add a parity test that feeds both an accepted diff over 1 MB and expects the same decision.
5. `we:scripts/merge-ai-prs.mjs:4121` — Add a scoring time-budget test on a synthetic diff of about 2,000 files and 16 MiB, or skip hunk-level scoring once a diff is above REVIEWABLE_DIFF_BYTES, since it is held for a person anyway.
6. `we:scripts/__tests__/merge-ai-prs-net-diff-computation.test.mjs:83` — Add a deterministic regression test asserting that netDiffExecIn(cwd), without an explicit limit, passes maxBuffer equal to 64 * 1024 * 1024 to execFileSync.
7. `we:scripts/__tests__/merge-ai-prs-net-diff-computation.test.mjs:84` — Add a deterministic test asserting that netDiffExecIn(cwd) passes maxBuffer equal to 64 * 1024 * 1024 to execFileSync, alongside the existing real-repository overflow test.
8. `we:scripts/merge-ai-prs.mjs:4123` — Add a deterministic caller-level regression test that supplies an oversized diff to the review reader and asserts its existing unread-result behavior while the drain reads that same diff successfully.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8117@ec72d1f9cc8da7c1a6187d4cb42ce0aca11bde3b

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
