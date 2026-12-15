import { describe, it, expect, vi } from 'vitest';
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync, rmSync, existsSync, rmdirSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { Writable } from 'node:stream';
import { URL as NodeURL, fileURLToPath } from 'node:url';
import * as watcher from '../actions-policy-watch.mjs';
import { evaluatePolicy, evaluateChangelog, runWatch, parseFeed, fetchFeedText, ghReadArgs } from '../actions-policy-watch.mjs';
import { writeJsonAtomic } from '../../lib/atomic-json-file.mjs';

const cfg = {
  policyId: 17152,
  event: 'pull_request_target',
  expectedWorkflowPath: '.github/workflows/merge-gate.yml',
  keywords: ['allow-policy', 'allow policy'],
};
const policy = (workflows) => ({ id: 17152, enforcement: 'active', rules: [{ event: 'pull_request_target', workflows }] });
const quietFeed = '<rss><channel><item><guid>quiet</guid><title>Unrelated update</title></item></channel></rss>';

function outputSink(handle = () => {}) {
  const output = vi.fn(handle);
  const stream = new Writable({ write(chunk, _encoding, done) { output(String(chunk)); done(); } });
  stream.output = output;
  return stream;
}

// Synthetic offline fixtures mirroring the RSS content:encoded and Atom content fields.
const bodyFeeds = [
  '<rss><channel><item><guid>body-rss</guid><title>Actions update</title><description>short</description><content:encoded><![CDATA[<p>The allow-policy will sunset.</p>]]></content:encoded></item></channel></rss>',
  '<feed xmlns="http://www.w3.org/2005/Atom"><entry><id>body-atom</id><title>Actions update</title><summary>short</summary><content type="html">The allow policy will sunset.</content></entry></feed>',
];

