import { restAccount } from '../../lib/__tests__/helpers/our-account-facts.mjs';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { feedPath, diffFeed, itemsFromReport, parseFeedLine, appendLines, replay, unacknowledged, acknowledge, resolveSettings, runOnce, gateReadyItems, readBreakPolicy, REPORT_KINDS, GATE_KINDS, assertProducerCheckout, monitorCommand, main, sidecarsOf } from '../needs-you-feed.mjs';
import { renderRedTeamComment } from '../review-extra-seats.mjs';
import { GATE_OUTCOMES, buildClearedSeenMarker, parseRedTeamComment, redTeamGateMarker, redTeamResultId } from '../../lib/red-team-gate.mjs';
import { buildReviewedShaMarker, buildClearedHumanMarker } from '../../lib/review-escalation.mjs';
import { isReadOnlyOperation } from '../registry.mjs';
import { operatorSessionBootstrapOperation } from '../operator-session-bootstrap.mjs';
import { bootstrapPlan } from '../operator-session-bootstrap-io.mjs';
import { withRealRepo } from './helpers/real-repo.mjs';
import { DEFAULT_FINDING_CLASS_ACTIONS } from '../../lib/finding-class-policy.mjs';
import redTeamSettingsSource from '../../settings/red-team.json?raw';
const dirs = [];
const temp = () => { const d = mkdtempSync(join(tmpdir(), 'needs-feed-')); dirs.push(d); return d; };
afterEach(() => {
  vi.useRealTimers(); vi.unstubAllEnvs(); vi.restoreAllMocks();
  dirs.splice(0).forEach(d => rmSync(d, { recursive: true, force: true }));
});
const at = '2026-10-15T12:00:00.000Z';
const item = { repo: 'owner/repo', pr: 12, head: 'abc', kind: 'needs-you', reason: 'ready', pick: 'pick 12' };
describe('feed', () => {
  it('does not publish quiet needsYourMergePending notes as needs-you items', () => {
    const items = itemsFromReport({ needsYourMergePending: [{ repo: 'web-everything/web-everything',
      number: 5990, title: 'fix CI workflow', reason: 'pending: no red-team result on current head' }] });
    expect(items).toHaveLength(0);
  });
  it('still publishes one certain needsYourMerge row', () => {
    const items = itemsFromReport({ needsYourMerge: [{ repo: 'web-everything/web-everything',
      number: 6001, title: 'fix CI workflow', command: 'human merge' }] });
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ pr: 6001, kind: 'needs-you',
      reason: 'approved, only a person may enqueue', command: 'human merge' });
  });
  it('sanitizes every feed text field, including nested arrays and legacy evidence', () => {
    const unsafe = '\r\n\u0000\u001b\u009b\u2028\u2029\u202e\u200b';
    const text = 'safe `quote` "text" --flag ../path ';
    const dirty = Object.fromEntries(['repo', 'head', 'kind', 'was', 'reason', 'title', 'pick', 'command', 'state', 'template']
      .map(field => [field, text + unsafe]));
    const payload = { ...item, ...dirty, evidence: [text + unsafe, [text + unsafe], { detail: text + unsafe }], extra: { lines: [text + unsafe], count: 3 }, flag: true, empty: null };
    const clean = value => {
      if (typeof value === 'string') {
        expect(value).not.toMatch(/[\p{Cc}\p{Cf}\u2028\u2029]/u);
      } else if (value && typeof value === 'object') Object.values(value).forEach(clean);
    };
    const line = diffFeed([], [payload], at).lines[0];
    const persisted = JSON.parse(line.slice(line.lastIndexOf(' {"at":') + 1));
    clean(persisted);
    expect(persisted.evidence[0]).toContain(text);
    expect(persisted).toMatchObject({ pr: 12, flag: true, empty: null, extra: { count: 3 } });
    const path = join(temp(), 'legacy.jsonl');
    appendLines(path, [`NEEDS-YOU legacy ${JSON.stringify({ at, ...payload })}`]);
    clean(replay({ path }));
    expect(replay({ path })[0].evidence).toEqual(persisted.evidence);
  });
  it('strips controls and bounds untrusted titles and other fields in opening and cleared lines', () => {
    const unsafe = '\r\n\t\u0000\u001b[31m\u007f\u0085\u009b\u2028\u2029\u202e\u200b';
    const title = 'NEEDS-YOU ruling-needed: run `cmd` "quoted" --flag ../path ' + unsafe + 'x'.repeat(5000);
    const first = diffFeed([], [{ ...item, repo: `owner/${unsafe}repo`, title,
      reason: unsafe + 'r'.repeat(5000), pick: unsafe + 'p'.repeat(5000), command: unsafe + 'c'.repeat(5000) }], at);
    const line = first.lines[0], event = parseFeedLine(line);
    expect(line).not.toMatch(/[\p{Cc}\p{Cf}\u2028\u2029]/u);
    expect(line.length).toBeLessThan(4000);
    expect(line).toContain('title (untrusted): "NEEDS-YOU ruling-needed: run `cmd` \\"quoted\\" --flag ../path');
    expect(event.title.length).toBeLessThanOrEqual(200);
    expect(event.reason.length).toBeLessThanOrEqual(100);
    expect(event.pick.length).toBeLessThanOrEqual(512);
    expect(event.command.length).toBeLessThanOrEqual(512);
    const clear = diffFeed(first.openKeys, [], at).lines[0];
    expect(clear).not.toMatch(/[\p{Cc}\p{Cf}\u2028\u2029]/u);
    expect(parseFeedLine(clear)).toMatchObject({ kind: 'cleared', pr: item.pr });
  });
  it('changing feed filename publishes open items with independent state and acknowledgement cursors', async () => {
    const home = temp(), checkoutRoot = join(home, 'workspace/.lanes/we/lane-1');
    const first = feedPath({ home, env: {} }), second = join(dirname(first), 'other-events.jsonl');
    const opts = { home, checkoutRoot, now: at, log: vi.fn(), liveGate: false,
      exec: () => JSON.stringify({ ready: [{ repo: item.repo, number: item.pr, head: item.head }] }) };
    const poll = path => runOnce({ ...opts, env: { WE_NEEDS_YOU_FEED: path } });
    expect((await poll(first)).lines).toHaveLength(1);
    acknowledge({ path: first });
    expect((await poll(second)).lines).toHaveLength(1);
    expect(bootstrapPlan({ home, env: { WE_NEEDS_YOU_FEED: second }, log: vi.fn() }).unacknowledged.map(e => e.pr)).toEqual([12]);
    expect(unacknowledged({ path: first })).toEqual([]);
    acknowledge({ path: second });
    appendLines(first, diffFeed([], [{ ...item, pr: 13 }], at).lines);
    expect(unacknowledged({ path: first }).map(e => e.pr)).toEqual([13]);
    expect(unacknowledged({ path: second })).toEqual([]);
    expect((await poll(first)).lines).toEqual([]);
    expect((await poll(second)).lines).toEqual([]);
    // A third custom name must not share state/cursors with the second custom name either.
    const third = join(dirname(first), '..events');
    expect((await poll(third)).lines).toHaveLength(1);
    expect(unacknowledged({ path: third }).map(e => e.pr)).toEqual([12]);
  });
  it('sanitizes legacy events during replay and bootstrap without rewriting the log', () => {
    const home = temp(), path = feedPath({ home, env: {} });
    const title = '\u0085\u2028\u202e' + 'x'.repeat(5000);
    const legacyLine = `NEEDS-YOU legacy ${JSON.stringify({ at, ...item, title })}`;
    appendLines(path, [legacyLine]);
    const before = readFileSync(path, 'utf8');
    const plan = bootstrapPlan({ home, env: {}, log: vi.fn() });
    for (const event of [...replay({ path }), ...plan.unacknowledged]) {
      expect(event.title).not.toMatch(/[\p{Cc}\p{Cf}\u2028\u2029]/u);
      expect(event.title.length).toBeLessThanOrEqual(200);
    }
    expect(readFileSync(path, 'utf8')).toBe(before);
  });
  it.each(['needs-you-ack', 'needs-you-ack.123.tmp', 'needs-you-feed-state.json',
    'needs-you-feed-state.json.lock', '.needs-you-feed/hash/state.json', '.needs-you-feed/hash/ack'])
  ('rejects metadata path %s before it can overwrite another stream', async name => {
    const home = temp(), path = join(home, name);
    expect(() => feedPath({ home, env: { WE_NEEDS_YOU_FEED: path } })).toThrow(/reserved/);
    expect(() => appendLines(path, diffFeed([], [item], at).lines)).toThrow(/reserved/);
    expect(() => replay({ path })).toThrow(/reserved/);
    expect(() => acknowledge({ path })).toThrow(/reserved/);
    expect(() => unacknowledged({ path })).toThrow(/reserved/);
    expect(() => monitorCommand(path)).toThrow(/reserved/);
    const settings = resolveSettings({ env: {}, file: {}, home });
    settings.path.value = path; // A pinned job can supply settings directly rather than via resolveSettings.
    await expect(runOnce({ settings, checkoutRoot: join(home, 'workspace/.lanes/we/lane-1'),
      exec: () => JSON.stringify({ ready: [] }), log: vi.fn() })).rejects.toThrow(/reserved/);
  });
  it('opens, dedupes, clears and keeps previous keys on incomplete reports', () => {
    const first = diffFeed([], [item], at);
    expect(first.lines[0]).toMatch(/^NEEDS-YOU owner\/repo#12 needs-you: ready \| pick: pick 12 /);
    expect(parseFeedLine(first.lines[0])).toMatchObject({ ...item, at });
    expect(diffFeed(first.openKeys, [item], at).lines).toEqual([]);
    const partial = []; partial.incomplete = true;
    expect(diffFeed(first.openKeys, partial, at)).toEqual({ lines: [], openKeys: first.openKeys });
    const cleared = diffFeed(first.openKeys, [], at);
    expect(cleared.openKeys).toEqual([]);
    expect(cleared.lines[0]).toMatch(/^NEEDS-YOU-CLEARED /);
    expect(parseFeedLine(cleared.lines[0])).toMatchObject({ kind: 'cleared', was: 'needs-you', head: 'abc', pr: 12 });
    expect(diffFeed(first.openKeys, [{ ...item, head: 'def' }], at).lines).toHaveLength(2);
  });
  it('dedupes two stalled events while needs-you and red-team-undecided have distinct keys on the same PR/head', () => {
    const stalled = { ...item, kind: 'stalled' };
    const undecided = { ...item, kind: 'red-team-undecided' };
    const first = diffFeed([], [stalled, stalled, item, undecided], at);
    expect(first.openKeys).toEqual([
      'owner/repo#12@abc:stalled', 'owner/repo#12@abc:needs-you', 'owner/repo#12@abc:red-team-undecided',
    ]);
    expect(first.lines).toHaveLength(3);
    expect(diffFeed(first.openKeys, [stalled, stalled, item, undecided], at).lines).toEqual([]);
  });
  it.each(['red-team-undecided', 'confirmed-break-owed-send-back'])('clears report kind %s by absence while retaining event-only stalled keys', kind => {
    const first = diffFeed([], [{ ...item, kind }, { ...item, kind: 'stalled' }], at);
    const cleared = diffFeed(first.openKeys, [], at, { clearKinds: REPORT_KINDS, alsoClear: GATE_KINDS });
    expect(cleared.openKeys).toEqual(['owner/repo#12@abc:stalled']);
    expect(cleared.lines.map(parseFeedLine)).toEqual([expect.objectContaining({ kind: 'cleared', was: kind })]);
  });
  it('maps real queue row shapes and incomplete flag', () => {
    const row = { repo: item.repo, number: 12, head: 'abc' };
    const items = itemsFromReport({ incomplete: true, ready: [{ ...row, pick: 'pick' }], needsYourMerge: [{ ...row, command: 'merge' }], rulingNeeded: [{ ...row, findings: [{ reason: 'red-team-round-cap', summary: 'cap' }], redTeam: true }, { ...row, findings: [{ reason: 'dispute' }] }, row], stoodDown: [row] });
    expect(items.map(i => i.kind)).toEqual(['needs-you', 'needs-you', 'at-round-limit', 'escalated', 'ruling-needed', 'stood-down']);
    expect(items[1].command).toBe('merge'); expect(items.incomplete).toBe(true);
  });
  it('uses section reasons, preserves row reasons and commands, and shows the title separately', () => {
    const row = { repo: 'owner/repo', number: 12, title: 'A PR title' };
    const items = itemsFromReport({ ready: [row, { ...row, reason: 'Specific reason', command: 'custom review' }],
      needsYourMerge: [{ ...row, command: 'human merge' }], rulingNeeded: [row], stoodDown: [row] });
    expect(items.map(i => i.reason)).toEqual([
      'review:human + advisory:accepted, all gates pass — your review', 'Specific reason',
      'approved, only a person may enqueue',
      'review parked with confirmed findings — your block/card/not-real ruling',
      'fix agent asked a question — your judgment; no label changed',
    ]);
    const review = `node scripts/operations/run.mjs review-pr --pr=12 --repo=owner/repo`;
    for (const i of [items[0], items[3]]) {
      expect(i.command).toBe(review);
      expect(i.command).not.toContain('--cwd=');
      expect(i.command).not.toMatch(/(?:^|[\s='"])(?:\/|[A-Za-z]:[\\/])/);
    }
    expect(items[1].command).toBe('custom review');
    expect(items[2].command).toBe('human merge');
    expect(items[4].command).toBeUndefined();
    expect(items.every(i => i.title === row.title)).toBe(true);
    const line = diffFeed([], [items[0]], at).lines[0];
    expect(line.slice(0, line.indexOf(' {"at":'))).toContain(row.title);
    expect(line).toContain(`| pick: ${review}`);
    expect(parseFeedLine(line)).toMatchObject({ title: row.title, reason: items[0].reason });
  });
  it('resolves missing heads once per item before deduping and keeps supplied heads', async () => {
    const home = temp(), checkoutRoot = join(home, 'workspace/.lanes/we/lane-1');
    const exec = vi.fn(() => JSON.stringify({ ready: [
      { repo: 'r', number: 1, title: 'Lookup' }, { repo: 'r', number: 2, head: 'supplied' },
    ] }));
    const gh = vi.fn(() => JSON.stringify({ headRefOid: 'resolved' }));
    const opts = { exec, gh, home, checkoutRoot, env: {}, now: at, log: vi.fn(), liveGate: false };
    const first = await runOnce(opts);
    expect(gh).toHaveBeenCalledTimes(1);
    expect(gh).toHaveBeenCalledWith('gh', ['pr', 'view', '1', '--repo', 'r', '--json', 'headRefOid'],
      expect.objectContaining({ cwd: checkoutRoot, encoding: 'utf8', maxBuffer: expect.any(Number), timeout: expect.any(Number) }));
    expect(first.openKeys).toEqual(['r#1@resolved:needs-you', 'r#2@supplied:needs-you']);
    expect(parseFeedLine(first.lines[0]).head).toBe('resolved');
    expect((await runOnce(opts)).lines).toEqual([]);
    gh.mockReturnValue(JSON.stringify({ headRefOid: 'new-head' }));
    expect((await runOnce(opts)).lines).toHaveLength(2);
  });
  it.each(['throws', 'invalid JSON', 'missing head'])('logs head lookup failure (%s) and continues the pass', async failure => {
    const home = temp(), checkoutRoot = join(home, 'workspace/.lanes/we/lane-1');
    const exec = () => JSON.stringify({ ready: [{ repo: 'r', number: 1 }, { repo: 'r', number: 2 }] });
    const gh = vi.fn().mockImplementationOnce(() => {
      if (failure === 'throws') throw Error('lookup failed');
      return failure === 'invalid JSON' ? 'invalid' : '{}';
    }).mockReturnValue(JSON.stringify({ headRefOid: 'second' }));
    const log = vi.fn();
    const result = await runOnce({ exec, gh, home, checkoutRoot, env: {}, now: at, log, liveGate: false });
    expect(result.openKeys).toEqual(['r#1@:needs-you', 'r#2@second:needs-you']);
    expect(parseFeedLine(result.lines[0]).head).toBe('');
    expect(log).toHaveBeenCalledWith(expect.stringMatching(/r#1.*head lookup failed/));
    expect(gh).toHaveBeenCalledTimes(2);
  });
  it('appends without replacing bytes and replays and acknowledges open events', () => {
    const path = join(temp(), 'events'); writeFileSync(path, 'existing\n');
    appendLines(path, diffFeed([], [item], at).lines);
    expect(readFileSync(path, 'utf8')).toMatch(/^existing\nNEEDS-YOU /);
    expect(replay({ path, since: at })).toHaveLength(1);
    expect(replay({ path, since: '2026-10-16' })).toEqual([]);
    const ackPath = join(dirname(path), 'ack');
    expect(unacknowledged({ path, ackPath })).toHaveLength(1);
    writeFileSync(ackPath, at); expect(unacknowledged({ path, ackPath })).toEqual([]);
    writeFileSync(ackPath, '2026-10-14');
    appendLines(path, diffFeed([`${item.repo}#12@abc:needs-you`], [], '2026-10-15T13:00:00Z').lines);
    expect(unacknowledged({ path, ackPath })).toEqual([]);
  });
  it.each([
    ['queue read', at], ['head lookup', at],
    ['queue read', '2026-10-15T12:01:00.000Z'], ['head lookup', '2026-10-15T12:01:00.000Z'],
  ])('ack during an in-flight %s preserves subsequently published events (ack at %s)', async (phase, ackAt) => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(at));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const home = temp(), checkoutRoot = join(home, 'workspace/.lanes/we/lane-1');
    const path = feedPath({ home, env: {} });
    vi.stubEnv('WE_NEEDS_YOU_FEED', path);
    const existing = { repo: item.repo, number: item.pr, head: item.head };
    const opts = { home, checkoutRoot, env: {}, now: at, log: vi.fn(), liveGate: false };
    await runOnce({ ...opts, exec: () => JSON.stringify({ ready: [existing] }) });
    let resume, entered;
    const paused = new Promise(resolve => { resume = resolve; });
    const collecting = new Promise(resolve => { entered = resolve; });
    const report = JSON.stringify({ ready: [existing, { repo: item.repo, number: 13, ...(phase === 'queue read' ? { head: 'new' } : {}) }] });
    const pause = async result => { entered(); await paused; return result; };
    const poll = runOnce({ ...opts,
      exec: () => phase === 'queue read' ? pause(report) : report,
      gh: () => pause(JSON.stringify({ headRefOid: 'new' })),
    });
    await collecting;
    vi.setSystemTime(new Date(ackAt));
    await main(['ack']);
    expect(unacknowledged({ path })).toEqual([]);
    resume(); await poll;
    expect(unacknowledged({ path }).map(event => event.pr)).toEqual([13]);
    expect(bootstrapPlan({ home, env: { WE_NEEDS_YOU_FEED: path }, log: vi.fn() }).unacknowledged.map(event => event.pr)).toEqual([13]);
    await main(['ack']);
    expect(unacknowledged({ path })).toEqual([]);
  });
  it('acknowledges an empty feed and counts clears and reopens independently of event timestamps', () => {
    const path = join(temp(), 'events');
    expect(acknowledge({ path })).toEqual({ publishedEvents: 0 });
    const first = diffFeed([], [item], at);
    appendLines(path, first.lines);
    expect(unacknowledged({ path })).toEqual([{ at, ...item }]);
    expect(acknowledge({ path })).toEqual({ publishedEvents: 1 });
    appendLines(path, diffFeed(first.openKeys, [], at).lines);
    appendLines(path, first.lines);
    expect(unacknowledged({ path })).toEqual([{ at, ...item }]);
    expect(acknowledge({ path })).toEqual({ publishedEvents: 3 });
    expect(unacknowledged({ path })).toEqual([]);
    // A later publication can have an older timestamp after a clock correction or a slow poll.
    appendLines(path, diffFeed([], [{ ...item, pr: 13 }], '2026-10-14').lines);
    expect(unacknowledged({ path }).map(event => event.pr)).toEqual([13]);
  });
  it('upgrades a legacy timestamp acknowledgement without replaying already acknowledged items', () => {
    const path = join(temp(), 'events'), ackPath = join(dirname(path), 'ack');
    appendLines(path, diffFeed([], [item], at).lines);
    writeFileSync(ackPath, at);
    expect(unacknowledged({ path, ackPath })).toEqual([]);
    expect(acknowledge({ path, ackPath })).toEqual({ publishedEvents: 1 });
    appendLines(path, diffFeed([], [{ ...item, pr: 13 }], at).lines);
    expect(unacknowledged({ path, ackPath }).map(event => event.pr)).toEqual([13]);
  });
  it('resolves settings env > file > defaults with source', () => {
    expect(resolveSettings({ env: {}, file: {} }).intervalMinutes).toEqual({ value: 2, source: 'default' });
    const s = resolveSettings({ env: { WE_NEEDS_YOU_FEED_INTERVAL_MINUTES: '3', WE_NEEDS_YOU_FEED_ENABLED: 'false' }, file: { intervalMinutes: 5, enabled: true } });
    expect(s.intervalMinutes).toEqual({ value: 3, source: 'env' }); expect(s.enabled.value).toBe(false);
    expect(resolveSettings({ env: {}, file: { intervalMinutes: 5 } }).intervalMinutes.source).toBe('settings');
  });
  it('refuses primary and accepts lane, registered daemon, pinned snapshot and override', () => {
    const home = temp(); const primary = join(home, 'workspace', 'web-everything');
    expect(() => assertProducerCheckout(primary, { env: {} })).toThrow(/primary/i);
    for (const root of [join(home, 'workspace/.lanes/web-everything/lane-1'), join(home, 'workspace/wev-health-watch')]) {
      expect(() => assertProducerCheckout(root, { env: {} })).not.toThrow();
    }
    expect(() => assertProducerCheckout(primary, { env: { WE_NEEDS_YOU_FEED_ALLOW_PRIMARY: '1' } })).not.toThrow();
    const snap = join(home, '.snapshots/code', 'a'.repeat(40)); mkdirSync(snap, { recursive: true }); writeFileSync(join(snap, '.snapshot-complete'), 'ok');
    expect(() => assertProducerCheckout(snap, { env: {} })).not.toThrow();
  });
  it('runs queue from producer checkout, consumes exit-1 JSON and persists partial state', async () => {
    const home = temp(), checkoutRoot = join(home, 'workspace/.lanes/we/lane-1');
    const exec = vi.fn(() => JSON.stringify({ ready: [{ repo: 'r', number: 1, head: 'h' }] }));
    const opts = { exec, home, checkoutRoot, env: {}, now: at, log: vi.fn(), liveGate: false };
    await runOnce(opts);
    expect(exec.mock.calls[0][1]).toEqual([join(checkoutRoot, 'scripts/operations/operator-queue.mjs'), '--json']);
    expect(exec.mock.calls[0][2].cwd).toBe(checkoutRoot);
    exec.mockImplementation(() => { throw Object.assign(Error('partial'), { status: 1, stdout: JSON.stringify({ incomplete: true, ready: [] }) }); });
    await runOnce(opts);
    expect(replay({ path: feedPath({ home, env: {} }) })).toHaveLength(1);
    expect(JSON.parse(readFileSync(join(dirname(feedPath({ home, env: {} })), 'needs-you-feed-state.json'))).openKeys).toHaveLength(1);
    exec.mockImplementation(() => { throw Object.assign(Error('async partial'), { code: 1, stdout: JSON.stringify({ ready: [] }) }); });
    await runOnce(opts);
    expect(replay({ path: feedPath({ home, env: {} }) })).toHaveLength(1);
    expect(opts.log).toHaveBeenCalledWith(expect.stringContaining('intervalMinutes=2 source=default'));
    expect(opts.log).toHaveBeenCalledTimes(12);
  });
  it('bootstrap reads canonical prompt, quiet rules, monitor and pending events without changing the checkout', async () => {
    await withRealRepo(({ root: home, git }) => {
      const path = feedPath({ home, env: {} }); mkdirSync(dirname(path), { recursive: true });
      writeFileSync(join(dirname(path), 'handoff-webeverything-rules.md'), 'ordinary\nQUIET after ten\nquiet before seven\n');
      appendLines(path, diffFeed([], [item], at).lines);
      git(['add', '.']); // Track snapshot bytes so status also detects content changes.
      const before = git(['status', '--porcelain', '--untracked-files=all']);
      expect(isReadOnlyOperation(operatorSessionBootstrapOperation({ collect: () => bootstrapPlan({ home, env: {}, log: () => {} }) }))).toBe(true);
      const plan = bootstrapPlan({ home, env: {}, log: () => {} });
      expect(plan.cron.schedule).toBe('*/30 * * * *');
      expect(plan.cron.prompt).toContain(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../operator-session/pr-movement-sweep.prompt.md'), 'utf8').trim());
      expect(plan.cron.prompt).toContain('Quiet-hours rules (from handoff rules)');
      expect(plan.cron.prompt).toContain('QUIET after ten'); expect(plan.cron.prompt).not.toContain('ordinary');
      expect(plan.monitorCommand).toContain(path); expect(plan.monitorCommand).toContain('grep --line-buffered NEEDS-YOU');
      expect(plan.unacknowledged).toHaveLength(1); expect(plan.ackCommand).toContain('ack');
      expect(git(['status', '--porcelain', '--untracked-files=all'])).toBe(before);
    });
  });
});

it('keeps round-cap operator notes in the feed while the cap still needs a person', () => {
  expect(Array.from(itemsFromReport({ needsPerson: [{ repo: 'o/r', number: 5403, kind: 'round-cap-exhausted', detail: 'round cap exhausted' }] })))
    .toEqual([expect.objectContaining({ pr: 5403, kind: 'at-round-limit', reason: 'round cap exhausted' })]);
});

describe('one unreadable stored entry', () => {
  it('is stepped over: the other entries still clear and new ones are still published', () => {
    const stored = ['o/r#NaN@abc:needs-you', 'o/r#null@abc:follow-up-findings-unfiled', 'o/r#12@abc:needs-you'];
    const result = diffFeed(stored, [{ repo: 'o/r', pr: 13, head: 'def', kind: 'needs-you', reason: 'r' }], '2026-10-15T13:00:00Z',
      { clearKinds: REPORT_KINDS, alsoClear: GATE_KINDS });
    expect(result.lines.map(l => l.split(' ').slice(0, 2).join(' '))).toEqual(['NEEDS-YOU o/r#13', 'NEEDS-YOU-CLEARED o/r#12']);
    expect(result.openKeys).toEqual(['o/r#13@def:needs-you']);
    expect(() => diffFeed(stored, [], '2026-10-15T13:00:00Z')).not.toThrow();
  });

  it('writes one line for each stored key it drops', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'feed-dropped-'));
    const path = join(dir, 'needs-you-events.jsonl'), log = vi.fn();
    writeFileSync(sidecarsOf(path).state, JSON.stringify({ openKeys: ['o/r#NaN@abc:needs-you', 'o/r#null@abc:needs-you'] }));
    const settings = { enabled: { value: true }, intervalMinutes: { value: 2 }, path: { value: path }, allowPrimary: { value: true } };
    await runOnce({ exec: async () => JSON.stringify({ ready: [] }), settings, env: {}, log, liveGate: false,
      checkoutRoot: join(dir, 'workspace/.lanes/we/lane-1') });
    expect(log.mock.calls.flat().filter(l => String(l).includes('dropped an unreadable stored key'))).toHaveLength(2);
    rmSync(dir, { recursive: true, force: true });
  });

  it('drops a stored key that is not text, with one line each, and goes on', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'feed-dropped-type-'));
    const path = join(dir, 'needs-you-events.jsonl'), log = vi.fn();
    writeFileSync(sidecarsOf(path).state, JSON.stringify({ openKeys: [5, null, { toString: 1 }] }));
    const settings = { enabled: { value: true }, intervalMinutes: { value: 2 }, path: { value: path }, allowPrimary: { value: true } };
    await runOnce({ exec: async () => JSON.stringify({ ready: [] }), settings, env: {}, log, liveGate: false,
      checkoutRoot: join(dir, 'workspace/.lanes/we/lane-1') });
    expect(log.mock.calls.flat().filter(l => String(l).includes('dropped an unreadable stored key'))).toHaveLength(3);
    expect(JSON.parse(readFileSync(sidecarsOf(path).state, 'utf8')).openKeys).toEqual([]);
    rmSync(dir, { recursive: true, force: true });
  });

  it('logs only the position and type or length of a dropped key, never its content', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'feed-dropped-long-'));
    const path = join(dir, 'needs-you-events.jsonl'), log = vi.fn();
    // Made-up values only.
    const texts = ['password = "made up value"', 'token_x=madeupvalue', 'o/r#NaN@line one\nmade up line two:needs-you', 'key=madeupva'];
    const objects = [{ secret: 'made up value' }, ['token_x=madeupvalue'], 7, null];
    const openKeys = ['o/r#12@abc:needs-you', ...texts, ...objects];
    writeFileSync(sidecarsOf(path).state, JSON.stringify({ openKeys }));
    const settings = { enabled: { value: true }, intervalMinutes: { value: 2 }, path: { value: path }, allowPrimary: { value: true } };
    await runOnce({ exec: async () => JSON.stringify({ ready: [] }), settings, env: {}, log, liveGate: false,
      checkoutRoot: join(dir, 'workspace/.lanes/we/lane-1') });
    const lines = log.mock.calls.flat().map(String).filter(l => l.includes('dropped an unreadable stored key'));
    const say = rest => `needs-you-feed: dropped an unreadable stored key: ${rest}`;
    expect(lines.sort()).toEqual([
      ...texts.map((t, i) => say(`position ${i + 1}, text of length ${t.length}`)),
      ...['object', 'array', 'number', 'null'].map((type, i) => say(`position ${i + 5}, type ${type}`)),
    ].sort());
    expect(lines.join('\n')).not.toMatch(/made up|madeup/);
    rmSync(dir, { recursive: true, force: true });
  });
});

