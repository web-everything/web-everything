import { gqlAccount } from './helpers/our-account-facts.mjs';
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import * as realFs from 'node:fs';
import * as numberingWorktrees from '../queue-branch-numbering.mjs';
import { numberPendingHashes } from '../../lane-drain.mjs';
import { handNumberedNewItems } from '../../check-standards-rules.mjs';
import { BRANCH_NUMBERING_CI_CONTRACT, mainAcceptsBranchNumbering, drainNumberedPairs, trustedDrainAuthors, assertWorktreeCard, exemptDrainNumberedItems, resolveQueueNumbering, hashBacklogFiles, isMergeGroupCiRun, mergeGroupHashRefusals, prepareBranchBeforeEnqueue, reservationPlan, finishBranchPreparation } from '../queue-branch-numbering.mjs';
import { appendDaemonEvent } from '../daemon-events.mjs';

const numberingIo = vi.hoisted(() => ({ git: null }));
vi.mock('../proc-read.mjs', async (original) => {
  const actual = await original();
  return { ...actual, readGit: (args, options) => numberingIo.git
    ? numberingIo.git(args, options) : actual.readGit(args, options) };
});

vi.mock('../card-number-ledger.mjs', () => ({ appendCardLedgerRows: vi.fn(() => new Map()) }));
vi.mock('../daemon-events.mjs', () => ({ appendDaemonEvent: vi.fn(async () => true) }));

// Mocked worktree creation still needs a real private sparse-pattern file: the new
// helper owns that file itself, while callers' injected fs guards numbering IO.
const sparseMetadataRoots = [];
function sparseMetadataPath(args) {
  if (!args.includes('--git-path')) return undefined;
  const root = mkdtempSync(join(tmpdir(), 'queue-sparse-metadata-'));
  sparseMetadataRoots.push(root);
  return join(root, 'sparse-checkout');
}
afterEach(() => {
  for (const root of sparseMetadataRoots.splice(0)) rmSync(root, { recursive: true, force: true });
});
const treeEntry = (path, mode = '100644', sha = 'a'.repeat(40), type = 'blob') => `${mode} ${type} ${sha}\t${path}\0`;