describe('actions-policy-watch evaluator contract', () => {
  const valid = { event: cfg.event, workflows: [cfg.expectedWorkflowPath] };
  const watch = (xml = quietFeed, rules = [valid], enforcement = 'active') => runWatch({
    cfg, org: 'fixture-org', seen: new Set(),
    ghApi: async () => JSON.stringify({ id: cfg.policyId, enforcement, rules }),
    fetchFeed: async () => parseFeed(xml),
  });
  const rss = (title) => `<rss><channel><item><guid>entity</guid><title>${title}</title></item></channel></rss>`;
  const unreadable = (result) => {
    expect(result.policy.status).toBe('ok');
    expect(result.feed.status).toBe('unknown');
    expect(result.feed.reason).toEqual(expect.stringMatching(/\S/));
    expect(result.changelog).toEqual([]);
    expect(result.alerts).toEqual([expect.stringMatching(/^needs-you: changelog feed unreadable/)]);
  };

  // T1's null input is also pinned by "rejects unrecognized rule evidence" below.
  it.each([
    ['null', null], ['bare string', 'x'],
    ['missing workflows', { event: cfg.event }],
    ['string workflows', { event: cfg.event, workflows: cfg.expectedWorkflowPath }],
    ['numeric member', { event: cfg.event, workflows: [42] }],
    ['null member', { event: cfg.event, workflows: [cfg.expectedWorkflowPath, null] }],
    ['empty event', { event: '', workflows: [cfg.expectedWorkflowPath] }],
    ['blank event', { event: '  ', workflows: [cfg.expectedWorkflowPath] }],
    ['empty workflow', { event: cfg.event, workflows: [''] }],
    ['blank workflow', { event: cfg.event, workflows: ['  '] }],
  ])('T1/T2/T11 malformed rule %s beside the allowed workflow is unknown', async (_name, rule) => {
    const result = await watch(quietFeed, [valid, rule]);
    expect(result.policy.status).toBe('unknown');
    expect(result.policy.reason).toEqual(expect.stringMatching(/\S/));
    expect(result.feed.status).toBe('ok');
  });

  it.each([
    '<rss><channel><item><guid>truncated</guid><title>allow-policy</title></item>',
    '<feed><entry><id>truncated</id><title>allow-policy</title></entry>',
    '<rss><channel><item><guid>truncated</guid><title>allow-policy</title></channel></rss>',
  ])('T3 a truncated feed is unknown even when it names the sunset: %s', async (xml) => {
    unreadable(await watch(xml));
  });

  it.each([
    ['T4 Atom content', bodyFeeds[1], 'body-atom'],
    ['T5 RSS content:encoded', bodyFeeds[0], 'body-rss'],
    ['T5 RSS title and content:encoded', bodyFeeds[0].replace('Actions update', 'allow-policy'), 'body-rss'],
    ['T10 RSS CDATA closing tags', '<rss><channel><item><guid>cdata-rss</guid><title>Update</title><content:encoded><![CDATA[see </item> and </channel> allow-policy]]></content:encoded></item></channel></rss>', 'cdata-rss'],
    ['T10 Atom CDATA closing tags', '<feed><entry><id>cdata-atom</id><title>Update</title><content type="html"><![CDATA[see </entry> and </feed> allow-policy]]></content></entry></feed>', 'cdata-atom'],
  ])('%s raises exactly one keyword alert keyed by the item id', async (_name, xml, id) => {
    expect(parseFeed(xml)).toHaveLength(1);
    const result = await watch(xml);
    expect(result.feed.status).toBe('ok');
    expect(result.changelog.map((item) => item.id)).toEqual([id]);
    expect(result.alerts).toEqual([`needs-you: changelog "${result.changelog[0].title}" mentions the allow-policy (${id})`]);
  });

  it.each([
    ['decimal', 'allow&#45;policy', 'allow-policy', 1],
    ['hex', 'allow&#x2d;policy', 'allow-policy', 1],
    ['lt and gt', '&lt;allow-policy&gt;', '<allow-policy>', 1],
    ['quot', '&quot;allow-policy&quot;', '"allow-policy"', 1],
    ['amp', 'allow-policy &amp; more', 'allow-policy & more', 1],
    ['apos', '&apos;allow-policy&apos;', "'allow-policy'", 1],
    ['double encoded', 'allow&amp;#45;policy', 'allow&#45;policy', 0],
  ])('T6 entities are decoded once: %s', async (_name, encoded, title, count) => {
    const xml = rss(encoded);
    expect(parseFeed(xml)[0].title).toBe(title);
    const result = await watch(xml);
    expect(result.feed.status).toBe('ok');
    expect(result.alerts).toEqual(count ? [`needs-you: changelog "${title}" mentions the allow-policy (entity)`] : []);
  });

  it('T7 accepts a healthy policy and trailing feed whitespace and comments', async () => {
    const result = await watch(`${quietFeed}\n<!-- trailing comment -->\n`);
    expect(result.policy.status).toBe('ok');
    expect(result.feed.status).toBe('ok');
    expect(result.alerts).toEqual([]);
  });

  it.each(['&#0;', '&#xD800;', '&#xDFFF;', '&#1114112;'])(
    'T8 invalid character reference %s reports unknown without throwing or a keyword alert', async (reference) => {
      unreadable(await watch(rss(`allow-policy ${reference}`)));
    },
  );
  it('T9 a trailing processing instruction is unknown', async () => {
    unreadable(await watch(`${quietFeed}<?xml-stylesheet href="x"?>`));
  });
  it('T10 unterminated CDATA is unknown with only an unreadable-feed alert', async () => {
    unreadable(await watch('<rss><channel><item><guid>unfinished</guid><content:encoded><![CDATA[allow-policy</content:encoded></item></channel></rss>'));
  });
  // Matching-event empty arrays remain pinned by "rejects an empty %s workflow list" below.
  it('T11 skips a well-formed non-matching event with empty workflows', async () => {
    expect((await watch(quietFeed, [valid, { event: 'push', workflows: [] }])).policy.status).toBe('ok');
  });
  it.each([
    ['disabled', false], ['disabled', true], ['evaluate', false], ['evaluate', true],
  ])('T11 enforcement %s takes precedence over rule validation (null rule=%s)', async (enforcement, malformed) => {
    const result = await watch(quietFeed, malformed ? [valid, null] : [valid], enforcement);
    expect(result.policy.status).toBe('drift');
    expect(result.policy.reason).toEqual(expect.stringMatching(/\S/));
  });
});

