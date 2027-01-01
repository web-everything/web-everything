// Seats whose answer decides nothing are off, and a later round reads only the repair.
import { describe, it, expect, afterEach, vi } from 'vitest';
import {
  reviewPrOperation, codexAdvisoryFromEnv, correctnessAdvisoryFromEnv, reviewSeatOptionsForRun,
  defaultCodexAdvisoryProbationCheck, defaultCorrectnessAdvisorySeatCheck, defaultSimplicitySeatCheck,
} from '../review-pr.mjs';
import { reviewSeatRoutes } from '../review-dispatch.mjs';
import { settingsFromRoutingPolicy } from '../../lib/review-seat-provider.mjs';
import { DEFAULT_ROUTING_POLICY, resolveOperationRoute } from '../../lib/dispatch-routing-policy.mjs';
import { REVIEW_SEAT_PROVIDERS } from '../../lib/dispatch-routing-providers.mjs';
import { resolveTimingPolicy } from '../../lib/review-timing-settings.mjs';
import { rereviewMode } from '../../lib/review-timing.mjs';

const ENV = 'WE_REVIEW_SEAT_ROUTING_CORRECTNESS';
const before = process.env[ENV];
afterEach(() => { if (before === undefined) delete process.env[ENV]; else process.env[ENV] = before; });

describe('added seats are off and the red team is not', () => {
  it('no added seat is routed with every provider available', () => {
    const { routes, skipped } = reviewSeatRoutes({
      env: {}, routingPolicy: DEFAULT_ROUTING_POLICY, operatorKeys: [], aiRouting: undefined,
      providerAvailable: (provider, seat) => !DEFAULT_ROUTING_POLICY.operations[`review-seat:${seat}`]?.disabledProviders?.includes(provider),
    });
    expect(routes).toEqual([]);
    expect(skipped.map((s) => s.key).sort()).toEqual(['claim-accuracy', 'extra-juror:correctness', 'standards-conformance']);
  });
  it('the red team keeps every provider it had', () => {
    const entry = DEFAULT_ROUTING_POLICY.operations['review-seat:red-team'];
    expect(entry.disabledProviders).toBeUndefined();
    expect(resolveOperationRoute({ operation: 'review-seat', taskType: 'red-team', available: [...REVIEW_SEAT_PROVIDERS], policy: DEFAULT_ROUTING_POLICY })).toBeNull();
  });
});

describe('advisory seats are off by the committed settings', () => {
  it('neither Codex advisory seat is asked for, and the env var still seats one', () => {
    expect(codexAdvisoryFromEnv({})).toBe(false);
    expect(correctnessAdvisoryFromEnv({})).toBe(false);
    expect(codexAdvisoryFromEnv({ REVIEW_PR_CODEX_ADVISORY: '1' })).toBe(true);
    expect(correctnessAdvisoryFromEnv({ REVIEW_PR_CODEX_CORRECTNESS_ADVISORY: '1' })).toBe(true);
  });
  describe.each([
    ['codexSimplicity', defaultSimplicitySeatCheck, codexAdvisoryFromEnv],
    ['codexCorrectness', defaultCorrectnessAdvisorySeatCheck, correctnessAdvisoryFromEnv],
  ])('%s', (key, seatCheck, fromEnv) => {
    const other = key === 'codexSimplicity' ? 'codexCorrectness' : 'codexSimplicity';
    // The other seat says the opposite, so a check that reads the wrong key is seen.
    const settings = (mode) => ({ env: {}, platform: {}, readFile: () => JSON.stringify({ advisorySeats: { [key]: mode, [other]: mode === 'on' ? 'off' : 'on' } }) });
    it.each([['on', true], ['off', false]])('%s decides without the registry', (mode, seated) => {
      const probation = vi.fn(() => !seated);
      expect(fromEnv({}, { isOnProbation: () => seatCheck({ settings: settings(mode), probation }) })).toBe(seated);
      expect(probation).not.toHaveBeenCalled();
    });
    it.each([true, false])('probation asks the registry and takes its answer: %s', (answer) => {
      const probation = vi.fn(() => answer);
      expect(fromEnv({}, { isOnProbation: () => seatCheck({ settings: settings('probation'), probation }) })).toBe(answer);
      expect(probation).toHaveBeenCalledTimes(1);
    });
    it('probation asks the real registry when nothing is injected', () => {
      expect(seatCheck({ settings: settings('probation') })).toBe(defaultCodexAdvisoryProbationCheck());
      expect(defaultCodexAdvisoryProbationCheck()).toBe(true);
    });
  });
  it('the agy correctness seat is not seated', () => {
    const settings = settingsFromRoutingPolicy(DEFAULT_ROUTING_POLICY, { aiRouting: undefined, operatorKeys: [] });
    expect(settings.agyCorrectnessAdvisory).toBe(false);
  });
});

