# Hold origin contract — S0

S0 records origin metadata only. No gate, hold, clearance, merge or label decision reads it.

**S0-R1 Vocabulary (`scripts/lib/hold-reasons.mjs`, new, pure, no imports from the ledger).**
- Export `ORIGIN_REASON_CODES = Object.freeze(['unknown-origin'])`. The class of `unknown-origin` is `unknown`, and it means the cause cannot be reliably established. No producer cause is invented.
- Export `ORIGIN_HOLD_LABEL = 'review:human'`.
- Export `originCodesValid(v)`. It is true only for a non-empty array of strings, each in the vocabulary, strictly ascending. Strictly ascending implies sorted and deduplicated.
- Export `originFieldErrors(raw)`. It returns `[]` when `originReasonCodes` is not an own key of `raw`. It returns a "forbidden" error when the key is present on anything other than `type === 'label-input' && label === 'review:human' && change === 'added'`. It returns a "bad" error when the key is present on such a row and `originCodesValid` is false.
- Nothing is ever normalized. `null`, a string, an object, a number, a boolean, an unsorted array, an empty array, duplicates, non-strings and unknown codes are all errors.

**S0-R2 Strict on ledger writes.** The ledger entry points below refuse before field selection or persistence, and only on the `originReasonCodes` key. No other key or extra-argument behavior changes. The low-level `enqueueOutboxEntry` publication API is explicitly outside this guarantee: it accepts supplied bytes and validates them independently; it is not a strict ledger write entry point.
- `buildLedgerEvent` (`scripts/lib/verdict-ledger.mjs:659`) runs `originFieldErrors` before building the candidate, preserving whether `originReasonCodes` is an own key of the argument payload; do not construct it unconditionally. An absent key remains absent, explicit `undefined` fails, and existing origin-free calls succeed. Today it selects only declared fields (`:669-681`), so without this check an undeclared field would be dropped silently. On a valid row it carries the array into the candidate. On an error it throws `TypeError`, the existing programming-error contract.
- `serializeLedgerEvent` (`:750`, non-verdict branch) refuses with `ok:false` on an origin error.
- `buildVerdictRecord` (`:368`) gains a rest parameter. If the rest contains `originReasonCodes`, it throws.
- `serializeVerdictRecord` (`:494`) refuses with `ok:false` when the raw object has the key. This matters because it serializes the raw object (`:498-499`), so the field would otherwise reach the bytes.
- `checkLedgerAppendRows` (`:779-799`) is shared by every store adapter and calls `serializeLedgerEvent`. The home, Git and outbox store appends therefore refuse an invalid row, and nothing is written through those adapters. Direct `enqueueOutboxEntry` calls bypass this check: `scripts/lib/verdict-ledger-outbox-spool.mjs:148-161` validates supplied bytes using `validateEntry`, whose ID check at `:213` does not enforce origin validation. Malformed origin metadata can therefore be published through that low-level API. A guard for it is Later work; tolerant reads remain unchanged.

**S0-R3 Read tolerance is unchanged (the read-acceptance invariant).** For every input text, `parseLedgerEvents` (`:807-817`) and `parseVerdictLog` (`:509-520`) accept exactly the same set of lines as they did at Base. Each accepted line keeps the same event ID and the same normalized payload. The single exception is that a valid origin array on a `review:human` `added` label-input row is now kept.
- `validateLedgerEvent` (`:694`) never marks a row invalid because of `originReasonCodes`. After it builds the record, it copies the array only when `originFieldErrors(raw)` is empty and the key is present.
- In every other case the key is left off. Today the validator already drops every undeclared payload key (`:722-742`), so a malformed origin, or an origin on a removal, another label, a verdict or another event type, is still dropped exactly as now.
- The row itself is never dropped, so a human hold that carries malformed origin metadata still holds.
- The doc comments at `:502-503` and `:804-806` gain one sentence: origin metadata never affects whether a line is accepted.

**S0-R4 Identity is unchanged.** `ledgerEventId` (`:761-773`) removes `originReasonCodes` from the canonical record alongside `id` and `unlocked`, before key-sorting and hashing.
- An explicit `id` is still returned unchanged.
- An idless legacy row, and the same row replayed with explicit `["unknown-origin"]`, hash to the same ID.
- Home-append deduplication (`:1628-1629`), Git-append deduplication (`scripts/lib/verdict-ledger-io.mjs:209`) and outbox validation (`scripts/lib/verdict-ledger-outbox-spool.mjs:213`) all call `ledgerEventId`, so they inherit this without code changes.
- Accepted consequence: origin is not integrity-protected by the event ID. A row whose origin was altered keeps its ID. This is acceptable in S0 because nothing reads origin for a decision. Later work S2 must add integrity before origin informs a gate.

**S0-R5 Mirror stamping (`scripts/conveyor/pr-label-mirror.mjs`).**
- In `planLabelInputRows`, the `buildLedgerEvent` call (`:189-190`) adds `originReasonCodes: ['unknown-origin']` exactly when `it.label === 'review:human' && it.change === 'added'`. This applies whatever the actor is: hand, bot or missing.
- Removals and the other `HOLD_LABELS` (`scripts/lib/pr-state/holds/label-input.mjs:4`) get no field.
- The filtering of self, stale, duplicate and already-cleared events (`:164-188`) is unchanged.
- The source pins `items.unshift(` and `clearanceBaseline` stay present (`scripts/conveyor/soak/breaks/label-mirror-delayed-input.mjs:12-13`). The exact-source guard (`scripts/conveyor/__tests__/pr-label-mirror.test.mjs:59-67`) keeps `// ---- APPLY MODE`, prohibits `setLabels`, `ensureLabel`, `createGhProvider`, `--add-label`, `--remove-label`, `pr edit`, `pr comment`, `writeRun`, `execFileSync`, and `addLabel` before that marker, prohibits `--remove-label`, `pr comment`, `writeRun`, and `execFileSync` throughout, and requires the sole removal expression `remove: [RULING_NEEDED_LABEL]`. Its registry mirror (`scripts/lib/repo-scan-tests.mjs:122-126`; `scripts/__tests__/repo-scan-tests.test.mjs:82`) remains unchanged. All these pins remain unchanged; any intentionally changed mirror must enter Scope and be updated in the same change.

**S0-R6 Mirror JSON output.**
- Each `rowsAppended` entry for a `review:human` `added` row (`:268`) keeps its existing keys `pr`, `label`, `change`, `sender` and `at`. It adds `repo`, `timelineEventId` (the row's `timelineId`, or `null`), `ledgerEventId` (the value of `ledgerEventId(row)`, equal to the persisted `id`) and `originReasonCodes`.
- No other entry changes.
- `labelsAdded`, the human rendering (`:63-66`), the failure entries and the per-candidate `continue` on failure (`:249-283`) are unchanged.

## Reading and forward rules

An absent origin on a `review:human` `added` row means `["unknown-origin"]`.

No future consumer may treat `unknown-origin` as weaker than any known code.
Because of this rule, dropping a malformed origin on read can only make a later
outcome stricter, never weaker.

Vocabulary growth, restoration-side origins, other producers and strict reads
each require separate prep. Origin is not integrity-protected by the event ID;
S2 must add integrity before origin informs a gate.
