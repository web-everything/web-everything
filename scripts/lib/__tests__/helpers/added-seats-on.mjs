// The committed routing policy switches the three added review seats off. Tests of the added-seat machinery run on the
// same policy with those three switches taken out.
export const ADDED_SEAT_KEYS = Object.freeze([
  'review-seat:extra-juror:correctness', 'review-seat:standards-conformance', 'review-seat:claim-accuracy',
]);

export function addedSeatsOn(policy) {
  const operations = { ...policy.operations };
  for (const key of ADDED_SEAT_KEYS) delete operations[key];
  return { ...policy, operations };
}

/** For `vi.mock` of `dispatch-routing-policy-io.mjs`: the live reader over the same file, seats on. */
export function readerWithAddedSeatsOn(actual, readFileSync) {
  return { ...actual, readRoutingPolicy: actual.createRoutingPolicyReader({
    read: (path, encoding) => JSON.stringify(addedSeatsOn(JSON.parse(readFileSync(path, encoding)))),
  }) };
}