const CLEAN = { findings: [], summary: 'read it, nothing to report' };
const CLAUDE_BUILT = 'fix\n\nCo-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>';
function build(commitMessages, options = {}) {
  process.env[ENV] = 'B';
  const readPr = ({ pr, repo }) => ({
    state: 'OPEN', priorRounds: 0, headRefName: 'lane/x', body: '', clearerId: 'reviewer-session', createdAt: '2026-12-31T00:00:00Z',
    commitMessages,
    detail: { pr, repo, title: 't', url: 'u', reviewClass: 'x', disposition: 'park', labels: [], humanRequired: false, escalationReason: '', advisoryComment: '', humanComment: '', files: [] },
    net: { base: 'b', rev: 'a'.repeat(40), revSha: 'a'.repeat(40), scored: true, paths: ['src/a.mjs'] },
    diff: { text: 'diff --git a/src/a.mjs b/src/a.mjs\n+x\n', scored: true },
  });
  const declaration = reviewPrOperation({ readPr, ...options });
  const step = (name) => declaration.steps.find((s) => s.name === name).step;
  const read = step('read').fn({ input: { pr: 7, repo: 'o/n', lens: 'correctness' } });
  const request = (name, r = read) => step(name).request({ input: { lens: 'correctness' }, findings: { read: r } });
  const reduce = (answers = {}) => {
    const findings = { read };
    for (const name of read.seatSteps) findings[name] = read.standDownSeats?.includes(name) ? request(name).skipSpawn.answer : CLEAN;
    return step('reduce').fn({ input: { lens: 'correctness' }, findings: { ...findings, ...answers } });
  };
  return { declaration, read, request, reduce };
}

describe('the minimum of one non-Claude seat', () => {
  it('is met by a Codex correctness seat that answered: the floor advisory seat spawns nothing and has no row', () => {
    const run = build(CLAUDE_BUILT);
    expect(run.request('judge').providerName).toBe('codex');
    expect(run.request('judgeAdvisory').skipSpawn.answer.findings).toEqual([]);
    const result = run.reduce();
    expect(result.nonClaudeSeatShortfall).toBeNull();
    expect(result.lenses).toEqual(['correctness', 'security']);
  });
  it('is not met when the Codex correctness answer came from Claude: the run stays open', () => {
    const run = build(CLAUDE_BUILT);
    expect(() => run.reduce({ judge: { ...CLEAN, seatProvider: { provider: 'claude' } } })).toThrow(/blocked-on-infra.*0\/1/);
  });
  it('a juror cannot stand its own seat down from its answer', () => {
    const run = build('');
    expect(() => run.reduce({ judgeAdvisory: { ...CLEAN, notSeated: true, skipped: { reason: 'x' } } })).toThrow(/blocked-on-infra/);
  });
  it('a Claude correctness seat keeps the floor advisory seat, as before', () => {
    const run = build('');
    expect(run.request('judge').providerName).toBeUndefined();
    expect(run.request('judgeAdvisory').skipSpawn).toBeUndefined();
    expect(run.reduce().nonClaudeSeats).toBe(1);
  });
  it('a minimum of two still spawns one advisory seat beside the Codex correctness seat', () => {
    const run = build(CLAUDE_BUILT, { minNonClaudeSeats: 2 });
    expect(run.request('judgeAdvisory').skipSpawn).toBeUndefined();
    expect(run.request('judgeCorrectnessAdvisory').skipSpawn).toBeDefined();
    expect(run.reduce().nonClaudeSeatShortfall).toBeNull();
  });
  it('a seat somebody asked for runs', () => {
    const run = build(CLAUDE_BUILT, { codexAdvisory: true });
    expect(run.request('judgeAdvisory').skipSpawn).toBeUndefined();
  });
  it.each([
    ['simplicity', { codexAdvisory: true }, 'judgeAdvisory', 'judgeCorrectnessAdvisory'],
    ['correctness', { correctnessAdvisory: true }, 'judgeCorrectnessAdvisory', 'judgeAdvisory'],
  ])('a %s seat somebody asked for runs under a minimum of two as well, and the run completes', (_lens, asked, runs, standsDown) => {
    const run = build(CLAUDE_BUILT, { ...asked, minNonClaudeSeats: 2 });
    expect(run.request(runs).skipSpawn).toBeUndefined();
    expect(run.request(standsDown).skipSpawn).toBeDefined();
    expect(run.reduce().nonClaudeSeatShortfall).toBeNull();
  });
});

describe('a run started with the old seats is resumed after the change', () => {
  it('keeps its saved roster, spawns those seats and finishes', () => {
    const old = build('', { codexAdvisory: true, correctnessAdvisory: true });
    const saved = { ...old.read };
    delete saved.standDownSeats;
    saved.correctnessVendor = 'codex';
    const options = reviewSeatOptionsForRun({ findings: { read: saved }, pending: { step: 'judgeAdvisory' } }, null,
      { codexAdvisory: false, correctnessAdvisory: false, antigravityReview: false });
    const resumed = build(CLAUDE_BUILT, options);
    const names = resumed.declaration.steps.map((s) => s.name);
    expect(names).toEqual(expect.arrayContaining(['judgeAdvisory', 'judgeCorrectnessAdvisory']));
    expect(resumed.request('judgeAdvisory', saved).skipSpawn).toBeUndefined();
    const reduce = resumed.declaration.steps.find((s) => s.name === 'reduce').step;
    const result = reduce.fn({ input: { lens: 'correctness' }, findings: {
      read: saved, judge: CLEAN, judgeSecurity: CLEAN, judgeAdvisory: CLEAN, judgeCorrectnessAdvisory: CLEAN } });
    expect(result.verdict).toBe('accept');
  });
});

describe('a later round reads only the repair', () => {
  it('the committed sizes are 1500 lines and 40 files', () => {
    const policy = resolveTimingPolicy({ env: {}, platformReview: {}, platformFix: {}, log: () => {} }).review;
    expect([policy.deltaMaxLines, policy.deltaMaxFiles]).toEqual([1500, 40]);
    const of = (lines, files) => rereviewMode({ priorHead: 'a', head: 'b', lines, files, policy });
    expect(of(1500, 40)).toBe('delta');
    expect(of(1501, 40)).toBe('full');
    expect(of(1500, 41)).toBe('full');
  });
});
