---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/unknown-prefix-scan.mjs", "we:scripts/operations/dispatch-lane.mjs", "we:scripts/lib/repo-profile.mjs", "we:scripts/operations/__tests__/unknown-prefix-scan.test.mjs", "we:scripts/operations/__tests__/dispatch-lane.test.mjs", "we:scripts/lib/__tests__/repo-profile.test.mjs"]
dateOpened: "2026-12-14"
tags: []
---

# Prevention — A check:standards rule requiring a shared realpath-aware isMain helper for script entry points, p… (from web-everything/web-everything#7841 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/operations/unknown-prefix-scan.mjs:45` — A check:standards rule requiring a shared realpath-aware isMain helper for script entry points, plus one spawned-CLI test for every clearance script that asserts a non-zero exit on a dirty corpus.
2. `we:scripts/operations/unknown-prefix-scan.mjs:21` — Split on `[\s,]+` as `inferLocusFromScope` does, and add a parity test that runs every `normalizeScope` output shape, including whole-kept entries, through the scan.
3. `we:scripts/operations/dispatch-lane.mjs:1182` — Compute the admission locus from the final union scope, or add a table test that runs every locus refusal with the bad entry on a group member.
4. `we:scripts/lib/repo-profile.mjs:248` — Treat any `<head>:` that contains `/` and does not resolve to a profile as unknown, with a table test over the accepted head shapes.
5. `we:scripts/operations/unknown-prefix-scan.mjs:38` — Add a table test for zero, empty and two arguments that asserts exit 1 and `invalid-input`; a review lens requiring one test per refusal named in a doc comment covers the class.
6. `we:scripts/lib/repo-profile.mjs:248` — Add a repo-profile-locus test, plus an admission test, saying that any head containing `/` that resolveProfileKey does not resolve is reported as unknown. Or widen the grammar to `^[A-Za-z][\w-]*(?:/[\w.-]+)?$`. File this as a follow-up LS-GUARD slice card.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7841@acb66f0b3bfd21a33ca0ddf6e41089a8dc6a46f1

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
