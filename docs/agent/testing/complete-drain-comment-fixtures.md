## Complete drain comment fixtures

Drain acceptance reads use the complete comment reader even for short threads.
Hermetic gh shims must serve its paginated REST TSV projection (body, timestamp,
author login, node id, URL) and its separate GraphQL `comments{totalCount}` query.
Returning a JSON comment array for the TSV request defers admission before the
fixture reaches the gate it intended to exercise.

Use `scripts/__tests__/fixtures/complete-comment-read-fixture.mjs` for those two
responses. The pre-stage function ports and generated executable shims share it.
The helper selects comments by PR number, escapes TSV fields, and preserves
explicit duplicate identities and missing authors for refusal tests. Synthetic
comments without an id receive a stable fixture node id. Keep existing enqueue,
authorship, check-read and review assertions intact when updating a shim.
