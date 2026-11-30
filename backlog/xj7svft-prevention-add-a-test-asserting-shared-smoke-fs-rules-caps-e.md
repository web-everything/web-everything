---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/shared-smoke-identity.mjs", "we:scripts/lib/__tests__/shared-smoke-identity.test.mjs"]
dateOpened: "2026-11-30"
tags: []
---

# Prevention — Add a test asserting SHARED_SMOKE_FS_RULES.caps equals the prep literals, and require every spec-… (from web-everything/web-everything#7703 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/shared-smoke-identity.mjs:25` — Add a test asserting SHARED_SMOKE_FS_RULES.caps equals the prep literals, and require every spec-stated constant to have an equality assertion (file as backlog).
2. `we:scripts/lib/shared-smoke-identity.mjs:199` — One named refusal test per clause of each frozen-table row (store-package-mismatch, snapshot-package-missing); add a table-row-to-test mapping check to build verification (file).
3. `we:scripts/lib/shared-smoke-identity.mjs:231` — A check:standards rule requiring a shared realpath-aware isMain helper in place of raw pathToFileURL(process.argv[1]) comparisons, plus one spawned-CLI test through a symlinked path (file).
4. `we:scripts/lib/shared-smoke-identity.mjs:208` — A table-driven phase D test over all three roots that swaps in a real replacement directory (file).
5. `we:scripts/lib/shared-smoke-identity.mjs:139` — A test that freezes the directory's lstat through the injected port and expects changed-during-walk (file).
6. `we:scripts/lib/shared-smoke-identity.mjs:215` — A table-driven test of (phase, port method, errno) to expected reason (file).
7. `we:scripts/lib/__tests__/shared-smoke-identity.test.mjs` — Port-spy assertions on open flags and call order, plus a special-bits test on the store directory; a mutation run over guard lines in build verification (file).
8. `we:scripts/lib/__tests__/shared-smoke-identity.test.mjs` — A PR-open gate that refuses a body lacking an output block for each LIVE proof id named in the prep's Acceptance (file).
9. `we:scripts/lib/shared-smoke-identity.mjs:1` — Add a check:standards rule or a vitest guard that greps non-test sources for imports of we:scripts/lib/shared-smoke-identity.mjs and fails unless the importer is on an explicit allowlist, which starts empty. The wiring slice then has to change the allowlist on purpose.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7703@b2d97b98ac86142c8ad3e31e35937e4120441e8e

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
