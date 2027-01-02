/** PR #8112: both trim checks must validate each linked worktree's settings before trusting its content probes.
 * Run the production decision functions with inert Git/FS responses; never invoke trim or write Git metadata.
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { hidingLaneSettings } from '../../../lib/lane-git-hardening.mjs';

const REPO_ROOT = resolve(fileURLToPath(import.meta.url), '../../../../..');

export default {
  id: 'linked-worktree-settings-guard',
  title: 'trim validates linked worktree settings before trusting content evidence',
  card: 'we:PR#8112',
  fixedBy: { sha: 'HEAD', where: 'lane/we-lane-save-refresh', paths: ['scripts/lane-pool.mjs'] },
  fixPresent: { marker: 'worktreeHoldsWork' },
  async run({ root = REPO_ROOT } = {}) {
    const source = readFileSync(join(root, 'scripts/lane-pool.mjs'), 'utf8');
    const functionSource = (name) => {
      const body = source.match(new RegExp(`function ${name}\\([^]*?\\n\\}`))?.[0];
      if (!body) throw Error(`missing function ${name}`);
      return body;
    };
    const listingSource = source.match(/const laneConfigListing = ([^\n]*);/)?.[1];
    if (!listingSource) throw Error('missing laneConfigListing');
    const violations = [];
    const cases = [
      ['redirect setting', 'worktree\0core.worktree\nunused\0', true],
      ['exclude setting', 'worktree\0core.excludesfile\nunused\0', true],
      ['file mode setting', 'worktree\0core.filemode\nfalse\0', true],
      ['submodule setting', 'worktree\0submodule.example.ignore\nall\0', true],
      ['diff setting', 'worktree\0diff.ignoresubmodules\nall\0', true],
      ['local setting', 'local\0core.filemode\nfalse\0', true],
      ['unreadable settings', null, true],
      ['safe settings', 'worktree\0core.filemode\ntrue\0', false],
      ['empty settings', '', false],
    ];
    for (const linked of ['fixture/lane/spare/wt', 'fixture/outside/wt']) {
      for (const [name, listing, keep] of cases) {
        for (const entry of ['laneRemovalEligibility', 'newWorkIn']) {
          const configReads = [], contentReads = [];
          const context = {
            cmd: 'trim',
            existsSync: () => true,
            hidingLaneSettings,
            releaseEvidenceGit: (args, dir) => {
              if (args[0] === 'config') {
                if (args.join(' ') !== 'config --show-scope --list --includes -z') throw Error('unexpected config probe');
                configReads.push(dir);
                return dir === linked ? listing : '';
              }
              if (args[0] === 'status') { contentReads.push(dir); return ''; }
              if (['for-each-ref', 'worktree', 'rev-list'].includes(args[0])) return '';
              throw Error(`unexpected Git probe: ${args[0]}`);
            },
            operationStopped: (dir) => { contentReads.push(dir); return false; },
            contentNotOnDisk: (dir) => { contentReads.push(dir); return []; },
            planLitterCleanup: () => ({ leaveDirty: [] }),
            nestedRepositoryState: () => null, LANE_GIT_ENV: {},
            laneDir: () => 'fixture/lane',
            acquireBlockingWork: () => ({ commits: '' }),
            parseWorktreeList: () => [{ path: 'fixture/lane' }, { path: linked, head: 'saved-head' }],
            goneWorktreesHolding: () => [],
            notInStore: () => [], resolveSalvageRoot: () => 'fixture/saves', basename: () => 'pool',
            commitsPresent: () => [],
            submoduleRepository: () => null, findRepositories: () => [], realpathSync: (path) => path, relative: () => '', leadsToOwnRecord: () => true,
            WORKTREE_WORK: 'linked worktree requires retention', OTHER_WORK: 'other work', UNCHECKED_SAVES: 'unchecked',
            UNREADABLE_HISTORY: 'unreadable history',
            readRemovalLease: () => null, isReservedLease: () => false, laneHoldRefuses: () => null,
            damagedRefs: () => null, effectiveDirtyOrAhead: () => ({ dirty: false, ahead: 0 }),
            unseenContent: () => null, stoppedOperation: () => null, HIDING_SETTING: 'unsafe lane settings',
            // The fixture holds no other repository; that search is proven with real Git elsewhere.
            heldRepositoryReason: () => null,
            foreignGitDir: () => false, // the lane's .git is its own folder in this scenario
          };
          context.laneConfigListing = runInNewContext(`(${listingSource})`, context);
          for (const name of ['laneMayHideWork', 'worktreeHoldsWork', 'holdsOtherWork', entry]) {
            context[name] = runInNewContext(`(${functionSource(name)})`, context);
          }
          const remoteShasBox = { value: new Set() };
          const result = entry === 'laneRemovalEligibility'
            ? context[entry]({ branch: 'main', poolDir: 'fixture/pool' }, 3, { remoteShasBox, deadReasonByLane: new Map() })
            : context[entry]({ branch: 'main', poolDir: 'fixture/pool' }, 3, remoteShasBox);
          const retained = entry === 'laneRemovalEligibility' ? !result.eligible : result !== null;
          const label = `${entry}: ${name}, ${linked}`;
          if (retained !== keep) violations.push(`${label}: unexpected retention decision`);
          if (!configReads.includes(linked)) violations.push(`${label}: linked settings not read`);
          if (keep && contentReads.includes(linked)) violations.push(`${label}: content probed after settings refusal`);
          if (!keep && !contentReads.includes(linked)) violations.push(`${label}: safe worktree not inspected`);
        }
      }
    }
    // A plain tracking ref has no second local ref to rescue it when origin rewrites its branch.
    const old = 'old-commit', now = 'unknown-remote-tip';
    const live = new Set([now]);
    live.byName = new Map([['refs/heads/side', now]]);
    const trackingGuard = runInNewContext(`(${functionSource('holdsOtherWork')})`, {
      laneDir: () => 'fixture/lane', acquireBlockingWork: () => ({ commits: '' }),
      releaseEvidenceGit: (args, _dir, options) => {
        if (args[0] === 'for-each-ref') return `refs/remotes/origin/side ${old} commit  `;
        if (args[0] === 'worktree') return '';
        if (args[0] === 'rev-list') return options.input.split('\n').includes(old) ? old : '';
        throw Error(`unexpected probe: ${args[0]}`);
      },
      parseWorktreeList: () => [{}], submoduleRepository: () => null, goneWorktreesHolding: () => [],
      findRepositories: () => [], realpathSync: p => p, leadsToOwnRecord: () => true,
      notInStore: (_dir, entries) => entries, resolveSalvageRoot: () => 'fixture/saves', basename: () => 'pool',
      commitsPresent: () => [], presentObjects: () => null, TRACKING: 'refs/remotes/origin/', otherWorkIn: () => 'unsaved tracking commit',
    });
    if (!trackingGuard({ branch: 'main' }, 3, () => live)) violations.push('unknown rewritten tip excused a tracking-only commit');

    // Missing optional proof must never turn an ordinary removal into discard.
    for (const discard of [false, true]) {
      let moved = false, checks = 0;
      const removal = runInNewContext(`(${functionSource('moveUnborrowedToTrash')})`, {
        whyBorrowed: () => () => null, trimTestBarrier: () => {}, laneDir: () => 'fixture/lane',
        heldRepositoryReason: () => null,
        newWorkIn: () => { checks++; return { kind: 'work', reason: 'only here' }; },
        stillHeld: () => true, moveClaimedLaneToTrash: () => { moved = true; return { trashDir: 'fixture/trash' }; },
        dropOwnClaim: () => {},
      });
      const result = removal({}, [{ lane: 3, lease: { session: 'owner' } }], undefined, { discard });
      if (moved !== discard || result.kept.has(3) === discard || checks !== (discard ? 0 : 1)) {
        violations.push(`removal discard=${discard}: missing preservation check or opt-out`);
      }
    }
    const unreadable = 'history cannot be read in full';
    const historyRecheck = runInNewContext(`(${functionSource('newWorkIn')})`, {
      cmd: 'remove', laneDir: () => 'fixture/lane', effectiveDirtyOrAhead: () => ({ dirty: false, ahead: 0 }),
      laneMayHideWork: () => false, damagedRefs: () => null, unseenContent: () => null,
      stoppedOperation: () => null, holdsOtherWork: () => unreadable, UNREADABLE_HISTORY: unreadable,
    });
    if (historyRecheck({}, 3, { value: new Set() })?.reason !== unreadable) {
      violations.push('removal re-check hid the unreadable-history retention reason');
    }
    return { violations, cases: cases.length * 4 + 4 };
  },
  judge(report) { return report.violations; },
};
