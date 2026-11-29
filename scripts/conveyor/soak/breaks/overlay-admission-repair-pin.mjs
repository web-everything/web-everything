/** PR #5809: repair overlays unlock moving tips; pins deduplicate notices but never authorize re-registration. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runSoak } from '../soak.mjs';
import { withOverlayAuditOff, restoreOverlayPrefsReader } from '../../../lib/__tests__/helpers/overlay-audit-off.mjs';

export default {
  id: 'overlay-admission-repair-pin',
  title: 'repair admission retries the full stack, refuses pinned re-registration, and deduplicates __proto__ notices',
  card: 'PR #5809',
  fixedBy: {
    sha: '5809-admission-repair-pin', where: 'lane/overlay-pin',
    paths: ['scripts/lib/daemon-rebuild/preview.mjs', 'scripts/lib/daemon-rebuild/prepare.mjs'],
  },
  fixPresent(root) {
    return readFileSync(join(root, 'scripts/lib/daemon-rebuild/preview.mjs'), 'utf8').includes('const planCandidate =')
      && readFileSync(join(root, 'scripts/lib/daemon-rebuild/preview.mjs'), 'utf8').includes('candidate && !candidate.pinnedFrom')
      && readFileSync(join(root, 'scripts/lib/daemon-rebuild/preview.mjs'), 'utf8').includes('planExisting.applied.every')
      && readFileSync(join(root, 'scripts/lib/daemon-rebuild/prepare.mjs'), 'utf8').includes('if (!plan.ok) Object.assign(pinnedNow, pinnedBefore)')
      && readFileSync(join(root, 'scripts/lib/daemon-rebuild/prepare.mjs'), 'utf8').includes('const pinnedNow = Object.create(null)');
  },
  run({ log } = {}) {
    return Promise.resolve(runSoak({
      name: 'break:overlay-admission-repair-pin', rounds: 1, daemons: [], fleet: false,
      mainEvery: 0, scorecards: false, log,
      setup(w) {
        // Conflict recovery needs moving tips; select follow through an isolated preferences file.
        w.env = withOverlayAuditOff(w.env, { dir: w.root, cloneRoot: w.simCloneRoot });
        w.env.WE_DAEMON_CLONE_LOCK_ROOT = join(w.root, 'clone-lock');
        w.env.WE_DAEMON_OVERLAY_DIR = join(w.root, 'daemon-overlays');
        w.env.WE_DAEMON_REBUILD_SKIP_UNRELATED = '0';
        w.env.WE_DAEMON_OVERLAY_EDGE_RESOLVE = '0';
        w.env.WE_DAEMON_OVERLAY_STACK_BASES = '{}';
      },
      async perRound(w, round, ctx, api) {
        const load = relative => import(pathToFileURL(join(w.simCloneRoot, relative)).href);
        const { rebuildClone, dryRunRebuild, readRebuildState } = await load('scripts/lib/daemon-rebuild.mjs');
        const { addOverlay, removeOverlay, readOverlays } = await load('scripts/lib/daemon-overlays.mjs');
        const { guardedRegister } = await load('scripts/lib/daemon-load-overlay.mjs');
        const branch = (ref, from, files) => w.git.createBranch('we', ref, { from, files });
        const logs = [];
        const rebuild = () => rebuildClone({
          root: w.simCloneRoot, env: w.env, prState: async () => 'OPEN',
          log: { error: message => logs.push(message) },
          runSmoke: async () => ({ verdict: 'pass', smoke: { results: [{ name: 'sim-smoke', ok: true }] } }),
        });
        const m0 = api.moveMain(w, { 'shared.txt': 'base\n', 'a.txt': 'base\n' }, 'soak: M0');
        const a0 = branch('__proto__', m0, { 'a.txt': 'old-A\n' });
        addOverlay(w.simCloneRoot, { ref: '__proto__' }, { env: w.env });
        if (!(await rebuild()).adopted) throw new Error('A0 must be adopted');
        const m1 = api.moveMain(w, { 'shared.txt': 'main\n' }, 'soak: M1');
        let a1 = branch('__proto__', a0, { 'shared.txt': 'new-A\n', 'a.txt': 'new-A\n' });
        for (let i = 0; i < 3; i++) await rebuild();
        const notices = logs.filter(message => message.startsWith('daemon-rebuild: overlay-pinned '));
        if (notices.length !== 1) api.violation('pin-notice-repeated', `three ticks produced ${notices.length} notices`);
        // A later explicit pin refuses the plan after the moving-tip notice has already been emitted.
        branch('lane/refusal', m0, { 'shared.txt': 'refusal\n' });
        addOverlay(w.simCloneRoot, { ref: 'lane/refusal', pinned: true }, { env: w.env });
        a1 = branch('__proto__', a1, { 'shared.txt': 'newer-A\n' });
        for (let i = 0; i < 3; i++) {
          const refused = await rebuild();
          if (refused.reason !== 'pinned-overlay-conflict') throw new Error('fixture must refuse the later explicit pin');
          if (readRebuildState(w.simCloneRoot, w.env).pinnedNotified?.__proto__ !== a1) {
            api.violation('refused-pin-not-recorded', 'the refused plan lost the emitted notice');
          }
        }
        const refusedNotices = logs.filter(message => message.startsWith('daemon-rebuild: overlay-pinned '));
        if (refusedNotices.length !== 2) api.violation('refused-pin-notice-repeated', `two tips produced ${refusedNotices.length} notices`);
        removeOverlay(w.simCloneRoot, 'lane/refusal', { env: w.env });
        // Removing a registration does not immediately remove the overlay from the running HEAD.
        removeOverlay(w.simCloneRoot, '__proto__', { env: w.env });
        const candidate = await dryRunRebuild({
          root: w.simCloneRoot, env: w.env, prState: async () => 'OPEN', extraOverlays: [{ ref: '__proto__' }],
        });
        const pinned = candidate.plan.applied.find(o => o.ref === '__proto__');
        if (!candidate.plan.ok || candidate.plan.establishedLost.length
          || pinned?.sha !== a0 || pinned?.pinnedFrom !== a1) throw new Error('candidate must only apply at its adopted pin');
        const readded = await guardedRegister({
          root: w.simCloneRoot, ref: '__proto__', pr: null, env: w.env, gate: {},
          register: () => addOverlay(w.simCloneRoot, { ref: '__proto__' }, { env: w.env }),
        });
        api.say(`carried ref re-registration registered=${readded.registered}; reason=${readded.reason}`);
        if (readded.registered || readded.reason !== 'conflict'
          || readOverlays(w.simCloneRoot, { env: w.env }).some(o => o.ref === '__proto__')) {
          api.violation('pinned-candidate-admitted', 'a conflicting current tip requires an operator override');
        }
        // Restore the established registration to exercise the original repair-overlay scenario.
        addOverlay(w.simCloneRoot, { ref: '__proto__' }, { env: w.env });
        const ref = 'lane/repair';
        const repair = branch(ref, m1, { 'shared.txt': 'base\n', 'a.txt': 'new-A\n', 'repair.txt': 'R\n' });
        const live = await dryRunRebuild({
          root: w.simCloneRoot, env: w.env, prState: async () => 'OPEN', extraOverlays: [{ ref }],
        });
        if (!live.plan.ok || live.plan.establishedLost.length
          || !live.plan.applied.some(o => o.ref === ref)) throw new Error('full plan must accept repair');
        const result = await guardedRegister({
          root: w.simCloneRoot, ref, pr: null, env: w.env, gate: {},
          register: () => addOverlay(w.simCloneRoot, { ref }, { env: w.env }),
        });
        api.say(`repair registered=${result.registered}; pin notices=${notices.length}`);
        if (!result.registered) {
          api.violation('repair-refused', result.reason);
          return;
        }
        if (!(await rebuild()).adopted) api.violation('repair-not-adopted', 'repair rebuild did not adopt');
        const state = readRebuildState(w.simCloneRoot, w.env);
        for (const [expectedRef, sha] of [['__proto__', a1], [ref, repair]]) {
          if (!state.adopted?.applied.some(o => o.ref === expectedRef && o.sha === sha)) {
            api.violation('overlay-missing', `${expectedRef} did not advance`);
          }
        }
        if (state.pinnedNotified != null) api.violation('pin-not-cleared', 'repair must clear the pin notice');

        // A carried candidate wins rebuild priority over an existing, not-yet-adopted registration.
        // Admission must still refuse when accepting that candidate would drop the existing overlay.
        branch('lane/carried', m1, { 'carried.txt': 'old\n', 'admission.txt': 'candidate\n' });
        addOverlay(w.simCloneRoot, { ref: 'lane/carried' }, { env: w.env });
        if (!(await rebuild()).adopted) throw new Error('carried candidate must be adopted first');
        removeOverlay(w.simCloneRoot, 'lane/carried', { env: w.env });
        branch('lane/existing', m1, { 'admission.txt': 'existing\n' });
        addOverlay(w.simCloneRoot, { ref: 'lane/existing' }, { env: w.env });
        const dropped = await guardedRegister({
          root: w.simCloneRoot, ref: 'lane/carried', pr: null, env: w.env, gate: {},
          register: () => addOverlay(w.simCloneRoot, { ref: 'lane/carried' }, { env: w.env }),
        });
        if (dropped.registered || dropped.reason !== 'conflict') {
          api.violation('existing-overlay-dropped', 'carried candidate was admitted by dropping an existing overlay');
        }

        // An existing ref is not enough: the candidate must also preserve its applied SHA.
        removeOverlay(w.simCloneRoot, 'lane/existing', { env: w.env });
        const rollback0 = branch('lane/rollback', m1, { 'rollback.txt': 'old\n' });
        addOverlay(w.simCloneRoot, { ref: 'lane/rollback' }, { env: w.env });
        addOverlay(w.simCloneRoot, { ref: 'lane/carried' }, { env: w.env });
        if (!(await rebuild()).adopted) throw new Error('rollback base and candidate must be carried');
        removeOverlay(w.simCloneRoot, 'lane/carried', { env: w.env });
        const rollback1 = branch('lane/rollback', rollback0, { 'admission.txt': 'existing\n' });
        const before = await dryRunRebuild({ root: w.simCloneRoot, env: w.env, prState: async () => 'OPEN' });
        const after = await dryRunRebuild({
          root: w.simCloneRoot, env: w.env, prState: async () => 'OPEN', extraOverlays: [{ ref: 'lane/carried' }],
        });
        if (!before.plan.applied.some(o => o.ref === 'lane/rollback' && o.sha === rollback1)
          || !after.plan.ok || after.plan.establishedLost.length
          || !after.plan.applied.some(o => o.ref === 'lane/rollback' && o.sha === rollback0 && o.pinnedFrom === rollback1)) {
          throw new Error('fixture must replace an existing applied tip with an older pin');
        }
        const rolledBack = await guardedRegister({
          root: w.simCloneRoot, ref: 'lane/carried', pr: null, env: w.env, gate: {},
          register: () => addOverlay(w.simCloneRoot, { ref: 'lane/carried' }, { env: w.env }),
        });
        if (rolledBack.registered || rolledBack.reason !== 'conflict'
          || readOverlays(w.simCloneRoot, { env: w.env }).some(o => o.ref === 'lane/carried')) {
          api.violation('existing-overlay-rolled-back', 'carried candidate was admitted by pinning an existing applied tip backwards');
        }
      },
    })).finally(restoreOverlayPrefsReader);
  },
  judge(report) {
    return report.violations.map(row => `[${row.invariant}] ${row.detail}`);
  },
};
