import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { main, atomicWriteText } from '../held-cards-io.mjs';
import { lockDirFor, readLockEntry } from '../readiness/file-locks.mjs';
import { lockRootFor } from '../readiness/with-lock.mjs';

/** The lock dir the shared primitive keeps for `file` (exists only while the lock is held). */
const lockDir = (file) => lockDirFor(lockRootFor(file), path.resolve(file));
const dirs = [];
afterEach(() => { for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true }); });
function harness({ load = 1, fail = '', count = 1 } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'held-cards-'));
  dirs.push(dir);
  fs.mkdirSync(path.join(dir, '.git'));
  const list = path.join(dir, 'cards.md'), state = path.join(dir, 'state.json');
  fs.writeFileSync(list, '1. **First.** scripts/lib/jury-core.mjs\n    More text\n2. **Second.** body\n');
  const calls = [], out = [], errors = [];
  let num = 4000;
  const deps = {
    env: { WE_HELD_CARDS_PATH: list, WE_HELD_CARDS_STATE: state },
    stdout: { write: s => out.push(s) }, stderr: { write: s => errors.push(s) },
    readFile: fs.readFileSync, writeFile: fs.writeFileSync,
    loadavg: () => [load], now: () => new Date('2026-10-05T18:40:00Z'),
    exec: (bin, args, options) => {
      calls.push({ bin, args, options });
      if (bin === 'gh') return JSON.stringify(Array.from({ length: count }, (_, i) => ({ number: i + 1 })));
      if (args.includes('acquire')) return `progress\n{"ignored":true}\n${JSON.stringify({ lane: 'lane-1', path: dir, holder: 'session-1' })}\n`;
      if (args.includes('file-item')) {
        if (fail === 'item' && args.includes('--title=First')) throw new Error('item failed');
        return JSON.stringify({ run: { verdict: { num: ++num, rel: `backlog/${num}.md` } } });
      }
      if (args.includes(fail)) throw new Error(`${fail} failed`);
      if (args.includes('open-pr')) {
        fs.appendFileSync(list, '3. **Concurrent addition.** keep me\n');
        return JSON.stringify({ run: { pr: { number: 4242 } } });
      }
      return '{}';
    },
  };
  return { dir, list, state, calls, out, errors, deps, run: args => main(args, deps),
    text: () => fs.readFileSync(list, 'utf8'), matching: arg => calls.filter(c => c.args.includes(arg)) };
}

