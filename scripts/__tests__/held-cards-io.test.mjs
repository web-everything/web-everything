import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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
const CARD_SHA = 'a'.repeat(40);
const OTHER_SHA = 'b'.repeat(40);
const QUEUE_REQUEST_LINE = 'Held-cards queue request: [not queued] = --queue=false; no flag = file-item default.';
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
      if (args.includes('rev-parse')) return `${CARD_SHA}\n`;
      if (args[0].endsWith('/codex-audit.mjs')) return JSON.stringify({ verdict: 'NOT WEAKENED', head: CARD_SHA });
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

describe('held cards queue request', () => {
  beforeEach(() => { vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-10-05T18:40:00Z')); });
  afterEach(() => { vi.restoreAllMocks(); });

  const card = (num, title, meta, done = '') => `${num}. **${title}.**${done} body\n` +
    (meta === undefined ? '' : `    <!-- held-card: ${JSON.stringify(meta)} -->\n`);
  function setup({ firstMeta, secondMeta, firstTitle = 'First', secondTitle = 'Second', tail = '' } = {}) {
    const h = harness();
    fs.writeFileSync(h.list, card(1, firstTitle, firstMeta) + card(2, secondTitle, secondMeta) + tail);
    // All operator reads and writes stay in this fixture; every subprocess is the harness's fake.
    const local = target => {
      if (!path.resolve(target).startsWith(h.dir + path.sep)) throw new Error(`non-fixture IO: ${target}`);
    };
    h.deps.readFile = (target, encoding) => { local(target); return fs.readFileSync(target, encoding); };
    h.deps.writeFile = (target, data, encoding) => { local(target); fs.writeFileSync(target, data, encoding); };
    const exec = h.deps.exec;
    h.deps.exec = (bin, args, options) => {
      expect(options.cwd).toBe(h.dir);
      if (args.includes('open-pr')) {
        h.calls.push({ bin, args, options });
        return JSON.stringify({ number: 4242 });
      }
      return exec(bin, args, options);
    };
    h.invoke = (command, flags = []) => h.run([command, `--repo-root=${h.dir}`, ...flags]);
    h.body = () => fs.readFileSync(h.matching('open-pr')[0].args.find(a => a.startsWith('--bodyFile=')).slice(11), 'utf8');
    return h;
  }
  function expectOffQueue(call) {
    expect(call.args.filter(arg => arg === '--queue=false')).toHaveLength(1);
    expect(call.args.slice(-2)).toEqual(['--queue=false', '--json']);
  }
  function expectRefused(h, before, reason) {
    expect(h.errors.join('')).toBe(reason + '\n');
    expect(h.calls).toEqual([]);
    expect(h.text()).toBe(before);
    expect(fs.existsSync(lockDir(`${h.list}.filing`))).toBe(false);
  }

  it('add --queue=false stores the field; other values refuse', async () => {
    const h = setup();
    expect(await h.invoke('add', ['--title=Third', '--queue=false'])).toBe(0);
    expect(h.text()).toContain('"queue":false');
    expect(h.calls).toEqual([]);
  });

  it.each(['--queue', '--queue=', '--queue=true', '--queue=no'])('add refuses %s before locking', async flag => {
    const h = setup();
    const before = h.text();
    expect(await h.invoke('add', ['--title=Third', flag])).toBe(1);
    expectRefused(h, before, '--queue only accepts false');
    expect(fs.existsSync(lockRootFor(h.list))).toBe(false);
  });

  it('a held queue:false item files with --queue=false, others unchanged', async () => {
    const h = setup({ firstMeta: { queue: false } });
    expect(await h.invoke('file')).toBe(0);
    const [first, second] = h.matching('file-item');
    expectOffQueue(first);
    expect(second.args.some(arg => arg.startsWith('--queue'))).toBe(false);
    expect(h.text()).toBe(card(1, 'First', { queue: false }).replace('body\n',
      'body — **FILED 2026-10-05 14:40 as 4001, PR #4242, not queued**\n') +
      '2. **Second.** body — **FILED 2026-10-05 14:40 as 4002, PR #4242**\n');
    expect(h.body()).toBe('- Held item 1 → 4001 [not queued]: First\n- Held item 2 → 4002: Second\n' + QUEUE_REQUEST_LINE + '\n');
  });

  it('file --queue=false covers the whole run', async () => {
    const h = setup();
    expect(await h.invoke('file', ['--item=1,2', '--queue=false'])).toBe(0);
    expect(h.matching('file-item')).toHaveLength(2);
    h.matching('file-item').forEach(expectOffQueue);
    expect(h.text().match(/, not queued\*\*/g)).toHaveLength(2);
    expect(h.body()).toBe('- Held item 1 → 4001 [not queued]: First\n- Held item 2 → 4002 [not queued]: Second\n' + QUEUE_REQUEST_LINE + '\n');
  });

  it.each(['--queue=true', '--queue', '--queue=', '--queue=no'])('file refuses invalid queue flag %s before locking', async flag => {
    const h = setup();
    const before = h.text();
    expect(await h.invoke('file', [flag])).toBe(1);
    expectRefused(h, before, 'invalid queue');
    expect(fs.existsSync(lockRootFor(h.list))).toBe(false);
  });

  it.each(['no', 'false', 0, null, '', [], {}].map(queue => ({ queue })))('an invalid held queue value $queue refuses the run and dry run before locking', async ({ queue }) => {
    for (const flags of [[], ['--dry-run']]) {
      const h = setup({ firstMeta: { queue } });
      const before = h.text();
      expect(await h.invoke('file', flags)).toBe(2);
      expectRefused(h, before, 'item-queue-invalid: 1');
      expect(fs.existsSync(lockRootFor(h.list))).toBe(false);
    }
  });

  it('an invalid held queue value on the locked read refuses before acquire', async () => {
    const h = setup({ firstMeta: { queue: true } });
    const before = h.text(), readFile = h.deps.readFile;
    let reads = 0;
    h.deps.readFile = (target, encoding) => {
      if (target === h.list && ++reads === 2) {
        expect(fs.existsSync(lockDir(`${h.list}.filing`))).toBe(true);
        return before.replace('"queue":true', '"queue":"no"');
      }
      return readFile(target, encoding);
    };
    expect(await h.invoke('file', ['--item=1'])).toBe(2);
    expect(reads).toBe(2);
    expectRefused(h, before, 'item-queue-invalid: 1');
  });

  it('dry-run shows the queue state', async () => {
    for (const json of [false, true]) {
      const h = setup({ firstMeta: { queue: false } });
      const before = h.text();
      expect(await h.invoke('file', ['--dry-run', ...(json ? ['--json'] : [])])).toBe(0);
      if (json) {
        const [first, second] = JSON.parse(h.out.join(''));
        expect(first).toMatchObject({ num: 1, queue: false });
        expect(second).not.toHaveProperty('queue');
      } else expect(h.out.join('')).toBe('1. story 3 First [not queued]\n2. story 3 Second\n');
      expect(h.calls).toEqual([]);
      expect(h.text()).toBe(before);
      expect(fs.existsSync(lockRootFor(h.list))).toBe(false);
    }
  });

  it('the PR-body flag cannot come from a title', async () => {
    const h = setup({ firstTitle: 'First (not queued)', secondTitle: 'Second [not queued]', secondMeta: { queue: false } });
    expect(await h.invoke('file')).toBe(0);
    expect(h.body()).toBe('- Held item 1 → 4001: First (not queued)\n- Held item 2 → 4002 [not queued]: Second [not queued]\n' + QUEUE_REQUEST_LINE + '\n');
    expect(h.text().split('\n')[0]).toBe('1. **First (not queued).** body — **FILED 2026-10-05 14:40 as 4001, PR #4242**');
    expect(h.text()).toContain('as 4002, PR #4242, not queued**');
  });

  it('--blocking files off the queue everywhere', async () => {
    const h = setup();
    expect(await h.invoke('file', ['--blocking'])).toBe(0);
    h.matching('file-item').forEach(expectOffQueue);
    expect(h.body()).toBe('- Held item 1 → 4001 [not queued]: First\n- Held item 2 → 4002 [not queued]: Second\n' + QUEUE_REQUEST_LINE + '\n');
    expect(h.text().match(/, not queued\*\*/g)).toHaveLength(2);
    const preview = setup();
    expect(await preview.invoke('file', ['--dry-run', '--blocking'])).toBe(0);
    expect(preview.out.join('')).toBe('1. story 3 First [not queued]\n2. story 3 Second [not queued]\n');
    expect(preview.calls).toEqual([]);
  });

  it.each([
    { queue: true, flags: ['--queue=false'] },
    { queue: true, flags: ['--blocking'] },
    { queue: false, flags: ['--blocking', '--queue=false'] },
  ])('a run-level opt-out overrides meta true: $flags, meta $queue', async ({ queue, flags }) => {
    const h = setup({ firstMeta: { queue } });
    expect(await h.invoke('file', ['--item=1', ...flags])).toBe(0);
    expect(h.matching('file-item')).toHaveLength(1);
    expectOffQueue(h.matching('file-item')[0]);
    expect(h.body()).toBe('- Held item 1 → 4001 [not queued]: First\n' + QUEUE_REQUEST_LINE + '\n');
    expect(h.text()).toContain('as 4001, PR #4242, not queued**');
  });

  it.each([['--queue=false'], ['--blocking'], ['--blocking', '--queue=false']].map(flags => ({ flags })))('an override does not excuse invalid meta: $flags', async ({ flags }) => {
    const h = setup({ firstMeta: { queue: 'no' } });
    const before = h.text();
    expect(await h.invoke('file', flags)).toBe(2);
    expectRefused(h, before, 'item-queue-invalid: 1');
    expect(fs.existsSync(lockRootFor(h.list))).toBe(false);
  });

  it.each(['unselected', 'FILED', 'BUILT'])('invalid meta on an item not filed does not block: %s', async state => {
    const tail = card(3, 'Third', { queue: 'no' }, state === 'unselected' ? '' : ` ${state} 2026-10-04`);
    const h = setup({ tail });
    expect(await h.invoke('file', state === 'unselected' ? ['--item=1,2'] : [])).toBe(0);
    expect(h.matching('file-item').map(call => call.args.find(arg => arg.startsWith('--title='))))
      .toEqual(['--title=First', '--title=Second']);
    expect(h.text()).toContain('as 4001, PR #4242**');
    expect(h.text()).toContain('as 4002, PR #4242**');
    expect(h.text()).toContain(tail);
  });

  it.each([true, false])('the locked read decides the queue request (pre-lock queue %s)', async queue => {
    const h = setup({ firstMeta: { queue } });
    const before = h.text(), readFile = h.deps.readFile;
    let reads = 0;
    h.deps.readFile = (target, encoding) => {
      if (target === h.list && ++reads === 2) {
        expect(fs.existsSync(lockDir(`${h.list}.filing`))).toBe(true);
        return before.replace(`"queue":${queue}`, `"queue":${!queue}`);
      }
      return readFile(target, encoding);
    };
    expect(await h.invoke('file', ['--item=1'])).toBe(0);
    const call = h.matching('file-item')[0];
    if (queue) expectOffQueue(call);
    else expect(call.args.some(arg => arg.startsWith('--queue'))).toBe(false);
    expect(h.body()).toBe(`- Held item 1 → 4001${queue ? ' [not queued]' : ''}: First\n${QUEUE_REQUEST_LINE}\n`);
    expect(h.text()).toContain(`as 4001, PR #4242${queue ? ', not queued' : ''}**`);
  });
});

describe('held cards file audit and recovery', () => {
  const file = (h, flags = []) => h.run(['file', `--repo-root=${h.dir}`, ...flags]);
  const auditCalls = h => h.matching(path.join(h.dir, 'scripts/operations/codex-audit.mjs'));
  function intercept(h, matches, reply) {
    const exec = h.deps.exec;
    h.deps.exec = (bin, args, options) => {
      if (!matches(args)) return exec(bin, args, options);
      h.calls.push({ bin, args, options });
      return reply(args, options);
    };
  }
  function expectKept(h, before, step) {
    expect(h.matching('open-pr')).toHaveLength(0);
    expect(h.matching('release')).toHaveLength(0);
    expect(h.text()).toBe(before);
    expect(h.errors.join('')).toContain(`held-cards file stopped at ${step}:`);
    expect(h.errors.join('')).toContain('filed 1 → 4001 (backlog/4001.md)');
    expect(h.errors.join('')).toContain('filed 2 → 4002 (backlog/4002.md)');
    expect(h.errors.join('')).toContain(`lane kept: lane-1 (holder session-1, ${h.dir})`);
    expect(h.errors.join('')).toContain('do not run file again for these items; a second run files new cards');
  }
  function refuseMark(h) {
    h.deps.writeFile = (target, data, encoding) => {
      if (target === h.list) throw new Error('list writer failed');
      fs.writeFileSync(target, data, encoding);
    };
  }

  it('file audits the commit before open-pr', async () => {
    const h = harness();
    expect(await file(h)).toBe(0);
    expect(h.calls.filter(c => c.bin !== 'gh').map(c => c.bin === 'git' ? c.args[2]
      : c.args[0].endsWith('/codex-audit.mjs') ? 'codex-audit' : c.args[1]))
      .toEqual(['acquire', 'file-item', 'file-item', 'add', 'commit', 'rev-parse', 'verify', 'codex-audit', 'open-pr', 'release']);
    expect(h.matching('rev-parse')[0].args).toEqual(['-C', h.dir, 'rev-parse', '--verify', 'HEAD^{commit}']);
    expect(auditCalls(h)).toHaveLength(1);
    expect(auditCalls(h)[0]).toMatchObject({ bin: 'node', options: { cwd: h.dir } });
    expect(auditCalls(h)[0].args).toEqual([path.join(h.dir, 'scripts/operations/codex-audit.mjs'),
      '--base=origin/main', `--head=${CARD_SHA}`, '--json', '--now']);
  });

  it('open-pr publishes only the audited sha even when HEAD moves after the audit', async () => {
    const h = harness();
    let head = CARD_SHA;
    intercept(h, args => args.includes('rev-parse'), () => `${head}\n`);
    intercept(h, args => args[0].endsWith('/codex-audit.mjs'), () => {
      head = OTHER_SHA;
      return JSON.stringify({ verdict: 'NOT WEAKENED', head: CARD_SHA });
    });
    expect(await file(h)).toBe(0);
    expect(head).toBe(OTHER_SHA);
    expect(h.matching('open-pr')[0].args).toContain(`--sha=${CARD_SHA}`);
    expect(h.calls.some(c => c.args.some(arg => arg.includes(OTHER_SHA)))).toBe(false);
  });

  const badAudits = [
    ...[1, 2, 3, 4].map(status => [`exit ${status}`, () => { throw Object.assign(new Error(`audit exited ${status}`),
      { status, stdout: JSON.stringify({ verdict: 'NOT WEAKENED', head: CARD_SHA }) }); }]),
    ['not JSON', () => 'not json'],
    ['another head', () => JSON.stringify({ verdict: 'NOT WEAKENED', head: OTHER_SHA })],
    ['exit zero WEAKENED', () => JSON.stringify({ verdict: 'WEAKENED', head: CARD_SHA })],
    ['missing verdict', () => JSON.stringify({ head: CARD_SHA })],
    ['missing head', () => JSON.stringify({ verdict: 'NOT WEAKENED' })],
    ['non-string verdict', () => JSON.stringify({ verdict: true, head: CARD_SHA })],
    ['non-string head', () => JSON.stringify({ verdict: 'NOT WEAKENED', head: 1 })],
    ['null', () => 'null'],
    ['array', () => JSON.stringify([{ verdict: 'NOT WEAKENED', head: CARD_SHA }])],
    ['multiple objects', () => `${JSON.stringify({ verdict: 'WEAKENED', head: CARD_SHA })}\n${JSON.stringify({ verdict: 'NOT WEAKENED', head: CARD_SHA })}`],
    ['progress before JSON', () => `progress\n${JSON.stringify({ verdict: 'NOT WEAKENED', head: CARD_SHA })}`],
  ];
  it.each(badAudits)('an audit that is not NOT WEAKENED for this head stops before open-pr: %s', async (_name, reply) => {
    const h = harness();
    const before = h.text();
    intercept(h, args => args[0].endsWith('/codex-audit.mjs'), reply);
    expect(await file(h, ['--json'])).toBe(1);
    expectKept(h, before, 'audit');
    expect(JSON.parse(h.out.join(''))).toMatchObject({ ok: false, step: 'audit',
      filed: [{ num: 1, id: 4001 }, { num: 2, id: 4002 }], failed: [], lane: 'lane-1', holder: 'session-1' });
  });

  it.each(['timeout', 'output overflow'])('bounds the audit and keeps the lane on %s with an operator recovery message', async reason => {
    const h = harness();
    const before = h.text();
    intercept(h, args => args[0].endsWith('/codex-audit.mjs'), (_args, options) => {
      expect(options.timeout).toBeGreaterThan(0);
      expect(options.timeout).toBeLessThan(30 * 60_000);
      expect(options.maxBuffer).toBeGreaterThan(0);
      expect(options.maxBuffer).toBeLessThanOrEqual(1024 * 1024);
      if (reason === 'output overflow') {
        const oversized = 'x'.repeat(options.maxBuffer + 1);
        if (Buffer.byteLength(oversized) > options.maxBuffer) throw new Error('audit output overflow');
        return oversized;
      }
      throw Object.assign(new Error('audit timed out'), { code: 'ETIMEDOUT' });
    });
    expect(await file(h)).toBe(1);
    expect(auditCalls(h)).toHaveLength(1);
    expectKept(h, before, 'audit');
    expect(h.errors.join('')).toContain(reason === 'timeout' ? 'audit timed out' : 'audit output overflow');
  });

  it.each(['add', 'commit', 'head throws', 'head invalid', 'body'])('each new phase reports its own step: %s', async failure => {
    const h = harness({ fail: failure === 'add' || failure === 'commit' ? failure : '' });
    const before = h.text();
    const step = failure.startsWith('head') ? 'head' : failure;
    if (step === 'head') intercept(h, args => args.includes('rev-parse'), () => {
      if (failure === 'head throws') throw new Error('HEAD read failed');
      return 'invalid-sha\n';
    });
    if (step === 'body') h.deps.writeFile = (target, data, encoding) => {
      if (target === path.join(h.dir, '.git', 'held-cards-20261005-1440.md')) throw new Error('body writer failed');
      fs.writeFileSync(target, data, encoding);
    };
    expect(await file(h)).toBe(1);
    expectKept(h, before, step);
    if (step !== 'body') {
      expect(h.matching('verify')).toHaveLength(0);
      expect(auditCalls(h)).toHaveLength(0);
    }
  });

  it('--blocking files every card with --queue=false; ordinary file-item arguments stay unchanged', async () => {
    const ordinary = harness();
    expect(await file(ordinary)).toBe(0);
    expect(ordinary.matching('file-item')).toHaveLength(2);
    expect(ordinary.matching('file-item').every(c => c.args.every(a => !a.startsWith('--queue')))).toBe(true);
    const blocking = harness();
    expect(await file(blocking, ['--blocking'])).toBe(0);
    expect(blocking.calls.some(c => c.bin === 'gh')).toBe(false);
    for (const [index, call] of blocking.matching('file-item').entries()) {
      expect(call.args.slice(-2)).toEqual(['--queue=false', '--json']);
      expect(call.args.slice(1).filter(a => a !== '--queue=false')).toEqual(ordinary.matching('file-item')[index].args.slice(1));
    }
  });

  it.each(['verify', 'open-pr', 'missing PR'])('a failure after a filed card keeps the lane and prints the filed ids: %s', async failure => {
    const h = harness({ fail: failure });
    if (failure === 'missing PR') intercept(h, args => args.includes('open-pr'), () => '{}');
    const before = h.text();
    expect(await file(h, ['--json'])).toBe(1);
    const step = failure === 'verify' ? 'verify' : 'open-pr';
    expect(h.matching('release')).toHaveLength(0);
    expect(h.text()).toBe(before);
    expect(h.errors.join('')).toContain(`stopped at ${step}`);
    expect(h.errors.join('')).toContain('filed 1 → 4001 (backlog/4001.md)');
    expect(h.errors.join('')).toContain('filed 2 → 4002 (backlog/4002.md)');
    expect(h.errors.join('')).toContain('lane kept: lane-1 (holder session-1,');
    expect(h.errors.join('')).toContain('do not run file again');
    expect(JSON.parse(h.out.join(''))).toMatchObject({ ok: false, step, error: expect.any(String),
      filed: [{ num: 1, id: 4001, rel: 'backlog/4001.md' }, { num: 2, id: 4002, rel: 'backlog/4002.md' }],
      failed: [], lane: 'lane-1', holder: 'session-1' });
  });

  it('marking failure after the PR opened releases and names the PR', async () => {
    const h = harness();
    refuseMark(h);
    expect(await file(h)).toBe(1);
    expect(h.matching('release')).toHaveLength(1);
    expect(h.errors.join('')).toContain('PR #4242 opened; marking failed: list writer failed');
    expect(h.errors.join('')).toContain('filed 1 → 4001 (backlog/4001.md)');
    expect(h.errors.join('')).toContain('filed 2 → 4002 (backlog/4002.md)');
    expect(h.errors.join('')).not.toContain('lane kept');
    expect(h.text()).not.toContain('FILED');
  });

  it.each([false, true])('a release failure is reported apart and never replaces the result (mark fails %s)', async markingFails => {
    const h = harness({ fail: 'release' });
    if (markingFails) refuseMark(h);
    expect(await file(h, ['--json'])).toBe(1);
    expect(h.matching('release')).toHaveLength(1);
    expect(h.errors.join('')).toContain('cleanup: lane release failed for lane-1 (holder session-1): release failed');
    if (markingFails) {
      expect(h.errors.join('')).toContain('PR #4242 opened; marking failed: list writer failed');
      expect(h.errors.join('')).toContain('filed 1 → 4001 (backlog/4001.md)');
      expect(h.errors.join('')).toContain('filed 2 → 4002 (backlog/4002.md)');
      expect(h.text()).not.toContain('FILED');
    } else {
      expect(JSON.parse(h.out.join(''))).toMatchObject({ pr: 4242, filed: [{ num: 1, id: 4001 }, { num: 2, id: 4002 }], failed: [] });
      expect(h.text().match(/FILED .*PR #4242/g)).toHaveLength(2);
    }
  });
});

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
    expect(h.out.join('')).toBe('2. story 3 Second\n3. story 3 Third\n');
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
    expect(fs.readFileSync(bodyArg.slice(11), 'utf8')).toBe('- Held item 2 → 4001: Second\n' + QUEUE_REQUEST_LINE + '\n');
    expect(h.matching('verify')).toHaveLength(1);
    expect(h.matching('release')).toHaveLength(1);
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
  it('stops and keeps its lane when its filing lock was reclaimed mid-run, leaving the new owner\'s lock standing', async () => {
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
    expect(h.matching('release')).toHaveLength(0);
    expect(h.errors.join('')).toContain('lane kept');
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
  if (args.includes('rev-parse')) return '${CARD_SHA}';
  if (args[0].endsWith('/codex-audit.mjs')) return JSON.stringify({ verdict: 'NOT WEAKENED', head: '${CARD_SHA}' });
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
  it.each(['open-pr', 'verify', 'file-item'])('keeps the lane and marks nothing on %s failure', async fail => {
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
    expect(h.matching('release')).toHaveLength(0);
    expect(h.errors.join('')).toContain('lane kept');
    if (fail === 'file-item') {
      expect(h.errors.join('')).toContain('not filed 1: all items failed');
      expect(h.errors.join('')).toContain('not filed 2: all items failed');
    }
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
  it('keeps a well-formed lane when filing fails after file-item', async () => {
    const h = harness({ fail: 'verify' });
    expect(await h.run(['file', '--blocking'])).toBe(1);
    expect(h.matching('release')).toHaveLength(0);
    expect(h.errors.join('')).toContain('lane kept');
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
  it.each([{ flags: [] }, { flags: ['--item=1'] }])('no age override: a busy queue refuses filing $flags', async ({ flags }) => {
    const h = setup();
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
  it.each([false, true])('no age override: busy status exits 1 (JSON %s)', async json => {
    const h = setup();
    const before = h.text();
    expect(await h.invoke('status', ['--max-pr-growth=0', ...(json ? ['--json'] : [])])).toBe(1);
    if (json) {
      const result = JSON.parse(h.out.join(''));
      expect(result).toMatchObject({ quiet: false, reasons: ['PR queue grew 0 → 3'] });
      expect(result).not.toHaveProperty('fileable');
      expect(result).not.toHaveProperty('aged');
    } else expect(h.out.join('')).toBe('BUSY — PR queue grew 0 → 3\n');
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
});
