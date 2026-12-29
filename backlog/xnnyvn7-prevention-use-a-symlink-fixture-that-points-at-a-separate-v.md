---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:.github/workflows/ci-timings-refresh.yml", "we:scripts/ci/refresh-timings.mjs", "we:scripts/ci/__tests__/refresh-timings.test.mjs"]
dateOpened: "2026-12-28"
tags: []
---

# Prevention — Use a symlink fixture that points at a separate valid file outside the artifact folder, add cases… (from web-everything/web-everything#8152 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:.github/workflows/ci-timings-refresh.yml:178` — Use a symlink fixture that points at a separate valid file outside the artifact folder, add cases for a linked folder and a linked target, and require each refusal case to fail when its guard is removed. File this as a backlog item.
2. `we:.github/workflows/ci-timings-refresh.yml:180` — Pad an otherwise valid timings JSON past 1,000,000 bytes, and add an evidence-step case with an oversized `size_in_bytes`. File it with the symlink test gap.
3. `we:.github/workflows/ci-timings-refresh.yml:196` — Add a `changed integration value` case to the refusal table, and keep one case per preserved field. File it with the other workflow test gaps.
4. `we:scripts/ci/refresh-timings.mjs:88` — Add a two-run test with one complete run and one below 90%, asserting a refusal with the `in one run` reason and unchanged bytes. File as a backlog item.
5. `we:.github/workflows/ci-timings-refresh.yml:196` — Add 'changed integration value' and 'added integration entry' rows to the refusal table, and generate the preserved-field cases from the list of top-level keys other than unit so that a new map cannot be left out.
6. `we:.github/workflows/ci-timings-refresh.yml:178` — Make each refusal fixture valid except for the one property under test: link to a separate valid timings file, and pad valid JSON with whitespace past 1,000,000 bytes. Add a check that deletes each validator guard in a copy of the workflow text and requires its named case to fail.
7. `we:.github/workflows/ci-timings-refresh.yml:237` — Extend the existing PR-body test in we:ci-timings-refresh-workflow.test.mjs to require that the body names the same run count as the `--runs=` value in the measure step.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8152@6e22995488dd186d9d7017b6ec08b16f973abfae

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
