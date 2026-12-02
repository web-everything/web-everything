import { expect, it } from 'vitest';
import b from './smoke-dryrun-optional-trace.mjs';

it('optional_trace_support_preserves_every_dispatch_smoke_row', async () => {
  expect(b.judge(await b.run())).toEqual([]);
});
