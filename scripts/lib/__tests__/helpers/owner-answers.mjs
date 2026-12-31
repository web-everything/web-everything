/**
 * @file Test-only answers to "whose request is this?", for suites about something else. Nothing outside the test
 *   setup (`vitest.setup.ts`) and `__tests__` imports this. A suite about the real answer opts out with `vi.unmock`
 *   of both modules.
 */

/** A launcher's reader, answering "ours" for a suite's own made-up requests. */
export const readRequestOwner = () => 'ours';
export const defaultReadOwner = () => readRequestOwner;

/**
 * The real `our-account` module, except that a fixture row saying nothing at all about its author counts as ours.
 * A row that names an account or a fork is judged by the real rule.
 */
export function forFixtureRows(real) {
  return {
    ...real,
    requestOwner: (row) => (row && !real.accountFacts(row) && row.isCrossRepository !== true && !row.head
      ? 'ours' : real.requestOwner(row)),
  };
}
