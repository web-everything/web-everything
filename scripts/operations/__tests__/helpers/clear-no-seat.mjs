/**
 * For review tests that are not about the let-in question: their canned security seat gives no `letIn`, which now puts
 * the label on the request. Here a seat that says nothing about it answers a clear no. Used through `vi.mock`.
 */
export const clearNoSeat = (real) => ({
  ...real,
  readLetIn: (answer) => real.readLetIn(answer?.letIn === undefined ? { ...answer, letIn: { answer: 'no', way: '' } } : answer),
});