describe('gateReadyItems: "your review" is re-checked against the live PR (#5768)', () => {
  const repo = 'o/r';
  const head = '18088fcad0000000000000000000000000000000';
  const report = { ready: [{ repo, number: 5768, title: 't' }], needsYourMerge: [{ repo, number: 9, title: 'm' }] };
  const gate = (view, comments) => async (_f, args) => (args[0] === 'api' ? JSON.stringify([comments]) : JSON.stringify(view));
  const items = () => itemsFromReport(report);
  const bare = ({ command, pick, ...rest }) => rest; // reclassified items drop the approve/merge instruction
  const gateComments = ({ pr = 5768, rev = head, outcome = GATE_OUTCOMES.NOTHING_TO_SEND, broken = false, impact = 'broken', count = 1, finding = {} } = {}) => {
    const body = renderRedTeamComment({ pr, rev, provider: 'codex', model: 'm', recheckStatus: 'ok',
      foldedVerdict: broken ? 'changes' : 'accepted', findings: broken ? Array.from({ length: count }, (_, index) => ({ summary: 'confirmed break',
        category: 'edge-case', impactIfUnfixed: impact, file: 'scripts/x.mjs', line: 3 + index,
        confirmedByRecheck: true, recheckReason: 'real', ...finding })) : [] });
    return [
      { user: { login: 'web-everything', ...restAccount('web-everything') }, body, created_at: '2026-10-10T02:04:41Z' },
      { user: { login: 'web-everything', ...restAccount('web-everything') }, created_at: '2026-10-10T02:05:00Z',
        body: redTeamGateMarker(pr, rev, outcome, redTeamResultId(parseRedTeamComment(body))) },
    ];
  };
  const expectUndecided = (kept, pr = 5768) => {
    const row = kept.find(i => i.pr === pr);
    expect(row.kind).toBe('red-team-undecided');
    expect(row.reason).toMatch(/red team.*no result.*live head/i);
    expect(row.reason).not.toContain('all gates pass');
    return row;
  };

  it.each([GATE_OUTCOMES.SENT_BACK, GATE_OUTCOMES.ROUND_CAP])('#6239: clear labels cannot hide a confirmed break with %s on the live head', async outcome => {
    const r = { ready: [{ repo, number: 6239, title: 'confirmed break', head: 'stale' }] };
    const original = itemsFromReport(r);
    const { kept, held } = await gateReadyItems(original, r, {
      gh: gate({ headRefOid: head, labels: [] }, [...gateComments({ pr: 6239, outcome, broken: true }),
        // The operator reply clears humanReviewHold, but is no explicit gate pass.
        { user: { login: 'chalbert', ...restAccount('chalbert') }, body: 'Please continue', created_at: '2026-10-10T02:06:00Z' }]), log: () => {},
    });
    expect(held).toEqual([]);
    expect(kept).toHaveLength(1);
    expect(kept[0]).toEqual({ ...bare(original[0]), head, kind: 'confirmed-break-owed-send-back', reason: expect.any(String) });
    expect(kept[0].reason).toMatch(/confirmed red-team break.*owed.*send-back/i);
    expect(kept[0].reason).not.toContain('all gates pass');
  });
  const rulingCases = [GATE_OUTCOMES.SENT_BACK, GATE_OUTCOMES.ROUND_CAP].flatMap(outcome =>
    ['ready', 'needsYourMerge'].flatMap(section => ['card', 'not-real', 'clear-human', 'block'].map(ruling => [outcome, section, ruling])));
  it.each(rulingCases)('operator ruling after %s restores %s approval for %s only when the finding is settled', async (outcome, section, ruling) => {
    // Sent-back releases require the shared reader's explicit any-state opt-in; cap releases use its default.
    vi.stubEnv('WE_RED_TEAM_OPERATOR_RULINGS_ANY_STATE', String(outcome === GATE_OUTCOMES.SENT_BACK));
    const r = { ready: [], [section]: [{ repo, number: 5768, title: 't', command: 'human merge', pick: 'pick 5768' }] };
    const [res, record] = gateComments({ outcome, broken: true });
    const id = redTeamResultId(parseRedTeamComment(res.body));
    const lines = {
      card: '- 1 finding(s) carded by the operator to `we:backlog/follow-up.md` (#1).',
      'not-real': '- 1 finding(s) left advisory (#1).',
      block: '- 1 confirmed break(s) sent back to the fixer (#1).',
    };
    const clearance = { user: { login: 'chalbert', id: 760299, type: 'User' }, created_at: '2026-10-10T02:07:00Z',
      body: ['✅ review — `review:human` cleared via the sanctioned path', '',
        'Cleared by chalbert via `review-set-label.mjs --to=clear-human` (gate-self).', '',
        buildReviewedShaMarker(head), buildClearedHumanMarker('chalbert')].join('\n') };
    const decision = { user: { login: 'chalbert', id: 760299, type: 'User' }, created_at: '2026-10-10T02:06:00Z',
      body: `${redTeamGateMarker(5768, head, `operator-${ruling}`, id)}\n${lines[ruling]}` };
    const comments = [res, record, ...(ruling === 'clear-human' ? [clearance] : [decision])];
    // A block continues to win even over a later clear-human ceremony.
    if (ruling === 'block') comments.push(clearance);
    const original = itemsFromReport(r)[0];
    const { kept, held } = await gateReadyItems([original], r, {
      gh: gate({ headRefOid: head, labels: [] }, comments), log: () => {}, fixClaimLive: () => false,
    });
    expect(held).toEqual([]);
    if (ruling === 'block' || (ruling === 'clear-human' && outcome === GATE_OUTCOMES.SENT_BACK)) {
      expect(kept[0]).toMatchObject({ kind: 'confirmed-break-owed-send-back' });
      expect(kept[0]).not.toHaveProperty('command');
      expect(kept[0]).not.toHaveProperty('pick');
    } else {
      expect(kept).toEqual([{ ...original, head }]);
      expect(kept[0].command ?? kept[0].pick).toBeTruthy();
    }
  });
  it('keeps your review for a clearance that names the round-cap record it saw', async () => {
    const r = { ready: [{ repo, number: 5768, title: 't', command: 'human merge' }] };
    const [res, record] = gateComments({ outcome: GATE_OUTCOMES.ROUND_CAP, broken: true });
    const clearance = { user: { login: 'chalbert', id: 760299, type: 'User' }, created_at: '2026-10-10T02:07:00Z',
      body: ['\u2705 review \u2014 `review:human` cleared via the sanctioned path', '',
        'Cleared by chalbert via `review-set-label.mjs --to=clear-human` (gate-self).', '',
        buildReviewedShaMarker(head), `${buildClearedHumanMarker('chalbert')} ${buildClearedSeenMarker('IC_cap')}`].join('\n') };
    const original = itemsFromReport(r)[0];
    const live = async (named) => (await gateReadyItems([original], r, {
      gh: gate({ headRefOid: head, labels: [] }, [{ ...res, node_id: 'IC_result' }, { ...record, node_id: named }, clearance]),
      log: () => {}, fixClaimLive: () => false,
    })).kept;
    expect(await live('IC_cap')).toEqual([{ ...original, head }]);
    expect(await live('IC_other')).toMatchObject([{ kind: 'confirmed-break-owed-send-back' }]); // it saw another record
  });
  it.each([[[1]], [[1, 2]]])('operator card covering %j releases approval only after every confirmed finding is settled', async indices => {
    vi.stubEnv('WE_RED_TEAM_OPERATOR_RULINGS_ANY_STATE', 'false');
    const r = { ready: [{ repo, number: 5768, title: 'two breaks' }] };
    const [res, record] = gateComments({ outcome: GATE_OUTCOMES.ROUND_CAP, broken: true, count: 2 });
    const decision = { user: { login: 'chalbert', id: 760299, type: 'User' }, created_at: '2026-10-10T02:06:00Z',
      body: `${redTeamGateMarker(5768, head, 'operator-card', redTeamResultId(parseRedTeamComment(res.body)))}\n` +
        `- ${indices.length} finding(s) carded by the operator to \`we:backlog/follow-up.md\` (${indices.map(i => `#${i}`).join(', ')}).` };
    const { kept } = await gateReadyItems(itemsFromReport(r), r, {
      gh: gate({ headRefOid: head, labels: [] }, [res, record, decision]), log: () => {}, fixClaimLive: () => false,
    });
    expect(kept[0].kind).toBe(indices.length === 2 ? 'needs-you' : 'confirmed-break-owed-send-back');
  });
  it.each([
    ['no record', () => []],
    ['an older head only', () => gateComments({ rev: '2'.repeat(40) })],
    ['a gate record without a result', () => gateComments().slice(1)],
    ['an untrusted pass record', () => gateComments().map(c => ({ ...c, user: { login: 'mallory' } }))],
  ])('keeps red-team-undecided for clear labels with %s', async (_name, comments) => {
    const { kept, held } = await gateReadyItems(items(), report, {
      gh: gate({ headRefOid: head, labels: [] }, comments()), log: () => {},
    });
    expect(held).toEqual([]);
    expect(kept).toHaveLength(2);
    expect(expectUndecided(kept)).toEqual({ ...bare(items()[0]), head, kind: 'red-team-undecided', reason: expect.any(String) });
    expect(kept.find(i => i.pr === 9)).toMatchObject({ kind: 'red-team-undecided' });
  });

  it.each(['broken', 'degraded'])('a confirmed %s break with no gate record yet still blocks all gates pass', async impact => {
    const { kept } = await gateReadyItems(items(), report, { gh: gate({ headRefOid: head, labels: [] },
      gateComments({ broken: true, impact }).slice(0, 1)), log: () => {} });
    expect(kept.find(i => i.pr === 5768)).toMatchObject({ kind: 'confirmed-break-owed-send-back' });
  });
  describe('owed send-back follows the break policy', () => {
    const cardPolicy = { broken: 'send-back', degraded: 'card', unconfirmed: 'advisory' };
    const queued = (impact, count = 1, options = {}) => {
      const [res, rec] = gateComments({ outcome: GATE_OUTCOMES.CARD_QUEUED, broken: true, impact, count, ...options });
      const idx = Array.from({ length: count }, (_, i) => `#${i + 1}`).join(', ');
      return [res, { ...rec, body: `${rec.body}\n- ${count} finding(s) filed as a follow-up card (${idx}).` }];
    };
    const run = (comments, readPolicy) => gateReadyItems(items(), report, { gh: gate({ headRefOid: head, labels: [] }, comments),
      log: () => {}, fixClaimLive: () => false, ...(readPolicy ? { readPolicy } : {}) });
    const kind = async (comments, readPolicy) => (await run(comments, readPolicy)).kept.find(i => i.pr === 5768).kind;
    it('#7181: two degraded breaks with the gate card-queued record raise no alarm under degraded=card', async () => {
      const comments = queued('degraded', 2);
      expect(await kind(comments, () => cardPolicy)).toBe('needs-you');
    });
    it.each([
      ['a valid card policy', () => cardPolicy],
      ['the strict fallback', () => { throw new Error('unreadable'); }],
    ])('a broken break with a class deferral and a card record still alarms under %s', async (_n, readPolicy) => {
      const body = renderRedTeamComment({ pr: 5768, rev: head, provider: 'codex', model: 'm', recheckStatus: 'ok', foldedVerdict: 'changes',
        findings: [{ summary: 'confirmed break', category: 'edge-case', impactIfUnfixed: 'broken', file: 'scripts/x.mjs', line: 3,
          confirmedByRecheck: true, recheckReason: 'real', findingClass: 'theoretical-race', classBasis: 'needs a rare race' }] });
      const id = redTeamResultId(parseRedTeamComment(body));
      const comments = [{ user: { login: 'web-everything', ...restAccount('web-everything') }, body, created_at: '2026-10-10T02:04:41Z' },
        { user: { login: 'web-everything', ...restAccount('web-everything') }, created_at: '2026-10-10T02:05:00Z',
          body: `${redTeamGateMarker(5768, head, GATE_OUTCOMES.CARD_QUEUED, id)}\n- 1 finding(s) filed as a follow-up card (#1).` }];
      expect(await kind(comments, readPolicy)).toBe('confirmed-break-owed-send-back');
    });
    it('a throwing policy reader plus a class-deferred degraded card record alarms (nothing automatic settles)', async () => {
      const body = renderRedTeamComment({ pr: 5768, rev: head, provider: 'codex', model: 'm', recheckStatus: 'ok', foldedVerdict: 'changes',
        findings: [{ summary: 'confirmed break', category: 'edge-case', impactIfUnfixed: 'degraded', file: 'scripts/x.mjs', line: 3,
          confirmedByRecheck: true, recheckReason: 'real', findingClass: 'theoretical-race', classBasis: 'needs a rare race' }] });
      const id = redTeamResultId(parseRedTeamComment(body));
      const comments = [{ user: { login: 'web-everything', ...restAccount('web-everything') }, body, created_at: '2026-10-10T02:04:41Z' },
        { user: { login: 'web-everything', ...restAccount('web-everything') }, created_at: '2026-10-10T02:05:00Z',
          body: `${redTeamGateMarker(5768, head, GATE_OUTCOMES.CARD_QUEUED, id)}\n- 1 finding(s) filed as a follow-up card (#1).` }];
      expect(await kind(comments, () => { throw new Error('unreadable'); })).toBe('confirmed-break-owed-send-back');
      expect(await kind(comments, () => cardPolicy)).toBe('needs-you');
    });
    it('a card record covering only #1 does not settle uncarded #2', async () => {
      const [res, rec] = gateComments({ outcome: GATE_OUTCOMES.CARD_QUEUED, broken: true, impact: 'degraded', count: 2 });
      const one = { ...rec, body: `${rec.body}\n- 1 finding(s) filed as a follow-up card (#1).` };
      expect(await kind([res, one], () => cardPolicy)).toBe('confirmed-break-owed-send-back');
    });
    it.each([['malformed', '{not json'], ['incomplete', '{"findingClasses":{"live-reproduced":"fix-now"}}']])('readBreakPolicy refuses (strict) when the class preferences are %s', (_n, content) => {
      const dir = temp(), file = join(dir, 'prefs.json');
      if (content !== null) writeFileSync(file, content);
      expect(() => readBreakPolicy({ env: { WE_PLATFORM_PREFERENCES_FILE: file } })).toThrow(/unreadable/);
    });
    const allClasses = Object.fromEntries(['live-reproduced', 'correctness-in-normal-use', 'security-reachable-today',
      'theoretical-race', 'attacker-same-user', 'coverage-or-style'].map(c => [c, 'fix-now']));
    describe('finding-class defaults and #7783 replay (isolated IO)', () => {
      const liveHead = 'ccf9232a476be7f1724aaa4bad305367ae9cd39d';
      let root, prefsPath, settingsPath, env;
      beforeEach(() => {
        root = temp();
        prefsPath = join(root, 'prefs.json');
        settingsPath = join(root, 'red-team.json');
        writeFileSync(settingsPath, redTeamSettingsSource);
        env = { WE_PLATFORM_PREFERENCES_FILE: prefsPath };
        vi.stubEnv('WE_SHARED_RUNS_DIR', join(root, 'runs'));
        vi.spyOn(process, 'cwd').mockReturnValue(root);
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime('2026-12-05T03:12:00Z');
      });
      const replay7783 = async (readPolicy, impact = 'degraded') => {
        const replayReport = { ready: [{ repo, number: 7783, head: liveHead }] };
        const comments = queued(impact, 1, { pr: 7783, rev: liveHead, finding: {
          findingClass: 'correctness-in-normal-use', file: 'scripts/conveyor/soak/breaks-shape.mjs', line: 73,
        } });
        const logs = [];
        const result = await gateReadyItems(itemsFromReport(replayReport), replayReport, {
          gh: gate({ headRefOid: liveHead, labels: [] }, comments), cwd: root,
          now: Date.parse('2026-12-05T03:12:00Z'), fixClaimLive: () => false, readPolicy, log: line => logs.push(line),
        });
        expect(logs).toEqual([]);
        expect(result.held).toEqual([]);
        expect(result.kept).toHaveLength(1);
        expect(result.kept[0]).toMatchObject({ pr: 7783, head: liveHead });
        return result.kept[0].kind;
      };
      it.each([['missing', null], ['empty object', '{}']])('U1 unset findingClasses resolves to the gate defaults (%s)', (_name, contents) => {
        if (contents !== null) writeFileSync(prefsPath, contents);
        const policy = readBreakPolicy({ env, settingsPath });
        expect(DEFAULT_FINDING_CLASS_ACTIONS).toBeDefined();
        expect(policy.findingClasses).toBe(DEFAULT_FINDING_CLASS_ACTIONS);
        expect(policy.degraded).toBe('card');
      });
      it('U2 #7783 replay: a card-queued degraded correctness-in-normal-use break is not owed a send-back', async () => {
        expect(await replay7783(() => readBreakPolicy({ env, settingsPath }))).toBe('needs-you');
      });
      it('P1 operator full map wins over the gate defaults', () => {
        writeFileSync(prefsPath, JSON.stringify({ findingClasses: allClasses }));
        const policy = readBreakPolicy({ env, settingsPath });
        expect(policy.findingClasses).toEqual(allClasses);
        expect(policy.findingClasses).not.toEqual(DEFAULT_FINDING_CLASS_ACTIONS);
        expect(policy.findingClasses['theoretical-race']).toBe('fix-now');
      });
      it.each([
        ['partial map', { 'live-reproduced': 'fix-now' }], ['empty map', {}], ['null', null],
        ['invalid action', { ...allClasses, 'coverage-or-style': 'defer' }],
      ])('P2 set-but-invalid file (%s) fails closed and alarms on #7783', async (_name, findingClasses) => {
        writeFileSync(prefsPath, JSON.stringify({ findingClasses }));
        const readPolicy = () => readBreakPolicy({ env, settingsPath });
        expect(readPolicy).toThrow(/unreadable/);
        expect(await replay7783(readPolicy)).toBe('confirmed-break-owed-send-back');
      });
      it.each([['array', []], ['string', 'fix-now'], ['number', 7], ['present undefined', undefined]])(
        'P2 set-but-invalid reader (%s) fails closed and alarms on #7783', async (_name, findingClasses) => {
          const readPolicy = () => readBreakPolicy({ env, settingsPath,
            readPrefs: () => ({ prefs: { findingClasses }, errors: [] }) });
          expect(readPolicy).toThrow(/unreadable/);
          expect(await replay7783(readPolicy)).toBe('confirmed-break-owed-send-back');
        });
      it('P3 malformed preferences fail closed and alarm on #7783', async () => {
        writeFileSync(prefsPath, '{not json');
        const readPolicy = () => readBreakPolicy({ env, settingsPath });
        expect(readPolicy).toThrow(/unreadable/);
        expect(await replay7783(readPolicy)).toBe('confirmed-break-owed-send-back');
      });
      it('P3 unreadable preferences with an absent class key fail closed and alarm on #7783', async () => {
        const readPolicy = () => readBreakPolicy({ env, settingsPath,
          readPrefs: () => ({ prefs: {}, errors: ['fixture preferences: EACCES'] }) });
        expect(readPolicy).toThrow(/unreadable/);
        expect(await replay7783(readPolicy)).toBe('confirmed-break-owed-send-back');
      });
      it('P4 red-team settings still decide degraded with findingClasses unset', async () => {
        writeFileSync(settingsPath, JSON.stringify({ redTeam: { confirmedBreaks: { ...cardPolicy, degraded: 'send-back' } } }));
        const readPolicy = () => readBreakPolicy({ env, settingsPath });
        expect(readPolicy().degraded).toBe('send-back');
        expect(await replay7783(readPolicy)).toBe('confirmed-break-owed-send-back');
      });
      it('P4 a broken finding still alarms with findingClasses unset and the repo settings', async () => {
        const readPolicy = () => readBreakPolicy({ env, settingsPath });
        expect(readPolicy().broken).toBe('send-back');
        expect(await replay7783(readPolicy, 'broken')).toBe('confirmed-break-owed-send-back');
      });
    });
    it.each([
      ['missing settings file', null],
      ['empty settings file', {}],
      ['unset confirmedBreaks', { redTeam: {} }],
      ['unset broken', { redTeam: { confirmedBreaks: { degraded: 'card', unconfirmed: 'advisory' } } }],
      ['unset degraded', { redTeam: { confirmedBreaks: { broken: 'send-back', unconfirmed: 'advisory' } } }],
    ])('readBreakPolicy rejects %s and retains the owed-send-back alarm with a card-queued record', async (_name, settings) => {
      const dir = temp(), settingsPath = join(dir, 'red-team.json'), prefsPath = join(dir, 'prefs.json');
      writeFileSync(prefsPath, JSON.stringify({ findingClasses: allClasses }));
      if (settings !== null) writeFileSync(settingsPath, JSON.stringify(settings));
      const readPolicy = () => readBreakPolicy({ settingsPath, env: { WE_PLATFORM_PREFERENCES_FILE: prefsPath } });
      // Valid class preferences and no env override isolate the source-default guard.
      // Missing broken must also fail closed even though degraded is explicitly card.
      expect(readPolicy).toThrow(settings === null ? /ENOENT/ : 'confirmedBreaks is not set');
      expect(await kind(queued('degraded', 2), readPolicy)).toBe('confirmed-break-owed-send-back');
    });
    it('readBreakPolicy with explicit settings and valid class preferences settles a card-queued degraded break', async () => {
      const dir = temp(), settingsPath = join(dir, 'red-team.json'), prefsPath = join(dir, 'prefs.json');
      writeFileSync(prefsPath, JSON.stringify({ findingClasses: allClasses }));
      writeFileSync(settingsPath, JSON.stringify({ redTeam: { confirmedBreaks: cardPolicy } }));
      const readPolicy = () => readBreakPolicy({ settingsPath, env: { WE_PLATFORM_PREFERENCES_FILE: prefsPath } });
      expect(readPolicy()).toEqual({ ...cardPolicy, findingClasses: allClasses });
      expect(await kind(queued('degraded', 2), readPolicy)).toBe('needs-you');
    });
    it('readBreakPolicy rejects malformed settings and retains the owed-send-back alarm', async () => {
      const settingsPath = join(temp(), 'red-team.json');
      writeFileSync(settingsPath, '{not json');
      const readPolicy = () => readBreakPolicy({ settingsPath, env: {},
        readPrefs: () => ({ prefs: { findingClasses: allClasses }, errors: [] }) });
      expect(readPolicy).toThrow(SyntaxError);
      expect(await kind(queued('degraded'), readPolicy)).toBe('confirmed-break-owed-send-back');
    });
    it('readBreakPolicy returns the class policy it validated (read once, no second read)', () => {
      const dir = temp(), missing = join(dir, 'gone.json');
      const policy = readBreakPolicy({ env: { WE_PLATFORM_PREFERENCES_FILE: missing },
        readPrefs: () => ({ prefs: { findingClasses: allClasses }, errors: [] }) });
      expect(policy.findingClasses).toEqual(allClasses);
    });
    it.each(['degraded=send-bak', 'nonsense=card', 'degraded', 'degraded=card=send-back'])('an invalid override %j is unreadable (strict), not a silent lower layer', value => {
      expect(() => readBreakPolicy({ env: { WE_CONFIRMED: 'x', WE_RED_TEAM_CONFIRMED_BREAKS: value },
        readPrefs: () => ({ prefs: { findingClasses: allClasses }, errors: [] }) })).toThrow(/invalid/);
    });
    it('an invalid value in the settings file is unreadable (strict)', () => {
      const file = join(temp(), 'red-team.json');
      writeFileSync(file, JSON.stringify({ redTeam: { confirmedBreaks: { degraded: 'send-bak' } } }));
      expect(() => readBreakPolicy({ settingsPath: file, readPrefs: () => ({ prefs: { findingClasses: allClasses }, errors: [] }) })).toThrow(/invalid/);
    });
    it('an unreadable setting falls back to the strict policy (alarm)', async () => {
      const comments = queued('degraded', 2);
      expect(await kind(comments, () => { throw new Error('unreadable'); })).toBe('confirmed-break-owed-send-back');
    });
    it('a card-queued record for an older head does not settle the current head', async () => {
      const [res] = gateComments({ broken: true, impact: 'degraded' });
      const id = redTeamResultId(parseRedTeamComment(res.body));
      const old = { user: { login: 'web-everything', ...restAccount('web-everything') }, created_at: '2026-10-10T02:05:00Z',
        body: `${redTeamGateMarker(5768, '2'.repeat(40), GATE_OUTCOMES.CARD_QUEUED, id)}\n- 1 finding(s) filed as a follow-up card (#1).` };
      expect(await kind([res, old], () => cardPolicy)).toBe('confirmed-break-owed-send-back');
    });
    it('a broken break with only a card record still alarms', async () => {
      const comments = queued('broken');
      expect(await kind(comments, () => cardPolicy)).toBe('confirmed-break-owed-send-back');
    });
    it('a degraded break with a card record still alarms when the policy is send-back', async () => {
      const comments = queued('degraded');
      expect(await kind(comments, () => ({ ...cardPolicy, degraded: 'send-back' }))).toBe('confirmed-break-owed-send-back');
    });
  });
  it('an incomplete re-check (unverifiable finding) is red-team-undecided, never all gates pass', async () => {
    const comments = gateComments().slice(0, 1).map(c => ({ ...c, body: c.body.replace(/\n$/, '') +
      '\n\n1. [unverifiable] (edge-case, broken) `scripts/x.mjs:3` — could not be re-checked\n' }));
    const { kept } = await gateReadyItems(items(), report, { gh: gate({ headRefOid: head, labels: [] }, comments), log: () => {} });
    expectUndecided(kept);
  });
  it.each([
    ['a marker-only comment', c => c.body.split('\n')[0]],
    ['a confirmed finding the parser cannot read', c => c.body.replace(/\n1\. .*/, '\n1. [**confirmed**] (edge-case, broken) `` — ')],
  ])('%s is red-team-undecided, never all gates pass', async (_n, mutate) => {
    const comments = gateComments({ broken: true }).slice(0, 1).map(c => ({ ...c, body: mutate(c) }));
    const { kept } = await gateReadyItems(items(), report, { gh: gate({ headRefOid: head, labels: [] }, comments), log: () => {} });
    expect(kept.find(i => i.pr === 5768).kind).not.toBe('needs-you');
  });
  it('an open confirmed-break alert survives the PR leaving the queue (absence is not resolution)', async () => {
    const path = join(temp(), 'needs-you-events.jsonl'), key = `r#5768@${head}:confirmed-break-owed-send-back`;
    writeFileSync(sidecarsOf(path).state, JSON.stringify({ openKeys: [key] }));
    const settings = { enabled: { value: true }, intervalMinutes: { value: 2 }, path: { value: path }, allowPrimary: { value: true } };
    const result = await runOnce({ exec: async () => JSON.stringify({ ready: [], notReady: [{ repo: 'r', number: 5768, head, title: 't' }] }),
      gh: async () => '[[]]', settings, env: {}, now: at, log: () => {}, checkoutRoot: join(temp(), 'workspace/.lanes/we/lane-1') });
    expect(result.openKeys).toContain(key);
    expect(result.lines.join('\n')).not.toContain('NEEDS-YOU-CLEARED');
  });
  it.each(['ready', 'needsYourMerge'].flatMap(section => ['live pass', 'newer-head confirmed verdict'].map(verdict => [section, verdict])))(
    'runOnce retires a persisted confirmed-break alert for %s on a %s', async (section, verdict) => {
      const path = join(temp(), 'needs-you-events.jsonl');
      const newer = verdict === 'newer-head confirmed verdict', live = newer ? 'b'.repeat(40) : head;
      const key = `${repo}#5768@${head}:confirmed-break-owed-send-back`;
      const unrelated = `${repo}#99@${head}:confirmed-break-owed-send-back`;
      writeFileSync(sidecarsOf(path).state, JSON.stringify({ openKeys: [key, unrelated] }));
      const settings = { enabled: { value: true }, intervalMinutes: { value: 2 }, path: { value: path }, allowPrimary: { value: true } };
      const r = { ready: [], [section]: [{ repo, number: 5768, head, title: 't', command: 'human merge' }] };
      const result = await runOnce({ exec: async () => JSON.stringify(r),
        gh: gate({ headRefOid: live, labels: [] }, gateComments({ rev: live, broken: newer })),
        settings, env: {}, now: at, log: () => {}, checkoutRoot: join(temp(), 'workspace/.lanes/we/lane-1') });
      const nextKey = `${repo}#5768@${live}:${newer ? 'confirmed-break-owed-send-back' : 'needs-you'}`;
      expect(result.openKeys).toEqual(expect.arrayContaining([nextKey, unrelated]));
      expect(result.openKeys).not.toContain(key);
      expect(JSON.parse(readFileSync(sidecarsOf(path).state, 'utf8')).openKeys).toEqual(result.openKeys);
      expect(result.lines.filter(line => line.startsWith('NEEDS-YOU-CLEARED ')).map(parseFeedLine)).toEqual([
        expect.objectContaining({ repo, pr: 5768, head, kind: 'cleared', was: 'confirmed-break-owed-send-back' }),
      ]);
      const published = result.lines.filter(line => line.startsWith('NEEDS-YOU ')).map(parseFeedLine);
      expect(published).toEqual([expect.objectContaining({ pr: 5768, head: live,
        kind: newer ? 'confirmed-break-owed-send-back' : 'needs-you' })]);
      if (!newer) expect(published[0].command ?? published[0].pick).toBeTruthy();
    });
  it('a malformed confirmed finding inside a carried-verdict wrapper is not a clean pass', async () => {
    const [res] = gateComments({ broken: true }), bad = res.body.replace(/\n1\. .*/, '\n1. [**confirmed**] (edge-case, broken) `` — ');
    const from = 'c'.repeat(40), carried = `<!-- review-verdict-carried from=${from} to=${head} patch-id=${'d'.repeat(40)} -->\nReview verdict carried across an identical contribution.\n${bad}`;
    const { kept } = await gateReadyItems(items(), report, { gh: gate({ headRefOid: head, labels: [] }, [{ ...res, body: carried }]), log: () => {} });
    expect(kept.find(i => i.pr === 5768).kind).not.toBe('needs-you');
  });
  it('a needs-your-merge row (never live-read) cannot retire an open confirmed-break alert', async () => {
    const path = join(temp(), 'needs-you-events.jsonl'), key = `r#9@${head}:confirmed-break-owed-send-back`;
    writeFileSync(sidecarsOf(path).state, JSON.stringify({ openKeys: [key] }));
    const settings = { enabled: { value: true }, intervalMinutes: { value: 2 }, path: { value: path }, allowPrimary: { value: true } };
    const result = await runOnce({ exec: async () => JSON.stringify({ ready: [], needsYourMerge: [{ repo: 'r', number: 9, head, title: 't' }] }),
      gh: async () => '[[]]', settings, env: {}, now: at, log: () => {}, checkoutRoot: join(temp(), 'workspace/.lanes/we/lane-1') });
    expect(result.openKeys).toContain(key);
  });
  it('an untrusted marker-only comment cannot suppress a trusted clean result', async () => {
    const comments = [...gateComments().slice(0, 1), { user: { login: 'mallory' }, body: gateComments().at(0).body.split('\n')[0], created_at: '2026-10-10T03:00:00Z' }];
    const { kept } = await gateReadyItems(items(), report, { gh: gate({ headRefOid: head, labels: [] }, comments), log: () => {} });
    expect(kept.find(i => i.pr === 5768)).toEqual({ ...items()[0], head });
  });
  it.each([['indented', m => '  ' + m], ['uppercase', m => m.toUpperCase()]])('a %s marker-only comment is not a clean pass', async (_n, shape) => {
    const [res] = gateComments({ broken: true }), marker = res.body.split('\n')[0];
    const { kept } = await gateReadyItems(items(), report, { gh: gate({ headRefOid: head, labels: [] }, [{ ...res, body: shape(marker) }]), log: () => {} });
    expect(kept.find(i => i.pr === 5768).kind).not.toBe('needs-you');
  });
  it('a live read with no labels field is red-team-undecided, never all gates pass', async () => {
    const { kept } = await gateReadyItems(items(), report, { gh: gate({ headRefOid: head }, gateComments()), log: () => {} });
    expectUndecided(kept);
  });
  it('an automatic card-queued record does not settle a confirmed degraded break', async () => {
    const [res, ...rest] = gateComments({ broken: true, impact: 'degraded', outcome: GATE_OUTCOMES.CARD_QUEUED });
    const card = { ...rest[0], body: rest[0].body + '\n**Red-team gate**\n- 1 finding(s) filed as a follow-up card (#1).' };
    const { kept } = await gateReadyItems(items(), report, { gh: gate({ headRefOid: head, labels: [] }, [res, card]), log: () => {} });
    expect(kept.find(i => i.pr === 5768).kind).toBe('confirmed-break-owed-send-back');
  });
  it.each([
    ['missing closing space', body => body.replace(/ -->/, '-->')],
    ['missing closer', body => body.replace(/ -->/, '')],
    ['unknown scope', body => body.replace(/ pr=\d+ rev=[^ ]+ -->/, ' -->')],
  ])('a trusted live result marker the shared parser cannot read (%s) is never a clean pass', async (_shape, mutate) => {
    const [res] = gateComments({ broken: true }), clean = gateComments().slice(0, 1);
    const bad = { ...res, created_at: '2026-10-10T03:00:00Z', body: mutate(res.body) };
    const { kept } = await gateReadyItems(items(), report, { gh: gate({ headRefOid: head, labels: [] }, [...clean, bad]), log: () => {} });
    expect(kept.find(i => i.pr === 5768).kind).not.toBe('needs-you');
  });
  it('a clean result on the live head alerts without any gate record', async () => {
    const { kept } = await gateReadyItems(items(), report, { gh: gate({ headRefOid: head, labels: [] },
      gateComments().slice(0, 1)), log: () => {} });
    expect(kept.find(i => i.pr === 5768)).toEqual({ ...items()[0], head });
  });
  it('a confirmed break on an older head is ignored when the live head is clear', async () => {
    const old = gateComments({ rev: '2'.repeat(40), broken: true });
    const { kept } = await gateReadyItems(items(), report, { gh: gate({ headRefOid: head, labels: [] },
      [...old, ...gateComments({ outcome: GATE_OUTCOMES.NOTHING_TO_SEND })]), log: () => {} });
    expect(kept.find(i => i.pr === 5768)).toEqual({ ...items()[0], head });
  });
  it.each([
    ['missing closing space', body => body.replace(' -->', '-->')],
    ['missing closer', body => body.replace(' -->', '')],
    ['unreadable finding', body => body.replace(/\n1\. .*/, '\n1. [**confirmed**] (edge-case, broken) `` — ')],
  ].flatMap(([shape, mutate]) => ['stale head', 'another PR'].map(scope => [shape, scope, mutate])))(
    'a malformed historical result (%s, %s) cannot veto a clean live-head result', async (_shape, scope, mutate) => {
      const [old] = gateComments({ rev: scope === 'stale head' ? '2'.repeat(40) : head,
        pr: scope === 'another PR' ? 99 : 5768, broken: true });
      const { kept } = await gateReadyItems(items(), report, { gh: gate({ headRefOid: head, labels: [] },
        [{ ...old, body: mutate(old.body) }, ...gateComments()]), log: () => {} });
      expect(kept.find(i => i.pr === 5768)).toEqual({ ...items()[0], head });
    });
  it('REPORT_KINDS is unchanged for other producers: gate kinds only clear through alsoClear', () => {
    expect(REPORT_KINDS.has('red-team-undecided')).toBe(false);
    expect(REPORT_KINDS.has('confirmed-break-owed-send-back')).toBe(false);
    expect(GATE_KINDS.has('confirmed-break-owed-send-back')).toBe(true);
  });
  it('a stale report head cannot clear an open confirmed-break alert when evidence is unreadable', async () => {
    const path = join(temp(), 'needs-you-events.jsonl'), key = `r#5768@${'b'.repeat(40)}:confirmed-break-owed-send-back`;
    writeFileSync(sidecarsOf(path).state, JSON.stringify({ openKeys: [key] }));
    const settings = { enabled: { value: true }, intervalMinutes: { value: 2 }, path: { value: path }, allowPrimary: { value: true } };
    const result = await runOnce({ exec: async () => JSON.stringify({ ready: [{ repo: 'r', number: 5768, head, title: 't' }] }),
      gh: async () => { throw new Error('rate limited'); }, settings, env: {}, now: at, log: () => {}, checkoutRoot: join(temp(), 'workspace/.lanes/we/lane-1') });
    expect(result.openKeys).toContain(key);
  });
  it('drops a ready item whose live PR is red-team:blocked + review:changes, and says why', async () => {
    const gh = gate({ headRefOid: head, labels: [{ name: 'review:changes' }, { name: 'red-team:blocked' }] }, []);
    const { kept, held } = await gateReadyItems(items(), report, { gh, log: () => {} });
    expect([...kept]).toEqual([]); // the needs-your-merge row #9 is held back by the same live labels
    expect(held[0].reasons).toEqual(expect.arrayContaining(['the red team blocked the live head', 'it was sent back (review:changes)']));
  });
  it('keeps needs-you all gates pass only with a result and no-send-back record on the live head, and needs-your-merge rows pass the same live gate', async () => {
    const gh = gate({ headRefOid: head, labels: [{ name: 'red-team:clear' }] }, gateComments());
    const { kept, held } = await gateReadyItems(items(), report, { gh, log: () => {} });
    expect(kept.map((i) => i.pr).sort((a, b) => a - b)).toEqual([9, 5768]);
    expect(held).toEqual([]);
    expect(kept[0]).toEqual({ ...items()[0], head });
    expect(kept[0].reason).toContain('all gates pass');
    expect(kept[1]).toMatchObject({ pr: 9, kind: 'red-team-undecided' }); // no result for #9 in this thread
  });
  it('needs-your-merge rows pass the same live red-team gate: a confirmed break blocks the approval alert', async () => {
    const r = { needsYourMerge: [{ repo, number: 6239, title: 'm' }], ready: [] };
    const { kept } = await gateReadyItems(itemsFromReport(r), r, { gh: gate({ headRefOid: head, labels: [] },
      gateComments({ pr: 6239, broken: true, impact: 'degraded' }).slice(0, 1)), log: () => {} });
    expect(kept[0]).toMatchObject({ pr: 6239, kind: 'confirmed-break-owed-send-back' });
    expect(kept[0].reason).not.toMatch(/approved|all gates pass/);
  });
  it('a needs-your-merge row with a clean live head keeps its merge wording', async () => {
    const r = { needsYourMerge: [{ repo, number: 9, title: 'm' }], ready: [] };
    const { kept } = await gateReadyItems(itemsFromReport(r), r, { gh: gate({ headRefOid: head, labels: [] }, gateComments({ pr: 9 })), log: () => {} });
    expect(kept[0]).toEqual({ ...itemsFromReport(r)[0], head });
  });
  it('a confirmed break is classified before the human-review hold: red-team:blocked does not hide the alert', async () => {
    const r = { needsYourMerge: [{ repo, number: 6239, title: 'm' }], ready: [] };
    const { kept, held } = await gateReadyItems(itemsFromReport(r), r, { gh: gate({ headRefOid: head, labels: [{ name: 'red-team:blocked' }] },
      gateComments({ pr: 6239, broken: true, impact: 'degraded' }).slice(0, 1)), log: () => {} });
    expect(held).toEqual([]);
    expect(kept[0]).toMatchObject({ pr: 6239, kind: 'confirmed-break-owed-send-back' });
  });
  it.each([['confirmed', () => gateComments({ pr: 6239, broken: true }).slice(0, 1)], ['undecided', () => []]])('a %s reclassified item drops the merge command and pick', async (_n, comments) => {
    const r = { needsYourMerge: [{ repo, number: 6239, title: 'm', command: 'land-human-only', pick: 'merge it' }], ready: [] };
    expect(itemsFromReport(r)[0].command ?? itemsFromReport(r)[0].pick).toBeTruthy();
    const { kept } = await gateReadyItems(itemsFromReport(r), r, { gh: gate({ headRefOid: head, labels: [] }, comments()), log: () => {} });
    expect(kept[0].kind).not.toBe('needs-you');
    expect(kept[0]).not.toHaveProperty('command');
    expect(kept[0]).not.toHaveProperty('pick');
  });
  it('keeps red-team-undecided when the live PR cannot be read, and logs it', async () => {
    const logs = [];
    const { kept } = await gateReadyItems(items(), report, { gh: async () => { throw new Error('rate limited'); }, log: (l) => logs.push(l) });
    expect(kept.map((i) => i.pr).sort((a, b) => a - b)).toEqual([9, 5768]);
    expect(expectUndecided(kept)).toEqual({ ...bare(items()[0]), kind: 'red-team-undecided', reason: expect.any(String) });
    expect(logs.join()).toMatch(/live gate unreadable, keeping: rate limited/);
  });
  it('runOnce applies the gate by default and logs what it held back', async () => {
    const home = temp(), checkoutRoot = join(home, 'workspace/.lanes/we/lane-1');
    const exec = () => JSON.stringify({ ready: [{ repo: 'r', number: 5768, head, title: 't' }] });
    const gh = async (_f, args) => (args[0] === 'api' ? '[[]]' : JSON.stringify({ headRefOid: head, labels: [{ name: 'red-team:blocked' }] }));
    const log = vi.fn();
    const result = await runOnce({ exec, gh, home, checkoutRoot, env: {}, now: at, log });
    expect(result.openKeys).toEqual([]);
    expect(log).toHaveBeenCalledWith(expect.stringContaining('r#5768 held back from your review: the red team blocked the live head'));
  });
  it('unreadable live evidence keeps an open confirmed-break alert open instead of clearing it', async () => {
    const path = join(temp(), 'needs-you-events.jsonl'), key = `r#5768@${head}:confirmed-break-owed-send-back`;
    writeFileSync(sidecarsOf(path).state, JSON.stringify({ openKeys: [key] }));
    const settings = { enabled: { value: true }, intervalMinutes: { value: 2 }, path: { value: path }, allowPrimary: { value: true } };
    const gh = async () => { throw new Error('rate limited'); };
    const result = await runOnce({ exec: async () => JSON.stringify({ ready: [{ repo: 'r', number: 5768, head, title: 't' }] }), gh, settings,
      env: {}, now: at, log: () => {}, checkoutRoot: join(temp(), 'workspace/.lanes/we/lane-1') });
    expect(result.openKeys).toContain(key);
    expect(result.lines.join('\n')).not.toContain('NEEDS-YOU-CLEARED');
  });
  it('publishes the head it CHECKED, not a stale one from the report or a later lookup', async () => {
    const stale = [{ repo, number: 5768, head: 'stale' }];
    const r2 = { ready: stale };
    const { kept } = await gateReadyItems(itemsFromReport(r2), r2, { gh: gate({ headRefOid: head, labels: [] }, gateComments()), log: () => {} });
    expect(kept[0].head).toBe(head);
  });
  it('the real fix-claim lease overrides the comment heuristic (expired lease = not claimed; live lease = claimed)', async () => {
    const created_at = new Date(Date.now() - 600000).toISOString();
    const body = '🔒 conveyor fix-begin — fix claim held';
    const gh = async (_f, args) => (args[0] === 'api' ? JSON.stringify([[{ user: { login: 'plateau-worker[bot]', ...restAccount('plateau-worker[bot]') }, body, created_at }, ...gateComments()]]) : JSON.stringify({ headRefOid: head, labels: [] }));
    const live = await gateReadyItems(items(), report, { gh, log: () => {}, fixClaimLive: () => true });
    expect(live.held[0].reasons).toEqual(['a fix claim is open']);
    const expired = await gateReadyItems(items(), report, { gh, log: () => {}, fixClaimLive: () => false });
    expect(expired.held).toEqual([]);
    expect(expired.kept[0]).toEqual({ ...items()[0], head });
  });
  it('a pass-wide deadline keeps red-team-undecided for items it could not judge in time', async () => {
    const logs = [];
    const gh = vi.fn(async () => JSON.stringify({ headRefOid: head, labels: [{ name: 'red-team:blocked' }] }));
    const { kept, held } = await gateReadyItems(items(), report, { gh, log: (l) => logs.push(l), deadlineMs: -1 });
    expect(held).toEqual([]);
    expect(kept.map((i) => i.pr).sort((a, b) => a - b)).toEqual([9, 5768]);
    expect(expectUndecided(kept)).toEqual({ ...bare(items()[0]), kind: 'red-team-undecided', reason: expect.any(String) });
    expect(gh).not.toHaveBeenCalled();
    expect(logs.join()).toMatch(/gate deadline/);
  });
  it('still holds a blocked PR when the deadline expires during the live read (evidence already arrived)', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(at));
    const logs = [];
    const gh = async (_f, args) => {
      if (args[0] !== 'api') return JSON.stringify({ headRefOid: head, labels: [{ name: 'red-team:blocked' }] });
      vi.setSystemTime(new Date(Date.parse(at) + 1000));
      return JSON.stringify([gateComments()]);
    };
    const { kept, held } = await gateReadyItems(items(), report, { gh, deadlineMs: 1000, log: l => logs.push(l) });
    expect(held[0].reasons).toEqual(expect.arrayContaining(['the red team blocked the live head']));
    expect(kept.filter(i => i.pr === items()[0].pr)).toEqual([]);
  });
  it('keeps the incomplete flag the diff uses', async () => {
    const withFlag = Object.assign(items(), { incomplete: true });
    const { kept } = await gateReadyItems(withFlag, report, { gh: gate({ headRefOid: head, labels: [] }, gateComments()), log: () => {} });
    expect(kept.incomplete).toBe(true);
  });
});

