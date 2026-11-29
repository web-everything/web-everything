/** Per-pass dispatch evidence. Only a settled tick can publish a complete record.
 * Capacity and lane refusals belong outside dispatch(), at the admission boundary.
 * Keep counters rather than retaining dispatch arguments or arbitrary error text.
 */
export function createWedgeProducer({ log = console, now = Date.now } = {}) {
  let pass = null;
  const emit = record => log.error(`review-daemon: wedge ${JSON.stringify(record)}`);
  const finish = record => {
    pass = null;
    emit(record);
  };
  return {
    begin() {
      if (pass) finish({ complete: false, reason: 'unsettled_tick', startedAt: pass.startedAt });
      pass = { startedAt: now(), attempts: 0, returned: 0, refused: 0, failed: 0, staged: false };
    },
    dispatch(dispatch, args) {
      // Capture this pass: an asynchronous dispatch must never update a later tick.
      const current = pass;
      if (current) current.attempts += 1;
      const success = result => {
        if (current) current.returned += 1;
        return result;
      };
      const failure = error => {
        if (current) {
          if (error?.cloneReason === 'clone_stale' || error?.cloneReason === 'clone_reexec_required') current.refused += 1;
          else current.failed += 1;
        }
        throw error;
      };
      try {
        const result = dispatch(args);
        return result && typeof result.then === 'function' ? Promise.resolve(result).then(success, failure) : success(result);
      } catch (error) { return failure(error); }
    },
    stage(result) {
      if (pass) {
        pass.staged = result != null && !result.skipped;
        pass.reviewsOwed = Number.isSafeInteger(result?.reviewsOwed) && result.reviewsOwed >= 0 ? result.reviewsOwed : null;
      }
    },
    commit() {
      if (!pass?.staged || pass.attempts !== pass.returned + pass.refused + pass.failed) {
        this.gap('incomplete_tick');
        return;
      }
      const { staged, ...record } = pass;
      finish({ ...record, complete: true });
    },
    gap(reason = 'incomplete_tick') {
      finish({ complete: false, reason, startedAt: pass?.startedAt ?? null });
    },
  };
}
