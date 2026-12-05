/** GitHub stays injected; the default coordination lock uses a real directory tree. */
import { expect, it, vi } from 'vitest';
import { join } from 'node:path';
import { withRealRepo } from './helpers/real-repo.mjs';
import { createExtendRoundsDelegatedSinks } from '../extend-rounds-delegated-io.mjs';
import { DELEGATED_ROUND_EXTENSION_EFFECT, planDelegatedRoundExtension } from '../extend-rounds-delegated.mjs';
import { exitContinueLedger } from '../../conveyor/standing-ruling-mark.mjs';
import { inspectCloneLock } from '../../lib/daemon-clone-lock.mjs';

it('holds the real PR lock through reads, post and regate, releases on refusal, and reacquires for replay', async () => {
  await withRealRepo(async ({ root, tmp, head, git }) => {
    const coordination = join(tmp, 'coordination');
    vi.stubEnv('WE_COORDINATION_ROOT', coordination);
    try {
      const repo = 'web-everything/web-everything', pr = 12, sha = head();
      const setAt = '2026-12-05 10:00 ET';
      const input = { pr, head: sha, setAt };
      const context = {
        state: 'OPEN', headRefOid: sha, comments: [],
        ruling: { ok: true, id: `${repo}#9000`, author: 'chalbert' },
        ledger: exitContinueLedger(JSON.stringify({ key: `review.loop.exit.pr${pr}`, setAt,
          new: { value: `CONTINUE head=${sha} repo=${repo}` } }), { pr }),
        uneditedComments: ['IC_1'], headsOfPr: [sha], now: '2026-12-05T15:01:00Z',
      };
      const lockParent = join(coordination, 'delegated-round-extension');
      const lockRoot = join(lockParent, `we-${pr}.locks`);
      const inspect = () => inspectCloneLock(lockParent, { lockRoot });
      const assertHeld = () => {
        expect(inspect()).toMatchObject({ writerLive: true, writer: { pid: process.pid } });
      };
      const post = vi.fn((postedRepo, postedPr, body) => {
        assertHeld();
        expect([postedRepo, postedPr]).toEqual([repo, pr]);
        context.comments.push({ id: 'IC_1', body, author: { login: 'web-everything[bot]' },
          createdAt: '2026-12-05T15:01:00Z' });
      });
      const regate = vi.fn(() => { assertHeld(); return { status: 'applied' }; });
      const sink = createExtendRoundsDelegatedSinks({
        readContext: () => { assertHeld(); return context; },
        readViewerLogin: () => 'web-everything[bot]', post, regate,
      })[DELEGATED_ROUND_EXTENSION_EFFECT];
      const plan = planDelegatedRoundExtension(context, input);

      expect(inspect().writer).toBeNull();
      context.state = 'CLOSED';
      await expect(sink(plan)).rejects.toThrow('PR must be OPEN');
      expect(post).not.toHaveBeenCalled();
      expect(regate).not.toHaveBeenCalled();
      expect(inspect()).toMatchObject({ writer: null, writerLive: false });

      context.state = 'OPEN';
      expect(await sink(plan)).toEqual({ granted: 1, total: 1, redTeamGate: { status: 'applied' } });
      expect(inspect()).toMatchObject({ writer: null, writerLive: false });
      expect(await sink(plan)).toEqual({ alreadyGranted: true, total: 1, redTeamGate: { status: 'applied' } });
      expect(inspect()).toMatchObject({ writer: null, writerLive: false });
      expect(post).toHaveBeenCalledOnce();
      expect(regate).toHaveBeenCalledTimes(2);
      expect(context.comments[0].body).toBe(plan.body);
      // The shared sidecar must leave the checkout itself untouched.
      expect(git(['status', '--porcelain'], { cwd: root })).toBe('');
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
