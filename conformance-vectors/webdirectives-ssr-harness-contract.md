# Web Directives SSR conformance-vector harness contract

Pins how *any* renderer — in any language — is graded against
[`webdirectives-ssr.vectors.json`](./webdirectives-ssr.vectors.json), the language-neutral export of
[`webdirectives-ssr.vectors.ts`](./webdirectives-ssr.vectors.ts) (#2354, the foundational slice #2069's
per-language renderer sub-epics depend on). WE owns the vectors + this contract (rule #6, OK-in-WE data +
validate-script work); WE ships **no renderer** — the FUI Node renderer (#2064) is the reference oracle,
later per-language renderers (#2069) are graded the same way.

## The file

`webdirectives-ssr.vectors.json` is a generated, committed projection of the TS suite — regenerate it with
`npm run gen:webdirectives-ssr-vectors` (`scripts/gen-webdirectives-ssr-vectors.mjs`); a vitest drift test
(`__tests__/webdirectives-ssr-export.test.ts`) fails CI if the committed file and the TS source disagree, so
it can never go stale.

```json
{
  "standard": "webdirectives",
  "contract": "@webeverything/contracts/webdirectives",
  "vectors": [
    {
      "id": "webdirectives-ssr/<directive>/<case>",
      "description": "human-facing note on what the vector proves",
      "input": "the <template is=…> authoring source, as a string",
      "data": { "...": "the resolved render context — a plain JSON object" },
      "expectedHtml": "the exact HTML bytes a conformant renderer MUST emit"
    }
  ],
  "refusals": [
    {
      "id": "webdirectives-ssr/refused/<case>",
      "description": "human-facing note on what is refused",
      "input": "a template with an expression in a place that takes no value",
      "data": { "...": "data that the renderer must not need" },
      "expectedError": "UnsafeTemplateExpression"
    }
  ]
}
```

- `standard` / `contract` are corpus metadata (always `"webdirectives"` / `"@webeverything/contracts/webdirectives"`
  today — a harness reads them, it does not need to hard-code them).
- `input` is the authoring source (a `<template is="…">` directive region), never already-expanded output.
- `data` is a plain JSON value — every vector in this suite ships a JSON object (never `null`, an array, or a
  primitive) — the render context the renderer evaluates `input` against.
- `expectedHtml` is the oracle: the exact bytes a conformant renderer emits for that `(input, data)` pair.
- `refusals` are templates that a conformant renderer refuses. They are a list of their own, so that a harness
  that reads only `vectors` keeps working; such a harness has not graded the refusals, and MUST say so.

## The grading protocol (byte-for-byte)

For every vector in the array, a conformance harness MUST:

1. Invoke the candidate renderer with `input` (the directive-region source) and `data` (the render context)
   and capture its emitted output as a string. Only when the renderer does not implement the directive of the
   vector may the harness skip it, and then it MUST report the vector as skipped, never as passed.
2. Compare that output to `expectedHtml` with **strict byte/codepoint equality** — not semantic HTML
   equivalence, not a DOM diff, not whitespace-insensitive comparison. A single differing byte (including
   marker space-padding, line endings, or attribute-quote style) is a **failure**, not a near-pass.
3. Decode/encode both sides as **UTF-8**. No trimming, no normalization (NFC/NFD, case-folding, attribute
   reordering) on either side before comparing.
4. Treat every vector independently — the suite has no ordering dependency and no shared renderer state
   across vectors (each is a fresh `(input, data) → output` call).
5. Report **all** failing vector `id`s, not just the first — a harness run's result is
   `{ passed: string[], failed: { id: string, got: string, want: string }[], skipped: string[] }` or
   equivalent; a renderer is conformant for the directives it implements iff `failed` is empty and `passed` is
   not. A claim of conformance MUST name the skipped directives.

For every entry of `refusals`, the harness invokes the renderer in the same way. It passes only when the
renderer reports the error of `expectedError`, by that name and in the way of its language (thrown or
returned), and gives no output. Any output is a failure, and so is another error. The skip rule of step 1
holds here too. Refusals are reported with the vectors, by `id`.

The golden-vector comparison grades the `expectedHtml` bytes from `(input, data)` — the wire-format grammar
itself (marker space-padding, `data-key`, the `count`/`key-hash`/`condition`/`value` state-token layout) is
already baked into `expectedHtml`; a harness does not need to re-derive or separately validate it (that is
`assertSsrWireSuite`'s job on the WE/TS side, already run before this file is generated — see
`webdirectives-ssr.vectors.ts`).

## Reference: escaping of values

Every value written from `data` is escaped (except by a directive that admits markup by name, such as
`trusted:html`, and only after the check that this directive states), in text, in attribute values and in `data-key`, with exactly six
replacements, `&` first: `&` to `&amp;`, `<` to `&lt;`, `>` to `&gt;`, `"` to `&quot;`, `'` to `&#39;`, and
carriage return (U+000D) to `&#13;`. Do not normalize line endings: CRLF becomes `&#13;` followed by
the original LF (U+000A), and a literal `&#13;` in data becomes `&amp;#13;`. This preserves key identity
through HTML parsing, which would otherwise normalize raw CR and CRLF to LF. The
template's own markup is not escaped, except an option value in an open marker, which is written so that it cannot end
the comment: `webdirectives-ssr/if/marker-option-cannot-end-marker` and `webdirectives-ssr/if/marker-option-one-line`
pin its bytes, and no vector grades the client that reads it. `key-hash` is computed over the keys **before** escaping.
Projected keys must contain only Unicode scalar values and no U+0000. A renderer must report an error
before emitting a keyed region containing NUL or isolated UTF-16 surrogates, which HTML cannot preserve.
`webdirectives-ssr/for-each/values-and-keys-escaped` and `webdirectives-ssr/if/value-escaped` pin the bytes.
`webdirectives-ssr/switch/value-escaped`, `webdirectives-ssr/resource-loader/value-escaped` and
`webdirectives-ssr/defer/placeholder-value-escaped` also pin escaping in both text and attributes, including CR
and literal entity text. The suite coverage test requires an interpolated value containing all five HTML
metacharacters for every represented directive.
`webdirectives-ssr/for-each/carriage-returns-preserved` and `webdirectives-ssr/if/carriage-returns-preserved`
also pin CR, LF, CRLF and literal character-reference text in keys, text and attribute values.
The `if/value-escaped` vector also requires quotes around an initially unquoted attribute containing a
data value with spaces.

Where escaping is not enough, the vectors `webdirectives-ssr/if/address-*` pin which addresses are kept, and
`refusals` pins which templates are refused. They are examples of the rules on the Web Directives page, not all of them.
Expression-like data is literal: neither the server nor the hydrating client may parse server-emitted values
or keys as expressions. For an explicit upgrade, the limits are in "Values stay literal" on the Web Expressions page.
`webdirectives-ssr/for-each/expression-like-data`
pins literal expression delimiters in values and keys; it does not grade the client hydration implementation.

## Required implementation gates beyond the golden bytes

Harness and renderer implementations MUST also supply the following named executable tests. These are
implementation-owned gates, not assertions made by WE's golden-schema tests:

- **supported directive failures cannot be skipped**: declare `if` supported, return incorrect bytes and
  separately throw a rendering error; both runs must report the vector id as failed, never skipped.
- **an all-skipped suite is not conformant**: declare no directives supported; every id must be skipped,
  none passed, and the conformance verdict must be false.
- **conformance reports identify skipped directives**: mix a passing supported `if` vector with an
  unsupported `resource:loader` vector; report its skipped id and directive, and restrict the conformance
  claim to `if`. An unsupported directive must never be reported as passed.
- **rejects invalid projected keys before emitting keyed-region bytes**: capture every write for NUL,
  isolated high-surrogate and isolated low-surrogate keys, with a valid row before the invalid row as well
  as with the invalid row first. Assert a rendering error and zero region bytes, including opening markers.
  A string-returning renderer must throw without returning a partial region. Valid surrogate pairs remain valid.
- **escaping cannot be disabled**: run the escaping vectors through every supported renderer configuration,
  including legacy escaping or raw-output options; require identical escaped bytes, or explicit rejection
  of the prohibited configuration before rendering. An accepted configuration cannot bypass escaping.
- **unchecked markup directives escape or report unsupported**: exercise both `trusted:html` and
  `sanitize:content` with missing and failing checks. A renderer unable to perform the required check must
  emit escaped text or explicitly report the directive unsupported, never unchecked markup. If the renderer
  performs the check and the value fails it, assert rejection or escaped output, never unchecked markup.

Beside successful HTML, the vector schema encodes one refusal, `UnsafeTemplateExpression`. Expected-error vectors for
NUL and isolated-surrogate keys, which depend on the data, remain tracked as `SSR-EXPECTED-ERROR` in backlog 3534; until that extension
lands, the capture-writes gate above is still required. Running WE's schema validator alone cannot satisfy it.

## Reference: the `key-hash` algorithm

`expectedHtml` already carries the correct `key-hash` value for every non-empty keyed `for-each` vector, so
a harness never needs to compute it to grade a renderer — byte comparison against `expectedHtml` is
sufficient. It is documented here only so a renderer *implementation* (not the harness) can reproduce the
same value: `key-hash` is the lowercase, zero-padded 8-hex-digit DJB2 hash (32-bit, unsigned) of the
comma-joined projected key strings, in list order. **The hash input is UTF-16 code units, not UTF-8
bytes** — the canonical implementation is JavaScript's `String.charCodeAt`, so a non-ASCII key (any code
point above U+007F) hashes differently than a naive "hash the UTF-8 bytes" port would produce; a renderer
in another language MUST decode each key to UTF-16 code units (astral-plane characters as a surrogate
pair — two 16-bit units) before folding them into the hash, or it will silently diverge from
`expectedHtml` on any vector with a non-ASCII key. Pseudocode (language-neutral):

```
h = 5381
for each UTF-16 code unit u in utf16(comma_joined_keys):   # NOT UTF-8 bytes
    h = ((h << 5) + h) XOR u   # h * 33 XOR u
    h = h & 0xFFFFFFFF          # keep to 32 bits, unsigned
key_hash = lowercase_hex(h), left-padded with '0' to 8 digits
```

The canonical TS implementation is `djb2KeyHash` in `webdirectives-ssr.vectors.ts`, unit-tested in
`__tests__/webdirectives-ssr.vectors.test.ts`. All current golden vectors use ASCII-only keys, where UTF-16
code units and UTF-8 bytes coincide — the distinction is latent until a future vector introduces a
non-ASCII key.

## Non-goals

- This contract does not grade renderer *internals* (DOM shim vs. string concat vs. template engine) — per
  `docs/agent/platform-decisions.md#ssr-external-io-standard-renderers-conform`, only externally-observable
  output is standardized; how a renderer produces it is a conforming black box.
- This contract does not cover client hydration — only the server-emitted wire-format bytes. Hydration
  handshake vectors are a separate concern (#2063 lineage).
