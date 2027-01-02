---
kind: story
size: 2
status: open
scope: ["we:scripts/conveyor/soak/__tests__/fixpresent-lines.test.mjs"]
dateOpened: "2027-01-02"
tags: []
---

# Red-team follow-ups [live-reproduced, coverage-or-style] from web-everything/web-everything#8403 (head bd1217676)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8403 (reviewed head `bd12176766a522ad7862ba82fe7c2b650ef030a7`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/conveyor/soak/__tests__/fixpresent-lines.test.mjs:69` — (edge-case, degraded) An existing tree object is misclassified as an unfetched commit, suppressing a Git error.
   - Scenario: In a shallow checkout with GITHUB_ACTIONS unset, use the SHA from git rev-parse HEAD^{tree} as the first revision in a fixPresent ancestry check against HEAD. merge-base exits 128 because the object is a tree. However, cat-file --batch-check reports SHA^{commit} missing with status 0, so unfetched returns true and the probe omits the failure. An existing object of the wrong type should produce a diagnostic, rather than qualify for the missing-history exception.
   - Class: live-reproduced (basis: Executed the new helper and isolated ask wrapper with real Git against this checkout's existing tree object. merge-base returned 128 with a tree-versus-commit error; unfetched returned true, and ask returned present=false, asked=false, no reads, and no error, causing the reporting predicate to omit the diagnostic.)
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
