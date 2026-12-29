---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/_includes/block-descriptions/view-switcher.njk", "we:conformance-vectors/view-switcher.vectors.ts", "we:src/_includes/block-descriptions/record-story.njk", "we:conformance-vectors/record-story.vectors.ts", "we:src/_includes/block-descriptions/dialog.njk", "we:conformance-vectors/__tests__/view-switcher.vectors.test.ts", "we:conformance-vectors/__tests__/view-switcher.vectors.test.mjs", "we:conformance-vectors/__tests__/record-story.vectors.test.mjs"]
dateOpened: "2026-12-28"
tags: []
---

# Prevention — Add disconnect and empty-focus vectors to the existing CI suite, with faulty samples that retain… (from web-everything/web-everything#8153 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/_includes/block-descriptions/view-switcher.njk:17` — Add disconnect and empty-focus vectors to the existing CI suite, with faulty samples that retain state, emit on removal or throw on empty focus.
2. `we:conformance-vectors/view-switcher.vectors.ts:240` — Assert the selected notice identities alongside counts and add a chooses-the-last-notice faulty sample to the existing CI gate.
3. `we:src/_includes/block-descriptions/record-story.njk:28` — Add the leading-entry vector and a faulty sample that omits the first-day fallback to the existing CI suite.
4. `we:conformance-vectors/record-story.vectors.ts:158` — Add a CI vector and faulty sample that removes only unreadable-end suppression, ensuring shared-guard coverage cannot substitute for both inputs.
5. `we:src/_includes/block-descriptions/dialog.njk:34` — Add or identify a browser integration test using the real custom Button inside a Dialog form and run it in CI.
6. `we:conformance-vectors/record-story.vectors.ts:80` — A deterministic suite check: every vector whose rows have an absence entry with reason hidden beside a given value must list that value under `nowhere` (or an equal key that covers names and attributes). For this case, add `nowhere: ['Try 2']` and a hidden title together with an action.
7. `we:conformance-vectors/view-switcher.vectors.ts:233` — A gate over `conformanceSuites`: each suite whose part draws given text must have at least one vector with markup in that text and a `noElement` key, or a written exemption in its contract. Also refer to RV-10 in VS-4 and VS-7.
8. `we:conformance-vectors/record-story.vectors.ts:283` — The same gate as for the view switcher: a suite whose part draws given text needs a vector with markup and `noElement`, or a named exemption. Here one `host-text-is-never-markup` case with markup in `label`, `who`, `title` and `empty`.
9. `we:conformance-vectors/view-switcher.vectors.ts:165` — Say in VS-7 that a hidden view asks for no attention, and add one case with a hidden view that has a notice. A check that every 'not graded' entry about hidden content names a follow-up card would catch the class.
10. `we:conformance-vectors/__tests__/view-switcher.vectors.test.ts:45` — Generate the exhaustive matrix and enforce freshness deterministically, while maintaining only intentional fault-to-case witnesses by hand.
11. `we:conformance-vectors/view-switcher.vectors.ts` — Add the identity assertions and a last-notice-first faulty sample to the existing deterministic sample-coverage gate.
12. `we:src/_includes/block-descriptions/view-switcher.njk:17` — Add the lifecycle case and require a machine-checked mapping from each behavioral guarantee to a named case and its assertions.
13. `we:conformance-vectors/view-switcher.vectors.ts` — Add a last-notice-first faulty sample and identity assertions to the existing case, enforced by the faulty-sample test.
14. `we:conformance-vectors/record-story.vectors.ts` — Parameterize the gap-suppression case over hidden, malformed, and before-start ends, and add an unreadable-end fallback faulty sample.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8153@d02cd34e022378e5365a05f406312fe660faff0e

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
