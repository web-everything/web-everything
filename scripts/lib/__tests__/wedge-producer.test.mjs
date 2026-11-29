import { describe, it, expect } from 'vitest';
import { createWedgeProducer } from '../wedge-producer.mjs';

const fixture = () => {
  const records = [];
  const producer = createWedgeProducer({ now: () => 42,
    log: { error: line => records.push(JSON.parse(line.slice('review-daemon: wedge '.length))) } });
  return { producer, records };
};

describe('wedge producer', () => {
  it('records settled attempts while preserving return values and structured refusals', async () => {
    const { producer, records } = fixture();
    producer.begin();
    const args = {};
    expect(producer.dispatch(value => value, args)).toBe(args);
    const refusal = Object.assign(new Error('refused'), { cloneReason: 'clone_stale' });
    expect(() => producer.dispatch(() => { throw refusal; }, {})).toThrow(refusal);
    const error = new Error('failed');
    await expect(producer.dispatch(() => Promise.reject(error), {})).rejects.toBe(error);
    producer.stage({ reviewsOwed: 3 });
    producer.commit();
    expect(records).toEqual([{ startedAt: 42, attempts: 3, returned: 1, refused: 1, failed: 1, reviewsOwed: 3, complete: true }]);
  });
  it('refuses complete evidence for an unstaged tick and clears evidence on a gap', () => {
    const { producer, records } = fixture();
    producer.begin(); producer.commit();
    producer.begin(); producer.stage({ reviewsOwed: 1 }); producer.gap('clone_reexec_required'); producer.commit();
    expect(records.map(record => [record.complete, record.reason])).toEqual([
      [false, 'incomplete_tick'], [false, 'clone_reexec_required'], [false, 'incomplete_tick'],
    ]);
  });
  it('does not publish pending asynchronous dispatches as complete', async () => {
    const { producer, records } = fixture();
    let settle;
    producer.begin();
    const pending = producer.dispatch(() => new Promise(resolve => { settle = resolve; }), {});
    producer.stage({ reviewsOwed: 1 }); producer.commit();
    producer.begin(); settle('done'); await pending;
    producer.stage({ reviewsOwed: 0 }); producer.commit();
    expect(records[0]).toMatchObject({ complete: false, reason: 'incomplete_tick' });
    expect(records[1]).toMatchObject({ complete: true, attempts: 0, returned: 0 });
  });
});