describe('held cards file item filter', () => {
  function fixture(text = '1. **First.** body\n2. **Second.** body\n3. **Third.** body\n4. **Fourth.** body\n', failThird = false) {
    const h = harness();
    fs.writeFileSync(h.list, text);
    const exec = h.deps.exec;
    h.deps.exec = (bin, args, options) => {
      // This fixture has no concurrent addition; item 3 is already in the list.
      if (args.includes('open-pr')) {
        h.calls.push({ bin, args, options });
        return JSON.stringify({ run: { pr: { number: 4242 } } });
      }
      if (failThird && args.includes('file-item') && args.includes('--title=Third')) {
        h.calls.push({ bin, args, options });
        throw new Error('third refused');
      }
      return exec(bin, args, options);
    };
    h.file = args => h.run(['file', `--repo-root=${h.dir}`, ...args]);
    return h;
  }

  it('selects exactly 2 and 3 in list order for text preview and real filing, even for reversed input', async () => {
    const h = fixture();
    const before = h.text();
    expect(await h.file(['--dry-run', '--item=3,2'])).toBe(0);
    expect(h.out.join('')).toBe('2. story 3 Second — no usable stamp; files only when QUIET\n3. story 3 Third — no usable stamp; files only when QUIET\n');
    expect(h.calls).toEqual([]);
    expect(h.text()).toBe(before);
    expect(await h.file(['--item=2,3'])).toBe(0);
    expect(h.matching('file-item').map(c => c.args.find(a => a.startsWith('--title='))))
      .toEqual(['--title=Second', '--title=Third']);
    expect(h.text().split('\n').filter(line => line.includes('FILED')).map(line => line.slice(0, 2))).toEqual(['2.', '3.']);
    expect(h.text().split('\n')[0]).toBe(before.split('\n')[0]);
    expect(h.text().split('\n')[3]).toBe(before.split('\n')[3]);
  });

  it('filters JSON previews to exactly the selected plan in list order', async () => {
    const h = fixture();
    expect(await h.file(['--dry-run', '--json', '--item=3,2'])).toBe(0);
    expect(JSON.parse(h.out.join('')).map(item => item.num)).toEqual([2, 3]);
    expect(h.calls).toEqual([]);
  });

  const refusals = [
    ['--item=2,99', ['item-unknown: 99']],
    ['--item=5', ['item-not-pending: 5 (FILED)']],
    ['--item=6', ['item-not-pending: 6 (BUILT)']],
    ['--item', ['item-flag-needs-value']],
    ['--item=', ['item-flag-invalid: ""']],
    ['--item=2,,3', ['item-flag-invalid: ""']],
    ['--item=2,x', ['item-flag-invalid: x']],
    ['--item=2, 3', ['item-flag-invalid:  3']],
    ['--item=+2', ['item-flag-invalid: +2']],
    ['--item=-2', ['item-flag-invalid: -2']],
    ['--item=2.5', ['item-flag-invalid: 2.5']],
    ['--item=02', ['item-flag-invalid: 02']],
    ['--item=0', ['item-flag-invalid: 0']],
    ['--item=2,2', ['item-duplicate: 2']],
    ['--item=x,,+2', ['item-flag-invalid: x', 'item-flag-invalid: ""', 'item-flag-invalid: +2']],
    ['--item=99,5,6,2,2', ['item-unknown: 99', 'item-not-pending: 5 (FILED)', 'item-not-pending: 6 (BUILT)', 'item-duplicate: 2']],
  ];
  it.each(refusals)('refuses %s without subprocesses, mutations or a leaked lock in preview and filing', async (flag, reasons) => {
    const h = fixture('1. **First.** body\n2. **Second.** body\n3. **Third.** body\n5. **Done.** FILED\n6. **Built.** BUILT\n');
    const before = h.text();
    for (const mode of [['--dry-run'], []]) {
      h.errors.length = 0;
      expect(await h.file([...mode, flag])).toBe(2);
      expect(h.errors.join('')).toBe(reasons.join('\n') + '\n');
      expect(h.calls).toEqual([]);
      expect(h.text()).toBe(before);
      expect(fs.existsSync(lockDir(`${h.list}.filing`))).toBe(false);
    }
  });

  it('refuses a selected done item before the all-done early return', async () => {
    const h = fixture('1. **Done.** BUILT\n');
    const before = h.text();
    expect(await h.file(['--item=1'])).toBe(2);
    expect(h.errors.join('')).toBe('item-not-pending: 1 (BUILT)\n');
    expect(h.calls).toEqual([]);
    expect(h.text()).toBe(before);
    expect(fs.existsSync(lockDir(`${h.list}.filing`))).toBe(false);
  });

  it('revalidates under the filing lock when a selected item becomes FILED, then releases the lock', async () => {
    const h = fixture();
    const before = h.text();
    let reads = 0;
    h.deps.readFile = (file, encoding) => {
      if (file === h.list && ++reads === 2) return before.replace('2. **Second.** body', '2. **Second.** FILED');
      return fs.readFileSync(file, encoding);
    };
    expect(await h.file(['--item=2,3'])).toBe(2);
    expect(reads).toBe(2);
    expect(h.errors.join('')).toBe('item-not-pending: 2 (FILED)\n');
    expect(h.calls).toEqual([]);
    expect(h.text()).toBe(before);
    expect(fs.existsSync(lockDir(`${h.list}.filing`))).toBe(false);
  });

  it('publishes and marks only successful selected items after a partial failure', async () => {
    const h = fixture(undefined, true);
    expect(await h.file(['--item=2,3'])).toBe(0);
    expect(h.matching('file-item').map(c => c.args.find(a => a.startsWith('--title='))))
      .toEqual(['--title=Second', '--title=Third']);
    expect(h.errors.join('')).toBe('NOT FILED 3: third refused\n');
    expect(h.text().split('\n').filter(line => line.includes('FILED'))).toHaveLength(1);
    expect(h.text()).toContain('2. **Second.** body — **FILED');
    expect(h.text()).toContain('3. **Third.** body\n');
    expect(h.matching('commit')[0].args.slice(-2)).toEqual(['--', 'backlog/4001.md']);
    const bodyArg = h.matching('open-pr')[0].args.find(a => a.startsWith('--bodyFile='));
    expect(fs.readFileSync(bodyArg.slice(11), 'utf8')).toBe('- Held item 2 → 4001: Second\n');
    expect(h.matching('verify')).toHaveLength(1);
    expect(h.matching('release')).toHaveLength(1);
  });

  const mixed = '1. **First.** body\n    (held 2026-10-04 14:00 ET)\n' +
    '2. **Second.** body\n    (held 2026-10-05 12:40 ET)\n3. **Third.** body\n';
  it('a mixed selection files only the old item and reports every waiting item', async () => {
    const h = fixture(mixed);
    expect(await h.file(['--item=3,2,1', '--max-open-prs=2', '--json'])).toBe(0);
    expect(h.matching('file-item').map(c => c.args.find(a => a.startsWith('--title=')))).toEqual(['--title=First']);
    expect(h.text().slice(h.text().indexOf('2. **Second.**'))).toBe(mixed.slice(mixed.indexOf('2. **Second.**')));
    expect(JSON.parse(h.out.at(-1))).toMatchObject({
      ageException: { reasons: ['open PRs 3 ≥ 2'], filing: [1], waiting: [2, 3] }, pr: 4242,
    });
  });
  it.each([1, 30])('dry-run shows conditional age eligibility without subprocesses or reading load %s', async load => {
    const h = fixture(mixed);
    h.deps.loadavg = () => { throw new Error(`preview read load ${load}`); };
    expect(await h.file(['--dry-run'])).toBe(0);
    expect(h.out.join('')).toBe(
      '1. story 3 First — held 24.7 h; files under the age exception only if the PR queue is the only BUSY reason and the load and PR-list checks pass\n' +
      '2. story 3 Second — held 2.0 h; files only when QUIET\n' +
      '3. story 3 Third — no usable stamp; files only when QUIET\n');
    expect(await h.file(['--dry-run', '--json'])).toBe(0);
    expect(JSON.parse(h.out.at(-1))).toMatchObject([
      { num: 1, aged: true, heldHours: 24 + 2 / 3 },
      { num: 2, aged: false, heldHours: 2 }, { num: 3, aged: false, heldHours: null },
    ]);
    expect(h.calls).toEqual([]);
    expect(h.text()).toBe(mixed);
    expect(fs.existsSync(h.state)).toBe(false);
    expect(fs.existsSync(lockDir(`${h.list}.filing`))).toBe(false);
  });
  it('dry-run treats future and malformed stamps as unusable', async () => {
    const h = fixture(mixed.replace('2026-10-04', '2026-10-06').replace('2026-10-05', '2026-02-30'));
    expect(await h.file(['--dry-run', '--json'])).toBe(0);
    expect(JSON.parse(h.out.at(-1)).every(item => item.aged === false && item.heldHours === null)).toBe(true);
    expect(h.calls).toEqual([]);
  });
  it('a marking failure after the PR is published leaves the items eligible again', async () => {
    const text = mixed.replace('    (held 2026-10-05 12:40 ET)\n3. **Third.** body\n', '');
    const h = fixture(text), write = h.deps.writeFile;
    h.deps.writeFile = (file, ...args) => {
      if (file === h.list) throw new Error('list write refused');
      return write(file, ...args);
    };
    expect(await h.file(['--max-open-prs=2'])).toBe(1);
    expect(h.errors.join('')).toContain('list write refused');
    expect(h.matching('open-pr')).toHaveLength(1);
    expect(h.matching('release')).toHaveLength(1);
    expect(h.text()).toBe(text);
    h.deps.writeFile = write;
    expect(await h.file(['--max-open-prs=2'])).toBe(0);
    expect(h.matching('file-item').map(c => c.args.find(a => a.startsWith('--title=')))).toEqual(['--title=First', '--title=First']);
    expect(h.matching('open-pr')).toHaveLength(2);
    expect(h.matching('release')).toHaveLength(2);
  });
});

