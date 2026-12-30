/**
 * Waits for the microtasks of the present turn, and for nothing else. The driver of a part calls it straight after it has
 * handed a change over, in the same turn: `append(part); await microtasksRun(); look();`.
 *
 * It is itself a chain of microtasks. A browser runs no timer, no message and no frame before that chain has ended, however
 * long one has been due. So what a part draws in a microtask is there afterwards, and what it draws in a timer or a frame is
 * not. A chain has to end somewhere: a microtask that others set off counts up to the 1,000th in a row, as RT-5 of Record
 * Table says, and one after that is not waited for.
 */
export async function microtasksRun(): Promise<void> {
  // The caller's own `await` is the last of the 1,000.
  for (let i = 1; i < 1000; i += 1) await null;
}
