---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/conveyor/soak/breaks-shape.mjs", "we:scripts/conveyor/soak/__tests__/breaks-shape.test.mjs"]
dateOpened: "2026-12-04"
tags: []
---

# Prevention — Use the exact id in validateBreakShape on the registry path, and allow the 'base/case' form only… (from web-everything/web-everything#7783 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/conveyor/soak/breaks-shape.mjs:44` — Use the exact id in validateBreakShape on the registry path, and allow the '<base>/<case>' form only where defineBreakTest expands cases (for example by passing the base id explicitly). Alternatively, make loadModuleRegistry for breaks/ require `mod.id === basename(file, '.mjs')`, which a check:standards rule can also enforce. Add a named test: a registry fixture module with id 'nocode-answer-resumed-fixer/x' and a function fixPresent must fail with /grandfather/.
2. `we:scripts/conveyor/soak/breaks-shape.mjs:44` — Add a deterministic check, either in validateBreakShape itself or as a check:standards rule over breaks/*.mjs: a top-level break module's default-export id must not contain '/'. Slashed ids would then come only from the case-expansion path. Better still, give legacy mode only when the case was expanded from a registered module whose own (slash-free) id is grandfathered. Add a named test: a break-file descriptor with id `<grandfathered>/x` must be refused at directory discovery.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7783@ccf9232a476be7f1724aaa4bad305367ae9cd39d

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