describe('held cards CLI with isolated files and fake subprocesses', () => {
  // #x0h3pe4: `add --size=` was stored as 0 (Number('')) and `--size=big` as NaN→null→the default 3.
  it('add: an empty --size= stores no size, and a non-numeric --size is refused (not silently defaulted)', async () => {
    const h = harness();
    expect(await h.run(['add', '--title=Blank.', '--size='])).toBe(0);
    expect(h.text()).not.toMatch(/"size":/);
    const before = h.text();
    expect(await h.run(['add', '--title=Bad.', '--size=big'])).toBe(1);
    expect(h.errors.join('')).toContain('--size must be a number');
    expect(h.text()).toBe(before);
  });

  it('adds with numbering and structured metadata, lists pending and all', async () => {
    const h = harness();
    expect(await h.run(['add', '--title=Third.', '--body=hello', '--size=5', '--scope=we:x.mjs', '--parent=3383'])).toBe(0);
    expect(h.text()).toContain('3. **Third.** hello\n    (held 2026-10-05 14:40 ET)');
    expect(h.text()).toContain('"scope":["we:x.mjs"]');
    expect(h.out.join('')).toContain('held as item 3');
    fs.appendFileSync(h.list, '4. **Done.** BUILT\n');
    await h.run(['list', '--json']);
    expect(JSON.parse(h.out.at(-1))).toHaveLength(3);
    await h.run(['list', '--all', '--json']);
    expect(JSON.parse(h.out.at(-1)).at(-1).doneReason).toBe('BUILT');
    expect(h.calls).toHaveLength(0);
  });
  it('keeps every card when several processes add at the same moment', async () => {
    const h = harness();
    // Each worker pauses between its read and its write, so unlocked writers would all read the same list.
    const driver = path.join(h.dir, 'slow-add.mjs');
    fs.writeFileSync(driver, `import fs from 'node:fs';
import { main } from ${JSON.stringify(path.resolve(__dirname, '../held-cards-io.mjs'))};
const pause = () => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200);
const writeFile = (file, data, enc) => { if (String(file) === process.env.WE_HELD_CARDS_PATH) pause(); fs.writeFileSync(file, data, enc); };
process.exitCode = await main(['add', '--title=' + process.argv[2]], { writeFile });
`);
    const titles = ['Alpha.', 'Beta.', 'Gamma.', 'Delta.'];
    const codes = await Promise.all(titles.map(title => new Promise((resolve) => {
      const child = spawn(process.execPath, [driver, title], { env: { ...process.env, ...h.deps.env }, stdio: 'ignore' });
      child.on('exit', resolve);
    })));
    expect(codes).toEqual([0, 0, 0, 0]);
    const numbers = [...h.text().matchAll(/^(\d+)\. \*\*(\w+)\./gm)].map(m => [Number(m[1]), m[2]]);
    expect(numbers.map(([, title]) => title).sort()).toEqual(['Alpha', 'Beta', 'Delta', 'First', 'Gamma', 'Second']);
    expect(new Set(numbers.map(([num]) => num)).size).toBe(6);
    expect(fs.existsSync(lockDir(h.list))).toBe(false);
  }, 20000);
  it('saves status and detects growth on the next observation', async () => {
    const h = harness();
    expect(await h.run(['status'])).toBe(0);
    expect(h.out.join('')).toContain('QUIET — ok to file 2 held cards');
    expect(h.calls.filter(c => c.bin === 'gh').map(c => c.args[c.args.indexOf('--repo') + 1]))
      .toEqual(['web-everything/web-everything', 'frontier-ui/frontierui', 'plateauapp/plateau-app']);
    expect(JSON.parse(fs.readFileSync(h.state)).openPrs).toBe(3);
    // A persisted snapshot from the former two-repo roster still participates in growth detection.
    fs.writeFileSync(h.state, JSON.stringify({ openPrs: 2 }));
    expect(await h.run(['status', '--json', '--max-pr-growth=0'])).toBe(1);
    expect(JSON.parse(h.out.at(-1)).reasons).toContain('PR queue grew 2 → 3');
    expect(await h.run(['status'])).toBe(0);
    const busy = harness({ load: 30 });
    expect(await busy.run(['status'])).toBe(1);
    expect(busy.out.join('')).toContain('load 30 ≥ 15');
  });
  it('does not mutate or acquire on busy filing and does not exec for dry run', async () => {
    const h = harness({ load: 30 });
    const before = h.text();
    expect(await h.run(['file'])).toBe(1);
    expect(h.calls.every(c => c.bin === 'gh')).toBe(true);
    expect(fs.existsSync(h.state)).toBe(false);
    expect(h.text()).toBe(before);
    h.calls.length = 0;
    expect(await h.run(['file', '--dry-run', '--json'])).toBe(0);
    expect(JSON.parse(h.out.at(-1))).toHaveLength(2);
    expect(h.calls).toHaveLength(0);
    expect(h.text()).toBe(before);
  });
  it('files in one lane and PR, releases, and preserves concurrent additions', async () => {
    const h = harness();
    expect(await h.run(['file', `--repo-root=${h.dir}`])).toBe(0);
    for (const arg of ['acquire', 'commit', 'verify', 'open-pr', 'release']) expect(h.matching(arg)).toHaveLength(1);
    expect(h.matching('file-item')).toHaveLength(2);
    expect(h.matching('file-item').every(c => c.options.cwd === h.dir)).toBe(true);
    expect(h.matching('commit')[0].args.slice(-3)).toEqual(['--', 'backlog/4001.md', 'backlog/4002.md']);
    expect(h.matching('release')[0].args).toContain('--session=session-1');
    expect(h.text().match(/FILED .*PR #4242/g)).toHaveLength(2);
    expect(h.text()).toContain('3. **Concurrent addition.** keep me\n');
    const bodyArg = h.matching('open-pr')[0].args.find(a => a.startsWith('--bodyFile='));
    expect(fs.readFileSync(bodyArg.slice(11), 'utf8')).toContain('Held item 1 → 4001: First');
  });
  it('refuses a second filing run while one is in progress, so no card is filed twice', async () => {
    const h = harness();
    let nested, started = false;
    const exec = h.deps.exec;
    h.deps.exec = (bin, args, options) => {
      // Start the second run while the first is between planning and marking FILED.
      if (args.includes('file-item') && !started) {
        started = true;
        nested = h.run(['file', '--blocking', `--repo-root=${h.dir}`]);
      }
      return exec(bin, args, options);
    };
    expect(await h.run(['file', '--blocking', `--repo-root=${h.dir}`])).toBe(0);
    expect(await nested).toBe(1);
    expect(h.errors.join('')).toContain('another held-cards filing run is in progress');
    for (const arg of ['acquire', 'commit', 'open-pr', 'release']) expect(h.matching(arg)).toHaveLength(1);
    expect(h.matching('file-item')).toHaveLength(2);
    expect(h.text().match(/FILED/g)).toHaveLength(2);
    expect(fs.existsSync(lockDir(`${h.list}.filing`))).toBe(false);
  });
  it('stops and still releases its lane when its filing lock was reclaimed mid-run, leaving the new owner\'s lock standing', async () => {
    const h = harness();
    const exec = h.deps.exec;
    const foreign = { owner: 'other-host:1:abc', path: `${h.list}.filing`, pid: null, heartbeatAt: new Date().toISOString() };
    h.deps.exec = (bin, args, options) => {
      if (args.includes('file-item') && args.includes('--title=First')) {
        // Another run reclaimed the (expired) lease and now owns the lock: a different owner is on its entry.
        fs.writeFileSync(path.join(lockDir(`${h.list}.filing`), 'lock.json'), JSON.stringify(foreign));
      }
      return exec(bin, args, options);
    };
    const before = h.text();
    expect(await h.run(['file', '--blocking'])).toBe(1);
    expect(h.errors.join('')).toContain('lost');
    expect(h.matching('open-pr')).toHaveLength(0);
    expect(h.matching('release')).toHaveLength(1);
    expect(h.text()).toBe(before);
    // The first run's release must leave the second owner's lock standing.
    expect(JSON.parse(fs.readFileSync(path.join(lockDir(`${h.list}.filing`), 'lock.json'), 'utf8')).owner).toBe(foreign.owner);
  });
  it('refreshes the filing lease before every subprocess, so a long run is never reclaimed', async () => {
    const h = harness();
    const exec = h.deps.exec;
    const beats = [];
    h.deps.exec = (bin, args, options) => {
      if (args.includes('file-item')) beats.push(readLockEntry(lockRootFor(`${h.list}.filing`), path.resolve(`${h.list}.filing`)).heartbeatAt);
      return exec(bin, args, options);
    };
    expect(await h.run(['file', '--blocking'])).toBe(0);
    expect(beats).toHaveLength(2);
    expect(beats.every(at => Date.now() - Date.parse(at) < 60_000)).toBe(true);
  });
  it('files each held card once when several processes run file at the same moment', async () => {
    const h = harness();
    const log = path.join(h.dir, 'calls.log');
    const driver = path.join(h.dir, 'slow-file.mjs');
    fs.writeFileSync(driver, `import fs from 'node:fs';
import { main } from ${JSON.stringify(path.resolve(__dirname, '../held-cards-io.mjs'))};
const pause = () => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 300);
const note = (what) => fs.appendFileSync(process.env.CALLS_LOG, what + '\\n');
const exec = (bin, args) => {
  if (args.includes('acquire')) return JSON.stringify({ lane: 'lane-1', path: process.env.LANE_DIR, holder: 'session-' + process.pid });
  if (args.includes('file-item')) { pause(); note('file-item'); return JSON.stringify({ verdict: { num: 5000 + process.pid, rel: 'backlog/' + process.pid + '.md' } }); }
  if (args.includes('open-pr')) { note('open-pr'); return JSON.stringify({ number: 4300 }); }
  return '{}';
};
process.exitCode = await main(['file', '--blocking'], { exec });
`);
    const env = { ...process.env, ...h.deps.env, CALLS_LOG: log, LANE_DIR: h.dir };
    const codes = await Promise.all([0, 1, 2].map(() => new Promise((resolve) => {
      const child = spawn(process.execPath, [driver], { env, stdio: 'ignore' });
      child.on('exit', resolve);
    })));
    // One run files both cards and the rest back off (1) or find nothing left (0); never a second filing.
    expect(codes.filter(code => code === 0).length).toBeGreaterThanOrEqual(1);
    const calls = fs.readFileSync(log, 'utf8').trim().split('\n');
    expect(calls.filter(call => call === 'file-item')).toHaveLength(2);
    expect(calls.filter(call => call === 'open-pr')).toHaveLength(1);
    expect(h.text().match(/FILED/g)).toHaveLength(2);
    expect(fs.existsSync(lockDir(`${h.list}.filing`))).toBe(false);
  }, 30000);
  it('continues after an item failure and leaves that item unmarked', async () => {
    const h = harness({ fail: 'item' });
    expect(await h.run(['file', '--blocking'])).toBe(0);
    expect(h.calls.some(c => c.bin === 'gh')).toBe(false);
    expect(h.text().split('\n')[0]).not.toContain('FILED');
    expect(h.text()).toContain('2. **Second.** body — **FILED');
    expect(h.errors.join('')).toContain('NOT FILED 1');
    expect(h.matching('release')).toHaveLength(1);
  });
  it.each(['open-pr', 'verify', 'file-item'])('releases and marks nothing on %s failure', async fail => {
    const h = harness({ fail });
    // Fail every item, as distinct from the single-item failure fixture.
    if (fail === 'file-item') {
      const exec = h.deps.exec;
      h.deps.exec = (bin, args, options) => {
        if (args.includes('file-item')) throw new Error('all items failed');
        return exec(bin, args, options);
      };
    }
    const before = h.text();
    expect(await h.run(['file'])).toBe(1);
    expect(h.text()).toBe(before);
    expect(h.matching('release')).toHaveLength(1);
    if (fail === 'verify') expect(h.matching('open-pr')).toHaveLength(0);
  });
  // A lane we do hold (lane + holder) is still released; one we cannot name is not.
  it.each([[{}, 0], [{ lane: 'lane-1', path: '/x' }, 0], [{ holder: 'session-1', path: '/x' }, 0], [{ lane: 'lane-1', holder: 'session-1' }, 1]])(
    'reports the real cause on a malformed lane acquisition %j', async (acquired, releases) => {
      const h = harness();
      const exec = h.deps.exec;
      h.deps.exec = (bin, args, options) => {
        if (args.includes('acquire')) { h.calls.push({ bin, args, options }); return JSON.stringify(acquired); }
        // The real lane-pool refuses a release with no lane/session, which is what masked the cause.
        if (args.includes('release') && args.some(a => a.endsWith('=undefined'))) throw new Error('release: --lane is required');
        return exec(bin, args, options);
      };
      const before = h.text();
      expect(await h.run(['file', '--blocking'])).toBe(1);
      expect(h.errors.join('')).toContain('invalid lane acquisition result');
      expect(h.errors.join('')).not.toContain('release');
      expect(h.matching('release')).toHaveLength(releases);
      expect(h.text()).toBe(before);
    });
  it('still releases a well-formed lane when filing fails', async () => {
    const h = harness({ fail: 'verify' });
    expect(await h.run(['file', '--blocking'])).toBe(1);
    expect(h.matching('release')).toHaveLength(1);
  });
  it('does nothing when all cards are done', async () => {
    const h = harness();
    fs.writeFileSync(h.list, '1. **Done.** BUILT\n');
    expect(await h.run(['file'])).toBe(0);
    expect(h.calls).toHaveLength(0);
    expect(h.out.join('')).toContain('nothing to file');
  });
});

describe('held cards durability and quiet check (items 91, 93)', () => {
  it('atomicWriteText renames a temp file and leaves no temp behind; default writer is not bare writeFileSync', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'held-atomic-'));
    dirs.push(dir);
    const file = path.join(dir, 'state.json');
    atomicWriteText(file, 'one'); atomicWriteText(file, 'two');
    expect(fs.readFileSync(file, 'utf8')).toBe('two');
    expect(fs.readdirSync(dir)).toEqual(['state.json']);
    const source = fs.readFileSync(path.resolve(__dirname, '../held-cards-io.mjs'), 'utf8');
    expect(source).not.toMatch(/writeFile = fs\.writeFileSync/);
  });

  it('no script writes operator state under .operations with a bare writeFileSync', () => {
    const scripts = path.resolve(__dirname, '..');
    const offenders = fs.readdirSync(scripts).filter(f => f.endsWith('.mjs')).filter(f => {
      const text = fs.readFileSync(path.join(scripts, f), 'utf8');
      return /writeFileSync\([^)]*\.operations/.test(text);
    });
    expect(offenders).toEqual([]);
  });

  it('a truncated PR list is never QUIET even when the count is flat', async () => {
    const h = harness({ count: 300 });
    fs.writeFileSync(h.state, JSON.stringify({ openPrs: 600 }));
    expect(await h.run(['status'])).toBe(1);
    expect(h.out.join('')).toMatch(/truncated/);
  });

  it('refreshes the lease after a subprocess as well as before', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../held-cards-io.mjs'), 'utf8');
    expect(source).toMatch(/finally \{ if \(alive\) beat\(\)/);
  });
});

