/** Review-job IO for hermetic soak scenarios. Fixture threads never read GitHub.
 * An explicit reader is preserved, including one that throws to exercise the closed floor.
 */
import { createReviewJobIo } from '../../operations/review-job.mjs';

export function createSoakReviewJobIo({ readPrThread = () => [], ...options } = {}) {
  return createReviewJobIo({ ...options, readPrThread });
}
