---
kind: story
size: 3
status: open
scope: ["we:backlog/1245-reference-runtime-blocks-router-navigation-are-duplicated-an.md", "we:backlog/312-module-as-a-service-production-runtime-delivery-compiled-js-.md", "we:backlog/3523-coverage-deleted-by-the-we-is-contract-only-migration-was-ne.md", "we:blocks/renderers/jsx/directives.ts", "we:blocks/resource-loader/ResourceLoader.ts", "we:blocks/resource-loader/index.ts", "we:blocks/resource-loader/traits/withIndeterminate.ts", "we:blocks/resource-loader/traits/withReplacement.ts", "we:blocks/resource-loader/traits/withSoftBlocking.ts", "we:blocks/resource-loader/types.ts", "we:blocks/stepper/StepperBehavior.ts", "we:blocks/stepper/contract.ts", "we:docs/agent/architecture.md", "we:scripts/ci/removed-tests.json"]
dateOpened: "2026-12-25"
tags: []
---

# Split PR lane/we-1245-last-duplicates into focused changes

size-split-key:52017c7dd8f6fa4f3797ccdfc5df907d685f15e09911023cd83d4a62228898ad. Plan follow-up splits for PR lane/we-1245-last-duplicates. File groups: we:backlog/1245-reference-runtime-blocks-router-navigation-are-duplicated-an.md: 15; we:backlog/312-module-as-a-service-production-runtime-delivery-compiled-js-.md: 7; we:backlog/3523-coverage-deleted-by-the-we-is-contract-only-migration-was-ne.md: 17; we:blocks/renderers: 2; we:blocks/resource-loader: 784; we:blocks/stepper: 116; we:docs/agent: 2; we:scripts/ci: 27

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