describe('held cards ceiling CLI', () => {
  const aged = '1. **First.** body\n    (held 2026-10-04 14:00 ET)\n';
  const young = '2. **Second.** body\n';
  function setup(options) {
    const h = harness(options);
    fs.writeFileSync(h.list, aged + young);
    fs.writeFileSync(h.state, JSON.stringify({ openPrs: 0 }));
    h.invoke = (command, flags = []) => h.run([command, `--repo-root=${h.dir}`, ...flags]);
    return h;
  }
  it('status is quiet after growth of one', async () => {
    const h = setup();
    fs.writeFileSync(h.state, JSON.stringify({ openPrs: 2 }));
    expect(await h.invoke('status')).toBe(0);
    expect(h.out.join('')).toContain('QUIET');
  });
  it('opted-in growth with no snapshot is quiet', async () => {
    const h = setup(); fs.unlinkSync(h.state);
    expect(await h.invoke('status', ['--json', '--max-pr-growth=0'])).toBe(0);
    expect(JSON.parse(h.out.at(-1))).toMatchObject({ quiet: true, reasons: ['no previous PR snapshot; growth unknown'] });
  });
  it.each([{ flags: [] }, { flags: ['--item=1'] }])('a busy queue files only the aged items $flags', async ({ flags }) => {
    const h = setup();
    expect(await h.invoke('file', ['--max-pr-growth=0', ...flags])).toBe(0);
    expect(h.out[0]).toBe(`BUSY — PR queue grew 0 → 3; age exception: filing only 1 (held over 24 h); waiting: ${flags.length ? 'none' : '2'}\n`);
    expect(h.matching('file-item').map(c => c.args.find(a => a.startsWith('--title=')))).toEqual(['--title=First']);
    for (const action of ['acquire', 'open-pr', 'release']) expect(h.matching(action)).toHaveLength(1);
    expect(h.text()).toContain('1. **First.** body — **FILED');
    expect(h.text()).toContain(young);
    expect(h.text()).toContain('3. **Concurrent addition.** keep me\n');
    const bodyArg = h.matching('open-pr')[0].args.find(a => a.startsWith('--bodyFile='));
    expect(fs.readFileSync(bodyArg.slice(11), 'utf8')).toBe(
      'Filed under the held-cards age exception (operator setting heldCards.ageException A): queue busy (PR queue grew 0 → 3); only items held over 24 h:\n' +
      '- Held item 1 → 4001: First (held 2026-10-04 14:00 ET, 24.7 h)\n');
  });
  it.each([{ flags: ['--item=2'] }, { flags: [], onlyYoung: true }])('young items alone still refuse while busy $flags', async ({ flags, onlyYoung }) => {
    const h = setup();
    if (onlyYoung) fs.writeFileSync(h.list, '2. **Second.** body\n    (held 2026-10-05 12:40 ET)\n');
    const before = h.text();
    expect(await h.invoke('file', ['--max-pr-growth=0', ...flags])).toBe(1);
    expect(h.out.join('')).toBe('BUSY — PR queue grew 0 → 3\n');
    expect(h.calls).toHaveLength(3);
    expect(h.calls.every(call => call.bin === 'gh' && call.options.cwd === h.dir)).toBe(true);
    expect(h.matching('acquire')).toHaveLength(0);
    expect(h.text()).toBe(before);
    expect(fs.readFileSync(h.state, 'utf8')).toBe(JSON.stringify({ openPrs: 0 }));
    expect(fs.existsSync(lockDir(`${h.list}.filing`))).toBe(false);
  });
  it.each([false, true])('status exit code is unchanged with age eligibility (JSON %s)', async json => {
    const h = setup();
    const before = h.text();
    expect(await h.invoke('status', ['--max-pr-growth=0', ...(json ? ['--json'] : [])])).toBe(1);
    if (json) {
      const result = JSON.parse(h.out.join(''));
      expect(result).toMatchObject({ quiet: false, reasons: ['PR queue grew 0 → 3'], aged: [1], ageException: true });
      expect(result).not.toHaveProperty('fileable');
    } else expect(h.out.join('')).toBe('BUSY — PR queue grew 0 → 3\nAGED — 1 held over 24 h may file while the queue is busy: 1\n');
    expect(JSON.parse(fs.readFileSync(h.state, 'utf8'))).toEqual({ at: '2026-10-05T18:40:00.000Z', openPrs: 3 });
    expect(h.calls).toHaveLength(3);
    expect(h.calls.every(call => call.bin === 'gh' && call.options.cwd === h.dir)).toBe(true);
    expect(h.text()).toBe(before);
  });
  it.each([15, 30])('aged item does not file under load %s, including the load limit', async load => {
    const h = setup({ load }); const before = h.text();
    expect(await h.invoke('file', ['--max-pr-growth=0'])).toBe(1);
    expect(h.matching('acquire')).toHaveLength(0);
    expect(h.text()).toBe(before);
  });
  it('truncated list refuses a real file even with an aged item', async () => {
    const h = setup({ count: 300 });
    expect(await h.invoke('file')).toBe(1);
    expect(h.out.join('')).toContain('truncated');
    expect(h.matching('acquire')).toHaveLength(0);
  });
  it('threshold validation', async () => {
    for (const value of ['0', '-1', '1.5', 'Infinity', 'x', null, '']) {
      const h = setup();
      expect(await h.invoke('status', [`--max-open-prs${value === null ? '' : `=${value}`}`])).toBe(1);
      expect(h.errors.join('')).toContain('invalid max-open-prs');
    }
    const h = setup(); fs.unlinkSync(h.state);
    fs.writeFileSync(h.list, young);
    h.deps.env.WE_HELD_CARDS_MAX_OPEN_PRS = '2';
    expect(await h.invoke('status')).toBe(1);
    expect(h.out.at(-1)).toContain('open PRs 3 ≥ 2');
    expect(await h.invoke('status', ['--max-open-prs=5'])).toBe(0);
    expect(h.out.at(-1)).toContain('QUIET');
  });

  it.each([{ load: 15 }, { count: 300 }])('load and truncation veto the age exception in JSON %j', async options => {
    const h = setup(options);
    expect(await h.invoke('file', ['--json'])).toBe(1);
    expect(JSON.parse(h.out.at(-1))).toMatchObject({ quiet: false, aged: [1], ageException: false });
    expect(h.matching('acquire')).toHaveLength(0);
    expect(await h.invoke('status', ['--json'])).toBe(1);
    expect(JSON.parse(h.out.at(-1))).toMatchObject({ aged: [1], ageException: false });
  });
  it.each([
    '    (held 10-04 14:00 ET)', '    (held 2026-02-30 14:00 ET)',
    '    (held 2026-10-04 14:00 ET, HIGH)',
    '    (held 2026-10-04 14:00 ET)\n    quoted stamp above\n    (held 2026-10-05 14:00 ET)',
  ])('unparseable or body-quoted old stamps never admit filing: %s', async line => {
    const h = setup();
    fs.writeFileSync(h.list, `1. **First.** body\n${line}\n${young}`);
    const before = h.text();
    expect(await h.invoke('file', ['--max-pr-growth=0'])).toBe(1);
    expect(h.matching('acquire')).toHaveLength(0);
    expect(h.text()).toBe(before);
  });
  it.each(['23.9', '0', '-1', 'Infinity', 'x', null, ''])('age limit validation refuses %j before any subprocess', async value => {
    for (const mode of [['status'], ['file'], ['file', '--dry-run']]) {
      const h = setup();
      const before = h.text();
      expect(await h.run([...mode, `--repo-root=${h.dir}`, `--max-held-hours${value === null ? '' : `=${value}`}`])).toBe(1);
      expect(h.errors.join('')).toContain('invalid max-held-hours');
      expect(h.calls).toEqual([]);
      expect(h.text()).toBe(before);
      expect(fs.readFileSync(h.state, 'utf8')).toBe(JSON.stringify({ openPrs: 0 }));
    }
  });
  it('age limit accepts fractions, honors the env, and lets a flag override the env', async () => {
    const h = setup();
    expect(await h.invoke('file', ['--max-pr-growth=0', '--max-held-hours=48'])).toBe(1);
    h.deps.env.WE_HELD_CARDS_MAX_HELD_HOURS = '48';
    expect(await h.invoke('file', ['--max-pr-growth=0'])).toBe(1);
    expect(h.matching('acquire')).toHaveLength(0);
    expect(await h.invoke('status', ['--max-held-hours=36.5', '--json'])).toBe(0);
    expect(JSON.parse(h.out.at(-1))).toMatchObject({ aged: [], ageException: false });
    fs.writeFileSync(h.state, JSON.stringify({ openPrs: 0 }));
    expect(await h.invoke('file', ['--max-pr-growth=0', '--max-held-hours=24'])).toBe(0);
    expect(h.matching('file-item')).toHaveLength(1);
  });
  it.each(['young', 'FILED'])('the locked read decides age when the pre-lock old item becomes %s', async change => {
    const h = setup(), before = h.text();
    let reads = 0;
    h.deps.readFile = (file, encoding) => {
      if (file === h.list && ++reads === 2) return change === 'young'
        ? before.replace('2026-10-04 14:00', '2026-10-05 14:00')
        : before.replace('1. **First.** body', '1. **First.** body — **FILED yesterday**');
      return fs.readFileSync(file, encoding);
    };
    expect(await h.invoke('file', ['--max-pr-growth=0'])).toBe(1);
    expect(h.out.join('')).toBe('BUSY — PR queue grew 0 → 3\n');
    expect(reads).toBe(2);
    expect(h.matching('acquire')).toHaveLength(0);
    expect(h.text()).toBe(before);
  });
  it('ceiling alone admits aged items with growth off and no previous state', async () => {
    const h = setup({ count: 7 });
    fs.unlinkSync(h.state);
    expect(await h.invoke('status', ['--json'])).toBe(1);
    expect(JSON.parse(h.out.at(-1))).toMatchObject({ quiet: false, reasons: ['open PRs 21 ≥ 20'], aged: [1], ageException: true });
    fs.unlinkSync(h.state);
    expect(await h.invoke('file')).toBe(0);
    expect(h.matching('file-item').map(c => c.args.find(a => a.startsWith('--title=')))).toEqual(['--title=First']);
    expect(h.text()).toContain(young);
  });
  it.each(['throws', 'timeout', 'not json', '{"number":1}'])('an unreadable PR list refuses with aged items: %s', async response => {
    for (const action of ['file', 'status']) {
      const h = setup(), before = h.text(), exec = h.deps.exec;
      h.deps.exec = (bin, args, options) => {
        if (bin === 'gh') {
          h.calls.push({ bin, args, options });
          if (response === 'throws') throw new Error('gh read failed');
          if (response === 'timeout') throw Object.assign(new Error('gh timed out'), { code: 'ETIMEDOUT' });
          return response;
        }
        return exec(bin, args, options);
      };
      expect(await h.invoke(action)).toBe(1);
      expect(h.errors.join('')).not.toBe('');
      expect(h.matching('acquire')).toHaveLength(0);
      expect(h.text()).toBe(before);
      expect(fs.readFileSync(h.state, 'utf8')).toBe(JSON.stringify({ openPrs: 0 }));
      expect(fs.existsSync(lockDir(`${h.list}.filing`))).toBe(false);
    }
  });
});
