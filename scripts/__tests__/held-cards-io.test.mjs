import { afterEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { main, atomicWriteText } from '../held-cards-io.mjs';
import { parseHeldCards, planFiling, heldDigest } from '../held-cards.mjs';
import { lockDirFor, readLockEntry } from '../readiness/file-locks.mjs';
import { lockRootFor } from '../readiness/with-lock.mjs';

/** The lock dir the shared primitive keeps for `file` (exists only while the lock is held). */
const lockDir = (file) => lockDirFor(lockRootFor(file), path.resolve(file));
const dirs = [];
const CARD_SHA = 'a'.repeat(40);
const OTHER_SHA = 'b'.repeat(40);
const QUEUE_REQUEST_LINE = 'Held-cards queue request: [not queued] = --queue=false; no flag = file-item default.';
const heldSuffix = n => `(Held-card #${n} from the operator handoff list.)`;
const HELD_LIST = '1. **First.** scripts/lib/jury-core.mjs\n    More text\n2. **Second.** body\n';
function heldPr({ state = 'OPEN', head = 'lane/held-cards-20261005-1440',
  lines = ['- Held item 1 → x123abc [not queued]: First', '- Held item 2 → x456def: Second'],
  cards = [{ path: 'backlog/x123abc-first.md', title: 'First' },
    { path: 'backlog/x456def-second.md', title: 'Second' }], requestLine = true,
  items = parseHeldCards(HELD_LIST).items, headRefOid = CARD_SHA, headRefOidAfter = headRefOid } = {}) {
  const body = [...lines, ...(requestLine ? [QUEUE_REQUEST_LINE] : [])].join('\n') + '\n';
  const diff = cards.map((card, index) => {
    const item = items.find(item => item.num === (card.num ?? index + 1));
    const lead = card.lead ?? `${heldDigest(item)} ${heldSuffix(item.num)}`;
    const content = ['---', 'type: story', '---', `# ${card.title}`, '', ...lead.split('\n'), '', '## Acceptance', '', '- [ ] done'];
    return `diff --git a/${card.path} b/${card.path}\nnew file mode 100644\nindex 0000000..abcdef0\n--- /dev/null\n+++ b/${card.path}\n@@ -0,0 +1,${content.length} @@\n${content.map(l => `+${l}`).join('\n')}\n`;
  }).join('');
  return { view: JSON.stringify({ number: 4242, state, headRefName: head, headRefOid, body }), diff,
    headView: JSON.stringify({ headRefOid: headRefOidAfter }) };
}
afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
  vi.restoreAllMocks();
  vi.useRealTimers();
});
function harness({ load = 1, fail = '', count = 1 } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'held-cards-'));
  dirs.push(dir);
  fs.mkdirSync(path.join(dir, '.git'));
  const list = path.join(dir, 'cards.md'), state = path.join(dir, 'state.json');
  fs.writeFileSync(list, HELD_LIST);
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

