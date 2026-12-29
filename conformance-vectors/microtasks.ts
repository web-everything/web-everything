/**
 * Waits for the microtasks of the present turn, and for nothing else. The driver of a part calls it straight after it has
 * handed a change over, in the same turn: `append(part); await microtasksRun(); look();`.
 *
 * It is itself a chain of microtasks. A browser runs no timer, no message and no frame before that chain has ended, however
 * long one has been due. So what a part draws in a microtask is there afterwards, also one that another microtask set off,
 * up to 1,000 deep, and what it draws in a timer or a frame is not.
 */
export async function microtasksRun(): Promise<void> {
  for (let i = 0; i < 1000; i += 1) await null;
}
