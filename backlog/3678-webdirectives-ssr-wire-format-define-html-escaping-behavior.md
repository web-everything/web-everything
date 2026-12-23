---
bornAs: xfuqyxi
kind: decision
status: resolved
scope: ["we:conformance-vectors/webdirectives-ssr.vectors.json", "we:src/_includes/project-webdirectives.njk", "we:src/_includes/project-webexpressions.njk", "frontierui:plugs/webdirectives/ssr/"]
dateOpened: "2026-09-07"
dateStarted: "2026-12-22"
dateResolved: "2026-12-22"
graduatedTo: none
codifiedIn: "docs/agent/platform-decisions.md#ssr-external-io-standard-renderers-conform"
tags: []
---

# webdirectives-ssr wire format: define HTML-escaping behavior for {{path}} interpolation

Every native SSR renderer built against we:src/_includes/project-webdirectives.njk#ssr-wire-format (frontierui:plugs/webdirectives/ssr/nodeReferenceRenderer.ts and its JVM/.NET/Go ports, #2368/#2383/#2755) interpolates {{path}} mustache values into the emitted HTML with no HTML-escaping of <, >, &, " — discovered as a #2755 convergence finding. No we:conformance-vectors/webdirectives-ssr.vectors.json vector exercises an HTML-metacharacter-bearing interpolated value, so no renderer is graded on escaping either way, and every per-language port has independently inherited the reference renderer's unescaped semantics (a stored/reflected XSS sink if render data ever carries attacker-influenced text). Decide whether interpolation should escape HTML metacharacters (and in which contexts — text vs. attribute position), then add a conformance vector exercising the ratified behavior so every language twin is graded on it deterministically. A policy/contract call, not a per-renderer code fix.

## Done when

- The fork is ruled and the ruling codified (statute or `we:docs/agent/*.md`, per the resolve gate for a
  `kind: decision`): does `{{path}}` interpolation escape HTML metacharacters, and if so, in which
  contexts (text vs. attribute position)?
- A conformance vector in `we:conformance-vectors/webdirectives-ssr.vectors.json` exercises an
  HTML-metacharacter-bearing (`<`, `>`, `&`, `"`) interpolated value and pins the ratified `expectedHtml`.
- Every language twin graded against that vector (Node reference, JVM #2368, .NET #2383, Go #2755, and any
  later port) either already conforms or gets a follow-up build item to conform — filed here, not
  half-done in this decision's own diff.

## Open renderer rollout tasks (PR 7929)

**Landing dependency:** the review ran Frontier UI Node reference revision `51999b9` and reported failures
for `for-each/carriage-returns-preserved` and `if/carriage-returns-preserved`. Its five-character escaping
does not implement CR as `&#13;`. Frontier UI CI consumes WE main unpinned, so landing the CR vectors before
the renderer fixes will block Frontier UI PRs. The native renderers were not executed by that review or this
repair. A future main run is not evidence of conformance. Land the compatible Frontier UI changes first;
they can pass the previous vectors, which contain no CR.

Each task below requires the full proposed JSON suite for every supported directive, reports skipped
directives honestly, and records the passing revision before this rollout is considered complete:

- [ ] **FUI-SSR-NODE-CR**: update `frontierui:plugs/webdirectives/ssr/nodeReferenceRenderer.ts` to preserve CR in
  values and keys as `&#13;`, hash original keys, reject NUL/isolated-surrogate keys before any region write,
  and keep expression-like data literal. Reproduce the two reported failures and grade all new vectors.
- [ ] **FUI-SSR-GO-ESCAPING**: audit the Go renderer (#2755), fix any six-character escaping or invalid-key
  rejection gap, and run the same suite and implementation gates; conformance is currently unverified.
- [ ] **FUI-SSR-RUST-ESCAPING**: audit the Rust renderer (#2756), fix any escaping or invalid-key rejection
  gap, and run the same suite and implementation gates; conformance is currently unverified.
- [ ] **FUI-SSR-PHP-ESCAPING**: audit the PHP renderer, fix any escaping or invalid-key rejection gap,
  and run the same suite and implementation gates; conformance is currently unverified.
- [ ] **FUI-SSR-JVM-ESCAPING**: audit the JVM renderer (#2368), fix any escaping or invalid-key rejection
  gap, and run the same suite and implementation gates; conformance is currently unverified.
- [ ] **FUI-SSR-DOTNET-ESCAPING**: audit the .NET renderer (#2383), fix any escaping or invalid-key rejection
  gap, and run the same suite and implementation gates; conformance is currently unverified.
- [ ] **FUI-SSR-LITERAL-HYDRATION**: ensure HTML insertion and explicit expression upgrades cannot parse
  server-emitted data values/keys as authoring expressions. Test literal expression delimiters in text and
  attributes against page data; the server golden does not prove this client behavior.

The renderer error/configuration/harness gates and WE reference-preflight task are tracked in backlog 3534.