describe('queue branch numbering', () => {
  it('probes main for the branch-numbering CI contract and fails closed', () => {
    expect(BRANCH_NUMBERING_CI_CONTRACT).toBe('drain-branch-numbering-ci-v1');
    const exec = vi.fn(() => '// drain-branch-numbering-ci-v1');
    expect(mainAcceptsBranchNumbering({ cwd: '/clone', exec })).toBe(true);
    expect(exec).toHaveBeenCalledWith('git', ['show', 'origin/main:scripts/lib/queue-branch-numbering.mjs'], { cwd: '/clone', encoding: 'utf8', stdio: 'pipe' });
    expect(mainAcceptsBranchNumbering({ exec: () => '// older main' })).toBe(false);
    expect(mainAcceptsBranchNumbering({ exec: () => { throw new Error('missing ref'); } })).toBe(false);
  });
  it('reads normalized pairs only from drain JIT-number subjects on the branch', () => {
    const exec = vi.fn(() => [
      'drain: JIT-number xabc123→#5986, xdef456→#5987 at land (#2288)',
      'drain: JIT-number xghi789→#0042 at land (#2288)',
      'unrelated xabc123→#9999',
      'prefix drain: JIT-number xabc123→#9999 at land (#2288)',
      'drain: JIT-number xabc123→#9999 at land (#2288) suffix',
      'drain: JIT-number invalid→#5988, xabc123→#bad at land (#2288)',
    ].map(subject => `Trusted\0drain@example.test\0${subject}`).join('\n'));
    expect(drainNumberedPairs({ cwd: '/clone', exec })).toEqual(new Set(['xabc123→5986', 'xdef456→5987', 'xghi789→42']));
    expect(exec).toHaveBeenCalledWith('git', ['log', '--topo-order', '--reverse', '--format=%an%x00%ae%x00%s', 'origin/main..HEAD'], { cwd: '/clone', encoding: 'utf8', stdio: 'pipe' });
    drainNumberedPairs({ cwd: '/clone', exec, base: 'custom-base' });
    expect(exec).toHaveBeenLastCalledWith('git', ['log', '--topo-order', '--reverse', '--format=%an%x00%ae%x00%s', 'custom-base..HEAD'], { cwd: '/clone', encoding: 'utf8', stdio: 'pipe' });
    expect(drainNumberedPairs({ cwd: '/clone', exec: () => { throw new Error('missing ref'); } })).toEqual(new Set());
  });
  it('carries a drain pair through later collision-heal renumbers, parents first (PR #5042)', () => {
    const exec = () => [
      'drain: JIT-number xaxezem→#5979, xdef456→#5980, xghi789→#5981 at land (#2288)',
      'backlog: heal new-item id collision(s) pre-check (#5979→#5321, #7000→#7001) (#2222)',
      'backlog: heal new-item id collision(s) on land (#5321→#6010) (#2071)',
      'drain: rebase lane/x onto origin/main, drop transient .lane-manifest.json, renumber #5980→#6020/#5981→#6021',
    ].map(subject => `Trusted\0drain@example.test\0${subject}`).join('\n');
    expect(drainNumberedPairs({ cwd: '/clone', exec })).toEqual(new Set(['xaxezem→6010', 'xdef456→6020', 'xghi789→6021']));
  });
  it('applies the moves of one heal commit together, so a swap does not chain', () => {
    const exec = () => [
      'drain: JIT-number xaaaaaa→#10, xbbbbbb→#11 at land (#2288)',
      'backlog: heal new-item id collision(s) pre-check (#10→#11, #11→#10) (#2222)',
    ].map(subject => `Trusted\0drain@example.test\0${subject}`).join('\n');
    expect(drainNumberedPairs({ cwd: '/clone', exec })).toEqual(new Set(['xaaaaaa→11', 'xbbbbbb→10']));
  });
  it('never lets a heal subject exempt a number the drain did not assign', () => {
    const exec = () => [
      'backlog: heal new-item id collision(s) pre-check (#4000→#4001) (#2222)',
      'drain: JIT-number xaxezem→#5979 at land (#2288)',
      'backlog: heal new-item id collision(s) pre-check (#1→#2) (#2222) suffix',
      'drain: rebase lane/x onto origin/main, drop transient .lane-manifest.json',
      'backlog: heal new-item id collision(s) pre-check (#5979→#5321) (#2222)',
    ].map(subject => `Trusted\0drain@example.test\0${subject}`).join('\n');
    const pairs = drainNumberedPairs({ cwd: '/clone', exec });
    expect(pairs).toEqual(new Set(['xaxezem→5321']));
    const items = [{ id: '5321-healed', num: '5321', bornAs: 'xaxezem' }, { id: '4001-picked', num: '4001' }];
    const errors = handNumberedNewItems(exemptDrainNumberedItems(items, { drainNumbered: pairs }), []);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('4001-picked');
  });
  it('does not let an untrusted author assign a pair, nor a heal of it carry one', () => {
    const exec = vi.fn((_cmd, args) => args.includes('--grep=^drain: JIT-number ')
      ? 'Trusted\0drain@example.test\0drain: JIT-number xaaaaaa→#10 at land (#2288)'
      : [
        'Trusted\0drain@example.test\0drain: JIT-number xaaaaaa→#10 at land (#2288)',
        'Forger\0forger@example.test\0drain: JIT-number xbbbbbb→#20 at land (#2288)',
        'Forger\0forger@example.test\0backlog: heal new-item id collision(s) pre-check (#20→#21) (#2222)',
      ].join('\n'));
    expect(drainNumberedPairs({ cwd: '/clone', exec })).toEqual(new Set(['xaaaaaa→10']));
  });
  it('keeps an accepted drain author trusted after more than 100 newer numbering commits', () => {
    const history = [
      ...Array.from({ length: 101 }, () => 'Newer\0newer@example.test\0drain: JIT-number xbbbbbb→#20 at land (#2288)'),
      'Established\0established@example.test\0drain: JIT-number xaaaaaa→#10 at land (#2288)',
    ];
    const exec = vi.fn((_cmd, args) => {
      if (!args.includes('--grep=^drain: JIT-number ')) return [
        'Established\0established@example.test\0drain: JIT-number xwfgsk7→#6678 at land (#2288)',
        'Forger\0forger@example.test\0drain: JIT-number xcccccc→#6679 at land (#2288)',
      ].join('\n');
      const limit = args.find(arg => arg.startsWith('--max-count='));
      return history.slice(0, limit ? Number(limit.split('=')[1]) : history.length).join('\n');
    });
    const pairs = drainNumberedPairs({ cwd: '/clone', exec });
    expect(pairs).toEqual(new Set(['xwfgsk7→6678']));
    expect(handNumberedNewItems(exemptDrainNumberedItems([
      { id: '6678-admission', num: '6678', bornAs: 'xwfgsk7' },
    ], { drainNumbered: pairs }), [])).toEqual([]);
  });
  it('retains an accepted drain author after 100 newer numbering commits by another author', () => {
    const main = [
      ...Array.from({ length: 100 }, () => 'Recent\0recent@example.test\0drain: JIT-number xbbbbbb→#20 at land (#2288)'),
      'Established\0established@example.test\0drain: JIT-number xaaaaaa→#10 at land (#2288)',
    ];
    const exec = vi.fn((_cmd, args) => {
      if (args.at(-1) !== 'origin/main') return [
        'Established\0established@example.test\0drain: JIT-number xabc123→#30 at land (#2288)',
        'Forger\0forger@example.test\0drain: JIT-number xdef456→#31 at land (#2288)',
      ].join('\n');
      const limit = args.find(arg => arg.startsWith('--max-count='));
      return (limit ? main.slice(0, Number(limit.split('=')[1])) : main).join('\n');
    });
    const pairs = drainNumberedPairs({ cwd: '/clone', exec });
    expect(pairs).toEqual(new Set(['xabc123→30']));
    expect(handNumberedNewItems(exemptDrainNumberedItems([
      { id: '30-drained', num: '30', bornAs: 'xabc123' },
      { id: '31-forged', num: '31', bornAs: 'xdef456' },
    ], { drainNumbered: pairs }), [])).toEqual([expect.stringContaining('31-forged')]);
  });
  it('refuses hash cards in merge groups even when drain numbering is off', () => {
    const env = { GITHUB_ACTIONS: 'true', GITHUB_EVENT_NAME: 'merge_group', WE_MQ_NUMBER_CARDS_BEFORE_ENQUEUE: 'off' };
    expect(mergeGroupHashRefusals({ env, files: ['backlog/xabc123-foo.md', 'backlog/5970-bar.md'] })).toEqual([
      'Backlog file "backlog/xabc123-foo.md" would land on main with a NON-NUMERIC leading id — a temporary (hash) id can never enter main through the merge queue; the drain numbers cards on the PR branch before enqueue. This merge group is refused (unconditional, no setting disables it)',
    ]);
  });
  it('mergeGroupRefusalShowsAnUntrustedCardNameOnOneLineWithoutControls', () => {
    const env = { GITHUB_ACTIONS: 'true', GITHUB_EVENT_NAME: 'merge_group' };
    const hostile = ['\n', String.fromCodePoint(0x202e), String.fromCodePoint(0x85), String.fromCodePoint(0x9b), String.fromCodePoint(0x2028)];
    const [message] = mergeGroupHashRefusals({ env, files: [`backlog/xabc123-a${hostile.join('')}b.md`] });
    expect(message).toContain('Backlog file "backlog/xabc123-a     b.md"');
    for (const c of hostile) expect(message).not.toContain(c);
  });
  it('does not refuse hash cards outside merge-group CI', () => {
    for (const env of [{}, { GITHUB_ACTIONS: 'true', GITHUB_EVENT_NAME: 'pull_request' }, { GITHUB_EVENT_NAME: 'merge_group' }]) {
      expect(mergeGroupHashRefusals({ env, files: ['backlog/xabc123-foo.md'] })).toEqual([]);
    }
  });
  it('wires the merge-group refusal without a numbering setting condition', () => {
    const source = readFileSync('scripts/check-standards.mjs', 'utf8');
    const block = source.match(/if \(isMergeGroupCiRun\(\)\) \{([\s\S]*?)\/\/ #2319/);
    expect(block).not.toBeNull();
    expect(block[1]).toContain('mergeGroupHashRefusals(');
    expect(block[1]).not.toContain('setting.value');
  });
  it('resolves defaults, file, env and reports invalid layers', () => {
    const readFile = () => JSON.stringify({ mergeQueue: { numberCardsBeforeEnqueue: false } });
    expect(resolveQueueNumbering({ readFile, env: {} })).toMatchObject({ value: false, source: 'scripts/settings/merge-queue-numbering.json' });
    for (const raw of ['on', 'true', '1']) expect(resolveQueueNumbering({ readFile, env: { WE_MQ_NUMBER_CARDS_BEFORE_ENQUEUE: raw } }).value).toBe(true);
    for (const raw of ['off', 'false', '0']) expect(resolveQueueNumbering({ readFile, env: { WE_MQ_NUMBER_CARDS_BEFORE_ENQUEUE: raw } }).value).toBe(false);
    expect(resolveQueueNumbering({ readFile, env: { WE_MQ_NUMBER_CARDS_BEFORE_ENQUEUE: 'bad' } })).toMatchObject({ value: false, invalid: [expect.stringContaining('bad')] });
    expect(resolveQueueNumbering({ readFile: () => { throw Object.assign(new Error(), { code: 'ENOENT' }); }, env: {} })).toMatchObject({ value: true, source: 'default' });
  });
  it('exempts only matching hash and numeric pairs without mutating input', () => {
    const items = Object.freeze([
      Object.freeze({ num: '05938', bornAs: 'xabc123' }),
      Object.freeze({ num: '5939', bornAs: 'xabc123' }),
      Object.freeze({ num: '5938', bornAs: 'xdef456' }),
      ...[undefined, null, '', '5938', 'xabc12', 'xabc1234', 'XABC123', ' xabc123'].map((bornAs) => Object.freeze({ num: '5939', bornAs })),
    ]);
    expect(exemptDrainNumberedItems(items, { drainNumbered: new Set(['xabc123→5938']) })).toEqual(items.slice(1));
    expect(exemptDrainNumberedItems(items, { drainNumbered: new Set() })).toEqual(items);
    expect(exemptDrainNumberedItems([], { drainNumbered: new Set(['xabc123→5938']) })).toEqual([]);
  });
  it('keeps the hand-picked-id gate active for unstamped cards and absent drain pairs', () => {
    const items = [
      { id: '5938-drained', num: '5938', bornAs: 'xabc123' },
      { id: '5939-picked', num: '5939' },
      { id: '5940-invalid', num: '5940', bornAs: 'not-a-hash' },
      { id: '010-main', num: '010' },
    ];
    const main = ['backlog/010-main.md'];
    const enabled = handNumberedNewItems(exemptDrainNumberedItems(items, { drainNumbered: new Set(['xabc123→5938']) }), main);
    expect(enabled).toHaveLength(2);
    expect(enabled[0]).toContain('5939-picked');
    expect(enabled[1]).toContain('5940-invalid');
    expect(handNumberedNewItems(exemptDrainNumberedItems(items, { drainNumbered: new Set() }), main)).toHaveLength(3);
  });
  it('detects only tracked hash card names and merge groups', () => {
    expect(hashBacklogFiles('backlog/xabc123-foo.md\nbacklog/012-bar.md\nother/xabc123-a.md\nbacklog/xabc12-b.md')).toEqual(['backlog/xabc123-foo.md']);
    expect(isMergeGroupCiRun({ GITHUB_ACTIONS: 'true', GITHUB_EVENT_NAME: 'merge_group' })).toBe(true);
    expect(isMergeGroupCiRun({ GITHUB_EVENT_NAME: 'merge_group' })).toBe(false);
    expect(isMergeGroupCiRun({ GITHUB_ACTIONS: 'true', GITHUB_EVENT_NAME: 'pull_request' })).toBe(false);
  });
  it('does not classify raised-by ledger files as hash cards, even with hash-like basenames', () => {
    expect(hashBacklogFiles([
      'backlog/raised-by/5360/5839-c45b28a53b6cbe632235b6a7.md',
      'backlog/raised-by/5360/xabc123-ledger.md',
      'backlog/xabc123-card.md',
    ])).toEqual(['backlog/xabc123-card.md']);
  });
  it('uses main and live reservations, pruning landed and closed PRs', () => {
    const rows = [ { repo: 'r', num: 1, headRef: 'a', nnns: [11], at: 'now' }, { repo: 'r', num: 2, headRef: 'b', nnns: [25], at: 'now' }, { repo: 'r', num: 3, headRef: 'c', nnns: [99], at: 'now' } ];
    expect(reservationPlan(['backlog/011-a.md', 'backlog/020-b.md'], rows, (_, n) => n !== 3)).toEqual({ reservations: [rows[1]], minNext: 26 });
  });
  it('ignores raised-by ledger ids when setting the number floor or pruning reservations', () => {
    const reservation = { repo: 'r', num: 1, headRef: 'a', nnns: [5839], at: 'now' };
    const files = ['backlog/010-main.md', 'backlog/raised-by/5360/5839-c45b28a53b6cbe632235b6a7.md'];
    expect(reservationPlan(files, [], () => true)).toEqual({ reservations: [], minNext: 11 });
    expect(reservationPlan(files, [reservation], () => true)).toEqual({ reservations: [reservation], minNext: 5840 });
  });
  function setup({ pending = true, state = '{"reservations":[]}', head = 'old', behind = '0' } = {}) {
    let numbered = false;
    const exec = vi.fn((_, args) => {
      const sparsePath = sparseMetadataPath(args); if (sparsePath) return sparsePath;
      if (args[0] === 'rev-list') { if (behind instanceof Error) throw behind; return `${behind}\n`; }
      if (args[0] === 'ls-remote') return `${head}\trefs/heads/topic\n`;
      if (args[0] === 'ls-files') return pending && !numbered ? 'backlog/xabc123-foo.md' : 'backlog/041-foo.md';
      if (args[0] === 'ls-tree') return args.includes('--name-only') ? 'backlog/040-main.md' : treeEntry('backlog/xabc123-foo.md') + treeEntry('src/not-materialized.js');
      if (args[0] === 'rev-parse') return 'new';
      return '';
    });
    const fs = { lstatSync: vi.fn(path => ({ isSymbolicLink: () => false, isFile: () => path.endsWith('.md'), isDirectory: () => !path.endsWith('.md') })), symlinkSync: vi.fn(), mkdtempSync: vi.fn(() => '/tmp/fake'), rmSync: vi.fn(), readFileSync: vi.fn(() => state), mkdirSync: vi.fn(), writeFileSync: vi.fn(), renameSync: vi.fn() };
    const number = vi.fn(() => { numbered = true; return { assigned: [{ hash: 'xabc123', nnn: '041' }], committed: true, readSource: 'head' }; });
    const lock = vi.fn((fn) => ({ ran: true, result: fn() }));
    const args = { c: { repo: 'r', num: 4, headRef: 'topic' }, traceHeadSha: 'old', cwd: '/clone', statePath: '/state/reservations.json', exec, fs, number, lock, isOpen: () => true };
    return { args, exec, fs, number, lock };
  }
  it('shadow preserves renames, pushed head and return value; ledger failure only warns', () => {
    const run = (shadow, fails = false) => {
      const x = setup();
      const append = vi.fn(() => { if (fails) throw new Error('ledger offline'); });
      const log = { write: vi.fn() };
      const result = prepareBranchBeforeEnqueue({ ...x.args, shadow, appendLedger: append, log });
      return { result, numbered: x.number.mock.calls, git: x.exec.mock.calls, append, log };
    };
    const off = run(false), on = run(true), failure = run(true, true);
    for (const x of [on, failure]) {
      expect(x.result).toEqual(off.result);
      expect(x.numbered).toEqual(off.numbered);
      expect(x.git).toEqual(off.git);
      expect(x.append).toHaveBeenCalledWith(expect.objectContaining({
        repo: 'r', rows: [expect.objectContaining({ id: 'xabc123', num: 41, kind: 'shadow', pr: 4 })],
      }));
    }
    expect(off.append).not.toHaveBeenCalled();
    expect(failure.log.write).toHaveBeenCalledWith(expect.stringMatching(/warning.*ledger offline/i));
  });
  it.each(['card', 'parent'])('refuses a symlinked backlog %s before numbering or writing outside the worktree', kind => {
    const x = setup();
    x.fs.lstatSync = vi.fn(path => ({ isSymbolicLink: () => kind === 'card' ? path.endsWith('.md') : path.endsWith('/backlog'), isFile: () => path.endsWith('.md'), isDirectory: () => !path.endsWith('.md') }));
    expect(prepareBranchBeforeEnqueue(x.args)).toMatchObject({ action: 'skip', reason: expect.stringContaining('symlink') });
    expect(x.number).not.toHaveBeenCalled();
    expect(x.fs.writeFileSync).not.toHaveBeenCalled();
  });
  it('does not exempt a forged-author numbering commit', () => {
    const exec = vi.fn((_cmd, args) => args.includes('--format=%s') ? 'drain: JIT-number xabc123→#5986 at land (#2288)\n' : args.at(-1) === 'origin/main'
      ? 'Trusted\0drain@example.test\0drain: JIT-number xdef456→#42 at land (#2288)\n'
      : 'Attacker\0attacker@example.test\0drain: JIT-number xabc123→#5986 at land (#2288)\n');
    const pairs = drainNumberedPairs({ cwd: '/clone', exec });
    expect(pairs).toEqual(new Set());
    expect(handNumberedNewItems(exemptDrainNumberedItems([{ id: '5986-picked', num: '5986', bornAs: 'xabc123' }], { drainNumbered: pairs }), [])).toHaveLength(1);
  });
  it('retains accepted drain identities after more than 100 newer numbering commits', () => {
    const accepted = [
      ...Array.from({ length: 100 }, () => 'Current\0current@example.test\0drain: JIT-number xaaaaaa→#10 at land (#2288)'),
      'Returning\0returning@example.test\0drain: JIT-number xbbbbbb→#20 at land (#2288)',
    ];
    const exec = vi.fn((_cmd, args) => {
      if (args.at(-1) === 'origin/main') {
        const limit = args.find(arg => arg.startsWith('--max-count='));
        return accepted.slice(0, limit ? Number(limit.split('=')[1]) : undefined).join('\n');
      }
      return [
        'Returning\0returning@example.test\0drain: JIT-number xabc123→#6672 at land (#2288)',
        'Forger\0forger@example.test\0drain: JIT-number xdef456→#6673 at land (#2288)',
      ].join('\n');
    });
    const pairs = drainNumberedPairs({ cwd: '/clone', exec });
    expect(pairs).toEqual(new Set(['xabc123→6672']));
    const items = [
      { id: '6672-drained', num: '6672', bornAs: 'xabc123' },
      { id: '6673-forged', num: '6673', bornAs: 'xdef456' },
    ];
    const errors = handNumberedNewItems(exemptDrainNumberedItems(items, { drainNumbered: pairs }), []);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('6673-forged');
  });
  it('bounds the trusted identity read by time and output size', () => {
    const exec = vi.fn(() => 'Trusted\0drain@example.test\0drain: JIT-number xabc123→#42 at land (#2288)\n');
    expect(trustedDrainAuthors({ cwd: '/clone', exec })).toEqual(new Set(['Trusted\0drain@example.test']));
    expect(exec).toHaveBeenCalledWith('git', ['log', '--grep=^drain: JIT-number ', '--format=%an%x00%ae%x00%s', 'origin/main'], expect.objectContaining({ timeout: 60000, maxBuffer: 4 * 1024 * 1024 }));
    expect(trustedDrainAuthors({ exec: () => { throw new Error('history unavailable'); } })).toEqual(new Set());
  });
  it('returns final without locking or pushing when nothing needs doing', () => {
    const x = setup({ pending: false });
    expect(prepareBranchBeforeEnqueue(x.args)).toEqual({ action: 'final' });
    expect(x.lock).not.toHaveBeenCalled();
    expect(x.fs.rmSync).toHaveBeenCalled();
  });
  it('numbers under the mandatory mutex and pushes only the branch', () => {
    const x = setup();
    expect(prepareBranchBeforeEnqueue(x.args)).toMatchObject({ action: 'numbered', newHead: 'new' });
    expect(x.number).toHaveBeenCalledWith('/tmp/fake/tree', { minNext: 41 });
    expect(x.exec).toHaveBeenCalledWith('git', ['worktree', 'add', '--no-checkout', '--detach', '/tmp/fake/tree', 'old'], expect.any(Object));
    expect(x.exec).toHaveBeenCalledWith('git', ['ls-tree', '-r', '-z', 'HEAD'], expect.objectContaining({ cwd: '/tmp/fake/tree' }));
    expect(x.exec.mock.calls.some(([, args]) => args[0] === 'ls-files' && !args.includes('backlog/'))).toBe(false);
    expect(x.fs.lstatSync.mock.calls.some(([path]) => path.includes('/src'))).toBe(false);
    expect(x.lock).toHaveBeenCalledWith(expect.any(Function), { runUnlockedOnContention: false });
    expect(x.exec).toHaveBeenCalledWith('git', ['push', '--no-verify', 'origin', 'HEAD:refs/heads/topic'], expect.any(Object));
    expect(x.fs.writeFileSync).toHaveBeenCalled();
    for (const [, , options] of x.exec.mock.calls) expect(options.env).toMatchObject({ GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'core.hooksPath', GIT_CONFIG_VALUE_0: '/dev/null' });
  });
  it("real deferred numbering reuses a reservation below main's highest number without pushing a reservation", () => {
    const cwd = mkdtempSync(join(tmpdir(), 'queue-reused-reservation-'));
    const oid = 'a'.repeat(40);
    const git = vi.fn((args) => {
      if (args[0] === 'remote') return 'origin\n';
      if (args[0] === 'ls-files') return args[1] === 'backlog/*.md'
        ? 'backlog/xabc123-foo.md\n' : '';
      if (args[0] === 'ls-tree') return 'backlog/042-main.md\0backlog/043-main.md\0';
      if (args[0] === 'ls-remote') return `${oid}\trefs/card-ids/xabc123\n${oid}\trefs/number-reservations/041\n`;
      if (args[0] === 'cat-file') return JSON.stringify({
        id: 'xabc123', num: '041', owner: 'earlier-host', timestamp: '2026-11-21T00:00:00.000Z',
      }) + '\n';
      if (args[0] === 'rm') { rmSync(join(cwd, args.at(-1))); return ''; }
      if (['fetch', 'update-ref', 'grep', 'add', 'commit'].includes(args[0])) return '';
      throw Error(`unexpected numbering command ${args[0]}`);
    });
    const execFile = (cmd, args, options) => {
      expect(cmd).toBe('git');
      return git(args, options);
    };
    const spawn = (cmd, args) => ({ status: 1, stdout: execFile(cmd, args), stderr: '', signal: null });
    try {
      mkdirSync(join(cwd, 'backlog'));
      mkdirSync(join(cwd, '.claude/skills/batch-backlog-items'), { recursive: true });
      writeFileSync(join(cwd, 'backlog/xabc123-foo.md'), '---\nkind: task\n---\nFoo\n');
      vi.stubEnv('WE_DRAIN_READS_SOURCE', 'git');
      vi.stubEnv('WE_JIT_READ_SOURCE', 'worktree');
      numberingIo.git = git;
      const result = numberPendingHashes(cwd, { minNext: 44, execFile, spawn });
      expect(result).toMatchObject({ committed: true, assigned: [{ hash: 'xabc123', nnn: '041' }] });
      expect(readFileSync(join(cwd, 'backlog/041-foo.md'), 'utf8')).toContain('bornAs: xabc123');
      expect(git).toHaveBeenCalledWith(['cat-file', 'blob', oid], expect.any(Object));
      expect(git.mock.calls.some(([args]) => ['push', 'hash-object'].includes(args[0]))).toBe(false);
    } finally {
      numberingIo.git = null;
      vi.unstubAllEnvs();
      rmSync(cwd, { recursive: true, force: true });
    }
  });
  it.each(['worktree', undefined])('refuses branch numbering with read source %s before push or state write', readSource => {
    const x = setup();
    x.args.number = vi.fn(() => ({ committed: true, assigned: [{ hash: 'xabc123', nnn: '041' }],
      ...(readSource === undefined ? {} : { readSource }) }));
    const out = prepareBranchBeforeEnqueue(x.args);
    expect(out).toMatchObject({ action: 'skip', reason: expect.stringContaining('sparse worktree requires HEAD reads') });
    expect(out.reason).toContain(`read source was '${readSource ?? 'missing'}' (HEAD batch read failed or exceeded its cap)`);
    expect(x.args.number).toHaveBeenCalledTimes(1);
    expect(x.exec.mock.calls.some(([, args]) => args[0] === 'push')).toBe(false);
    expect(x.fs.writeFileSync).not.toHaveBeenCalled();
    expect(x.fs.renameSync).not.toHaveBeenCalled();
  });
  it.each(['worktree', undefined])('refuses main repair with read source %s before push', readSource => {
    const x = setup();
    const exec = vi.fn((cmd, args, options) => args[0] === 'ls-tree' && args.includes('--name-only')
      ? 'backlog/xabc123-foo.md' : x.exec(cmd, args, options));
    const number = vi.fn(() => ({ committed: true, assigned: [{ hash: 'xabc123', nnn: '041' }],
      ...(readSource === undefined ? {} : { readSource }) }));
    const out = repairHashOnMain({ ...x.args, exec, number, log: { write: vi.fn() } });
    expect(out).toMatchObject({ committed: false, pushed: false,
      warning: expect.stringContaining('sparse worktree requires HEAD reads') });
    expect(out.warning).toContain(`read source was '${readSource ?? 'missing'}' (HEAD batch read failed or exceeded its cap)`);
    expect(number).toHaveBeenCalledTimes(1);
    expect(exec.mock.calls.some(([, args]) => args[0] === 'push')).toBe(false);
    expect(x.fs.writeFileSync).not.toHaveBeenCalled();
    expect(x.fs.renameSync).not.toHaveBeenCalled();
  });
  it.each([
    { previous: 'worktree', throws: false }, { previous: 'worktree', throws: true },
    { previous: undefined, throws: false }, { previous: undefined, throws: true },
  ])('forces HEAD reads only during branch numbering and restores the environment (%j)', ({ previous, throws }) => {
    vi.stubEnv('WE_JIT_READ_SOURCE', previous);
    if (previous === undefined) delete process.env.WE_JIT_READ_SOURCE;
    try {
      const x = setup(), observed = [];
      const number = vi.fn((...args) => {
        observed.push(process.env.WE_JIT_READ_SOURCE);
        if (throws) throw new Error('numbering threw');
        return x.number(...args);
      });
      const out = prepareBranchBeforeEnqueue({ ...x.args, number });
      expect(number).toHaveBeenCalledTimes(1);
      expect(observed).toEqual(['head']);
      expect(process.env.WE_JIT_READ_SOURCE).toBe(previous);
      expect(Object.hasOwn(process.env, 'WE_JIT_READ_SOURCE')).toBe(previous !== undefined);
      expect(out).toMatchObject(throws
        ? { action: 'skip', reason: expect.stringContaining('numbering threw') }
        : { action: 'numbered' });
      if (throws) expect(x.exec.mock.calls.some(([, args]) => args[0] === 'push')).toBe(false);
    } finally { vi.unstubAllEnvs(); }
  });
  it('reports an already successful push when worktree cleanup fails', () => {
    const x = setup();
    x.fs.rmSync.mockImplementation(() => { throw new Error('cleanup denied'); });
    expect(prepareBranchBeforeEnqueue(x.args)).toEqual({
      action: 'skip', reason: 'merge-queue: worktree cleanup failed: cleanup denied; push already happened at new',
    });
    expect(x.exec.mock.calls.some(([, args]) => args[0] === 'push')).toBe(true);
  });
  it('does not claim publication when cleanup fails before a successful push', () => {
    const x = setup();
    const exec = x.args.exec;
    x.args.exec = (...args) => {
      if (args[1][0] === 'push') throw new Error('push refused');
      return exec(...args);
    };
    x.fs.rmSync.mockImplementation(() => { throw new Error('cleanup denied'); });
    expect(prepareBranchBeforeEnqueue(x.args)).toEqual({ action: 'skip', reason: 'merge-queue: worktree cleanup failed: cleanup denied' });
  });
  it('allocates above another queued PR reservation', () => {
    const x = setup({ state: JSON.stringify({ reservations: [{ repo: 'r', num: 9, headRef: 'other', nnns: [72], at: 'now' }] }) });
    prepareBranchBeforeEnqueue(x.args);
    expect(x.number).toHaveBeenCalledWith('/tmp/fake/tree', { minNext: 73 });
  });
  it('refuses moved heads, unreadable state and lock contention', () => {
    for (const options of [{ head: 'moved' }, { state: '{broken' }]) {
      const x = setup(options);
      expect(prepareBranchBeforeEnqueue(x.args).action).toBe('skip');
      expect(x.number).not.toHaveBeenCalled();
      expect(x.fs.writeFileSync).not.toHaveBeenCalled();
    }
    const x = setup(); x.args.lock = () => ({ ran: false });
    expect(prepareBranchBeforeEnqueue(x.args).reason).toContain('mutex');
  });
  const noWrites = (x) => {
    expect(x.exec.mock.calls.some(([, args]) => args[0] === 'push')).toBe(false);
    expect(x.fs.writeFileSync).not.toHaveBeenCalled();
  };
  it('branch numbering refuses before push when drain checkout is stale or restamp would refuse', () => {
    const x = setup({ behind: '38' });
    const out = prepareBranchBeforeEnqueue(x.args);
    expect(out).toMatchObject({ action: 'skip', reason: expect.stringContaining('38 commit(s) behind origin/main') });
    expect(x.number).not.toHaveBeenCalled();
    noWrites(x);
    // finishBranchPreparation turns the refusal into a needs-you event and no enqueue.
    const emit = vi.fn(() => Promise.resolve());
    const revalidationAborted = [];
    expect(finishBranchPreparation(out, { c: x.args.c, revalidationAborted, needsAcceptanceRestamp: () => false, restampAcceptance: vi.fn(), log: { write: vi.fn() }, emit })).toBe(false);
    expect(emit).toHaveBeenCalledWith(expect.objectContaining({ kind: 'needs-you', pr: 4, daemon: 'drain' }));
    expect(revalidationAborted[0].reason).toContain('behind origin/main');
  });
  it.each(['', 'garbage', '-1'])('refuses when the behind count is unreadable (%j)', (behind) => {
    const x = setup({ behind });
    expect(prepareBranchBeforeEnqueue(x.args)).toMatchObject({ action: 'skip', reason: expect.stringContaining('refused') });
    noWrites(x);
  });
  it('refuses when a git read fails during the freshness check', () => {
    const x = setup({ behind: new Error('fatal: bad revision') });
    expect(prepareBranchBeforeEnqueue(x.args)).toMatchObject({ action: 'skip', reason: expect.stringContaining('bad revision') });
    expect(x.number).not.toHaveBeenCalled();
    noWrites(x);
  });
  it('proceeds on a fresh checkout with valid numbers', () => {
    const x = setup({ behind: '0' });
    expect(prepareBranchBeforeEnqueue(x.args)).toMatchObject({ action: 'numbered', newHead: 'new' });
    expect(x.exec.mock.calls.some(([, args]) => args[0] === 'push')).toBe(true);
  });
  it.each([['taken on main', '040'], ['below main highest', '010'], ['not a number', 'abc']])('numbered names must be valid against origin/main before push (%s)', (_label, nnn) => {
    const x = setup();
    const real = x.args.number;
    x.args.number = vi.fn((...a) => ({ ...real(...a), assigned: [{ hash: 'xabc123', nnn }] }));
    const out = prepareBranchBeforeEnqueue(x.args);
    expect(out).toMatchObject({ action: 'skip', reason: expect.stringContaining('not valid against origin/main') });
    noWrites(x);
  });
  it.each([
    ['copies a card on main', 'backlog/040-main.md\nbacklog/040-other.md'],
    ['copies a card before its original in the listing', 'backlog/040-other.md\nbacklog/040-main.md'],
    ['duplicate numeric name', 'backlog/041-foo.md\nbacklog/041-bar.md'],
    ['padded alias of an existing number', 'backlog/040-main.md\nbacklog/40-other.md'],
    ['two renamed paths for one existing card', 'backlog/040-renamed.md\nbacklog/040-other.md'],
  ])('numbered names must be valid against origin/main before push (tracked filename %s)', (_label, listing) => {
    const x = setup();
    const orig = x.exec.getMockImplementation();
    x.exec.mockImplementation((cmd, args, o) => (args[0] === 'ls-files' && x.number.mock.calls.length ? listing : orig(cmd, args, o)));
    const out = prepareBranchBeforeEnqueue(x.args);
    expect(out).toMatchObject({ action: 'skip', reason: expect.stringContaining('numbered card name(s) not valid against origin/main') });
    noWrites(x);
  });
  it.each(['040', '40'])('refuses an independent collision added on main after branching (%s)', (id) => {
    const x = setup();
    const orig = x.exec.getMockImplementation();
    x.exec.mockImplementation((cmd, args, o) => {
      // The PR never contained main's 040 card, so it cannot delete it on merge.
      if (args[0] === 'diff') return `backlog/${id}-other.md\0backlog/041-foo.md\0`;
      if (args[0] === 'ls-files') return `backlog/${id}-other.md\0backlog/${x.number.mock.calls.length ? '041' : 'xabc123'}-foo.md\0`;
      return orig(cmd, args, o);
    });
    const out = prepareBranchBeforeEnqueue(x.args);
    expect(out).toMatchObject({ action: 'skip', reason: expect.stringContaining('numbered card name(s) not valid against origin/main') });
    noWrites(x);
    const emit = vi.fn();
    expect(finishBranchPreparation(out, { c: x.args.c, revalidationAborted: [], needsAcceptanceRestamp: () => false,
      restampAcceptance: vi.fn(), log: { write: vi.fn() }, emit })).toBe(false);
    expect(emit).toHaveBeenCalledWith(expect.objectContaining({ kind: 'needs-you', pr: 4 }));
  });
  it('refuses when branch deletion evidence cannot be read', () => {
    const x = setup();
    const orig = x.exec.getMockImplementation();
    x.exec.mockImplementation((cmd, args, o) => {
      if (args[0] === 'diff') throw new Error('merge base unavailable');
      return orig(cmd, args, o);
    });
    expect(prepareBranchBeforeEnqueue(x.args)).toMatchObject({ action: 'skip', reason: expect.stringContaining('merge base unavailable') });
    noWrites(x);
  });
  it.each(['040', '40'])('allows a slug rename preserving card number %s beside a newly numbered card', (id) => {
    const x = setup();
    const orig = x.exec.getMockImplementation();
    x.exec.mockImplementation((cmd, args, o) => {
      if (args[0] === 'diff') {
        expect(args).toEqual(['diff', '--no-renames', '--name-only', '--diff-filter=AD', '-z', 'origin/main...HEAD', '--', 'backlog/']);
        expect(o.cwd).toBe('/tmp/fake/tree');
        return `backlog/040-main.md\0backlog/${id}-renamed.md\0backlog/041-foo.md\0`;
      }
      return args[0] === 'ls-files' && x.number.mock.calls.length
        ? `backlog/${id}-renamed.md\nbacklog/041-foo.md` : orig(cmd, args, o);
    });
    expect(prepareBranchBeforeEnqueue(x.args)).toMatchObject({ action: 'numbered', newHead: 'new' });
    expect(x.exec.mock.calls.some(([, args]) => args[0] === 'push')).toBe(true);
  });
  it.each([
    ['unchanged shared filename', 'backlog/040-main.md', 'backlog/040-main.md', '', 'numbered'],
    ['main renamed a shared card', 'backlog/040-renamed.md', 'backlog/040-main.md', '', 'numbered'],
    ['branch deleted a shared card', 'backlog/040-main.md', '', 'backlog/040-main.md\0', 'numbered'],
    ['branch rename collides with a new main path', 'backlog/040-new-on-main.md', 'backlog/40-renamed.md', 'backlog/040-main.md\0backlog/40-renamed.md\0', 'skip'],
  ])('validates surviving merge paths: %s', (_label, mainName, branchName, changed, action) => {
    const x = setup();
    const orig = x.exec.getMockImplementation();
    x.exec.mockImplementation((cmd, args, o) => {
      if (args[0] === 'diff') return `${changed}backlog/041-foo.md\0`;
      if (args[0] === 'ls-tree' && args.includes('--name-only')) return `${mainName}\0`;
      if (args[0] === 'ls-files') return `${branchName}\0backlog/${x.number.mock.calls.length ? '041' : 'xabc123'}-foo.md\0`;
      return orig(cmd, args, o);
    });
    expect(prepareBranchBeforeEnqueue(x.args)).toMatchObject({ action });
    if (action === 'skip') noWrites(x);
    else expect(x.exec.mock.calls.some(([, args]) => args[0] === 'push')).toBe(true);
  });
  it.each(['stale', 'fresh', 'fetch failure', 'unreadable count'])('refreshes the separate code clone before trusting its origin/main (%s)', (mode) => {
    const x = setup();
    x.args.codeRoot = '/code-clone/scripts/lib';
    const orig = x.exec.getMockImplementation();
    let fetched = false;
    x.exec.mockImplementation((cmd, args, o) => {
      if (o.cwd === x.args.codeRoot) {
        if (args[0] === 'fetch') {
          if (mode === 'fetch failure') throw new Error('code fetch failed');
          fetched = true;
        }
        if (args[0] === 'rev-list') return fetched ? (mode === 'stale' ? '5\n' : mode === 'unreadable count' ? '' : '0\n') : '0\n';
      }
      return orig(cmd, args, o);
    });
    const out = prepareBranchBeforeEnqueue(x.args);
    if (mode === 'fresh') {
      expect(out.action).toBe('numbered');
      expect(fetched).toBe(true);
      const codeOps = x.exec.mock.calls.filter(([, , o]) => o.cwd === x.args.codeRoot).map(([, args]) => args[0]);
      expect(codeOps).toEqual(['fetch', 'rev-list']);
    } else {
      expect(out).toMatchObject({ action: 'skip', reason: expect.stringContaining(mode === 'stale' ? 'drain code checkout is 5 commit(s) behind' : mode === 'fetch failure' ? 'code fetch failed' : 'freshness unreadable') });
      expect(x.number).not.toHaveBeenCalled();
      noWrites(x);
    }
  });
  it('refuses when the code checkout (restamp script location) is stale although the data checkout is fresh', () => {
    const x = setup();
    const orig = x.exec.getMockImplementation();
    x.exec.mockImplementation((cmd, args, o) => (args[0] === 'rev-list' && o.cwd !== '/clone' ? '5\n' : orig(cmd, args, o)));
    expect(prepareBranchBeforeEnqueue(x.args)).toMatchObject({ action: 'skip', reason: expect.stringContaining('drain code checkout is 5 commit(s) behind') });
    expect(x.number).not.toHaveBeenCalled();
    noWrites(x);
  });
  it('leaves a numeric unresolved manifest card final without committing or pushing', () => {
    const x = setup({ pending: false });
    x.args.c = { ...x.args.c, hasManifest: true, item: '041' };
    x.fs.readFileSync.mockImplementation((path) => path.endsWith('.md') ? '---\nstatus: open\n---\n' : '{"reservations":[]}');
    expect(prepareBranchBeforeEnqueue(x.args)).toEqual({ action: 'final' });
    expect(x.number).not.toHaveBeenCalled();
    expect(x.lock).not.toHaveBeenCalled();
    expect(x.fs.writeFileSync).not.toHaveBeenCalled();
    expect(x.exec.mock.calls.some(([, args]) => ['push', 'commit'].includes(args[0]))).toBe(false);
  });
  it('numbers a hash manifest card without resolving it', () => {
    const x = setup();
    x.args.c = { ...x.args.c, hasManifest: true, item: 'xabc123' };
    x.fs.readFileSync.mockImplementation((path) => path.endsWith('.md') ? '---\nstatus: open\n---\n' : '{"reservations":[]}');
    expect(prepareBranchBeforeEnqueue(x.args)).toEqual({ action: 'numbered', newHead: 'new', assigned: [{ hash: 'xabc123', nnn: '041' }] });
    expect(x.exec.mock.calls.some(([, args]) => args[0] === 'commit')).toBe(false);
    expect(x.fs.writeFileSync.mock.calls.some(([path]) => path.endsWith('.md'))).toBe(false);
  });
  it('refuses failed numbering without pushing', () => {
    const x = setup(); x.args.number = () => ({ assigned: [], error: 'number failed' });
    expect(prepareBranchBeforeEnqueue(x.args).reason).toContain('number failed');
    expect(x.exec.mock.calls.some(([, args]) => args[0] === 'push')).toBe(false);
  });
  it('names the held hash card and why when numbering leaves it pending (#6891)', () => {
    const x = setup();
    const reason = 'bornAs xabc123 already numbered as backlog/8354-foo.md on origin/main but this copy\'s body differs — not minting a second number';
    x.args.number = () => ({ assigned: [], committed: false, held: [{ hash: 'xabc123', citedBy: [], reason }] });
    const out = prepareBranchBeforeEnqueue(x.args);
    expect(out.action).toBe('skip');
    expect(out.reason).toContain('backlog/xabc123-foo.md');
    expect(out.reason).toContain('already numbered as backlog/8354-foo.md on origin/main');
    expect(out.reason).toContain('Fixer:');
    expect(x.exec.mock.calls.some(([, args]) => args[0] === 'push')).toBe(false);
  });
  it('still names a pending hash card that has no recorded held reason', () => {
    const x = setup(); x.args.number = () => ({ assigned: [], committed: false });
    expect(prepareBranchBeforeEnqueue(x.args).reason).toContain('backlog/xabc123-foo.md: numbering left it unnumbered with no recorded reason');
  });
  it('refuses invalid reservation schemas instead of overwriting them', () => {
    for (const state of ['{}', '{"reservations":[{}]}', '{"reservations":null}']) {
      const x = setup({ state });
      expect(prepareBranchBeforeEnqueue(x.args).reason).toContain('unreadable');
      expect(x.fs.writeFileSync).not.toHaveBeenCalled();
    }
  });
  it('records re-stamp refusal without relaxing acceptance', () => {
    const aborted = [];
    expect(finishBranchPreparation({ action: 'numbered', newHead: '123456789abcd' }, { c: { num: 4 }, revalidationAborted: aborted, needsAcceptanceRestamp: () => true, restampAcceptance: () => ({ ok: false, reason: 'net diff changed' }), log: { write() {} } })).toBe(false);
    expect(aborted[0].reason).toContain('acceptance re-stamp failed: net diff changed');
  });
  it('emits needs-you through the default daemon writer when branch numbering is refused', () => {
    appendDaemonEvent.mockClear();
    const reason = 'merge-queue: branch numbering refused: unsafe backlog card path';
    const aborted = [];
    expect(finishBranchPreparation({ action: 'skip', reason }, {
      c: { num: 6055 }, revalidationAborted: aborted, log: { write() {} },
    })).toBe(false);
    expect(aborted).toEqual([{ num: 6055, repo: undefined, reason }]);
    expect(appendDaemonEvent).toHaveBeenCalledTimes(1);
    expect(appendDaemonEvent).toHaveBeenCalledWith({
      kind: 'needs-you', pr: 6055, daemon: 'drain',
      detail: `PR #6055: branch numbering refused (${reason}) - the PR was not enqueued; fix the cause or number it by hand`,
    });
  });
  it.each(['numbered', 'final'])('does not emit needs-you for %s branch preparation', action => {
    const emit = vi.fn();
    expect(finishBranchPreparation({ action, newHead: '123456789abcd' }, {
      c: { num: 6055 }, revalidationAborted: [], needsAcceptanceRestamp: () => false,
      log: { write() {} }, emit,
    })).toBe(action === 'final');
    expect(emit).not.toHaveBeenCalled();
  });
  it.each(['throw', 'reject'])('swallows a daemon emitter %s without changing the skip outcome', async failure => {
    const emit = vi.fn(() => {
      if (failure === 'throw') throw new Error('event storage unavailable');
      return Promise.reject(new Error('event storage unavailable'));
    });
    expect(finishBranchPreparation({ action: 'skip', reason: 'numbering mutex refused' }, {
      c: { num: 6055 }, revalidationAborted: [], log: { write() {} }, emit,
    })).toBe(false);
    expect(emit).toHaveBeenCalledTimes(1);
    expect(emit).toHaveBeenCalledWith({
      kind: 'needs-you', pr: 6055, daemon: 'drain',
      detail: 'PR #6055: branch numbering refused (numbering mutex refused) - the PR was not enqueued; fix the cause or number it by hand',
    });
    await Promise.resolve();
  });
});

import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, relative } from 'node:path';
import { withNumberingLock } from '../../readiness/drain-lock.mjs';
import { buildFollowupInput } from '../drain-followup-job.mjs';
import { workflowEditHold } from '../merge-queue-enqueue.mjs';
import { withHooksDisabled, fallbackMinNext, repairHashOnMain, openReservationPr, probeQueuedLand, sweepQueuedHashCards } from '../queue-branch-numbering.mjs';

describe('assertTrackedTreeEntries', () => {
  it('allows both confined convenience directory links using only tree objects', () => {
    const readBlob = vi.fn(sha => sha === 'b'.repeat(40) ? '../skills-src' : '../agent-memory-src');
    const entries = treeEntry('.claude/skills', '120000', 'b'.repeat(40))
      + treeEntry('.claude/agent-memory', '120000', 'c'.repeat(40))
      + treeEntry('skills-src/nested/example.md') + treeEntry('agent-memory-src/example.md')
      + treeEntry('scripts/executable', '100755');
    expect(() => numberingWorktrees.assertTrackedTreeEntries(entries, readBlob)).not.toThrow();
    expect(readBlob.mock.calls).toEqual([['b'.repeat(40)], ['c'.repeat(40)]]);
  });
  it('refuses a chained convenience link whose lexical normalization hides an escape', () => {
    const entries = treeEntry('.claude/agent-memory', '120000', 'b'.repeat(40))
      + treeEntry('.claude/skills', '120000', 'c'.repeat(40))
      + treeEntry('agent-memory-src/example.md') + treeEntry('outside/sentinel.md');
    const readBlob = sha => sha === 'b'.repeat(40) ? '../agent-memory-src' : '../.claude/agent-memory/../../outside';
    expect(() => numberingWorktrees.assertTrackedTreeEntries(entries, readBlob)).toThrow(/symlink/);
  });
  it.each([
    ['the other convenience link', '../.claude/agent-memory'],
    ['itself', '../.claude/skills'],
    ['a descendant of the other link', '../.claude/agent-memory/nested'],
    ['a directory containing the links', '.'],
  ])('refuses a convenience link targeting %s', (_name, target) => {
    const entries = treeEntry('.claude/agent-memory', '120000', 'b'.repeat(40))
      + treeEntry('.claude/skills', '120000', 'c'.repeat(40)) + treeEntry('agent-memory-src/example.md');
    expect(() => numberingWorktrees.assertTrackedTreeEntries(entries,
      sha => sha === 'b'.repeat(40) ? '../agent-memory-src' : target)).toThrow(/symlink/);
  });
  it('refuses a later parent segment even when lexical normalization names a tracked directory', () => {
    const entries = treeEntry('.claude/skills', '120000') + treeEntry('a/example.md') + treeEntry('b/example.md');
    expect(() => numberingWorktrees.assertTrackedTreeEntries(entries, () => '../a/../b')).toThrow(/symlink/);
  });
  it.each(['/outside', '../../outside', '', '..'])('refuses an escaping or empty convenience-link target: %j', target => {
    expect(() => numberingWorktrees.assertTrackedTreeEntries(treeEntry('.claude/skills', '120000'), () => target))
      .toThrow('symlinked path escapes worktree: .claude/skills');
  });
  it('refuses a symlink elsewhere before reading its blob', () => {
    const readBlob = vi.fn();
    expect(() => numberingWorktrees.assertTrackedTreeEntries(treeEntry('src/link', '120000'), readBlob))
      .toThrow('symlinked tracked path refused: src/link');
    expect(readBlob).not.toHaveBeenCalled();
  });
  it('refuses a leading-space symlink independently of its regular trimmed twin', () => {
    const readBlob = vi.fn();
    expect(() => numberingWorktrees.assertTrackedTreeEntries(treeEntry(' x', '120000') + treeEntry('x'), readBlob))
      .toThrow('symlinked tracked path refused:  x');
    expect(readBlob).not.toHaveBeenCalled();
  });
  it.each([['160000', 'commit'], ['040000', 'tree'], ['100600', 'blob']])('refuses non-regular mode %s', (mode, type) => {
    const readBlob = vi.fn();
    expect(() => numberingWorktrees.assertTrackedTreeEntries(treeEntry('other', mode, 'a'.repeat(40), type), readBlob))
      .toThrow('non-regular tracked path refused: other');
    expect(readBlob).not.toHaveBeenCalled();
  });
  it.each(['../target.md', '../missing'])('refuses a convenience link to a file or absent directory: %s', target => {
    expect(() => numberingWorktrees.assertTrackedTreeEntries(
      treeEntry('.claude/agent-memory', '120000') + treeEntry('target.md'), () => target,
    )).toThrow('symlinked non-directory refused: .claude/agent-memory');
  });
  it.each(['/absolute', '../escape', 'a/../b', 'a/./b', 'a//b'])('rejects unsafe tracked path parts before blob IO: %s', path => {
    const readBlob = vi.fn();
    expect(() => numberingWorktrees.assertTrackedTreeEntries(treeEntry(path), readBlob)).toThrow('unsafe tracked path');
    expect(readBlob).not.toHaveBeenCalled();
  });
  it('fails closed when the convenience-link blob cannot be read', () => {
    expect(() => numberingWorktrees.assertTrackedTreeEntries(treeEntry('.claude/skills', '120000'), () => {
      throw new Error('blob unavailable');
    })).toThrow('blob unavailable');
  });
});

describe('sparse numbering worktree (real git)', () => {
  const sparseDirs = ['backlog/', 'docs/agent/', 'agent-memory-src/', 'scripts/conveyor/flows/', 'scripts/conveyor/soak/breaks/'];
  let root, repo, rev, git, calls;
  beforeEach(() => {
    const inheritedGitKeys = Object.keys(process.env).filter(key => /^GIT_CONFIG_(?:KEY|VALUE)_/.test(key));
    for (const key of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_CONFIG_COUNT', ...inheritedGitKeys]) {
      vi.stubEnv(key, undefined);
      // Some runner environments serialize undefined; readGit also inherits this env.
      delete process.env[key];
    }
    vi.stubEnv('GIT_CONFIG_NOSYSTEM', '1'); vi.stubEnv('GIT_CONFIG_GLOBAL', '/dev/null');
    vi.stubEnv('WE_DRAIN_READS_SOURCE', 'git'); vi.stubEnv('WE_JIT_READ_SOURCE', 'worktree');
    root = mkdtempSync(join(tmpdir(), 'queue-sparse-parity-'));
    repo = join(root, 'repo'); mkdirSync(repo);
    calls = [];
    const hermeticExec = (command, args, options) => {
      const env = { ...process.env, ...options.env };
      for (const key of Object.keys(env)) {
        if (/^GIT_(?:DIR|WORK_TREE|INDEX_FILE|CONFIG_COUNT)$/.test(key) || /^GIT_CONFIG_(?:KEY|VALUE)_/.test(key)) delete env[key];
      }
      env.GIT_CONFIG_NOSYSTEM = '1'; env.GIT_CONFIG_GLOBAL = '/dev/null';
      return execFileSync(command, args, { ...options, env });
    };
    // Same signature and NUL-preserving output as safeGit; all remotes are local.
    git = (args, cwd = repo, env = {}) => {
      calls.push({ args, cwd });
      const out = hermeticExec('git', args, { cwd, encoding: 'utf8', stdio: 'pipe',
        env, timeout: 30_000, maxBuffer: 8 * 1024 * 1024 });
      return args.includes('-z') ? out : out.trim();
    };
    const write = (path, text) => {
      mkdirSync(join(repo, path, '..'), { recursive: true }); writeFileSync(join(repo, path), text);
    };
    git(['init', '-q', '-b', 'main']);
    git(['config', 'user.name', 'Test']); git(['config', 'user.email', 'test@example.test']);
    git(['config', 'commit.gpgsign', 'false']); git(['config', 'core.hooksPath', '/dev/null']);
    git(['config', 'gc.auto', '0']); git(['config', 'maintenance.auto', 'false']);
    const origin = join(root, 'origin.git');
    git(['init', '--bare', '-q', '-b', 'main', origin]); git(['remote', 'add', 'origin', origin]);
    // info/exclude applies even when the root .gitignore is deliberately sparse.
    write('.git/info/exclude', '.claude/skills/batch-backlog-items/id-ledger.json\n');
    write('backlog/010-old.md', '---\nkind: story\nstatus: resolved\n---\n# Old\n');
    git(['add', '.']); git(['commit', '-qm', 'main seed']); git(['push', '-q', 'origin', 'main']);
    git(['branch', 'topic']); git(['symbolic-ref', 'HEAD', 'refs/heads/topic']);
    write('backlog/xabc123-alpha.md', '---\nkind: story\nstatus: open\nrelatedReport: reports/parity-xabc123.md\n---\n# Alpha\n\nSee [notes](reports/parity-xdef456-notes.md).\n');
    write('reports/parity-xabc123.md', '# Alpha report\n');
    write('reports/parity-xdef456-notes.md', '# Beta notes\n');
    write('backlog/xdef456-beta.md', '---\nkind: story\nstatus: open\nblockedBy: [xabc123]\n---\n# Beta\n');
    write('backlog/011-referrer.md', '---\nkind: story\nblockedBy: [xdef456]\n---\nSee #xabc123 and #xdef456.\n');
    write('backlog/012-referrer.md', '---\nkind: story\nblockedBy: [xabc123]\n---\nSee #xdef456.\n');
    write('docs/agent/parity.md', 'See #xabc123 and #xdef456.\n');
    write('agent-memory-src/parity.md', 'Remember #xdef456 and #xabc123.\n');
    write('scripts/conveyor/flows/parity.flow.json', JSON.stringify({ id: 'parity', cite: 'backlog/xabc123-alpha.md:7',
      states: [{ id: 'failed', terminal: true, outcome: 'failure', escalation: null, ack: { 'silent-failure': 'xdef456' } }] }));
    write('scripts/conveyor/soak/breaks/parity.mjs', "export default { card: 'xdef456', run() {} };\n");
    for (let i = 0; i < 150; i++) write(`${i % 2 ? 'src' : 'assets/nested'}/unrelated-${i}.txt`, `unrelated ${i}\n`);
    git(['add', '.']); git(['commit', '-qm', 'pending numbering fixture']); rev = git(['rev-parse', 'HEAD']);
  });
  afterEach(() => { try { if (root) rmSync(root, { recursive: true, force: true }); } finally { vi.unstubAllEnvs(); } });
  function worktrees(relativeGitPath = false, addWorktree = numberingWorktrees.addNumberingWorktree, suffix = '') {
    const full = join(root, `full${suffix}`), sparse = join(root, `sparse${suffix}`);
    git(['worktree', 'add', '--detach', full, rev]);
    const start = calls.length;
    addWorktree((args, cwd, env) => {
      const out = git(args, cwd, env);
      return relativeGitPath && args.includes('--git-path') ? relative(sparse, resolve(sparse, out)) : out;
    }, sparse, rev);
    return { full, sparse, helperCalls: calls.slice(start) };
  }
  function regularFiles(dir) {
    return realFs.readdirSync(dir, { withFileTypes: true }).filter(entry => entry.name !== '.git')
      .flatMap(entry => entry.isDirectory() ? regularFiles(join(dir, entry.name)) : entry.isFile() ? [join(dir, entry.name)] : []);
  }
  it('holds unswept hash-path citations identically in sparse HEAD reads and full worktree reads', () => {
    vi.stubEnv('WE_JIT_UNSWEPT_CITE_POLICY', undefined);
    delete process.env.WE_JIT_UNSWEPT_CITE_POLICY;
    writeFileSync(join(repo, 'src/cites.js'), '// backlog/xabc123-alpha.md:1\n// backlog/xdef456-beta.md:1\n');
    git(['add', 'src/cites.js']); git(['commit', '-qm', 'unswept hash-path citations']);
    rev = git(['rev-parse', 'HEAD']);
    const { full, sparse } = worktrees();
    expect(existsSync(join(full, 'src/cites.js'))).toBe(true);
    expect(existsSync(join(sparse, 'src/cites.js'))).toBe(false);
    const results = [[full, 'worktree'], [sparse, 'head']].map(([tree, source]) => {
      vi.stubEnv('WE_JIT_READ_SOURCE', source);
      mkdirSync(join(tree, '.claude/skills/batch-backlog-items'), { recursive: true });
      const result = numberPendingHashes(tree, { minNext: 100 });
      expect(result.readSource).toBe(source);
      expect(result).toMatchObject({ committed: false, assigned: [], held: [
        { hash: 'xabc123', citedBy: ['src/cites.js'] }, { hash: 'xdef456', citedBy: ['src/cites.js'] },
      ] });
      expect(git(['rev-parse', 'HEAD'], tree)).toBe(rev);
      expect(git(['status', '--porcelain'], tree)).toBe('');
      return result;
    });
    expect(results[1].held).toEqual(results[0].held);
    expect(results[1].committed).toBe(results[0].committed);
    expect(git(['rev-parse', 'HEAD^{tree}'], sparse)).toBe(git(['rev-parse', 'HEAD^{tree}'], full));
  }, 30_000);
  it('has golden parity with full checkout: identical committed tree and every reference rewrite', () => {
    let expectedTree;
    for (const source of ['worktree', 'head']) {
      vi.stubEnv('WE_JIT_READ_SOURCE', source);
      const { full, sparse } = worktrees(false, undefined, `-${source}`);
      const results = [full, sparse].map(tree => {
        mkdirSync(join(tree, '.claude/skills/batch-backlog-items'), { recursive: true });
        return numberPendingHashes(tree, { minNext: 100 });
      });
      for (const result of results) {
        expect(result, result.error).toMatchObject({ committed: true, assigned: [
          { hash: 'xabc123', nnn: '100' }, { hash: 'xdef456', nnn: '101' },
        ] });
      }
      expect(results[1].assigned).toEqual(results[0].assigned);
      const treeSha = git(['rev-parse', 'HEAD^{tree}'], full);
      expectedTree ??= treeSha;
      expect(treeSha).toBe(expectedTree);
      expect(git(['rev-parse', 'HEAD^{tree}'], sparse)).toBe(expectedTree);
      for (const tree of [full, sparse]) {
        const read = path => readFileSync(join(tree, path), 'utf8');
        expect(read('backlog/100-alpha.md')).toContain('relatedReport: reports/parity-100.md');
        expect(read('backlog/100-alpha.md')).toContain('[notes](reports/parity-101-notes.md)');
        expect(git(['ls-tree', '-r', '--name-only', '-z', 'HEAD', '--', 'reports/'], tree).split('\0').filter(Boolean))
          .toEqual(['reports/parity-100.md', 'reports/parity-101-notes.md']);
        expect(git(['show', 'HEAD:reports/parity-100.md'], tree)).toBe('# Alpha report');
        expect(git(['show', 'HEAD:reports/parity-101-notes.md'], tree)).toBe('# Beta notes');
        expect(read('backlog/101-beta.md')).toContain('blockedBy: [100]');
        expect(read('backlog/011-referrer.md')).toContain('blockedBy: [101]');
        expect(read('backlog/012-referrer.md')).toContain('blockedBy: [100]');
        expect(read('docs/agent/parity.md')).toContain('See #100 and #101.');
        expect(read('agent-memory-src/parity.md')).toContain('Remember #101 and #100.');
        const flow = JSON.parse(read('scripts/conveyor/flows/parity.flow.json'));
        expect(flow.cite).toBe('backlog/100-alpha.md:7');
        expect(flow.states[0].ack['silent-failure']).toBe('#101');
        expect(read('scripts/conveyor/soak/breaks/parity.mjs')).toContain("card: '101'");
        expect(git(['status', '--porcelain'], tree)).toBe('');
      }
    }
  }, 30_000);
  it.each([false, true])('bounds files to the five sparse directories with a full clean index (relative git-path=%s)', relativeGitPath => {
    const configBefore = readFileSync(join(repo, '.git/config'), 'utf8');
    const { full, sparse, helperCalls } = worktrees(relativeGitPath);
    const tracked = git(['ls-files', '-z'], full).split('\0').filter(Boolean);
    const expected = tracked.filter(path => sparseDirs.some(dir => path.startsWith(dir)));
    const pendingHashes = tracked.filter(path => /^backlog\/x[0-9a-z]{6}-[^/]+\.md$/.test(path))
      .map(path => path.slice('backlog/'.length, 'backlog/'.length + 7));
    const extraHashPaths = tracked.filter(path => !expected.includes(path) && pendingHashes.some(hash => path.includes(hash)));
    expect(extraHashPaths).toEqual(['reports/parity-xabc123.md', 'reports/parity-xdef456-notes.md']);
    expect(regularFiles(sparse).length).toBeLessThanOrEqual(expected.length + extraHashPaths.length);
    expect(regularFiles(sparse).length).toBeLessThan(regularFiles(full).length);
    for (const path of expected) expect(realFs.statSync(join(sparse, path)).isFile()).toBe(true);
    expect(git(['ls-files', '-z'], sparse)).toBe(git(['ls-files', '-z'], full));
    expect(git(['status', '--porcelain'], sparse)).toBe('');
    const rawPath = git(['-C', sparse, 'rev-parse', '--git-path', 'info/sparse-checkout']);
    expect(readFileSync(resolve(sparse, rawPath), 'utf8').trim().split('\n')).toEqual([
      ...sparseDirs.map(dir => `/${dir}`), '/reports/parity-xabc123.md', '/reports/parity-xdef456-notes.md',
    ]);
    expect(readFileSync(join(repo, '.git/config'), 'utf8')).toBe(configBefore);
    expect(helperCalls).toContainEqual({ args: ['worktree', 'add', '--no-checkout', '--detach', sparse, rev], cwd: repo });
    expect(helperCalls).toContainEqual({ args: ['-c', 'core.sparseCheckout=true', '-c', 'core.sparseCheckoutCone=false', 'read-tree', '-mu', 'HEAD'], cwd: sparse });
    expect(helperCalls.some(({ args }) => args.some(arg => ['checkout', 'switch', 'sparse-checkout', 'config'].includes(arg)))).toBe(false);
    expect(helperCalls.some(({ args }) => args.includes('--git-path') && args.includes('info/sparse-checkout'))).toBe(true);
  }, 30_000);
});

it.each([
  'backlog/xprg7e1-reap-lane-leases-whose-owner-is-dead-using-a-durable-owner-p.md',
  'backlog/xsewwno-fix-daemon-must-not-count-lane-acquire-contention-as-a-fix-a.md',
  'backlog/raised-by/5360/5839-c45b28a53b6cbe632235b6a7.md',
  'backlog/raised-by/5360/Ab_9.ledger-note.md',
])('accepts regular PR #6055 cards and raised-by ledger paths: %s', path => {
  const root = mkdtempSync(join(tmpdir(), 'queue-card-path-'));
  try {
    mkdirSync(join(root, path, '..'), { recursive: true });
    writeFileSync(join(root, path), 'ledger or card\n');
    expect(() => assertWorktreeCard(root, path)).not.toThrow();
  } finally { rmSync(root, { recursive: true, force: true }); }
});

it.each([
  'backlog/a/b.md', 'backlog/raised-by/x/../y.md',
  'backlog/raised-by/x/y.md', 'backlog/raised-by/5360/a/b.md',
  'backlog/raised-by/5360/a..b.md', 'backlog/a..b.md',
  'backlog/raised-by/5360/a b.md', 'backlog/raised-by/5360/a.txt',
  'backlog/raised-by/5360/a\0.md', 'backlog/a\0.md',
])('fails closed on unsafe backlog paths before filesystem IO: %s', path => {
  const fs = { lstatSync: vi.fn() };
  expect(() => assertWorktreeCard('unused', path, fs)).toThrow('unsafe backlog card path');
  expect(fs.lstatSync).not.toHaveBeenCalled();
});

it.each(['backlog', 'backlog/raised-by', 'backlog/raised-by/5360', 'backlog/raised-by/5360/5839-c45b28a53b6cbe632235b6a7.md'])(
  'rejects a real symlink at %s in a raised-by path without changing its target', link => {
    const root = mkdtempSync(join(tmpdir(), 'queue-ledger-symlink-'));
    try {
      const tree = join(root, 'tree');
      const path = 'backlog/raised-by/5360/5839-c45b28a53b6cbe632235b6a7.md';
      const suffix = path.slice(link.length);
      const target = join(root, 'outside');
      if (suffix) mkdirSync(join(target + suffix, '..'), { recursive: true });
      const text = 'ledger stays unchanged\n';
      writeFileSync(target + suffix, text);
      mkdirSync(join(tree, link, '..'), { recursive: true });
      symlinkSync(target, join(tree, link));
      expect(() => assertWorktreeCard(tree, path)).toThrow(/symlink/);
      expect(readFileSync(target + suffix, 'utf8')).toBe(text);
    } finally { rmSync(root, { recursive: true, force: true }); }
  },
);

it('rejects a real external card symlink and leaves the target unchanged', () => {
  const root = mkdtempSync(join(tmpdir(), 'queue-symlink-'));
  try {
    const tree = join(root, 'tree'); mkdirSync(join(tree, 'backlog'), { recursive: true });
    const outside = join(root, 'outside.md'); const text = '---\nstatus: open\n---\n';
    writeFileSync(outside, text); symlinkSync(outside, join(tree, 'backlog/xabc123-card.md'));
    expect(() => assertWorktreeCard(tree, 'backlog/xabc123-card.md')).toThrow(/symlink/);
    expect(readFileSync(outside, 'utf8')).toBe(text);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

it.each([false, true])('permits confined convenience links and refuses escaping links before numbering (external=%s)', external => {
  const root = mkdtempSync(join(tmpdir(), 'queue-directory-link-'));
  try {
    const temporary = join(root, 'temporary');
    const tree = join(temporary, 'tree');
    mkdirSync(join(tree, 'backlog'), { recursive: true }); mkdirSync(join(tree, '.claude'));
    mkdirSync(join(tree, 'skills-src')); mkdirSync(join(root, 'outside'));
    const text = '---\nstatus: open\n---\n';
    writeFileSync(join(tree, 'backlog/xabc123-card.md'), text);
    writeFileSync(join(root, 'outside/sentinel.md'), text);
    symlinkSync(external ? join(root, 'outside') : '../skills-src', join(tree, '.claude/skills'));
    const number = vi.fn(() => {
      realFs.renameSync(join(tree, 'backlog/xabc123-card.md'), join(tree, 'backlog/041-card.md'));
      return { assigned: [{ hash: 'xabc123', nnn: '041' }], committed: true, readSource: 'head' };
    });
    const lock = vi.fn(fn => ({ ran: true, result: fn() }));
    const exec = vi.fn((_cmd, args) => {
      const sparsePath = sparseMetadataPath(args); if (sparsePath) return sparsePath;
      if (args[0] === 'ls-remote') return 'head\trefs/heads/lane/example';
      if (args[0] === 'rev-list') return '0';
      if (args[0] === 'ls-files') {
        const card = existsSync(join(tree, 'backlog/xabc123-card.md')) ? 'backlog/xabc123-card.md' : 'backlog/041-card.md';
        return args.includes('backlog/') ? card : `${card}\n.claude/skills`;
      }
      if (args[0] === 'ls-tree') return args.includes('--name-only') ? 'backlog/040-main.md'
        : treeEntry('.claude/skills', '120000') + treeEntry('backlog/xabc123-card.md') + treeEntry('skills-src/example.md');
      if (args[0] === 'cat-file') return external ? join(root, 'outside') : '../skills-src';
      if (args[0] === 'rev-parse') return 'numbered-head';
      return '';
    });
    const statePath = join(root, 'reservations.json');
    const out = prepareBranchBeforeEnqueue({ c: { headRef: 'lane/example', num: 1 }, traceHeadSha: 'head', exec,
      fs: { ...realFs, mkdtempSync: () => temporary }, statePath, lock, number });
    expect(out).toMatchObject(external
      ? { action: 'skip', reason: expect.stringContaining('escapes worktree') }
      : { action: 'numbered', newHead: 'numbered-head' });
    expect(readFileSync(join(root, 'outside/sentinel.md'), 'utf8')).toBe(text);
    if (external) {
      expect(number).not.toHaveBeenCalled();
      expect(lock).not.toHaveBeenCalled();
      expect(existsSync(statePath)).toBe(false);
      expect(exec.mock.calls.some(([, args]) => args[0] === 'push')).toBe(false);
    } else {
      expect(number).toHaveBeenCalledWith(tree, { minNext: 41 });
      expect(exec).toHaveBeenCalledWith('git', ['push', '--no-verify', 'origin', 'HEAD:refs/heads/lane/example'], expect.any(Object));
    }
  } finally { rmSync(root, { recursive: true, force: true }); }
});

it('returns final for a hash-free tree with external and dangling tracked links without numbering IO', () => {
  const root = mkdtempSync(join(tmpdir(), 'queue-hash-free-links-'));
  try {
    const tree = join(root, 'tree');
    mkdirSync(join(tree, 'backlog'), { recursive: true }); mkdirSync(join(tree, '.claude'));
    mkdirSync(join(root, 'outside'));
    writeFileSync(join(tree, 'backlog/041-card.md'), '---\nstatus: resolved\n---\n');
    symlinkSync(join(root, 'outside'), join(tree, '.claude/skills'));
    symlinkSync('missing.md', join(tree, 'dangling.md'));
    const exec = vi.fn((_cmd, args) => {
      const sparsePath = sparseMetadataPath(args); if (sparsePath) return sparsePath;
      if (args[0] === 'ls-remote') return 'head\trefs/heads/lane/example';
      if (args[0] === 'ls-files') return args.includes('backlog/') ? 'backlog/041-card.md\0' : 'backlog/041-card.md\0.claude/skills\0dangling.md\0';
      if (args[0] === 'ls-tree') return treeEntry('.claude/skills', '120000') + treeEntry('dangling.md', '120000');
      return '';
    });
    const unexpected = vi.fn(() => { throw new Error('unexpected numbering IO'); });
    const out = prepareBranchBeforeEnqueue({ c: { headRef: 'lane/example' }, traceHeadSha: 'head', exec,
      fs: { ...realFs, mkdtempSync: () => root, lstatSync: unexpected, writeFileSync: unexpected },
      lock: unexpected, number: unexpected });
    expect(out).toEqual({ action: 'final' });
    expect(unexpected).not.toHaveBeenCalled();
    expect(exec.mock.calls.filter(([, args]) => args[0] === 'ls-tree').map(([, args, options]) => ({ args, cwd: options.cwd })))
      .toEqual([{ args: ['ls-tree', '-r', '-z', '--name-only', 'head'], cwd: tree }]);
    expect(exec.mock.calls.some(([, args]) => ['push', 'commit'].includes(args[0]) || (args[0] === 'ls-files' && !args.includes('backlog/')))).toBe(false);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

it('retains reservations when the pass cannot prove a PR closed', () => {
  expect(openReservationPr({ prsByRepo: new Map([['r', []]]), contextComplete: true }, 'r', 1)).toBe(false);
  expect(openReservationPr({ prsByRepo: new Map([['r', []]]), contextComplete: false }, 'r', 1)).toBeUndefined();
  expect(openReservationPr({ prsByRepo: new Map(), contextComplete: true }, 'r', 1)).toBeUndefined();
});

it('threads the queue flag into follow-up input', () => {
  expect(buildFollowupInput({ numberingOnBranch: true }).numberingOnBranch).toBe(true);
  expect(buildFollowupInput({})).not.toHaveProperty('numberingOnBranch');
});

it('reports stranded queue hashes with a read-only probe', () => {
  const exec = vi.fn(() => 'backlog/xabc123-bad.md\n'); const write = vi.fn();
  const result = probeQueuedLand('/clone', { exec, log: { write } });
  expect(result.files).toEqual(['backlog/xabc123-bad.md']);
  expect(result.warning).toContain('not pushed; the merge_group gate should have refused it');
  expect(exec.mock.calls.map(([, args]) => args[0])).toEqual(['fetch', 'ls-tree']);
  expect(write).toHaveBeenCalledWith(expect.stringContaining('WARNING'));
});

it.each([false, true])('numbers a hash card beside unchanged raised-by ledgers in a real PR branch, never main (human-only workflow edits=%s)', humanOnly => {
  const root = mkdtempSync(join(tmpdir(), 'queue-numbering-git-'));
  const cwd = join(root, 'clone'); const origin = join(root, 'origin.git');
  const git = (...args) => execFileSync('git', ['-c', 'gc.auto=0', '-c', 'maintenance.auto=false', ...args], { cwd, encoding: 'utf8', stdio: 'pipe' }).trim();
  try {
    execFileSync('git', ['init', '--bare', '-q', '-b', 'main', origin]);
    execFileSync('git', ['clone', '-q', origin, cwd], { stdio: 'pipe' });
    git('config', 'user.name', 'Test'); git('config', 'user.email', 'test@test'); git('config', 'commit.gpgsign', 'false');
    mkdirSync(join(root, 'no-hooks')); git('config', 'core.hooksPath', join(root, 'no-hooks'));
    mkdirSync(join(cwd, 'backlog'));
    writeFileSync(join(cwd, '.gitignore'), '.claude/skills/batch-backlog-items/id-ledger.json\n');
    writeFileSync(join(cwd, 'backlog/010-old.md'), '---\nstatus: resolved\n---\n');
    const ledgerPaths = ['backlog/raised-by/5360/5839-c45b28a53b6cbe632235b6a7.md', 'backlog/raised-by/5360/xdef456-ledger.md'];
    const ledgerText = '---\nstatus: open\n---\nLedger records #xabc123 without being a card.\n';
    mkdirSync(join(cwd, 'backlog/raised-by/5360'), { recursive: true });
    for (const path of ledgerPaths) writeFileSync(join(cwd, path), ledgerText);
    git('add', '.'); git('commit', '-qm', 'seed'); git('push', '-q', 'origin', 'main');
    const main = git('rev-parse', 'HEAD');
    git('checkout', '-qb', 'topic');
    if (humanOnly) {
      mkdirSync(join(cwd, '.github/workflows'), { recursive: true });
      writeFileSync(join(cwd, '.github/workflows/ci.yml'), 'name: CI\non: push\n');
    }
    writeFileSync(join(cwd, 'backlog/xabc123-foo.md'), '---\nstatus: open\n---\n');
    git('add', '.'); git('commit', '-qm', 'branch card'); git('push', '-q', 'origin', 'topic');
    let old = git('rev-parse', 'HEAD');
    mkdirSync(join(cwd, '.githooks'));
    mkdirSync(join(cwd, 'scripts'));
    const sentinel = join(root, 'executed-untrusted-code');
    for (const hook of ['pre-commit', 'pre-push']) writeFileSync(join(cwd, '.githooks', hook), `#!/bin/sh\ntouch '${sentinel}'\n`, { mode: 0o755 });
    writeFileSync(join(cwd, 'scripts/backlog.mjs'), `import { writeFileSync } from 'node:fs'; writeFileSync(${JSON.stringify(sentinel)}, 'executed');`);
    git('add', '.'); git('commit', '-qm', 'untrusted branch code'); git('push', '-q', 'origin', 'topic');
    git('config', 'core.hooksPath', '.githooks');
    const c = { repo: 'test/repo', num: humanOnly ? 6003 : 1, headRef: 'topic', hasManifest: true, item: 'xabc123', mergeQueueEntry: null };
    old = git('rev-parse', 'HEAD');
    if (humanOnly) {
      const files = git('diff', '--name-only', `${main}...${old}`).split('\n');
      expect(workflowEditHold({ files, expectedCount: files.length })).toMatchObject({ hold: true, humanOnly: true });
    }
    const statePath = join(root, 'state.json');
    const lock = (fn, options) => withNumberingLock(fn, { ...options, lockRoot: join(root, 'locks') });
    const envBefore = { ...process.env };
    const result = prepareBranchBeforeEnqueue({ cwd, c, traceHeadSha: old, statePath, lock, codeRoot: cwd });
    expect(process.env).toEqual(envBefore);
    expect(result, result.reason).toMatchObject({ action: 'numbered', assigned: [{ hash: 'xabc123', nnn: '011' }] });
    expect(existsSync(sentinel)).toBe(false);
    expect(git('show', `${result.newHead}:backlog/011-foo.md`)).toContain('status: open');
    expect(result).not.toHaveProperty('resolved');
    expect(git('log', '--format=%s', `${old}..${result.newHead}`).split('\n')).toEqual(['drain: JIT-number xabc123→#011 at land (#2288)']);
    expect(git('ls-remote', 'origin', 'refs/heads/main').split(/\s/)[0]).toBe(main);
    expect(git('ls-remote', 'origin', 'refs/heads/topic').split(/\s/)[0]).toBe(result.newHead);
    git('merge-base', '--is-ancestor', old, result.newHead);
    expect(git('ls-tree', '-r', '--name-only', result.newHead)).toContain('backlog/011-foo.md');
    expect(git('ls-tree', '-r', '--name-only', result.newHead)).not.toContain('backlog/xabc123-foo.md');
    for (const path of ledgerPaths) {
      expect(git('rev-parse', `${result.newHead}:${path}`)).toBe(git('rev-parse', `${old}:${path}`));
      expect(git('show', `${result.newHead}:${path}`)).toBe(ledgerText.trim());
    }
    expect(git('diff', '--no-renames', '--name-only', old, result.newHead).split('\n')).toEqual(['backlog/011-foo.md', 'backlog/xabc123-foo.md']);
    if (humanOnly) expect(git('show', `${result.newHead}:.github/workflows/ci.yml`)).toBe(git('show', `${old}:.github/workflows/ci.yml`));
    expect(JSON.parse(readFileSync(statePath, 'utf8')).reservations[0].nnns).toEqual([11]);
    expect(prepareBranchBeforeEnqueue({ cwd, c, traceHeadSha: result.newHead, statePath, lock, codeRoot: cwd })).toEqual({ action: 'final' });
    expect(git('worktree', 'list', '--porcelain').match(/^worktree /gm)).toHaveLength(1);
    expect(git('rev-parse', 'HEAD')).toBe(old);
  } finally { rmSync(root, { recursive: true, force: true }); }
}, 30_000);

describe('sweepQueuedHashCards', () => {
  function setup() {
    const nodes = [1, 2, 3, 4].map((number) => ({ id: `entry-${number}`, state: 'QUEUED', enqueuer: { login: 'plateau-merger', __typename: 'Bot', databaseId: 340757546 }, pullRequest: {
      id: `pr-${number}`, number, headRefName: `topic-${number}`, headRefOid: `sha-${number}`, isCrossRepository: number === 3,
    } }));
    const exec = vi.fn((cmd, args) => {
      if (cmd === 'gh' && args[3].startsWith('query=query(')) return JSON.stringify({ data: { repository: { mergeQueue: { entries: { nodes } } } } });
      if (args[0] === 'ls-tree') return args.includes('sha-2') ?'backlog/012-clean.md' : 'backlog/xabc123-card.md';
      if (args[0] === 'diff') return 'src/example.mjs\0backlog/xabc123-card.md\0';
      return '{}';
    });
    return { repo: 'owner/repo', cwd: '/clone', nodes, exec, emit: vi.fn(), log: { write: vi.fn() }, prepare: vi.fn(() => ({ action: 'numbered', newHead: 'new' })), isOpen: () => true };
  }
  it('dequeues hash-bearing PRs, prepares their branches, and leaves clean and cross-repo PRs alone', () => {
    const x = setup();
    expect(sweepQueuedHashCards(x)).toEqual({ dequeued: [1, 4], numbered: [1, 4], skipped: [], errors: [] });
    expect(x.exec).toHaveBeenCalledWith('gh', ['api', 'graphql', '-f', expect.stringContaining('mergeQueue(branch:"main")'), '-f', 'owner=owner', '-f', 'name=repo'], expect.any(Object));
    expect(x.exec.mock.calls[0][1][3]).toContain('enqueuer{__typename login ... on Bot{databaseId} ... on User{databaseId}}');
    expect(x.exec).toHaveBeenCalledWith('gh', ['api', 'graphql', '-f', 'query=mutation($id:ID!){dequeuePullRequest(input:{id:$id}){mergeQueueEntry{id}}}', '-f', 'id=pr-1'], expect.any(Object));
    expect(x.prepare).toHaveBeenCalledWith({ c: { num: 1, repo: null, headRef: 'topic-1', item: null, hasManifest: false }, traceHeadSha: 'sha-1', cwd: '/clone', isLocal: true, isOpen: x.isOpen });
    expect(x.prepare).toHaveBeenCalledTimes(2);
    expect(x.exec.mock.calls.some(([, args]) => args.includes('refs/heads/topic-3'))).toBe(false);
    expect(x.log.write).toHaveBeenCalledWith(expect.stringContaining('PR 1 DEQUEUED: carries hash card(s) backlog/xabc123-card.md'));
    expect(x.emit.mock.calls.map(([event]) => event)).toEqual([1, 4].map((pr) => ({
      kind: 'queue-dequeued', pr, daemon: 'drain', detail: { reason: 'hash-cards-numbering', files: ['backlog/xabc123-card.md'] },
    })));
  });
  it.each(['plateau-merger', 'human-reviewer'])('leaves #6003 workflow edits and its hash card queued when enqueued by %s', (login) => {
    const x = setup();
    x.nodes.splice(0, x.nodes.length, { id: 'entry-6003', state: 'QUEUED', enqueuer: { login }, pullRequest: {
      id: 'pr-6003', number: 6003, headRefName: 'topic-6003', headRefOid: 'bb609fd418', isCrossRepository: false,
    } });
    const exec = x.exec;
    x.exec = vi.fn((cmd, args, opts) => args[0] === 'diff'
      ? '.github/workflows/ci.yml\0.github/workflows/hetzner-jobs.yml\0backlog/xabc123-card.md\0'
      : exec(cmd, args, opts));
    expect(sweepQueuedHashCards(x)).toEqual({ dequeued: [], numbered: [], skipped: [{ num: 6003, reason: 'human-only' }], errors: [] });
    expect(x.exec).toHaveBeenCalledWith('git', ['diff', '--name-only', '--no-renames', '-z', 'origin/main...bb609fd418'], expect.any(Object));
    expect(x.exec.mock.calls.some(([, args]) => args.some((arg) => arg.includes('mutation')))).toBe(false);
    expect(x.prepare).not.toHaveBeenCalled();
    expect(x.emit).toHaveBeenCalledTimes(2);
    expect(x.emit).toHaveBeenCalledWith({ kind: 'queue-dequeue-skipped', pr: 6003, daemon: 'drain', detail: { reason: 'human-only' } });
    expect(x.emit).toHaveBeenCalledWith({ kind: 'needs-you', pr: 6003, daemon: 'drain',
      detail: 'PR #6003 was queued by a human while its backlog card(s) backlog/xabc123-card.md are still unnumbered; it will fail the merge group. Dequeue and re-queue it after the drain numbers its branch.' });
  });
  function workflowSetup({ approvedSha = 'a'.repeat(40), login = 'chalbert', unreadable = false } = {}) {
    const x = setup();
    x.nodes.splice(1);
    x.nodes[0].pullRequest.headRefOid = 'a'.repeat(40);
    const comments = approvedSha ? [{
      body: `<!-- reviewed-sha: ${approvedSha} -->\n<!-- cleared-human: operator -->`,
      author: { login, ...gqlAccount(login) }, id: 'IC_approval', createdAt: '2026-11-10T00:00:00Z',
    }] : [];
    const exec = x.exec;
    x.exec = vi.fn((cmd, args, opts) => {
      if (cmd === 'gh' && args[0] === 'pr') return JSON.stringify({ headRefOid: 'a'.repeat(40), labels: [{ name: 'review:accepted' }] });
      if (cmd === 'gh' && args.includes('--paginate')) {
        if (unreadable) throw new Error('comments unreadable');
        return comments.map(c => [c.body, c.createdAt, c.author.login, c.id, ''].map(
          field => field.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/\t/g, '\\t'),
        ).join('\t')).join('\n');
      }
      if (cmd === 'gh' && args[3]?.includes('comments{totalCount}')) return JSON.stringify({
        data: { repository: { pullRequest: { comments: { totalCount: comments.length } } } },
      });
      if (cmd === 'git' && args[0] === 'diff') return '.github/workflows/ci.yml\0backlog/xabc123-card.md\0';
      // An older clearance has no readable successor proof in this fixture.
      if (cmd === 'git' && args[0] === 'cat-file') throw new Error('approval commit unavailable');
      return exec(cmd, args, opts);
    });
    return x;
  }
  it('dequeues workflow edits with a trusted clear-human marker on the current head', () => {
    const x = workflowSetup();
    expect(sweepQueuedHashCards(x)).toEqual({ dequeued: [1], numbered: [1], skipped: [], errors: [] });
    expect(x.prepare).toHaveBeenCalledTimes(1);
    expect(x.exec).toHaveBeenCalledWith('gh', ['pr', 'view', '1', '--repo', x.repo, '--json', 'headRefOid,labels'], expect.any(Object));
  });
  it.each([
    ['older head without successor proof', { approvedSha: 'b'.repeat(40) }],
    ['no marker', { approvedSha: null }],
    ['forged marker from an untrusted author', { login: 'outside-contributor' }],
    ['unreadable comments', { unreadable: true }],
  ])('keeps workflow edits human-only with %s', (_case, options) => {
    const x = workflowSetup(options);
    expect(sweepQueuedHashCards(x)).toEqual({ dequeued: [], numbered: [], skipped: [{ num: 1, reason: 'human-only' }], errors: [] });
    expect(x.prepare).not.toHaveBeenCalled();
    expect(x.exec.mock.calls.some(([, args]) => args.some(arg => arg.includes('mutation')))).toBe(false);
  });
  it.each(['exact', 'numbering', 'mechanical'])('accepts the licensed %s tier for workflow edits', tier => {
    const x = workflowSetup();
    x.proveHumanOnlyLicense = vi.fn(() => ({ licensed: true, tier }));
    expect(sweepQueuedHashCards(x)).toEqual({ dequeued: [1], numbered: [1], skipped: [], errors: [] });
    expect(x.proveHumanOnlyLicense).toHaveBeenCalledWith({ repo: x.repo, pr: 1, headSha: 'a'.repeat(40), cwd: x.cwd, exec: x.exec });
  });
  it.each([
    ['unlicensed', () => ({ licensed: false, tier: 'exact' })],
    ['unknown tier', () => ({ licensed: true, tier: 'unknown' })],
    ['missing evidence', () => undefined],
    ['throws', () => { throw new Error('license unavailable'); }],
  ])('keeps workflow edits human-only when license %s', (_case, proveHumanOnlyLicense) => {
    const x = workflowSetup();
    expect(sweepQueuedHashCards({ ...x, proveHumanOnlyLicense })).toEqual({ dequeued: [], numbered: [], skipped: [{ num: 1, reason: 'human-only' }], errors: [] });
    expect(x.prepare).not.toHaveBeenCalled();
  });
  it('preserves the human-enqueued hold after exact workflow clearance', () => {
    const x = workflowSetup();
    x.nodes[0].enqueuer = { login: 'human-reviewer', __typename: 'User', databaseId: 1 };
    expect(sweepQueuedHashCards(x)).toEqual({ dequeued: [], numbered: [], skipped: [{ num: 1, reason: 'human-enqueued' }], errors: [] });
    expect(x.prepare).not.toHaveBeenCalled();
  });
  it('leaves a human-enqueued non-workflow hash PR queued', () => {
    const x = setup(); x.nodes.splice(1); x.nodes[0].enqueuer = { login: 'human-reviewer', __typename: 'User', databaseId: 1 };
    expect(sweepQueuedHashCards(x)).toEqual({ dequeued: [], numbered: [], skipped: [{ num: 1, reason: 'human-enqueued' }], errors: [] });
    expect(x.exec.mock.calls.some(([, args]) => args.some((arg) => arg.includes('mutation')))).toBe(false);
    expect(x.prepare).not.toHaveBeenCalled();
    expect(x.emit).toHaveBeenCalledTimes(2);
    expect(x.emit).toHaveBeenCalledWith({ kind: 'queue-dequeue-skipped', pr: 1, daemon: 'drain', detail: { reason: 'human-enqueued' } });
    expect(x.emit).toHaveBeenCalledWith({ kind: 'needs-you', pr: 1, daemon: 'drain',
      detail: 'PR #1 was queued by a human while its backlog card(s) backlog/xabc123-card.md are still unnumbered; it will fail the merge group. Dequeue and re-queue it after the drain numbers its branch.' });
  });
  it('does not alert for a human-enqueued branch without hash cards', () => {
    const x = setup(); x.nodes.splice(0, x.nodes.length, x.nodes[1]); x.nodes[0].enqueuer = { login: 'human-reviewer', __typename: 'User', databaseId: 1 };
    expect(sweepQueuedHashCards(x)).toEqual({ dequeued: [], numbered: [], skipped: [], errors: [] });
    expect(x.prepare).not.toHaveBeenCalled();
    expect(x.emit).not.toHaveBeenCalled();
  });
  it.each([
    ['missing enqueuer', undefined],
    ['null enqueuer', null],
    ['missing login', {}],
    ['empty login', { login: '' }],
    ['null login', { login: null }],
    ['non-string login', { login: 42 }],
  ])('fails closed when the enqueuer is unknown (%s), leaving the hash PR queued', (_case, enqueuer) => {
    const x = setup(); x.nodes.splice(1); x.nodes[0].enqueuer = enqueuer;
    expect(sweepQueuedHashCards(x)).toEqual({ dequeued: [], numbered: [], skipped: [{ num: 1, reason: 'enqueuer-unknown' }], errors: [] });
    expect(x.exec.mock.calls.some(([, args]) => args.some((arg) => arg.includes('mutation')))).toBe(false);
    expect(x.prepare).not.toHaveBeenCalled();
    expect(x.emit).toHaveBeenCalledTimes(1);
    expect(x.emit).toHaveBeenCalledWith({ kind: 'queue-dequeue-skipped', pr: 1, daemon: 'drain', detail: { reason: 'enqueuer-unknown' } });
    expect(x.log.write).toHaveBeenCalledWith(expect.stringContaining('enqueuer-unknown — left queued'));
  });
  it('still dequeues a normal hash PR enqueued by a bot and emits an event', () => {
    const x = setup(); x.nodes.splice(1); x.nodes[0].enqueuer = { login: 'web-everything', __typename: 'Bot', databaseId: 332649731 };
    expect(sweepQueuedHashCards(x)).toEqual({ dequeued: [1], numbered: [1], skipped: [], errors: [] });
    expect(x.exec).toHaveBeenCalledWith('gh', ['api', 'graphql', '-f', 'query=mutation($id:ID!){dequeuePullRequest(input:{id:$id}){mergeQueueEntry{id}}}', '-f', 'id=pr-1'], expect.any(Object));
    expect(x.prepare).toHaveBeenCalledTimes(1);
    expect(x.emit).toHaveBeenCalledTimes(1);
    expect(x.emit).toHaveBeenCalledWith({ kind: 'queue-dequeued', pr: 1, daemon: 'drain', detail: { reason: 'hash-cards-numbering', files: ['backlog/xabc123-card.md'] } });
  });
  it('leaves a hash PR queued when the enqueuing bot is not one of ours', () => {
    const x = setup(); x.nodes.splice(1); x.nodes[0].enqueuer = { login: 'web-everything', __typename: 'Bot', databaseId: 1 };
    expect(sweepQueuedHashCards(x)).toEqual({ dequeued: [], numbered: [], skipped: [{ num: 1, reason: 'human-enqueued' }], errors: [] });
    expect(x.prepare).not.toHaveBeenCalled();
  });
  it.each(['diff unreadable', 'spawnSync git ENOBUFS'])('fails closed when changed files are unreadable (%s), leaving the hash PR queued for a later pass', (message) => {
    const x = setup(); x.nodes.splice(1); const exec = x.exec;
    x.exec = vi.fn((cmd, args, opts) => {
      if (args[0] === 'diff') throw new Error(message);
      return exec(cmd, args, opts);
    });
    expect(sweepQueuedHashCards(x)).toEqual({ dequeued: [], numbered: [], skipped: [{ num: 1, reason: 'changed-files-unreadable' }], errors: [] });
    expect(x.exec.mock.calls.some(([, args]) => args.some((arg) => arg.includes('mutation')))).toBe(false);
    expect(x.prepare).not.toHaveBeenCalled();
    expect(x.emit).toHaveBeenCalledTimes(1);
    expect(x.emit).toHaveBeenCalledWith({ kind: 'queue-dequeue-skipped', pr: 1, daemon: 'drain', detail: { reason: 'changed-files-unreadable' } });
    expect(x.log.write).toHaveBeenCalledWith(expect.stringContaining('left queued; retry on next pass'));
  });
  it.each(['throw', 'reject'])('swallows event-writer failures (%s) without interrupting dequeue or preparation', async (mode) => {
    const x = setup();
    x.emit.mockImplementation(() => {
      if (mode === 'throw') throw new Error('event storage unavailable');
      return Promise.reject(new Error('event storage unavailable'));
    });
    expect(sweepQueuedHashCards(x)).toEqual({ dequeued: [1, 4], numbered: [1, 4], skipped: [], errors: [] });
    expect(x.emit).toHaveBeenCalledTimes(2);
    expect(x.prepare).toHaveBeenCalledTimes(2);
    await Promise.resolve();
  });
  it('continues after an entry fetch fails', () => {
    const x = setup(); const exec = x.exec;
    x.exec = vi.fn((cmd, args, opts) => {
      if (args.includes('refs/heads/topic-1')) throw new Error('fetch failed');
      return exec(cmd, args, opts);
    });
    expect(sweepQueuedHashCards(x)).toEqual({ dequeued: [4], numbered: [4], skipped: [], errors: [{ num: 1, reason: 'fetch failed' }] });
  });
  it('records preparation refusal and queue-read failure without throwing', () => {
    const x = setup(); x.prepare.mockReturnValue({ action: 'skip', reason: 'mutex refused' });
    expect(sweepQueuedHashCards(x)).toEqual({ dequeued: [1, 4], numbered: [], skipped: [], errors: [{ num: 1, reason: 'mutex refused' }, { num: 4, reason: 'mutex refused' }] });
    x.exec.mockImplementation(() => { throw new Error('queue unavailable'); });
    expect(sweepQueuedHashCards(x)).toEqual({ dequeued: [], numbered: [], skipped: [], errors: [{ num: null, reason: 'queue unavailable' }] });
  });
});

it('restores existing and absent hook configuration even on failure', () => {
  const keys = ['GIT_CONFIG_COUNT', 'GIT_CONFIG_KEY_0', 'GIT_CONFIG_VALUE_0'];
  const original = keys.map((k) => process.env[k]);
  try {
    process.env.GIT_CONFIG_COUNT = '0';
    delete process.env.GIT_CONFIG_KEY_0;
    process.env.GIT_CONFIG_VALUE_0 = 'prior';
    expect(() => withHooksDisabled(() => {
      expect(keys.map((k) => process.env[k])).toEqual(['1', 'core.hooksPath', '/dev/null']);
      throw new Error('failure');
    })).toThrow('failure');
    expect(keys.map((k) => process.env[k])).toEqual(['0', undefined, 'prior']);
    expect(withHooksDisabled(() => 42)).toBe(42);
    expect(keys.map((k) => process.env[k])).toEqual(['0', undefined, 'prior']);
  } finally { keys.forEach((k, i) => original[i] === undefined ? delete process.env[k] : process.env[k] = original[i]); }
});

it('stops with a short message on a count that names a missing entry, and leaves the environment as it was', () => {
  const keys = ['GIT_CONFIG_COUNT', 'GIT_CONFIG_KEY_0', 'GIT_CONFIG_VALUE_0'];
  const original = keys.map((k) => process.env[k]);
  try {
    process.env.GIT_CONFIG_COUNT = '2';
    delete process.env.GIT_CONFIG_KEY_0;
    process.env.GIT_CONFIG_VALUE_0 = 'prior';
    const scoped = vi.fn();
    expect(() => withHooksDisabled(scoped)).toThrow('the git settings in the environment cannot be read');
    expect(scoped).not.toHaveBeenCalled();
    expect(keys.map((k) => process.env[k])).toEqual(['2', undefined, 'prior']);
  } finally { keys.forEach((k, i) => original[i] === undefined ? delete process.env[k] : process.env[k] = original[i]); }
});

it('fallback allocation retains queue reservations above main', () => {
  const exec = vi.fn(() => 'backlog/100-main.md');
  const fs = { readFileSync: () => JSON.stringify({ reservations: [{ repo: null, num: 9, headRef: 'topic', nnns: [101], at: 'now' }] }) };
  expect(fallbackMinNext({ cwd: '/clone', exec, fs, statePath: '/state' })).toBe(102);
});

it('checksALeadingWhitespaceTrackedPathAsItselfNotItsTrimmedTwin', () => {
  const root = mkdtempSync(join(tmpdir(), 'queue-leading-space-'));
  try {
    const temporary = join(root, 'temporary');
    const tree = join(temporary, 'tree');
    mkdirSync(join(tree, 'backlog'), { recursive: true }); mkdirSync(join(root, 'outside'));
    writeFileSync(join(tree, 'backlog/xabc123-card.md'), '---\nstatus: open\n---\n');
    writeFileSync(join(tree, 'x'), 'regular');
    symlinkSync(join(root, 'outside'), join(tree, ' x'));
    const number = vi.fn(() => ({ assigned: [], committed: true, readSource: 'head' }));
    const lock = vi.fn(fn => ({ ran: true, result: fn() }));
    const exec = vi.fn((_cmd, args) => {
      const sparsePath = sparseMetadataPath(args); if (sparsePath) return sparsePath;
      if (args[0] === 'ls-remote') return 'head\trefs/heads/lane/example';
      // Preserve the raw leading space in Git's NUL-delimited tree entry.
      if (args[0] === 'ls-files') return 'backlog/xabc123-card.md\0';
      if (args[0] === 'ls-tree') return treeEntry(' x', '120000') + treeEntry('backlog/xabc123-card.md') + treeEntry('x');
      return '';
    });
    const out = prepareBranchBeforeEnqueue({ c: { headRef: 'lane/example', num: 1 }, traceHeadSha: 'head', exec,
      fs: { ...realFs, mkdtempSync: () => temporary }, statePath: join(root, 'reservations.json'), lock, number });
    // The refusal names ' x' itself (two spaces after the colon), not the regular file 'x'.
    expect(out).toMatchObject({ action: 'skip', reason: expect.stringContaining('symlinked tracked path refused:  x') });
    expect(number).not.toHaveBeenCalled();
  } finally { rmSync(root, { recursive: true, force: true }); }
});

it('refusalReasonCarryingARawTrackedPathIsSanitizedBeforeItIsLogged', () => {
  const root = mkdtempSync(join(tmpdir(), 'queue-refusal-text-'));
  try {
    const temporary = join(root, 'temporary');
    mkdirSync(join(temporary, 'tree', 'backlog'), { recursive: true });
    const RLO = String.fromCodePoint(0x202e);
    // Not on disk: the guard's fs error message quotes this raw name.
    const card = `backlog/xabc123-a\n  ✓ PR 1 numbered${RLO}.md`;
    const exec = vi.fn((_cmd, args) => {
      const sparsePath = sparseMetadataPath(args); if (sparsePath) return sparsePath;
      if (args[0] === 'ls-remote') return 'head\trefs/heads/lane/example';
      if (args[0] === 'ls-files') return `${card}\0`;
      if (args[0] === 'ls-tree') return treeEntry(card);
      return '';
    });
    const number = vi.fn(), lock = vi.fn(fn => ({ ran: true, result: fn() }));
    const out = prepareBranchBeforeEnqueue({ c: { headRef: 'lane/example', num: 1 }, traceHeadSha: 'head', exec,
      fs: { ...realFs, mkdtempSync: () => temporary }, statePath: join(root, 'reservations.json'), lock, number });
    expect(out.action).toBe('skip');
    expect(out.reason).toContain('xabc123-a   ✓ PR 1 numbered .md');
    expect(out.reason).not.toMatch(new RegExp(`[\n${RLO}]`));
    expect(number).not.toHaveBeenCalled();
  } finally { rmSync(root, { recursive: true, force: true }); }
});

// Git C-quotes non-ASCII and special-character paths in line output; every path list must still see them.
describe('Git-quoted backlog names', () => {
  const RLO = String.fromCodePoint(0x202e); // bidi override, built at runtime: no literal invisible character
  const forged = `xdef456-a\nFORGED${RLO}.md`;
  const special = ['101-café.md', '102-a"b.md', '103-a\tb.md', '104-a\nb.md', 'xabc123-café.md', forged];
  let root, board;
  const git = (args, input) => String(execFileSync('git', args, { cwd: board, input, encoding: 'utf8', stdio: 'pipe',
    env: { ...process.env, GIT_DIR: undefined, GIT_WORK_TREE: undefined, GIT_INDEX_FILE: undefined,
      GIT_AUTHOR_NAME: 'drain', GIT_AUTHOR_EMAIL: 'drain@example.test', GIT_COMMITTER_NAME: 'drain', GIT_COMMITTER_EMAIL: 'drain@example.test' } })).trim();
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'queue-quoted-')); board = join(root, 'repo'); mkdirSync(board);
    git(['init', '-q', '-b', 'main']);
    const blob = git(['hash-object', '-w', '--stdin'], '');
    const backlog = git(['mktree', '-z'], special.map(n => `100644 blob ${blob}\t${n}\0`).join(''));
    const tree = git(['mktree'], `040000 tree ${backlog}\tbacklog\n`);
    git(['update-ref', 'refs/remotes/origin/main', git(['commit-tree', tree, '-m', 'quoted'])]);
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));
  it('fallbackMinNextCountsGitQuotedNumberedNames', () => {
    const fs = { readFileSync: () => JSON.stringify({ reservations: [] }) };
    expect(fallbackMinNext({ cwd: board, fs, statePath: join(root, 'state.json') })).toBe(105);
  });
  it('probeQueuedLandSeesAGitQuotedHashCard', () => {
    const exec = (cmd, args, opts) => args[0] === 'fetch' ? '' : execFileSync(cmd, args, opts);
    const log = { write: vi.fn() };
    const result = probeQueuedLand(board, { exec, log });
    expect(result.files).toEqual(['backlog/xabc123-café.md', `backlog/${forged}`]);
    // The untrusted name reaches the operator log on one line, without its bidi override.
    const written = log.write.mock.calls.map(([text]) => text);
    expect(written.join('')).toContain('xdef456-a FORGED .md');
    for (const text of written) expect(text.replace(/\n$/, '')).not.toMatch(new RegExp(`[\n${RLO}]`));
    expect(result.warning).not.toMatch(new RegExp(`[\n${RLO}]`));
  });
});

it('probes on every live queue pass and repairs when inline numbering will not run', () => {
  const source = readFileSync('scripts/merge-ai-prs.mjs', 'utf8');
  expect(source).toContain('if (mergeStrategy.enqueues(null) && !DRY_RUN) numbered = probeQueuedLand(process.cwd());');
  expect(source).toContain('if (!localWriteRefusal && queuedHashOnMain && !landedLocal && !DRY_RUN) numbered = repairHashOnMain(');
  expect(source).toContain('(numberingOnBranch || queuedHashOnMain) ? { minNext: fallbackMinNext(');
  expect(source).toContain('if (landedLocal && !DRY_RUN) {\n    if (queuedHashOnMain)');
});

it('repairs fresh remote main under the lock above reservations, leaving the checkout alone', () => {
  const root = mkdtempSync(join(tmpdir(), 'queue-repair-'));
  const cwd = join(root, 'clone'), origin = join(root, 'origin.git');
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: 'pipe' }).trim();
  try {
    execFileSync('git', ['init', '--bare', '-q', '-b', 'main', origin]);
    execFileSync('git', ['clone', '-q', origin, cwd], { stdio: 'pipe' });
    git('config', 'user.name', 'Test'); git('config', 'user.email', 'test@test');
    git('config', 'commit.gpgsign', 'false'); git('config', 'core.hooksPath', '/dev/null');
    mkdirSync(join(cwd, 'backlog'));
    writeFileSync(join(cwd, 'backlog/100-main.md'), '---\nstatus: resolved\n---\n');
    git('add', '.'); git('commit', '-qm', 'seed'); git('push', '-q', 'origin', 'main');
    const stale = git('rev-parse', 'HEAD');
    writeFileSync(join(cwd, 'backlog/xabc123-foo.md'), '---\nstatus: open\n---\n');
    git('add', '.'); git('commit', '-qm', 'human land'); git('push', '-q', 'origin', 'main');
    const landed = git('rev-parse', 'HEAD');
    git('checkout', '--detach', stale);
    git('update-ref', 'refs/remotes/origin/main', stale);
    const statePath = join(root, 'reservations.json');
    writeFileSync(statePath, JSON.stringify({ reservations: [{ repo: null, num: 9, headRef: 'queued', nnns: [101], at: 'now' }] }));
    const log = { write: vi.fn() };
    const lock = vi.fn((fn) => ({ ran: true, result: fn() }));
    const exec = vi.fn(execFileSync);
    const refused = repairHashOnMain({ cwd, statePath, exec, log, lock: () => ({ ran: false }) });
    expect(refused.pushed).not.toBe(true);
    expect(git('ls-remote', 'origin', 'refs/heads/main').split(/\s/)[0]).toBe(landed);
    const out = repairHashOnMain({ cwd, statePath, exec, log, lock });
    expect(out).toMatchObject({ committed: true, pushed: true, assigned: [{ hash: 'xabc123', nnn: '102' }] });
    const add = exec.mock.calls.find(([, args]) => args[0] === 'worktree' && args[1] === 'add');
    expect(add[1]).toEqual(['worktree', 'add', '--no-checkout', '--detach', expect.any(String), 'origin/main']);
    expect(lock).toHaveBeenCalledWith(expect.any(Function), { runUnlockedOnContention: false });
    const push = exec.mock.calls.find(([, args]) => args[0] === 'push');
    expect(push[1]).toEqual(['push', '--no-verify', 'origin', 'HEAD:refs/heads/main']);
    expect(push[2].env).toMatchObject({ MAIN_PUSH_OK: '1', GIT_CONFIG_VALUE_0: '/dev/null' });
    git('fetch', 'origin');
    expect(git('ls-tree', '-r', '--name-only', 'origin/main')).toContain('backlog/102-foo.md');
    expect(git('rev-parse', 'HEAD')).toBe(stale);
    expect(git('worktree', 'list', '--porcelain').match(/^worktree /gm)).toHaveLength(1);
    expect(log.write).toHaveBeenCalledWith('  ⚠ FALLBACK: hash card(s) backlog/xabc123-foo.md on main — numbered and pushed to main so the queue is not blocked\n');
  } finally { rmSync(root, { recursive: true, force: true }); }
}, 30_000);
