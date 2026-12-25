---
bornAs: xowd9o9
kind: story
size: 3
parent: "4703"
status: open
scope: ["we:scripts/lib/card-batch-policy.mjs", "we:scripts/lib/card-batch-policy.json", "we:scripts/lib/__tests__/card-batch-policy.test.mjs"]
dateOpened: "2026-10-06"
tags: []
---

# Card batching policy and card-only eligibility core (prevention MVP)

Pure core for #4703 MVP. A committed policy file (precedent: we:scripts/lib/dispatch-routing-policy.json) with per-delivery-kind settings: prevention enabled, maxCards 10, maxAgeMinutes 120; filing and prepare disabled. A validator that REFUSES (returns a reason) on an unknown kind or key or a non-positive limit, never a silent default. A seal decision (count or age reached). A card-only eligibility check over the real changed-path list: only newly added regular backlog card files qualify; a modify, delete, rename, symlink, any path outside backlog (docs, config, tests, look-alike prefixes) or two versions of one card id disqualifies the whole change.

## Done when

1. **Executable** — `npx vitest run` over we:scripts/lib/__tests__/card-batch-policy.test.mjs passes (strip the `we:` prefix to execute; the file does not exist before this lands), covering every line below.
2. **Must (current defaults)** — loading with configuration omitted yields prevention `{enabled:true, maxCards:10, maxAgeMinutes:120}`, filing `{enabled:true, maxCards:10, maxAgeMinutes:60}`, and prepare `enabled:false`; all three have `highPriorityBypass:true`. Filing's original disabled default was superseded by the operator's 2026-10-10 defaults, as recorded in the defending test below.
3. **Must (refuse on error)** — an unknown delivery kind, an unknown key, a missing file, unparseable JSON, a zero, negative or non-integer limit each return `{ok:false, reason}`; no case falls back to a default silently.
4. **Must (seal boundaries)** — 9 cards at 119 min does not seal; 10 cards seals (`count`); 1 card at 120 min seals (`age`).
5. **Must (every non-card input kind disqualifies)** — the eligibility check over a `git diff --name-status`-shaped list accepts only `A` of a regular backlog card file; it refuses `M`, `D`, `R*`, `T`, mode `120000` (symlink), and any path outside the backlog directory whatever its extension (docs, config, data, tests, source, a look-alike prefix such as `backlog-tools/`, `..` tricks), and two files for the same card id.
6. **Executable** — `npm run check:standards` green.

## Build checklist

- [ ] New we:scripts/lib/card-batch-policy.json (committed defaults; precedent we:scripts/lib/dispatch-routing-policy.json).
- [ ] New we:scripts/lib/card-batch-policy.mjs: `loadCardBatchPolicy`, `validateCardBatchPolicy` (refusing, unlike the per-key fallback in we:scripts/lib/verify-settings.mjs:44), `shouldSeal({count, openedAt, now}, policy)`, `cardOnlyEligibility(nameStatusRows)`.
- [ ] Reuse `CARD_ONLY_PREFIXES` from we:scripts/ci-card-only.mjs:17; do not fork the prefix list.
- [ ] Tests first; make them fail on the missing module, then pass.

## Resolution withheld 2026-12-24 (backlog review correction)

The core and policy exist, and the named cases below defend the current filing default and invalid-object refusal. Keep this card open until named regressions also cover the original missing-file and unparseable-JSON requirements at the committed policy's module-load boundary. Those obligations are not retired by this review.

## Partial test evidence

All cases below are in `we:scripts/lib/__tests__/card-batch-policy.test.mjs`:

- Omitted configuration: `provides frozen platform defaults and a frozen kind catalog` calls `loadCardBatchPolicy()` with no argument and asserts the full policy for each kind: filing is enabled with 10 cards/60 minutes, prevention is enabled with 10/120, prepare is disabled with 10/120, and `highPriorityBypass` is true. This is the default path, independent of the explicit-enabled override case.
- Invalid-policy refusal: `refuses unknown kinds and keys, including a malformed override` requires validation to return `ok:false` with a string reason and loading to throw `/unknown/`; `refuses invalid ${name}.${key}: %s without fallback` covers both limit keys for all kinds (including zero, negative and fractional inputs), asserting the same refusal and a `TypeError` from loading. `refuses non-object complete policy %s` covers non-object input. These tests require refusal rather than a fallback policy.
- Seal boundaries: `count %s at age %s yields %s` asserts 9 cards just under 120 minutes yields `null`, 10 cards yields `count`, and reaching 120 minutes yields `age`.
- Card eligibility: `accepts regular added cards with distinct textual ids` asserts `ok:true`; `refuses status %s`, `refuses mode %s`, `refuses invalid card path %s` and `refuses duplicate id at %s` assert `ok:false` and identify the offending path/id for modified, deleted, renamed, non-regular, outside-directory and duplicate inputs.

`we:scripts/lib/card-batch-policy.mjs` reads and parses the committed JSON at module import. The cases above exercise defaults and parsed-object validation, not a missing or malformed committed policy file; that boundary still needs named refusal assertions before resolution.
