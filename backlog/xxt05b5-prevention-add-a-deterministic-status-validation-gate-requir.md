---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/plugs.njk", "we:src/_includes/project-webbehaviors.njk", "we:src/_data/projects/webcontexts.json"]
dateOpened: "2026-12-31"
tags: []
---

# Prevention — Add a deterministic status-validation gate requiring active entries to reference real-page eviden… (from web-everything/web-everything#8238 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/plugs.njk:32` — Add a deterministic status-validation gate requiring active entries to reference real-page evidence and named implementation tests with passing results.
2. `we:src/plugs.njk:32` — Add a check:standards rule that a plug with status active must name its evidence (a real page that uses it and the implementation that passes its cases), with a named test that reddens when an active plug lacks it. This would mirror the existing warning for active blocks without implementedBy.
3. `we:src/plugs.njk:32` — Add a deterministic standards gate requiring real-page evidence and linked passing implementation cases for every active plug, with independently failing tests for each missing prerequisite.
4. `we:src/_includes/project-webbehaviors.njk:21` — Add a check:standards rule that flags authored guidance in src/_includes/** recommending a bare-hyphen behavior name (a 'not x:y' contrast, or a hyphen name in a behavior-naming context) unless it uses the enh-* prefix. Also add a review prompt: page text that changes a naming convention must cite the decision that supersedes it.
5. `we:src/plugs.njk:32` — Add a check:standards rule: a plug with status `active` must point to a conformance case set and a passing implementation (or a recorded real-page adoption). Fail otherwise.
6. `we:src/_data/projects/webcontexts.json:9` — Add a check:standards rule that resolves tierEvidence paths against the sibling FUI checkout (when present) and warns on missing paths. Also require a protocol-specific symbol (for example a context consume call) in the cited file.
7. `we:src/plugs.njk:30` — Review-lens note: lifecycle wording on index pages should be scoped to the statuses it describes. Not worth a gate.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8238@c55f0c1262695937e7c4589ffaac845689bff460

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
