---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/testing-notes-manifest.mjs", "we:scripts/__tests__/testing-notes-manifest.test.mjs", "we:scripts/lib/__tests__/testing-notes-manifest.test.mjs"]
dateOpened: "2026-12-14"
tags: []
---

# Prevention — Add a CLI test that materializes to a not-yet-existing path inside the repo and expects a 'destin… (from web-everything/web-everything#7851 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/testing-notes-manifest.mjs:117` — Add a CLI test that materializes to a not-yet-existing path inside the repo and expects a 'destination' refusal with nothing created; more generally, every injectable default on a guard gets one test that omits the injection.
2. `we:scripts/lib/testing-notes-manifest.mjs:118` — Add a test calling materialize with mismatched bytes and an invalid manifest, asserting the error code and that the destination does not exist.
3. `we:scripts/lib/testing-notes-manifest.mjs:32` — Add one test that runs planSplit and CLI plan without a bound on more than 140 lines and asserts maxLines and the largest batch are 140.
4. `we:scripts/lib/testing-notes-manifest.mjs:106` — Add a symlinked-fragment refusal case, or a mutation check requiring each refuse() call site to have a test that reddens.
5. `we:scripts/lib/testing-notes-manifest.mjs:122` — Compare with realpathSync.native or by device and inode up the ancestor chain, with a case-variant test on case-insensitive filesystems.
6. `we:scripts/lib/testing-notes-manifest.mjs:119` — Add a check:standards rule that flags fs.realpathSync (non-.native) results used in startsWith or === containment checks in scripts/lib. Also add a shared, tested isInside(path, root) helper built on realpathSync.native, plus a test that feeds it a case-variant path on darwin.
7. `we:scripts/__tests__/testing-notes-manifest.test.mjs:127` — Refusal tests should assert the specific detail, not just the shared code: give the name check its own code or match the message, and recompute batches in the fixture. More generally, add a mutation-testing gate (for example Stryker) for scripts/lib modules that write files, so guards that no test depends on show up.
8. `we:scripts/lib/testing-notes-manifest.mjs:115` — Add a CLI-level test that runs `materialize <src> <real-repo>/scratch-xyz` with no override and asserts exit 1, stderr 'destination', and that the path does not exist. As a review lens, any injectable security default should have one test that leaves it uninjected.
9. `we:scripts/lib/testing-notes-manifest.mjs:108` — Same mutation-testing gate as above for file-writing scripts/lib modules. Cheaper option: a check:standards rule that each refuse(...) call site in scripts/lib has a matching test triggering that call site's specific detail.
10. `we:scripts/lib/testing-notes-manifest.mjs:115` — Add a deterministic regression test exercising the default repositoryRoot and asserting rejection before output creation.
11. `we:scripts/lib/testing-notes-manifest.mjs:21` — Add an exact expected-batches assertion to the existing deterministic test, including fragments that fit together exactly.
12. `we:scripts/lib/testing-notes-manifest.mjs:43` — Add a deterministic regression test in we:scripts/__tests__/testing-notes-manifest.test.mjs asserting that shorter delimiter runs inside a longer fence do not create heading boundaries.
13. `we:scripts/__tests__/testing-notes-manifest.test.mjs:133` — Add a deterministic default-argument regression test alongside the injected-root test, asserting the destination error and absence of created output.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7851@741397f8896ca6ec61897cc2e146c53233e69965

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