describe('actions-policy-watch production regressions', () => {
  it.each([
    '<rss><channel><item>', '<feed><entry>',
    '<rss><channel><item><guid>x</guid></item>',
    '<feed><entry><id>x</id></entry><entry>',
    '<rss><channel><item></channel></item></rss>',
    '<rss><channel><item><title><![CDATA[unfinished</title></item></channel></rss>',
    '<rss><channel><item><guid>x</guid></item><!-- unfinished</channel></rss>',
    '<feed><entry><id>x</id></entry><entry title="unfinished></entry></feed>',
    '<feed><entry><id>x</id></entry></feed><feed/>',
    '<feed><entry><id>x</id><title>&broken;</title></entry></feed>',
    '<feed><entry a="x" a="y"><id>x</id></entry></feed>',
    '<feed><entry><id>x</id></entry><?xml version="1.0"?></feed>',
    '<feed><entry><id>x</id><title>\ud800</title></entry></feed>',
    '<feed><entry\u00a0title="invalid"><id>x</id></entry></feed>',
    '<feed><entry><id>x</id></entry></feed>\u00a0',
    '<feed><entry><id>x</id><title>&#X41;</title></entry></feed>',
    '<rss><channel/></rss>', '<feed/>',
  ])('rejects truncated, malformed or empty feeds and reports unknown: %s', async (xml) => {
    const r = await runWatch({ cfg, org: 'o',
      ghApi: async () => JSON.stringify(policy([cfg.expectedWorkflowPath])),
      fetchFeed: () => fetchFeedText('u', async () => ({ ok: true, text: async () => xml })) });
    expect(r.feed.status).toBe('unknown');
    expect(r.alerts).toEqual([expect.stringMatching(/^needs-you: changelog feed unreadable/)]);
  });
  it.each(['disabled', 'evaluate', undefined, null, 'future-value'])('refuses policy enforcement %s', (enforcement) => {
    expect(evaluatePolicy({ ...policy([cfg.expectedWorkflowPath]), enforcement }, cfg).status).not.toBe('ok');
  });
  it.each([null, {}, { event: 'push' }, { event: 'push', workflows: [null] }])('rejects unrecognized rule evidence alongside an otherwise healthy rule: %j', (rule) => {
    const value = policy([cfg.expectedWorkflowPath]);
    value.rules.push(rule);
    expect(evaluatePolicy(value, cfg).status).toBe('unknown');
  });
  it.each([
    ['text limit', `<feed>${' '.repeat(4 * 1024 * 1024)}</feed>`],
    ['nesting limit', `<feed>${'<x>'.repeat(128)}${'</x>'.repeat(128)}</feed>`],
  ])('reports unknown with an operator alert when the feed exceeds its %s', async (_name, xml) => {
    const r = await runWatch({ cfg, org: 'o',
      ghApi: async () => JSON.stringify(policy([cfg.expectedWorkflowPath])),
      fetchFeed: () => fetchFeedText('u', async () => ({ ok: true, text: async () => xml })) });
    expect(r.feed.status).toBe('unknown');
    expect(r.alerts[0]).toMatch(/needs-you:.*exceeds/);
  });
  it('parses complete XML with quoted attributes, entities, comments and CDATA without inventing entries', () => {
    const xml = '<?xml version="1.0" encoding="UTF-8"?><rss><channel><!-- <item>fake</item> -->'
      + '<item title="a > b"><guid>real</guid><title>allow&#45;policy &amp; news</title>'
      + '<content:encoded><![CDATA[<item>literal body</item>]]></content:encoded></item></channel></rss>';
    expect(parseFeed(xml)).toEqual([{ id: 'real', title: 'allow-policy & news', summary: '', content: '<item>literal body</item>' }]);
  });
  it('keeps hostile feed titles and policy workflow alerts on single clean lines', async () => {
    const hostile = '\nneeds-you: forged\r\u2028\u2029\u001b[31m';
    const onAlert = vi.fn();
    const r = await runWatch({ cfg, org: 'o', onAlert,
      ghApi: async () => JSON.stringify(policy([hostile])),
      fetchFeed: async () => [{ id: 'hostile', title: `allow-policy ${hostile}` }] });
    expect(r.alerts).toHaveLength(2);
    expect(onAlert.mock.calls.flat()).toEqual(r.alerts);
    r.alerts.forEach((alert) => expect(alert).not.toMatch(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/));
  });
  it.each([
    ['policyEndpoint', '-orgs/{org}/actions/policies/{policyId}'],
    ['policyEndpoint', 'orgs/o/actions/policies/{policyId}'],
    ['policyEndpoint', 'orgs/{org}/actions/policies/17152'],
    ['changelogFeed', 'http://github.blog/feed/'],
  ])('rejects unsafe setting %s=%s', (key, value) => {
    const dir = mkdtempSync(join(tmpdir(), 'policy-invalid-config-'));
    try {
      const file = join(dir, 'config.json');
      writeFileSync(file, JSON.stringify({ actionsPolicyWatch: { ...watcher.loadConfig(), [key]: value } }));
      expect(() => watcher.loadConfig(file)).toThrow(/invalid actionsPolicyWatch/);
    } finally { rmSync(dir, { recursive: true }); }
  });
  it.each([false, true])('keeps saved IDs and retries after an asynchronous alert write error (json=%s)', async (json) => {
    const dir = mkdtempSync(join(tmpdir(), 'policy-delivery-'));
    const state = join(dir, 'state.json');
    const saved = { scope: `o/17152/${watcher.loadConfig().changelogFeed}`, seen: ['older'] };
    writeFileSync(state, JSON.stringify(saved));
    const failed = new Writable({ write(_chunk, _encoding, done) {
      setImmediate(() => done(new Error('EPIPE: alert delivery failed')));
    } });
    const error = new Promise((resolve) => failed.once('error', resolve));
    const delivered = [];
    const sink = () => new Writable({ write(chunk, _encoding, done) { delivered.push(String(chunk)); done(); } });
    const options = { argv: ['--org=o', `--state=${state}`, ...(json ? ['--json'] : [])],
      exec: () => JSON.stringify(policy([cfg.expectedWorkflowPath])),
      fetchImpl: async () => ({ ok: true, text: async () => bodyFeeds[0] }),
      stdout: json ? sink() : failed, stderr: json ? failed : sink() };
    try {
      expect(await watcher.main(options)).toBe(1);
      await error;
      expect(JSON.parse(readFileSync(state, 'utf8'))).toEqual(saved);
      expect(existsSync(`${state}.lock`)).toBe(false);
      expect(await watcher.main({ ...options, stdout: sink(), stderr: sink() })).toBe(1);
      expect(delivered.filter((text) => text.startsWith('needs-you: changelog'))).toHaveLength(1);
      expect(JSON.parse(readFileSync(state, 'utf8')).seen).toEqual(['older', 'body-rss']);
    } finally { rmSync(dir, { recursive: true }); }
  });
  it('waits for a successful alert write callback before acknowledging IDs or releasing the lock', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'policy-delivery-pending-'));
    const state = join(dir, 'state.json');
    let complete;
    let started;
    const ready = new Promise((resolve) => { started = resolve; });
    const stdout = new Writable({ highWaterMark: 1, write(_chunk, _encoding, done) { complete = done; started(); } });
    const running = watcher.main({ argv: ['--org=o', `--state=${state}`], stdout,
      stderr: new Writable({ write(_chunk, _encoding, done) { done(); } }),
      exec: () => JSON.stringify(policy([cfg.expectedWorkflowPath])),
      fetchImpl: async () => ({ ok: true, text: async () => bodyFeeds[0] }) });
    try {
      try {
        await ready;
        await new Promise(setImmediate);
        expect(existsSync(state)).toBe(false);
        expect(existsSync(`${state}.lock`)).toBe(true);
      } finally { complete(); await running; }
      expect(JSON.parse(readFileSync(state, 'utf8')).seen).toEqual(['body-rss']);
      expect(existsSync(`${state}.lock`)).toBe(false);
    } finally { rmSync(dir, { recursive: true }); }
  });
  it.each(['error-event', 'close', 'throw'])('leaves new IDs unacknowledged when alert delivery fails by %s', async (failure) => {
    const dir = mkdtempSync(join(tmpdir(), 'policy-output-failure-'));
    const state = join(dir, 'state.json');
    const stdout = new Writable({ write(_chunk, _encoding, _done) {
      if (failure === 'throw') throw new Error('write threw');
      setImmediate(() => stdout.destroy(failure === 'error-event' ? new Error('output failed') : undefined));
    } });
    // Observe the event as well as the CLI result; production must install its own error handler.
    stdout.on('error', () => {});
    try {
      expect(await watcher.main({ argv: ['--org=o', `--state=${state}`], stdout, stderr: outputSink(),
        exec: () => JSON.stringify(policy([cfg.expectedWorkflowPath])),
        fetchImpl: async () => ({ ok: true, text: async () => bodyFeeds[0] }) })).toBe(1);
      expect(existsSync(state)).toBe(false);
      expect(existsSync(`${state}.lock`)).toBe(false);
    } finally { rmSync(dir, { recursive: true }); }
  });
  it.each([false, true])('returns failure and releases the lock if the final output write fails (json=%s)', async (json) => {
    const dir = mkdtempSync(join(tmpdir(), 'policy-final-output-'));
    const state = join(dir, 'state.json');
    const stdout = new Writable({ write(_chunk, _encoding, done) {
      setImmediate(() => done(new Error('EPIPE: result delivery failed')));
    } });
    const error = new Promise((resolve) => stdout.once('error', resolve));
    const stderr = outputSink();
    try {
      expect(await watcher.main({ argv: ['--org=o', `--state=${state}`, ...(json ? ['--json'] : [])], stdout, stderr,
        exec: () => JSON.stringify(policy([cfg.expectedWorkflowPath])),
        fetchImpl: async () => ({ ok: true, text: async () => json ? bodyFeeds[0] : quietFeed }) })).toBe(1);
      await error;
      expect(stderr.output).toHaveBeenCalledWith(expect.stringMatching(/needs-you:.*result delivery failed/));
      expect(existsSync(state)).toBe(false);
      expect(existsSync(`${state}.lock`)).toBe(false);
    } finally { rmSync(dir, { recursive: true }); }
  });
  it('stops before fetching the feed when asynchronous policy-alert delivery fails', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'policy-alert-output-'));
    const state = join(dir, 'state.json');
    const stdout = new Writable({ write(_chunk, _encoding, done) {
      setImmediate(() => done(new Error('policy alert failed')));
    } });
    const error = new Promise((resolve) => stdout.once('error', resolve));
    const fetchImpl = vi.fn();
    try {
      expect(await watcher.main({ argv: ['--org=o', `--state=${state}`], stdout, stderr: outputSink(),
        exec: () => JSON.stringify(policy(['x.yml'])), fetchImpl })).toBe(1);
      await error;
      expect(fetchImpl).not.toHaveBeenCalled();
      expect(existsSync(state)).toBe(false);
      expect(existsSync(`${state}.lock`)).toBe(false);
    } finally { rmSync(dir, { recursive: true }); }
  });
  it.each([false, 1, 'policy', [], {}, { id: 17152, rules: {} }, policy(null), policy('x.yml')])(
    'fails closed for malformed policy evidence %j', (value) => {
      expect(evaluatePolicy(value, cfg).status).toBe('unknown');
    },
  );
  it.each(bodyFeeds)('matches a keyword appearing only in the full feed body', (xml) => {
    expect(evaluateChangelog(parseFeed(xml), cfg, new Set())).toHaveLength(1);
  });
  it('deduplicates matching IDs within one feed without mutating the caller set', () => {
    const seen = new Set();
    const item = { id: 'duplicate', title: 'allow-policy sunset' };
    expect(evaluateChangelog([item, item], cfg, seen)).toEqual([item]);
    expect(seen.size).toBe(0);
  });
  it('rejects matching entries without stable IDs instead of silently acknowledging them', async () => {
    const r = await runWatch({ cfg, org: 'o', ghApi: async () => JSON.stringify(policy([cfg.expectedWorkflowPath])),
      fetchFeed: async () => [{ title: 'allow-policy sunset' }] });
    expect(r.feed.status).toBe('unknown');
    expect(r.alerts[0]).toMatch(/no stable id/);
  });
  it('emits a policy alert before a pending feed settles', async () => {
    let settle;
    const pending = new Promise((resolve) => { settle = resolve; });
    const emitted = [];
    const running = runWatch({ cfg, org: 'o', ghApi: async () => JSON.stringify(policy(['x.yml'])),
      fetchFeed: () => pending, onAlert: (alert) => emitted.push(alert) });
    try {
      await Promise.resolve();
      await Promise.resolve();
      expect(emitted).toHaveLength(1);
      expect(emitted[0]).toMatch(/policy.*drift/);
    } finally { settle([]); await running; }
  });
  it('aborts a pending feed after 15 seconds, including a pending response body', async () => {
    vi.useFakeTimers();
    try {
      const fetchImpl = vi.fn((_url, { signal }) => new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
      }));
      const outcome = expect(fetchFeedText('u', fetchImpl)).rejects.toThrow(/abort|timed out/);
      await vi.advanceTimersByTimeAsync(14_999);
      expect(fetchImpl.mock.calls[0][1].signal.aborted).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      await outcome;
      expect(fetchImpl.mock.calls[0][1].signal.aborted).toBe(true);
      const bodyOutcome = expect(fetchFeedText('u', async () => ({ ok: true, text: () => new Promise(() => {}) })))
        .rejects.toThrow(/timed out/);
      await vi.advanceTimersByTimeAsync(15_000);
      await bodyOutcome;
    } finally { vi.useRealTimers(); }
  });
  it('loads the shipped config and rejects absent or malformed required settings', () => {
    const shipped = watcher.loadConfig();
    expect(shipped.keywords).toContain('pull_request_target');
    const dir = mkdtempSync(join(tmpdir(), 'policy-config-'));
    try {
      const file = join(dir, 'config.json');
      Object.keys(shipped).forEach((key) => {
        const invalid = { ...shipped };
        delete invalid[key];
        writeFileSync(file, JSON.stringify({ actionsPolicyWatch: invalid }));
        expect(() => watcher.loadConfig(file), key).toThrow();
      });
      [[], [''], [5], 'allow-policy'].forEach((keywords) => {
        writeFileSync(file, JSON.stringify({ actionsPolicyWatch: { ...shipped, keywords } }));
        expect(() => watcher.loadConfig(file)).toThrow();
      });
    } finally { rmSync(dir, { recursive: true }); }
  });
  it('runs main twice with real saved state, exact read-only gh argv and meaningful exit codes', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'policy-main-'));
    const state = join(dir, 'state.json');
    const exec = vi.fn(() => JSON.stringify(policy(['.github/workflows/merge-gate.yml'])));
    const output = [];
    const options = { argv: ['--once', '--json', '--org=o', `--state=${state}`], exec,
      fetchImpl: async () => ({ ok: true, text: async () => bodyFeeds[0] }),
      stdout: outputSink((s) => output.push(s)), stderr: outputSink(), env: {} };
    try {
      expect(await watcher.main(options)).toBe(1);
      expect(JSON.parse(output.pop()).changelog).toHaveLength(1);
      expect(JSON.parse(readFileSync(state, 'utf8')).seen).toEqual(['body-rss']);
      expect(await watcher.main(options)).toBe(0);
      expect(JSON.parse(output.pop()).changelog).toEqual([]);
      expect(exec.mock.calls.map(([command, args]) => [command, args])).toEqual([
        ['gh', ['api', 'orgs/o/actions/policies/17152']], ['gh', ['api', 'orgs/o/actions/policies/17152']],
      ]);
      exec.mockReturnValue(JSON.stringify(policy(['x.yml'])));
      expect(await watcher.main(options)).toBe(1);
      expect(JSON.parse(output.pop()).alerts.join(' ')).toMatch(/drift/);
      exec.mockImplementation(() => { throw new Error('403'); });
      expect(await watcher.main(options)).toBe(1);
      expect(JSON.parse(output.pop()).policy.status).toBe('unknown');
    } finally { rmSync(dir, { recursive: true }); }
  });
  it('reports corrupt state and a competing writer without claiming a clean scan', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'policy-state-'));
    const state = join(dir, 'state.json');
    const stderr = outputSink();
    const stdout = outputSink();
    const options = { argv: ['--org=o', `--state=${state}`], env: {}, stderr, stdout,
      exec: vi.fn(() => JSON.stringify(policy(['x.yml']))), fetchImpl: vi.fn() };
    try {
      writeFileSync(state, '{broken');
      expect(await watcher.main(options)).toBe(1);
      expect(stderr.output).toHaveBeenLastCalledWith(expect.stringMatching(/needs-you:.*state/));
      expect(readFileSync(state, 'utf8')).toBe('{broken');
      mkdirSync(`${state}.lock`);
      expect(await watcher.main(options)).toBe(1);
      expect(stderr.output).toHaveBeenLastCalledWith(expect.stringMatching(/needs-you:.*state/));
      expect(options.exec).toHaveBeenCalledTimes(2);
      expect(stdout.output.mock.calls.filter(([s]) => /policy.*drift/.test(s))).toHaveLength(2);
      expect(options.fetchImpl).not.toHaveBeenCalled();
      expect(existsSync(`${state}.lock`)).toBe(true);
    } finally { rmSync(dir, { recursive: true }); }
  });
  it.each([null, { scope: 'wrong', seen: [] }, { scope: 'o/17152/https://github.blog/changelog/label/actions/feed/', seen: [null] }])(
    'refuses malformed or differently scoped persisted state %j', async (saved) => {
      const dir = mkdtempSync(join(tmpdir(), 'policy-invalid-state-'));
      const state = join(dir, 'state.json');
      const stderr = outputSink();
      try {
        writeFileSync(state, JSON.stringify(saved));
        expect(await watcher.main({ argv: ['--org=o', `--state=${state}`], stderr,
          exec: () => JSON.stringify(policy([cfg.expectedWorkflowPath])) })).toBe(1);
        expect(stderr.output).toHaveBeenCalledWith(expect.stringMatching(/state has an invalid/));
        expect(JSON.parse(readFileSync(state, 'utf8'))).toEqual(saved);
        expect(existsSync(`${state}.lock`)).toBe(false);
      } finally { rmSync(dir, { recursive: true }); }
    },
  );
  it('delivers CLI policy alerts during a pending feed and excludes a concurrent writer', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'policy-concurrent-'));
    const state = join(dir, 'state.json');
    let release;
    let started;
    const ready = new Promise((resolve) => { started = resolve; });
    const pending = new Promise((resolve) => { release = resolve; });
    const stdout = outputSink();
    const stderr = outputSink();
    const options = { argv: ['--org=o', `--state=${state}`], stdout, stderr,
      exec: vi.fn(() => JSON.stringify(policy(['x.yml']))),
      fetchImpl: () => { started(); return pending; } };
    const first = watcher.main(options);
    try {
      await ready;
      expect(stdout.output).toHaveBeenCalledWith(expect.stringMatching(/policy.*drift/));
      expect(await watcher.main(options)).toBe(1);
      expect(stderr.output).toHaveBeenCalledWith(expect.stringMatching(/state is locked/));
      expect(options.exec).toHaveBeenCalledTimes(2);
      expect(existsSync(`${state}.lock`)).toBe(true);
    } finally {
      release({ ok: true, text: async () => quietFeed });
      await first;
      rmSync(dir, { recursive: true });
    }
  });
  it('reports a failed state replacement, releases its lock and retries without suppressing an unsaved alert', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'policy-write-state-'));
    const state = join(dir, 'state.json');
    const stdout = outputSink();
    const stderr = outputSink();
    const options = { argv: ['--org=o', `--state=${state}`], stdout, stderr,
      exec: () => JSON.stringify(policy([cfg.expectedWorkflowPath])),
      fetchImpl: async () => {
        mkdirSync(state); // Make the atomic rename fail after the initial state read.
        return { ok: true, text: async () => bodyFeeds[0] };
      } };
    try {
      expect(await watcher.main(options)).toBe(1);
      expect(stderr.output).toHaveBeenCalledWith(expect.stringMatching(/state could not be saved/));
      expect(existsSync(`${state}.lock`)).toBe(false);
      rmdirSync(state);
      expect(await watcher.main({ ...options, fetchImpl: async () => ({ ok: true, text: async () => bodyFeeds[0] }) })).toBe(1);
      expect(stdout.output.mock.calls.filter(([s]) => s.includes('mentions the allow-policy'))).toHaveLength(2);
    } finally { rmSync(dir, { recursive: true }); }
  });
  it('preserves existing saved IDs when atomic replacement fails', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'policy-preserve-state-'));
    const state = join(dir, 'state.json');
    const original = JSON.stringify({ scope: `o/17152/${watcher.loadConfig().changelogFeed}`, seen: ['older'] });
    writeFileSync(state, original);
    const stderr = outputSink();
    const rename = vi.fn(() => { throw new Error('rename failed'); });
    try {
      expect(await watcher.main({ argv: ['--org=o', `--state=${state}`], stdout: outputSink(), stderr,
        exec: () => JSON.stringify(policy([cfg.expectedWorkflowPath])),
        fetchImpl: async () => ({ ok: true, text: async () => bodyFeeds[0] }),
        writeState: (path, data) => writeJsonAtomic(path, data, { renameSyncFn: rename }),
      })).toBe(1);
      expect(rename).toHaveBeenCalledOnce();
      expect(stderr.output).toHaveBeenCalledWith(expect.stringMatching(/state could not be saved/));
      expect(readFileSync(state, 'utf8')).toBe(original);
      expect(existsSync(`${state}.lock`)).toBe(false);
    } finally { rmSync(dir, { recursive: true }); }
  });
  it('returns failure when lock release and diagnostic delivery fail', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'policy-release-failure-'));
    const state = join(dir, 'state.json');
    const stderr = new Writable({ write(_chunk, _encoding, done) {
      setImmediate(() => done(new Error('diagnostic delivery failed')));
    } });
    const error = new Promise((resolve) => stderr.once('error', resolve));
    try {
      expect(await watcher.main({ argv: ['--org=o', `--state=${state}`], stdout: outputSink(), stderr,
        exec: () => JSON.stringify(policy([cfg.expectedWorkflowPath])),
        fetchImpl: async () => {
          writeFileSync(join(`${state}.lock`, 'prevent-removal'), 'held');
          return { ok: true, text: async () => quietFeed };
        },
      })).toBe(1);
      await error;
      expect(existsSync(`${state}.lock`)).toBe(true);
      expect(JSON.parse(readFileSync(state, 'utf8')).seen).toEqual([]);
    } finally { rmSync(dir, { recursive: true }); }
  });
  it('uses the exact read-only owner discovery call and env organization fallback', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'policy-owner-'));
    const exec = vi.fn((_command, args) => args[0] === 'repo'
      ? JSON.stringify({ owner: { login: 'o' } }) : JSON.stringify(policy([cfg.expectedWorkflowPath])));
    const options = { argv: [`--state=${join(dir, 'state.json')}`], exec, env: {},
      fetchImpl: async () => ({ ok: true, text: async () => quietFeed }),
      stdout: outputSink(), stderr: outputSink() };
    try {
      expect(await watcher.main(options)).toBe(0);
      expect(exec.mock.calls.map(([command, args]) => [command, args])).toEqual([
        ['gh', ['repo', 'view', '--json', 'owner']], ['gh', ['api', 'orgs/o/actions/policies/17152']],
      ]);
      exec.mockClear();
      expect(await watcher.main({ ...options, env: { GH_ORG: 'o' } })).toBe(0);
      expect(exec.mock.calls.map(([, args]) => args)).toEqual([['api', 'orgs/o/actions/policies/17152']]);
    } finally { rmSync(dir, { recursive: true }); }
  });
  it('the executable entrypoint preserves a nonzero main exit code without invoking gh', () => {
    const child = spawnSync(process.execPath,
      [fileURLToPath(new NodeURL('../actions-policy-watch.mjs', import.meta.url)), '--org=../invalid'],
      { encoding: 'utf8', timeout: 5_000 });
    expect(child.status).toBe(1);
    expect(child.stderr).toMatch(/needs-you:.*invalid organization/);
  });
  it('runs the executable through a symlink and reports a failing fixture without invoking gh', () => {
    const dir = mkdtempSync(join(tmpdir(), 'policy symlink '));
    try {
      const link = join(dir, 'watch policy.mjs');
      symlinkSync(fileURLToPath(new NodeURL('../actions-policy-watch.mjs', import.meta.url)), link);
      const child = spawnSync(process.execPath, [link, '--org=../invalid'],
        { encoding: 'utf8', timeout: 5_000 });
      expect(child.error).toBeUndefined();
      expect(child.status).toBe(1);
      expect(child.stderr).toMatch(/needs-you:.*invalid organization/);
    } finally { rmSync(dir, { recursive: true }); }
  });
});