/** New queue/recovery cases cannot consult the checkout, host processes or wall clock. */
function queueHarness(options = {}) {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-10-05T18:40:00Z'));
  vi.spyOn(os, 'hostname').mockReturnValue('held-cards-fixture');
  vi.spyOn(process, 'kill').mockImplementation(() => { throw new Error('unexpected host liveness probe'); });
  const h = harness(options);
  const exec = h.deps.exec;
  h.pr = heldPr();
  h.deps.exec = (bin, args, opts) => {
    expect(opts.cwd).toBe(h.dir);
    if (bin === 'gh' && (args[1] === 'view' || args[1] === 'diff')) {
      h.calls.push({ bin, args, options: opts });
      expect(fs.existsSync(lockDir(`${h.list}.filing`))).toBe(true);
      return args[1] === 'view' && args.at(-1) === 'headRefOid' ? h.pr.headView : h.pr[args[1]];
    }
    return exec(bin, args, opts);
  };
  h.deps.readFile = (file, encoding) => {
    if (!String(file).startsWith(h.dir + path.sep)) throw new Error('fixture read outside temp root');
    return fs.readFileSync(file, encoding);
  };
  h.invoke = (verb, args = []) => h.run([verb, `--repo-root=${h.dir}`, ...args]);
  h.mark = (args = []) => h.invoke('mark', ['--pr=4242', '--item=1,2', ...args]);
  h.clear = () => { h.out.length = 0; h.errors.length = 0; h.calls.length = 0; };
  return h;
}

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

  it.each([false, true])('a marking failure names the recovery command for filed items only (partial %s)', async partial => {
    const h = queueHarness();
    fs.writeFileSync(h.list, '1. **First.** body\n2. **Second.** body\n3. **Third.** body\n');
    intercept(h, args => args.includes('open-pr'), () => JSON.stringify({ number: 4242 }));
    if (partial) intercept(h, args => args.includes('file-item') && args.includes('--title=Second'), () => { throw new Error('second refused'); });
    refuseMark(h);
    const selection = partial ? '1,2,3' : '1';
    expect(await file(h, [`--item=${selection}`])).toBe(1);
    const nums = partial ? '1,3' : '1';
    const command = `run: node scripts/held-cards-io.mjs mark --pr=4242 --item=${nums}`;
    expect(h.errors.join('').split('\n').filter(l => l.startsWith('run:'))).toEqual([command]);
    expect(h.errors.join('').match(/PR #4242 opened; marking failed/g)).toHaveLength(1);
    if (partial) expect(h.errors.join('')).toContain('NOT FILED 2');
    const bodyArg = h.matching('open-pr')[0].args.find(a => a.startsWith('--bodyFile='));
    const body = fs.readFileSync(bodyArg.slice(11), 'utf8');
    expect(body.endsWith(QUEUE_REQUEST_LINE + '\n')).toBe(true);
    const cards = nums.split(',').map((n, i) => ({ path: `backlog/${4001 + i}.md`,
      title: n === '1' ? 'First' : 'Third',
      lead: h.matching('file-item').find(c => c.args.includes(`--title=${n === '1' ? 'First' : 'Third'}`)).args.find(a => a.startsWith('--digest=')).slice(9) }));
    h.pr = heldPr({ lines: body.trimEnd().split('\n'), cards, requestLine: false });
    h.deps.writeFile = fs.writeFileSync;
    h.out.length = 0;
    expect(await h.invoke('mark', [`--pr=4242`, `--item=${nums}`])).toBe(0);
    h.out.length = 0;
    expect(await h.invoke('file', ['--dry-run'])).toBe(0);
    expect(h.out.join('')).toBe(partial ? '2. story 3 Second\n' : '2. story 3 Second\n3. story 3 Third\n');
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


describe('held cards queue flags', () => {
  it('add --queue=false stores the field; every other value refuses without a write', async () => {
    const h = queueHarness();
    expect(await h.invoke('add', ['--title=Third', '--queue=false'])).toBe(0);
    expect(h.text()).toContain('"queue":false');
    const before = h.text();
    for (const flag of ['--queue', '--queue=', '--queue=true', '--queue=no']) {
      h.clear();
      expect(await h.invoke('add', ['--title=Fourth', flag])).toBe(1);
      expect(h.errors.join('')).toBe('--queue only accepts false\n');
      expect(h.calls).toEqual([]);
      expect(h.text()).toBe(before);
    }
  });

  it('a held queue:false item files off the queue, leaving the other request unchanged', async () => {
    const h = queueHarness();
    fs.writeFileSync(h.list, '1. **First.** body\n    <!-- held-card: {"queue":false} -->\n2. **Second.** body\n');
    expect(await h.invoke('file')).toBe(0);
    const calls = h.matching('file-item');
    expect(calls[0].args.slice(-2)).toEqual(['--queue=false', '--json']);
    expect(calls[1].args.some(a => a.startsWith('--queue'))).toBe(false);
    expect(h.text()).toContain('as 4001, PR #4242, not queued**');
    expect(h.text()).toContain('as 4002, PR #4242**');
    const bodyArg = h.matching('open-pr')[0].args.find(a => a.startsWith('--bodyFile='));
    expect(fs.readFileSync(bodyArg.slice(11), 'utf8')).toBe('- Held item 1 → 4001 [not queued]: First\n- Held item 2 → 4002: Second\n' + QUEUE_REQUEST_LINE + '\n');
  });

  it.each(['--queue=false', '--blocking'])('%s files off the queue everywhere, including recovery', async flag => {
    const h = queueHarness();
    expect(await h.invoke('file', ['--dry-run', '--item=1', flag])).toBe(0);
    expect(h.out.join('')).toBe('1. story 3 First [not queued]\n');
    h.clear();
    expect(await h.invoke('file', ['--item=1,2', flag])).toBe(0);
    expect(h.matching('file-item').every(c => c.args.slice(-2).join(' ') === '--queue=false --json')).toBe(true);
    expect(h.text().match(/, not queued\*\*/g)).toHaveLength(2);
    const arg = h.matching('open-pr')[0].args.find(a => a.startsWith('--bodyFile='));
    const body = fs.readFileSync(arg.slice(11), 'utf8');
    expect(body).toBe('- Held item 1 → 4001 [not queued]: First\n- Held item 2 → 4002 [not queued]: Second\n' + QUEUE_REQUEST_LINE + '\n');
    fs.writeFileSync(h.list, '1. **First.** body\n2. **Second.** body\n');
    h.pr = heldPr({ lines: body.trimEnd().split('\n'), requestLine: false, items: parseHeldCards(h.text()).items, cards: [
      { path: 'backlog/4001.md', title: 'First' },
      { path: 'backlog/4002.md', title: 'Second' },
    ] });
    h.clear();
    expect(await h.mark()).toBe(0);
    expect(h.text().match(/, not queued\*\*/g)).toHaveLength(2);
  });

  it.each(['--queue=true', '--queue', '--queue=', '--queue=no', '--queue=false\n'])(
    'file refuses invalid run flag %s before locking or executing', async flag => {
      const h = queueHarness(), before = h.text();
      expect(await h.invoke('file', [flag])).toBe(1);
      expect(h.errors.join('')).toBe('invalid queue\n');
      expect(h.calls).toEqual([]);
      expect(h.text()).toBe(before);
      expect(fs.existsSync(lockDir(`${h.list}.filing`))).toBe(false);
    });

  it.each([[], ['--dry-run'], ['--item=1'], ['--dry-run', '--item=1']].map(flags => ({ flags })))('invalid held queue refuses $flags before any subprocess', async ({ flags }) => {
    const h = queueHarness();
    fs.writeFileSync(h.list, '1. **First.** body\n    <!-- held-card: {"queue":"no"} -->\n2. **Second.** body\n');
    const before = h.text();
    expect(await h.invoke('file', flags)).toBe(2);
    expect(h.errors.join('')).toBe('item-queue-invalid: 1\n');
    expect(h.calls).toEqual([]);
    expect(h.text()).toBe(before);
  });

  it('file revalidates queue metadata under the filing lock before acquiring a lane', async () => {
    const h = queueHarness(), before = h.text();
    let reads = 0;
    h.deps.readFile = (file, enc) => file === h.list && ++reads === 2
      ? before.replace('    More text', '    <!-- held-card: {"queue":"false"} -->') : fs.readFileSync(file, enc);
    expect(await h.invoke('file', ['--item=1'])).toBe(2);
    expect(h.errors.join('')).toBe('item-queue-invalid: 1\n');
    expect(h.calls).toEqual([]);
    expect(h.text()).toBe(before);
    expect(fs.existsSync(lockDir(`${h.list}.filing`))).toBe(false);
  });

  it('dry-run text and JSON show the effective request without subprocesses', async () => {
    const h = queueHarness();
    fs.writeFileSync(h.list, '1. **First.** body\n    <!-- held-card: {"queue":false} -->\n2. **Second.** body\n');
    const before = h.text();
    expect(await h.invoke('file', ['--dry-run'])).toBe(0);
    expect(h.out.join('')).toBe('1. story 3 First [not queued]\n2. story 3 Second\n');
    h.clear();
    expect(await h.invoke('file', ['--dry-run', '--json'])).toBe(0);
    const plan = JSON.parse(h.out.join(''));
    expect(plan[0].queue).toBe(false);
    expect(plan[1]).not.toHaveProperty('queue');
    expect(h.calls).toEqual([]);
    expect(h.text()).toBe(before);
  });

  it('a title containing not queued cannot forge the PR-body request or the recovered marker', async () => {
    const h = queueHarness();
    const before = '1. **First (not queued).** body\n2. **Second [not queued].** body\n    <!-- held-card: {"queue":false} -->\n';
    fs.writeFileSync(h.list, before);
    expect(await h.invoke('file')).toBe(0);
    const arg = h.matching('open-pr')[0].args.find(a => a.startsWith('--bodyFile='));
    const body = fs.readFileSync(arg.slice(11), 'utf8');
    expect(body).toBe('- Held item 1 → 4001: First (not queued)\n- Held item 2 → 4002 [not queued]: Second [not queued]\n' + QUEUE_REQUEST_LINE + '\n');
    fs.writeFileSync(h.list, before);
    h.pr = heldPr({ lines: body.trimEnd().split('\n'), requestLine: false, items: parseHeldCards(before).items, cards: [
      { path: 'backlog/4001.md', title: 'First (not queued)' },
      { path: 'backlog/4002.md', title: 'Second [not queued]' },
    ] });
    h.clear();
    expect(await h.mark()).toBe(0);
    expect(h.text()).toContain('as 4001, PR #4242**');
    expect(h.text()).toContain('as 4002, PR #4242, not queued**');
  });
});

describe('held cards mark recovery', () => {
  it.each([false, true])('C17 mark refuses when the PR head moves between reads (dry run %s)', async dry => {
    const h = queueHarness(), before = h.text();
    h.pr = heldPr({ headRefOid: CARD_SHA, headRefOidAfter: OTHER_SHA });
    const writes = vi.fn(h.deps.writeFile);
    h.deps.writeFile = writes;
    expect(await h.mark(dry ? ['--dry-run'] : [])).toBe(2);
    expect(h.errors.join('')).toBe('pr-head-moved: 4242\n');
    expect(writes).not.toHaveBeenCalled();
    expect(h.text()).toBe(before);
    expect(fs.existsSync(lockDir(`${h.list}.filing`))).toBe(false);
    expect(h.calls.map(c => c.args)).toEqual([
      ['pr', 'view', '4242', '--repo', 'web-everything/web-everything', '--json', 'number,state,headRefName,headRefOid,body'],
      ['pr', 'diff', '4242', '--repo', 'web-everything/web-everything'],
      ['pr', 'view', '4242', '--repo', 'web-everything/web-everything', '--json', 'headRefOid'],
    ]);
  });

  it('C17 head movement is the first stage-5 refusal', async () => {
    const h = queueHarness(), before = h.text();
    h.pr = heldPr({ head: 'lane/other', state: 'CLOSED', headRefOidAfter: OTHER_SHA, requestLine: false });
    expect(await h.mark()).toBe(2);
    expect(h.errors.join('')).toBe('pr-head-moved: 4242\n');
    expect(h.text()).toBe(before);
    expect(fs.existsSync(lockDir(`${h.list}.filing`))).toBe(false);
  });

  it.each([
    ['first', undefined], ['first', ''], ['first', 'abc'], ['first', 'A'.repeat(40)],
    ['first', 'a'.repeat(39)], ['first', CARD_SHA + '\n'], ['first', 123],
    ['second', undefined], ['second', ''], ['second', 'abc'], ['second', 'A'.repeat(40)],
    ['second', 'a'.repeat(41)], ['second', CARD_SHA + '\n'], ['second', null],
  ])('C8 fails closed on %s view headRefOid %s', async (which, headRefOid) => {
    const h = queueHarness(), before = h.text();
    if (which === 'first') {
      const view = JSON.parse(h.pr.view);
      if (headRefOid === undefined) delete view.headRefOid;
      else view.headRefOid = headRefOid;
      h.pr.view = JSON.stringify(view);
    } else h.pr.headView = JSON.stringify({ headRefOid });
    const writes = vi.fn(h.deps.writeFile);
    h.deps.writeFile = writes;
    expect(await h.mark()).toBe(1);
    expect(h.errors.join('')).toBe('gh returned an invalid PR view\n');
    expect(writes).not.toHaveBeenCalled();
    expect(h.text()).toBe(before);
    expect(h.calls.map(c => c.args[1])).toEqual(which === 'first' ? ['view'] : ['view', 'diff', 'view']);
    expect(fs.existsSync(lockDir(`${h.list}.filing`))).toBe(false);
  });

  it.each(['throws', 'not JSON', 'array', 'null'])(
    'C8 fails closed on the second PR view: %s', async variant => {
      const h = queueHarness(), before = h.text();
      const exec = h.deps.exec;
      h.deps.exec = (bin, args, opts) => {
        if (args[1] === 'view' && args.at(-1) === 'headRefOid') {
          expect(opts).toMatchObject({ cwd: h.dir, timeout: 60_000, maxBuffer: 16 * 1024 * 1024 });
          if (variant === 'throws') throw new Error('second view failed');
        }
        return exec(bin, args, opts);
      };
      if (variant !== 'throws') h.pr.headView = variant === 'not JSON' ? 'not json' : variant === 'array' ? '[]' : 'null';
      const writes = vi.fn(h.deps.writeFile);
      h.deps.writeFile = writes;
      expect(await h.mark()).toBe(1);
      expect(h.errors.join('')).toBe(variant === 'throws' ? 'second view failed\n' : 'gh returned an invalid PR view\n');
      expect(writes).not.toHaveBeenCalled();
      expect(h.text()).toBe(before);
      expect(fs.existsSync(lockDir(`${h.list}.filing`))).toBe(false);
    });

  it.each(['modified', 'missing suffix', 'deleted', 'rename'].flatMap(variant => [false, true].map(selectedOnly => ({ variant, selectedOnly }))))(
    'C18 mark refuses a PR that changes more than held card files: $variant (selected only $selectedOnly)', async ({ variant, selectedOnly }) => {
      const h = queueHarness(), before = h.text();
      const extra = heldPr({ cards: [{ path: 'backlog/x789ghi-extra.md', title: 'Extra', lead: 'no held suffix' }] }).diff;
      const patches = {
        modified: 'diff --git a/scripts/x.mjs b/scripts/x.mjs\nindex abcdef0..abcdef1 100644\n--- a/scripts/x.mjs\n+++ b/scripts/x.mjs\n@@ -1 +1 @@\n-old\n+new\n',
        'missing suffix': extra,
        deleted: 'diff --git a/backlog/x789ghi-extra.md b/backlog/x789ghi-extra.md\ndeleted file mode 100644\n--- a/backlog/x789ghi-extra.md\n+++ /dev/null\n@@ -1 +0,0 @@\n-old\n',
        rename: 'diff --git a/backlog/x789ghi-extra.md b/backlog/x789ghi-renamed.md\nsimilarity index 100%\nrename from backlog/x789ghi-extra.md\nrename to backlog/x789ghi-renamed.md\n',
      };
      h.pr.diff += patches[variant];
      const writes = vi.fn(h.deps.writeFile);
      h.deps.writeFile = writes;
      expect(await h.mark(selectedOnly ? ['--item=1'] : [])).toBe(2);
      expect(h.errors.join('')).toBe('pr-not-cards-only: 4242\n');
      expect(writes).not.toHaveBeenCalled();
      expect(h.text()).toBe(before);
      expect(fs.existsSync(lockDir(`${h.list}.filing`))).toBe(false);
    });

  it.each(['older', 'wrapped'])('C19 mark binds the held requirement text: %s', async variant => {
    const h = queueHarness(), before = h.text();
    const digest = planFiling(parseHeldCards(before).items)[0].digest;
    const lead = variant === 'older' ? digest.replace('More', 'Older')
      : digest.slice(0, -` ${heldSuffix(1)}`.length).replace(/\s+/g, '  ').replace('  More', '\nMore') + ` ${heldSuffix(1)}`;
    h.pr = heldPr({ cards: [{ path: 'backlog/x123abc-first.md', title: 'First', lead }] });
    const writes = vi.fn(h.deps.writeFile);
    h.deps.writeFile = writes;
    expect(await h.mark(['--item=1'])).toBe(variant === 'older' ? 2 : 0);
    if (variant === 'older') {
      expect(h.errors.join('')).toBe('item-body-mismatch: 1\n');
      expect(writes).not.toHaveBeenCalled();
      expect(h.text()).toBe(before);
    } else expect(h.text()).toContain('as x123abc, PR #4242, not queued**');
    expect(fs.existsSync(lockDir(`${h.list}.filing`))).toBe(false);
  });

  it.each(['first read', 'locked read', 'dry run', 'duplicate outside selection'])(
    'C20 mark refuses an id already used outside the selection: %s', async variant => {
      const h = queueHarness();
      const changed = h.text().replace('**Second.** body', '**Second.** body — **FILED 2026-10-05 14:40 as x123abc, PR #7**');
      if (variant === 'locked read') {
        const read = h.deps.readFile;
        h.deps.readFile = (file, enc) => {
          if (file === h.list && fs.existsSync(lockDir(h.list))) fs.writeFileSync(h.list, changed);
          return read(file, enc);
        };
      } else if (variant === 'duplicate outside selection') h.pr.diff = h.pr.diff.replaceAll('x456def', 'x123abc');
      else fs.writeFileSync(h.list, changed);
      const before = h.text(), writes = vi.fn(h.deps.writeFile);
      h.deps.writeFile = writes;
      expect(await h.mark(['--item=1', ...(variant === 'dry run' ? ['--dry-run'] : [])])).toBe(2);
      expect(h.errors.join('')).toBe(variant === 'duplicate outside selection' ? 'card-id-twice: x123abc\n' : 'card-id-already-marked: x123abc\n');
      expect(writes).not.toHaveBeenCalled();
      expect(h.text()).toBe(variant === 'locked read' ? changed : before);
      expect(fs.existsSync(lockDir(`${h.list}.filing`))).toBe(false);
      expect(fs.existsSync(lockDir(h.list))).toBe(false);
    });

  it.each(['first read', 'locked read', 'dry run'])(
    'mark refuses an id in a title-followed-by-FILED marker: %s', async variant => {
      const h = queueHarness();
      const changed = h.text().replace('**Second.** body', '**Second.** FILED 2026-10-05 14:40 as x123abc, PR #7');
      if (variant === 'locked read') {
        const read = h.deps.readFile;
        h.deps.readFile = (file, enc) => {
          if (file === h.list && fs.existsSync(lockDir(h.list))) fs.writeFileSync(h.list, changed);
          return read(file, enc);
        };
      } else fs.writeFileSync(h.list, changed);
      const before = h.text(), writes = vi.fn(h.deps.writeFile);
      h.deps.writeFile = writes;
      expect(await h.mark(['--item=1', ...(variant === 'dry run' ? ['--dry-run'] : [])])).toBe(2);
      expect(h.errors.join('')).toBe('card-id-already-marked: x123abc\n');
      expect(writes).not.toHaveBeenCalled();
      expect(h.text()).toBe(variant === 'locked read' ? changed : before);
      expect(fs.existsSync(lockDir(`${h.list}.filing`))).toBe(false);
      expect(fs.existsSync(lockDir(h.list))).toBe(false);
    });

  it.each(['OPEN', 'MERGED'])('marks a %s PR using only its body and new files, preserving a concurrent addition', async state => {
    const h = queueHarness();
    h.pr = heldPr({ state });
    const exec = h.deps.exec;
    h.deps.exec = (bin, args, opts) => {
      if (args[1] === 'diff') fs.appendFileSync(h.list, '3. **Concurrent.** keep\n');
      return exec(bin, args, opts);
    };
    expect(await h.mark()).toBe(0);
    expect(h.text()).toContain('as x123abc, PR #4242, not queued**');
    expect(h.text()).toContain('as x456def, PR #4242**');
    expect(h.text()).toContain('3. **Concurrent.** keep\n');
    expect(h.calls.map(c => c.args)).toEqual([
      ['pr', 'view', '4242', '--repo', 'web-everything/web-everything', '--json', 'number,state,headRefName,headRefOid,body'],
      ['pr', 'diff', '4242', '--repo', 'web-everything/web-everything'],
      ['pr', 'view', '4242', '--repo', 'web-everything/web-everything', '--json', 'headRefOid'],
    ]);
    expect(fs.existsSync(lockDir(`${h.list}.filing`))).toBe(false);
  });

  it('mark dry-run locks, binds in requested order, prints mappings, and writes nothing', async () => {
    const h = queueHarness(), before = h.text();
    h.deps.writeFile = () => { throw new Error('dry run must not write'); };
    expect(await h.mark(['--item=2,1', '--dry-run'])).toBe(0);
    expect(h.out.join('')).toBe('2 → x456def (backlog/x456def-second.md, default)\n1 → x123abc (backlog/x123abc-first.md, --queue=false)\n');
    expect(h.text()).toBe(before);
    expect(fs.existsSync(lockDir(`${h.list}.filing`))).toBe(false);
  });

  const refusalCases = [
    ['other head', { head: 'lane/other' }, [], 'pr-not-held-cards'],
    ['closed', { state: 'CLOSED' }, [], 'pr-closed'],
    ['draft state', { state: 'DRAFT' }, [], 'pr-state-unknown: DRAFT'],
    ['empty state', { state: '' }, [], 'pr-state-unknown: '],
    ['missing pr', {}, ['NO_PR'], 'pr-flag-invalid', true],
    ['bare pr', {}, ['--pr'], 'pr-flag-invalid', true],
    ['zero pr', {}, ['--pr=0'], 'pr-flag-invalid', true],
    ['text pr', {}, ['--pr=x'], 'pr-flag-invalid', true],
    ['newline pr', {}, ['--pr=4242\n'], 'pr-flag-invalid', true],
    ['missing item', {}, ['NO_ITEM'], 'item-flag-needs-value', true],
    ['bare item', {}, ['--item'], 'item-flag-needs-value', true],
    ['duplicate item', {}, ['--item=1,1'], 'item-duplicate: 1', true],
    ['queue false flag', {}, ['--queue=false'], 'mark-queue-comes-from-pr', true],
    ['queue true flag', {}, ['--queue=true'], 'mark-queue-comes-from-pr', true],
    ['queue bare flag', {}, ['--queue'], 'mark-queue-comes-from-pr', true],
    ['unknown flag', {}, ['--force'], 'mark-unknown-flag: force', true],
    ['flag order', {}, ['--force', '--queue=false'], 'mark-unknown-flag: force', true],
    ['flag order queue first', {}, ['--queue=', '--force'], 'mark-queue-comes-from-pr', true],
    ['body twice', { lines: ['- Held item 1 → x123abc: First', '- Held item 1 → x123abc: First', '- Held item 2 → x456def: Second'] }, [], 'item-in-pr-body-twice: 1'],
    ['no body', { lines: [] }, ['--item=1'], 'item-not-in-pr-body: 1'],
    ['request line twice', { lines: ['- Held item 1 → x123abc: First', QUEUE_REQUEST_LINE] }, [], 'pr-queue-request-twice: 4242'],
    ['two cards', { cards: [{ path: 'backlog/x123abc-first.md', title: 'First', lead: heldSuffix(1) }, { path: 'backlog/x999zzz-first.md', title: 'First', lead: heldSuffix(1) }] }, ['--item=1'], 'item-in-pr-twice: 1'],
    ['title changed', { cards: [{ path: 'backlog/x123abc-first.md', title: 'Other', lead: heldSuffix(1) }] }, ['--item=1'], 'item-title-mismatch: 1'],
    ['id changed', { lines: ['- Held item 1 → x999zzz: First'] }, ['--item=1'], 'item-id-mismatch: 1'],
    ['same id', { lines: ['- Held item 1 → x123abc: First', '- Held item 2 → x123abc: Second'], cards: [
      { path: 'backlog/x123abc-first.md', title: 'First', lead: heldSuffix(1) }, { path: 'backlog/x123abc-second.md', title: 'Second', lead: heldSuffix(2) }] }, [], 'card-id-twice: x123abc'],
    ['mid-lead quote', { cards: [{ path: 'backlog/x123abc-first.md', title: 'First', lead: `${heldSuffix(1)} quoted only` }] }, ['--item=1'], 'pr-not-cards-only: 4242'],
    ['short id', { cards: [{ path: 'backlog/x1abc-first.md', title: 'First', lead: heldSuffix(1) }] }, ['--item=1'], 'pr-not-cards-only: 4242'],
    ['suffix 61 is not 6', { lines: ['- Held item 6 → x123abc: First'], cards: [{ path: 'backlog/x123abc-first.md', title: 'First', lead: heldSuffix(61) }] }, ['--item=6'], 'item-not-in-pr: 6'],
  ];
  it.each(refusalCases)('refuses %s without writing or leaking the filing lock', async (name, prOptions, flags, reason, early) => {
    const h = queueHarness();
    h.pr = heldPr(prOptions);
    if (name === 'suffix 61 is not 6') fs.writeFileSync(h.list, '6. **First.** body\n');
    const before = h.text();
    const args = ['--pr=4242', '--item=1,2', ...flags].filter(a => a !== 'NO_PR' && a !== 'NO_ITEM');
    if (flags.includes('NO_PR')) args.splice(0, 1);
    if (flags.includes('NO_ITEM')) args.splice(args.indexOf('--item=1,2'), 1);
    h.deps.writeFile = () => { throw new Error('refusal must not write'); };
    expect(await h.invoke('mark', args)).toBe(2);
    expect(h.errors.join('')).toBe(reason + '\n');
    expect(h.text()).toBe(before);
    expect(fs.existsSync(lockDir(`${h.list}.filing`))).toBe(false);
    if (early) expect(h.calls).toEqual([]);
  });

  it.each(['FILED', 'BUILT', 'invalid queue'])('refuses a list item already %s before any subprocess', async variant => {
    const h = queueHarness();
    fs.writeFileSync(h.list, variant === 'invalid queue' ? '1. **First.** body\n    <!-- held-card: {"queue":"no"} -->\n'
      : `1. **First.** ${variant}\n`);
    const before = h.text();
    expect(await h.mark(['--item=1'])).toBe(2);
    expect(h.errors.join('')).toBe(variant === 'invalid queue' ? 'item-queue-invalid: 1\n' : `item-not-pending: 1 (${variant})\n`);
    expect(h.text()).toBe(before);
    expect(h.calls).toEqual([]);
  });

  it.each(['modified', 'context', 'missing hunk', 'multiple hunks', 'bad header'])('refuses %s diff evidence', async variant => {
    const h = queueHarness();
    if (variant === 'modified') h.pr.diff = h.pr.diff.replaceAll('new file mode 100644\n', '');
    if (variant === 'context') h.pr.diff = h.pr.diff.replace('+**First.**', ' **First.**');
    if (variant === 'missing hunk') h.pr.diff = h.pr.diff.replace(/^@@.*\n/m, '');
    if (variant === 'multiple hunks') h.pr.diff = h.pr.diff.replace('+---\n', '@@ -0,0 +1,1 @@\n+---\n');
    if (variant === 'bad header') h.pr.diff = 'diff --git a/only\n';
    const before = h.text();
    expect(await h.mark(['--item=1'])).toBe(2);
    expect(h.errors.join('')).toBe(variant === 'modified' ? 'pr-not-cards-only: 4242\n' : 'pr-diff-unreadable: 0\n');
    expect(h.text()).toBe(before);
    expect(fs.existsSync(lockDir(`${h.list}.filing`))).toBe(false);
  });

  it.each(['view throws', 'diff throws', 'not json', 'array', 'missing body', 'wrong number', 'timeout', 'overflow'])(
    'fails closed on GitHub %s, with bounded calls and no write', async variant => {
      const h = queueHarness(), before = h.text();
      const exec = h.deps.exec;
      h.deps.exec = (bin, args, opts) => {
        if (bin === 'gh') {
          expect(opts.timeout).toBeGreaterThan(0);
          expect(opts.timeout).toBeLessThanOrEqual(60_000);
          expect(opts.maxBuffer).toBeGreaterThan(0);
          expect(opts.maxBuffer).toBeLessThanOrEqual(16 * 1024 * 1024);
          if (variant === 'timeout') throw new Error('gh timed out; retry mark after GitHub recovers');
          if (variant === 'overflow') {
            const oversized = 'x'.repeat(opts.maxBuffer + 1);
            if (Buffer.byteLength(oversized) > opts.maxBuffer) throw new Error('gh output overflow; inspect PR manually');
          }
          if (variant === 'view throws' && args[1] === 'view' || variant === 'diff throws' && args[1] === 'diff') throw new Error(variant);
        }
        return exec(bin, args, opts);
      };
      if (variant === 'not json') h.pr.view = 'not json';
      if (variant === 'array') h.pr.view = '[]';
      if (variant === 'missing body') { const pr = JSON.parse(h.pr.view); delete pr.body; h.pr.view = JSON.stringify(pr); }
      if (variant === 'wrong number') h.pr.view = h.pr.view.replace('4242', '4243');
      expect(await h.mark()).toBe(1);
      expect(h.errors.join('')).toContain(variant === 'timeout' ? 'gh timed out' : variant === 'overflow' ? 'gh output overflow'
        : variant.endsWith('throws') ? variant : 'gh returned an invalid PR view');
      expect(h.text()).toBe(before);
      expect(fs.existsSync(lockDir(`${h.list}.filing`))).toBe(false);
    });

  it.each([false, true])('refuses ambiguous legacy queue evidence (dry run %s)', async dry => {
    for (const meta of ['', '    <!-- held-card: {"queue":false} -->\n', 'legacy blocking']) {
      const h = queueHarness();
      fs.writeFileSync(h.list, '1. **First.** body\n' + (meta === 'legacy blocking' ? '' : meta));
      h.pr = heldPr({ lines: ['- Held item 1 → x123abc: First'], requestLine: false });
      const before = h.text();
      h.deps.writeFile = () => { throw new Error('legacy refusal must not write'); };
      expect(await h.mark(['--item=1', ...(dry ? ['--dry-run'] : [])])).toBe(2);
      expect(h.errors.join('')).toBe('pr-queue-request-unknown: 4242\n');
      expect(h.text()).toBe(before);
      expect(fs.existsSync(lockDir(`${h.list}.filing`))).toBe(false);
    }
  });

  it.each([false, true])('mark fails fast while file holds the filing lock (dry run %s)', async dry => {
    const h = queueHarness();
    const exec = h.deps.exec;
    let nested;
    h.deps.exec = (bin, args, opts) => {
      if (args.includes('file-item') && !nested) nested = h.mark(dry ? ['--dry-run'] : []);
      return exec(bin, args, opts);
    };
    expect(await h.invoke('file', ['--blocking'])).toBe(0);
    expect(await nested).toBe(1);
    expect(h.errors.join('')).toContain('another held-cards filing run is in progress');
    expect(h.calls.filter(c => c.bin === 'gh')).toEqual([]);
  });

  it('mark stops when its filing lock is lost during diff and leaves the foreign lock standing', async () => {
    const h = queueHarness(), before = h.text();
    const exec = h.deps.exec;
    const foreign = { owner: 'foreign-host:1:abc', path: `${h.list}.filing`, pid: null, heartbeatAt: '2026-10-05T18:40:00.000Z' };
    h.deps.exec = (bin, args, opts) => {
      if (args[1] === 'diff') fs.writeFileSync(path.join(lockDir(`${h.list}.filing`), 'lock.json'), JSON.stringify(foreign));
      return exec(bin, args, opts);
    };
    expect(await h.mark()).toBe(1);
    expect(h.errors.join('')).toContain('lost');
    expect(h.text()).toBe(before);
    expect(JSON.parse(fs.readFileSync(path.join(lockDir(`${h.list}.filing`), 'lock.json'), 'utf8')).owner).toBe(foreign.owner);
  });

  it.each(['FILED', 'BUILT', 'removed', 'queue', 'title', 'body', 'marked id'])('mark revalidates %s under the list lock and keeps concurrent edits', async variant => {
    const h = queueHarness();
    let changed = h.text().replace('    More text', '    More text\n3. **Concurrent.** keep');
    if (variant === 'FILED' || variant === 'BUILT') changed = changed.replace('**First.** scripts/lib/jury-core.mjs', `**First.** ${variant}`);
    if (variant === 'removed') changed = '2. **Second.** body\n3. **Concurrent.** keep\n';
    if (variant === 'queue') changed = changed.replace('    More text', '    <!-- held-card: {"queue":"no"} -->');
    if (variant === 'title') changed = changed.replace('**First.**', '**Renamed.**');
    if (variant === 'body') changed = changed.replace('More text', 'Older text');
    if (variant === 'marked id') changed = changed.replace('**Second.** body', '**Second.** body — **FILED 2026-10-05 14:40 as x123abc, PR #7**');
    const read = h.deps.readFile;
    h.deps.readFile = (file, enc) => {
      if (file === h.list && fs.existsSync(lockDir(h.list))) fs.writeFileSync(h.list, changed);
      return read(file, enc);
    };
    h.deps.writeFile = () => { throw new Error('locked refusal must not write'); };
    expect(await h.mark(variant === 'marked id' ? ['--item=1'] : [])).toBe(2);
    const reason = variant === 'removed' ? 'item-unknown: 1' : variant === 'queue' ? 'item-queue-invalid: 1'
      : variant === 'title' ? 'item-title-mismatch: 1' : variant === 'body' ? 'item-body-mismatch: 1'
        : variant === 'marked id' ? 'card-id-already-marked: x123abc' : `item-not-pending: 1 (${variant})`;
    expect(h.errors.join('')).toBe(reason + '\n');
    expect(h.text()).toBe(changed);
    expect(fs.existsSync(lockDir(`${h.list}.filing`))).toBe(false);
    expect(fs.existsSync(lockDir(h.list))).toBe(false);
  });

  it.each(['missing', 'unreadable'])('mark refuses a %s list and never writes', async variant => {
    const h = queueHarness();
    const read = h.deps.readFile;
    h.deps.readFile = (file, enc) => {
      if (file === h.list) throw Object.assign(new Error(`list ${variant}`), { code: variant === 'missing' ? 'ENOENT' : 'EACCES' });
      return read(file, enc);
    };
    expect(await h.mark()).toBe(1);
    expect(h.errors.join('')).toContain(`list ${variant}`);
    expect(h.calls).toEqual([]);
  });

  it.each([
    [false, true, 'First', 'default', '--queue=false'],
    [true, false, 'First', '--queue=false', 'default'],
    [false, false, 'Epic: First', 'default', 'default'],
  ])('the PR queue request is authoritative (PR flag %s, meta false %s)', async (prFlag, metaFalse, title, prRequest, listRequest) => {
    const h = queueHarness();
    fs.writeFileSync(h.list, `1. **${title}.** body\n${metaFalse ? '    <!-- held-card: {"queue":false} -->\n' : ''}`);
    h.pr = heldPr({ lines: [`- Held item 1 → x123abc${prFlag ? ' [not queued]' : ''}: ${title}`],
      items: parseHeldCards(h.text()).items, cards: [{ path: 'backlog/x123abc-first.md', title }] });
    expect(await h.mark(['--item=1'])).toBe(0);
    expect(h.text()).toContain(`as x123abc, PR #4242${prFlag ? ', not queued' : ''}**`);
    expect(h.errors.join('')).toBe(prRequest === listRequest ? '' : `queue-request-differs: 1 (PR: ${prRequest}, list: ${listRequest})\n`);
  });

  it.each(['success', 'dry run', 'refusal', 'error'])('mark JSON is exactly one documented object on %s', async mode => {
    const h = queueHarness();
    if (mode === 'refusal') h.pr = heldPr({ lines: [] });
    if (mode === 'error') h.deps.exec = () => { throw new Error('view failed'); };
    const code = await h.mark(['--json', '--item=2,1', ...(mode === 'dry run' ? ['--dry-run'] : [])]);
    const parsed = JSON.parse(h.out.join(''));
    if (mode === 'refusal') {
      expect(code).toBe(2);
      expect(parsed).toEqual({ ok: false, code: 2, refusals: ['item-not-in-pr-body: 2', 'item-not-in-pr-body: 1'] });
      expect(h.errors.join('')).toBe(parsed.refusals.join('\n') + '\n');
    } else if (mode === 'error') {
      expect(code).toBe(1);
      expect(parsed).toEqual({ ok: false, code: 1, error: 'view failed' });
      expect(h.errors.join('')).toBe('view failed\n');
    } else {
      expect(code).toBe(0);
      expect(parsed).toEqual({ ok: true, dryRun: mode === 'dry run', pr: 4242, marked: [
        { num: 2, id: 'x456def', rel: 'backlog/x456def-second.md', queue: 'default' },
        { num: 1, id: 'x123abc', rel: 'backlog/x123abc-first.md', queue: '--queue=false' },
      ] });
      expect(h.errors.join('')).toBe('queue-request-differs: 1 (PR: --queue=false, list: default)\n');
    }
  });
});
