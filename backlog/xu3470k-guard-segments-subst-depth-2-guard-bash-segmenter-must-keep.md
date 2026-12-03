---
kind: task
status: open
scope: ["we:scripts/guard-bash.mjs", "we:scripts/__tests__/guard-bash.test.mjs"]
dateOpened: "2026-12-03"
tags: []
---

# GUARD-SEGMENTS-SUBST-DEPTH-2: guard-bash segmenter must keep substitution bodies and not open paren frames in ${...}

we:scripts/guard-bash.mjs parseSegments splits at ;, & and | inside <( ) and >( ), so the outer command loses its head: 'gh pr < <(printf x; printf y) create' and 'gh pr < <(:;:) merge 1 --admin' are allowed on main (pre-existing, every arm; found by the #7776 R10 review, security, deadline 2026-12-10 ET). Design with card 8490: keep each substitution body as an extra nested segment AND keep the outer segment whole so no inner command becomes invisible (coverage-only; differential vs main must show 0 main-deny to allow). Also cover the R11 break from #7776 head bf5f6a31: ${...} spans must not open ( frames; 'echo ${x:-(}; gh pr merge 1 --admin; case a in a) : };; esac' must deny; keep the test 'a pathological run of unclosed ${ stays linear'. Tests: re-add the 'printf x; printf y' rows removed from the #7776 test 'denies creation across process and named-descriptor redirects' plus the merge and push arms. Supersedes duplicate card xmuv6gj.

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