describe('actions-policy-watch', () => {
  it('is ok when the policy allows only merge-gate.yml', () => {
    expect(evaluatePolicy(policy(['.github/workflows/merge-gate.yml']), cfg).status).toBe('ok');
  });
  it.each(['pull_request_target', '*'])('rejects an empty %s workflow list even alongside a valid rule', (event) => {
    const empty = { event, workflows: [] };
    expect(evaluatePolicy({ ...policy([]), rules: [empty] }, cfg).status).not.toBe('ok');
    const value = policy([cfg.expectedWorkflowPath]);
    value.rules.push(empty);
    expect(evaluatePolicy(value, cfg).status).toBe('unknown');
  });
  it.each([false, true])('counts wildcard event workflows when checking drift (explicit rule=%s)', async (explicit) => {
    const value = policy(explicit ? [cfg.expectedWorkflowPath] : []);
    value.rules = explicit ? value.rules : [];
    value.rules.push({ event: '*', workflows: ['.github/workflows/other.yml'] });
    const result = await runWatch({ cfg, org: 'o',
      ghApi: async () => JSON.stringify(value), fetchFeed: async () => [] });
    expect(result.policy.status).toBe('drift');
    expect(result.alerts).toEqual([expect.stringMatching(/needs-you:.*other\.yml/)]);
  });
  it('accepts a non-empty wildcard event rule limited to merge-gate.yml', () => {
    const value = policy([cfg.expectedWorkflowPath]);
    value.rules[0].event = '*';
    expect(evaluatePolicy(value, cfg).status).toBe('ok');
  });
  it('alerts when policy 17152 allows pull_request_target for a second workflow', () => {
    const r = evaluatePolicy(policy(['.github/workflows/merge-gate.yml', '.github/workflows/other.yml']), cfg);
    expect(r.status).toBe('drift');
    expect(r.reason).toMatch(/other\.yml/);
  });
  it('alerts when the workflow is renamed', () => {
    expect(evaluatePolicy(policy(['.github/workflows/gate.yml']), cfg).status).toBe('drift');
  });
  it('alerts when the policy is missing', () => {
    expect(evaluatePolicy(null, cfg).status).toBe('missing');
    expect(evaluatePolicy({ id: 17152, enforcement: 'active', rules: [] }, cfg).status).toBe('missing');
  });
  it('an API error raises unknown, not ok', async () => {
    const r = await runWatch({ cfg, org: 'o', ghApi: async () => { throw new Error('403'); }, fetchFeed: async () => [] });
    expect(r.policy.status).toBe('unknown');
    expect(r.alerts.length).toBe(1);
  });
  it('a 403 or 404 from the API raises unknown, not ok or missing', async () => {
    for (const msg of ['gh: Not Found (HTTP 404)', 'gh: Forbidden (HTTP 403)']) {
      const r = await runWatch({ cfg, org: 'o', ghApi: async () => { throw new Error(msg); }, fetchFeed: async () => [] });
      expect(r.policy.status).toBe('unknown');
      expect(r.alerts.length).toBe(1);
    }
  });
  it('a changelog item naming the allow-policy sunset raises one alert', async () => {
    const items = [
      { id: 'a', title: 'Sunset of the Actions allow-policy', summary: '' },
      { id: 'b', title: 'Unrelated', summary: 'nothing' },
    ];
    expect(evaluateChangelog(items, cfg, new Set()).map((i) => i.id)).toEqual(['a']);
    expect(evaluateChangelog(items, cfg, new Set(['a']))).toEqual([]);
    const r = await runWatch({
      cfg, org: 'o', ghApi: async () => JSON.stringify(policy(['.github/workflows/merge-gate.yml'])),
      fetchFeed: async () => items,
    });
    expect(r.alerts.length).toBe(1);
  });
  it('a policy with a wrong or absent id is unknown, not ok', () => {
    expect(evaluatePolicy({ id: 1, rules: [{ event: 'pull_request_target', workflows: ['.github/workflows/merge-gate.yml'] }] }, cfg).status).toBe('unknown');
    expect(evaluatePolicy({ rules: [{ event: 'pull_request_target', workflows: ['.github/workflows/merge-gate.yml'] }] }, cfg).status).toBe('unknown');
  });
  it('parses Atom entries with attributes and rejects non-feed responses', async () => {
    const atom = '<feed xmlns="x"><entry xml:lang="en"><id>z1</id><title xml:lang="en">Allow-policy sunset</title></entry></feed>';
    expect(parseFeed(atom)).toEqual([{ id: 'z1', title: 'Allow-policy sunset', summary: '' }]);
    expect(() => parseFeed('<html>503</html>')).toThrow();
    const res = (ok, status, body) => async () => ({ ok, status, text: async () => body });
    await expect(fetchFeedText('u', res(false, 503, '<html/>'))).rejects.toThrow(/503/);
    expect((await fetchFeedText('u', res(true, 200, atom))).length).toBe(1);
  });
  it('a failed feed raises a feed alert and never hides the policy alert', async () => {
    const r = await runWatch({
      cfg, org: 'o', ghApi: async () => JSON.stringify(policy(['.github/workflows/merge-gate.yml', 'x.yml'])),
      fetchFeed: async () => { throw new Error('feed HTTP 503'); },
    });
    expect(r.alerts.length).toBe(2);
    expect(r.feed.status).toBe('unknown');
  });
  it('the production gh invocation is a plain GET', () => {
    expect(ghReadArgs('orgs/o/actions/policies/17152')).toEqual(['api', 'orgs/o/actions/policies/17152']);
  });
  it('is read-only: only GET-style endpoint reads reach the client', async () => {
    const calls = [];
    await runWatch({
      cfg, org: 'o', ghApi: async (...args) => { calls.push(args); return JSON.stringify(policy(['.github/workflows/merge-gate.yml'])); },
      fetchFeed: async () => [],
    });
    expect(calls.length).toBe(1);
    expect(calls[0].length).toBe(1);
    expect(calls[0][0]).toBe('orgs/o/actions/policies/17152');
  });
});