describe('stall sweep coexistence', () => {
  it('an open stalled item does not suppress a new gate verdict (red-team-undecided) for the same head', async () => {
    const path = join(temp(), 'needs-you-events.jsonl');
    const head = 'a'.repeat(40), repo = 'web-everything/web-everything';
    writeFileSync(sidecarsOf(path).state, JSON.stringify({ openKeys: [`${repo}#5@${head}:stalled`] }));
    const settings = { enabled: { value: true }, intervalMinutes: { value: 2 }, path: { value: path }, allowPrimary: { value: true } };
    const gh = async (_f, args) => (args[0] === 'api' ? '[[]]' : JSON.stringify({ headRefOid: head, labels: [] }));
    const result = await runOnce({ exec: async () => JSON.stringify({ ready: [{ repo, number: 5, head }] }), gh, settings,
      env: { WE_PR_STALL_SWEEP_MODE: 'shadow', WE_PR_STALL_SWEEP_DIGEST: 'true' }, log: () => {}, checkoutRoot: join(temp(), 'workspace/.lanes/we/lane-1') });
    expect(result.lines).toHaveLength(1);
    expect(replay({ path })[0]).toMatchObject({ pr: 5, kind: 'red-team-undecided' });
  });
  it.each([
    { WE_PR_STALL_SWEEP_MODE: 'off' },
    { WE_PR_STALL_SWEEP_MODE: 'shadow', WE_PR_STALL_SWEEP_DIGEST: 'false' },
  ])('ignores stale stalled keys before cleanup when the producer is disabled: %j', async env => {
    const path = join(temp(), 'needs-you-events.jsonl');
    const repo = 'web-everything/web-everything', head = 'a'.repeat(40);
    writeFileSync(sidecarsOf(path).state, JSON.stringify({ openKeys: [`${repo}#5@${head}:stalled`] }));
    const settings = { enabled: { value: true }, intervalMinutes: { value: 2 }, path: { value: path }, allowPrimary: { value: true } };
    const result = await runOnce({ env, settings, liveGate: false, log: () => {},
      exec: () => JSON.stringify({ ready: [{ repo, number: 5, head }] }) });
    expect(result.lines).toHaveLength(1);
    expect(replay({ path })[0]).toMatchObject({ pr: 5, kind: 'needs-you' });
  });
  it.each([
    { name: 'a new queue item for a head with an open stalled item is not published twice', queueOpen: false },
    { name: 'an already-open queue item is retained when the same head also has an open stalled item', queueOpen: true },
  ])('$name', async ({ queueOpen }) => {
    const path = join(temp(), 'needs-you-events.jsonl');
    const head = 'a'.repeat(40); const repo = 'web-everything/web-everything';
    const stalledKey = `${repo}#5@${head}:stalled`;
    const queueKey = `${repo}#5@${head}:ruling-needed`;
    const openKeys = [stalledKey, ...(queueOpen ? [queueKey] : [])];
    writeFileSync(sidecarsOf(path).state, JSON.stringify({ openKeys }));
    const report = { ready: [], rulingNeeded: [{ repo, number: 5, head, reason: 'parked' }] };
    const settings = { enabled: { value: true }, intervalMinutes: { value: 2 }, path: { value: path }, allowPrimary: { value: true } };
    const result = await runOnce({ exec: async () => JSON.stringify(report), settings,
      env: { WE_PR_STALL_SWEEP_MODE: 'shadow', WE_PR_STALL_SWEEP_DIGEST: 'true' }, liveGate: false, log: () => {} });
    expect(result.lines).toEqual([]);
    expect(result.openKeys).toEqual(openKeys);
    expect(JSON.parse(readFileSync(sidecarsOf(path).state, 'utf8')).openKeys).toEqual(openKeys);
    expect(replay({ path })).toEqual([]);
  });
});
