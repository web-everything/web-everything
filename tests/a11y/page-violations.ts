// What a violation does to the run: it fails it, or it is only reported. Every scan of a page ends here, and so do
// the tests that plant one.

import { WARN_ROUTES } from './sitemap-routes';

/** Who has opted out, and whether that counts. The site run takes both as they are set; a test hands in its own. */
export interface Posture {
  /** `A11Y_ENFORCE=1`: a route that opted out fails the run too. */
  enforceAll?: boolean;
  warnRoutes?: ReadonlySet<string>;
}

/** Whether a violation on this route fails the run. */
export const isEnforced = (
  path: string,
  { enforceAll = process.env.A11Y_ENFORCE === '1', warnRoutes = WARN_ROUTES }: Posture = {},
): boolean => enforceAll || !warnRoutes.has(path);

/**
 * Throws `message` when a scan of this route found something. For a route that opted out it is only written to the log
 * and to the `annotations` of the test.
 */
export function checkViolations(
  path: string,
  violations: readonly unknown[],
  message: string,
  annotations: { type: string; description?: string }[],
  posture?: Posture,
): void {
  if (violations.length === 0) return;
  if (isEnforced(path, posture)) throw new Error(message);
  console.warn(`⚠ [a11y warn-only] ${message}`);
  annotations.push({ type: 'a11y-warn', description: message });
}
