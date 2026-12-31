/** An entry that says why a value is missing. */
export type Absence = { reason?: string; hidden?: boolean } | null | undefined;

/** Whether an entry hides its value. It says so in either of two ways (RV-1); `reasonOnly` is a part that knows one. */
export const hides = (entry: Absence, reasonOnly = false): boolean => entry?.reason === 'hidden'
  || (entry?.hidden === true && !reasonOnly);
