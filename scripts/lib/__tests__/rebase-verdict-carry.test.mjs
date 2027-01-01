import { gqlAccount } from './helpers/our-account-facts.mjs';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { contributionPatchId, decideRebaseVerdictCarry, buildVerdictCarriedMarker, parseVerdictCarriedMarker, resolveCarryAcrossRebase } from '../rebase-verdict-carry.mjs';
import * as carry from '../rebase-verdict-carry.mjs';
import { redTeamResultBreak } from '../red-team-result-counts.mjs';
import { buildCarryRecordBody } from '../human-clearance-carry.mjs';
import { normalizeDiffFingerprint } from '../review-escalation.mjs';
import { redTeamGateMarker } from '../red-team-gate.mjs';
import { renderRedTeamComment } from '../../operations/review-extra-seats.mjs';
import * as mechanicalCarrySetting from '../human-clearance-mechanical-carry-setting.mjs';
const a = 'a'.repeat(40), b = 'b'.repeat(40), p = 'c'.repeat(40);
const breakPolicy = vi.hoisted(() => ({ unreadable: false }));
vi.mock('../red-team-gate.mjs', async original => {
  const real = await original();
  return { ...real, readConfirmedBreaks: (...args) => {
    if (breakPolicy.unreadable) throw new Error('policy unreadable');
    return real.readConfirmedBreaks(...args);
  } };
});
const by = login => ({ login, ...gqlAccount(login) });
// A result comment is written by the red team app, everything else here by the operator. None was edited.
const unedited = [];
const comment = body => {
  unedited.push(`IC_t${unedited.length}`);
  return { id: unedited.at(-1), author: by(body.includes('<!-- we:red-team-advisory') ? 'web-everything' : 'chalbert'), body };
};
const findCarriableVerdict = input => carry.findCarriableVerdict({ unedited, ...input });
/** A red-team comment as its writer renders it. */
const written = (rev, findings = []) => renderRedTeamComment({ pr: 1, rev, provider: 'codex', model: 'm', findings,
  recheckStatus: 'ok', foldedVerdict: 'accept' });
describe('verdict carry', () => {
  it('validates markers and decisions', () => {
    expect(parseVerdictCarriedMarker(buildVerdictCarriedMarker({ fromSha: a, toSha: b, patchId: p }))).toEqual({ fromSha: a, toSha: b, patchId: p });
    for (const key of ['fromSha', 'toSha', 'patchId']) expect(() => buildVerdictCarriedMarker({ fromSha: a, toSha: b, patchId: p, [key]: 'bad' })).toThrow();
    expect(parseVerdictCarriedMarker('bad')).toBeNull();
    const facts = { setting: 'on', prior: { sha: a }, priorPatchId: p, headPatchId: p };
    expect(decideRebaseVerdictCarry(facts).carry).toBe(true);
    for (const change of [{ setting: 'off' }, { prior: null }, { priorPatchId: null }, { headPatchId: null }, { headPatchId: a }]) expect(decideRebaseVerdictCarry({ ...facts, ...change }).carry).toBe(false);
  });
  it('trusts authors and refuses superseding holds', () => {
    const accept = comment(`<!-- reviewed-sha: ${a} -->`);
    expect(findCarriableVerdict({ comments: [accept], headSha: b })).toBeNull();
    expect(findCarriableVerdict({ comments: [accept], headSha: a })).toBeNull();
    expect(findCarriableVerdict({ comments: [{ ...accept, author: { login: 'stranger' } }], headSha: b })).toBeNull();
    for (const body of ['🔁 review — changes requested', '<!-- drain-park-reason -->\nnew policy park', 'review paused: revoke']) expect(findCarriableVerdict({ comments: [accept, comment(body)], headSha: b })).toBeNull();
    const gate = comment(`<!-- we:red-team-gate pr=1 rev=${a} outcome=card-queued -->`);
    expect(findCarriableVerdict({ comments: [accept, gate], headSha: b, pr: 1 }).gateOutcomes).toEqual(['card-queued']);
    for (const outcome of ['sent-back', 'round-cap']) {
      expect(findCarriableVerdict({ comments: [accept, comment(`<!-- we:red-team-gate pr=1 rev=${a} outcome=${outcome} -->`)], headSha: b, pr: 1 })).toBeNull();
    }
    const carried = comment(buildVerdictCarriedMarker({ fromSha: b, toSha: a, patchId: p }));
    expect(findCarriableVerdict({ comments: [accept, gate, carried], headSha: b })?.sha).toBe(a);
    const advisoryBody = written(a);
    const combined = comment(`${buildVerdictCarriedMarker({ fromSha: b, toSha: a, patchId: p })}\n${advisoryBody}`);
    expect(findCarriableVerdict({ comments: [accept, combined], headSha: b })?.advisoryBody).toBe(advisoryBody);
  });
  it('never leaves a recorded break behind on the old head', () => {
    const accept = comment(`<!-- reviewed-sha: ${a} -->`);
    const found = summary => ({ summary, category: 'edge-case', impactIfUnfixed: 'broken', file: 'scripts/x.mjs', line: 3, confirmedByRecheck: true });
    const broke = comment(written(a, [found('one')])), other = comment(written(a, [found('two')])), clean = comment(written(a));
    const find = (before, after = []) => findCarriableVerdict({ comments: [...before, accept, ...after], headSha: b, pr: 1 });
    // After the acceptance a break already counts as a hold; before it (the head was accepted again) it did not.
    expect(find([], [broke, clean])).toBeNull();
    expect(find([broke], [clean])).toBeNull();
    expect(find([broke, clean])).toBeNull();
    expect(find([broke, other])).toBeNull();
    expect(find([], [clean])?.advisoryBody).toBe(clean.body);
    expect(find([comment(written(b, [found('one')]))], [clean])?.advisoryBody).toBe(clean.body);
  });
  it('never leaves behind a result with a finding line that cannot be read', () => {
    const clean = comment(written(a));
    const garbled = comment(`${clean.body.split('\n')[0]}\n\n 1. [confirmed] x`);
    const refused = comments => carry.redTeamResultsToCarry({ comments, pr: 1, sha: a, unedited }).refused;
    expect(refused([garbled, clean])).toBe(true);
    expect(refused([clean])).toBe(false);
  });
  it('a finding that is not confirmed holds when the policy sends it back, but is no break from any account', () => {
    const envs = [{ WE_RED_TEAM_CONFIRMED_BREAKS: 'unconfirmed=send-back' }];
    const found = confirmed => ({ findings: [{ summary: 'one', category: 'edge-case', impactIfUnfixed: 'broken', confirmed }] });
    expect(redTeamResultBreak(found(false), { envs })).toEqual({ sendsBack: false, holds: true });
    expect(redTeamResultBreak(found(true), { envs })).toEqual({ sendsBack: true, holds: true });
    expect(redTeamResultBreak(found(false))).toEqual({ sendsBack: false, holds: false });
  });
  it('refuses a clean result after a break on the old head that was ruled on', () => {
    const accept = comment(`<!-- reviewed-sha: ${a} -->`), clean = comment(written(a));
    const broke = comment(written(a, [{ summary: 'one', category: 'edge-case', impactIfUnfixed: 'broken', file: 'scripts/x.mjs', line: 3, confirmedByRecheck: true }]));
    const find = comments => findCarriableVerdict({ comments, headSha: b, pr: 1 });
    // A ruling and a card are for the head they name. The control: the same thread without the break carries.
    for (const outcome of ['ruled-accept', 'operator-card']) {
      const released = comment(redTeamGateMarker(1, a, outcome, 'one'));
      expect(find([broke, released, accept, clean]), outcome).toBeNull();
      expect(find([released, accept, clean])?.advisoryBody, outcome).toBe(clean.body);
    }
  });
  it('refuses on any edited result of the old head, also an older one', () => {
    const accept = comment(`<!-- reviewed-sha: ${a} -->`);
    // A break edited to read clean, then an unedited clean one.
    const older = comment(written(a)), newest = comment(written(a));
    const find = ids => findCarriableVerdict({ comments: [accept, older, newest], headSha: b, pr: 1, unedited: ids });
    expect(find([older.id, newest.id])?.advisoryBody).toBe(newest.body);
    expect(find([newest.id])).toBeNull();
  });
  it('counts an unreadable policy as a break on the old head', () => {
    const accept = comment(`<!-- reviewed-sha: ${a} -->`), older = comment(written(a));
    const clean = comment(renderRedTeamComment({ pr: 1, rev: a, provider: 'codex', model: 'another', findings: [],
      recheckStatus: 'ok', foldedVerdict: 'accept' }));
    const find = () => findCarriableVerdict({ comments: [accept, older, clean], headSha: b, pr: 1 });
    expect(find()?.advisoryBody).toBe(clean.body);
    breakPolicy.unreadable = true;
    try { expect(find()).toBeNull(); } finally { breakPolicy.unreadable = false; }
  });
  it('carries only a result the merge queue would count', () => {
    const from = (login, body) => ({ id: 'IC_result', author: by(login), body });
    const app = body => from('web-everything', body), worker = body => from('plateau-worker', body);
    const accept = comment(`<!-- reviewed-sha: ${a} -->`), clean = written(a);
    const find = (result, ids = ['IC_result']) => findCarriableVerdict({ comments: [accept, result], headSha: b, pr: 1, unedited: ids });
    expect(find(app(clean))?.advisoryBody).toBe(clean);
    // A break edited into "clean" reads as clean; only the edit history tells.
    expect(find(app(clean), [])).toBeNull();
    expect(find(app(clean), null)).toBeNull();
    expect(find(worker(clean))).toBeNull();
    expect(find(from('chalbert', clean))).toBeNull();
    // A break counts whoever of ours wrote it, and goes with the carry.
    const broke = written(a, [{ summary: 'one', category: 'edge-case', impactIfUnfixed: 'broken', file: 'scripts/x.mjs', line: 3, confirmedByRecheck: true }]);
    expect(findCarriableVerdict({ comments: [from('chalbert', broke), accept], headSha: b, pr: 1, unedited: ['IC_result'] })?.advisoryBody).toBe(broke);
    // With the red team on its own app, today's app is just another of ours.
    expect(findCarriableVerdict({ comments: [accept, app(clean)], headSha: b, pr: 1, unedited: ['IC_result'], redTeamAccount: 340758665 })).toBeNull();
  });
  it('requires a trusted completed red-team record for the accepted PR and head', () => {
    const accept = comment(`<!-- reviewed-sha: ${a} -->`);
    for (const record of [null,
      comment(`<!-- we:red-team-gate pr=2 rev=${a} outcome=card-queued -->`),
      comment(`<!-- we:red-team-gate pr=1 rev=${b} outcome=card-queued -->`),
      comment(`<!-- we:red-team-advisory pr=2 rev=${a} -->`),
      comment(`<!-- we:red-team-advisory pr=1 rev=${b} -->`),
      { author: { login: 'stranger' }, body: `<!-- we:red-team-advisory pr=1 rev=${a} -->` },
    ]) {
      expect(findCarriableVerdict({ comments: [record, accept].filter(Boolean), headSha: b, pr: 1 }), record?.body).toBeNull();
    }
    for (const body of [`<!-- we:red-team-gate pr=1 rev=${a} outcome=card-queued -->`,
      written(a)]) {
      expect(findCarriableVerdict({ comments: [accept, comment(body)], headSha: b, pr: 1 })?.sha).toBe(a);
    }
  });
  it('drops only trusted same-sha provenance and preserves later holds', () => {
    const accept = comment(`<!-- reviewed-sha: ${a} -->`);
    const carry = buildVerdictCarriedMarker({ fromSha: b, toSha: a, patchId: p });
    const gate = (sha, outcome) => `<!-- we:red-team-gate pr=1 rev=${sha} outcome=${outcome} -->`;
    // Another head's record stays the bare marker: it is no provenance for this head.
    const advisory = (sha, finding = null) => (sha === a ? written(sha, finding ? [finding] : []) : `<!-- we:red-team-advisory pr=1 rev=${sha} -->\n`);
    const broken = { confirmedByRecheck: true, category: 'correctness', impactIfUnfixed: 'broken', summary: 'Breaks approval' };
    const find = c => findCarriableVerdict({ comments: [accept, comment(gate(a, 'card-queued')), c], headSha: b, pr: 1 });
    for (const body of [carry, `${gate(a, 'card-queued')}\n${carry}\nReview verdict carried across an identical contribution.\n${advisory(a)}`, gate(a, 'card-queued'), advisory(a), advisory(a, { confirmedByRecheck: true, category: 'quality', impactIfUnfixed: 'degraded', summary: 'Cosmetic' }), advisory(a, { confirmedByRecheck: false, category: 'correctness', impactIfUnfixed: 'broken', summary: 'Unproven', filesRead: ['a.mjs'], recheckOutcome: 'not confirmed' })]) {
      expect(find(comment(body))?.sha, body).toBe(a);
      expect(find({ ...comment(body), author: { login: 'stranger' } }), body).toBeNull();
    }
    for (const body of [gate(b, 'card-queued'), gate(a, 'sent-back'), gate(a, 'round-cap'), advisory(b), advisory(a, broken), `${carry}\n${advisory(a, broken)}`, `${gate(a, 'sent-back')}\n${carry}`, `${carry}\n🔁 review — changes requested`, `review paused: revoke\n${carry}`, `${carry}\nunknown hold`, `unknown hold\n${carry}`, 'unknown hold']) {
      expect(find(comment(body)), body).toBeNull();
    }
    expect(find({ ...comment('unknown hold'), author: { login: 'stranger' } })).toBeNull();
    for (const marker of [gate(a, 'card-queued'), carry, advisory(a),
      `${gate(a, 'card-queued')}\n${carry}\nReview verdict carried across an identical contribution.\n${advisory(a)}`]) {
      for (const sep of ['\n', '\r\n', '\r', '\u2028', '\u2029']) {
        for (const body of [`unknown hold${sep}${marker}`, `${marker}${sep}unknown hold`]) {
          expect(find(comment(body)), body).toBeNull();
        }
      }
    }
  });
  it('recognizes producer-rendered provenance and preserves text outside it', async () => {
    const { renderRedTeamComment } = await import('../../operations/review-extra-seats.mjs');
    const { buildGateComment } = await import('../../operations/red-team-gate-apply.mjs');
    const accept = comment(`<!-- reviewed-sha: ${a} -->`);
    const gate = buildGateComment({ pr: 1, head: a, outcome: 'card-queued',
      plan: { sendBack: [], card: [{ index: 1 }], advisory: [{ index: 2 }] }, cardResult: { ok: true, session: 'red-team-card' } });
    const advisory = findings => renderRedTeamComment({ pr: 1, rev: a, provider: 'claude', model: 'test',
      findings, recheckStatus: 'complete', foldedVerdict: 'accept' });
    const find = body => findCarriableVerdict({ comments: [accept, comment(body)], headSha: b, pr: 1 });
    for (const body of [gate, advisory([]), advisory([{ confirmedByRecheck: true, category: 'quality',
      impactIfUnfixed: 'degraded', summary: 'Cosmetic', failure_scenario: 'Visible text', recheckReason: 'Confirmed' }])]) {
      expect(find(body)?.sha, body).toBe(a);
      expect(find(`unknown hold\n${body}`)).toBeNull();
      expect(find(`${body}\nunknown hold`)).toBeNull();
    }
    expect(find(gate.replace(':\n', ': unknown hold\n'))).toBeNull();
  });
  it('settings cascade falls back on invalid values', () => {
    const readFile = () => '{"carryAcrossRebase":"on"}';
    expect(resolveCarryAcrossRebase({ env: {}, readFile }).value).toBe('on');
    expect(resolveCarryAcrossRebase({ env: { WE_REVIEW_CARRY_ACROSS_REBASE: 'off' }, readFile }).source).toBe('env');
    expect(resolveCarryAcrossRebase({ env: { WE_REVIEW_CARRY_ACROSS_REBASE: 'bad' }, readFile }).source).toBe('settings');
    expect(resolveCarryAcrossRebase({ env: {}, readFile: () => '{}' }).value).toBe('off');
  });
  it('fetches a missing commit once, rechecks it, and refuses any later git error', () => {
    const calls = []; let readable = false;
    const exec = (file, args) => {
      calls.push(args);
      if (args[0] === 'cat-file' && args[2] === `${a}^{commit}` && !readable) throw Error('missing');
      if (args[0] === 'fetch') { readable = true; return ''; }
      if (args[0] === 'merge-base') return b;
      if (args[0] === 'diff') return 'patch';
      if (args[0] === 'patch-id') return `${p} ${a}`;
      return '';
    };
    expect(contributionPatchId({ exec, sha: a })).toBe(p);
    expect(calls.filter(args => args[0] === 'fetch')).toEqual([['fetch', '--no-tags', '-q', 'origin', a]]);
    expect(calls.filter(args => args[0] === 'cat-file' && args[2] === `${a}^{commit}`)).toHaveLength(2);
    expect(contributionPatchId({ exec: (f, args) => { if (args[0] === 'diff') throw Error('read'); return exec(f, args); }, sha: a })).toBeNull();
  });
  it('compares real merges, changed lines and whitespace-sensitive YAML; fails closed', () => {
    const root = mkdtempSync(join(tmpdir(), 'verdict-carry-'));
    const exec = (f, args, opts) => execFileSync(f, args, { ...opts, cwd: root });
    const git = (...args) => String(exec('git', args, { encoding: 'utf8' })).trim();
    try {
      git('init', '-b', 'main'); git('config', 'user.email', 'test@example.com'); git('config', 'user.name', 'Test');
      writeFileSync(join(root, 'workflow.yml'), 'steps:\n  - run: echo old\n'); git('add', '.'); git('commit', '-m', 'base');
      git('checkout', '-b', 'lane'); writeFileSync(join(root, 'workflow.yml'), 'steps:\n  - run: echo new\n'); git('commit', '-am', 'contribution'); const A = git('rev-parse', 'HEAD');
      git('checkout', 'main'); writeFileSync(join(root, 'other'), 'main advances'); git('add', '.'); git('commit', '-m', 'main'); git('update-ref', 'refs/remotes/origin/main', 'HEAD');
      git('checkout', 'lane'); git('merge', '--no-edit', 'main'); const B = git('rev-parse', 'HEAD');
      const patch = sha => contributionPatchId({ exec, sha });
      expect(patch(A)).toMatch(/^[a-f0-9]{40}$/); expect(patch(A)).toBe(patch(B));
      writeFileSync(join(root, 'workflow.yml'), 'steps:\n    - run: echo new\n'); git('commit', '-am', 'whitespace'); expect(patch('HEAD')).not.toBe(patch(A));
      writeFileSync(join(root, 'workflow.yml'), 'steps:\n  - run: echo changed\n'); git('commit', '-am', 'change'); expect(patch('HEAD')).not.toBe(patch(A));
      git('reset', '--hard', B);
      writeFileSync(join(root, '.lane-manifest.json'), '{"transient":true}'); git('add', '.'); git('commit', '-m', 'manifest'); expect(patch('HEAD')).toBe(patch(A));
      expect(contributionPatchId({ exec: () => { throw Error(); }, sha: a })).toBeNull();
    } finally { rmSync(root, { recursive: true, force: true }); }
  });
});


describe('cleared-head red-team carry (#7675)', () => {
  let mechanicalSetting;
  beforeEach(() => {
    vi.stubEnv('WE_HUMAN_CLEARANCE_MECHANICAL_CARRY', 'refuse');
    mechanicalSetting = vi.spyOn(mechanicalCarrySetting, 'resolveMechanicalCarrySetting').mockReturnValue({ value: 'refuse', source: 'fixture' });
  });
  afterEach(() => { mechanicalSetting.mockRestore(); vi.unstubAllEnvs(); });
  const diff = 'diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -1 +1 @@\n-old\n+new\n';
  const fingerprint = normalizeDiffFingerprint(diff);
  const accept = sha => comment(`<!-- reviewed-sha: ${sha} -->`);
  const clear = sha => ({ ...comment(`<!-- reviewed-sha: ${sha} -->\n<!-- reviewed-diff: ${fingerprint} -->\n<!-- cleared-human: chalbert -->`), id: `IC_clear_${sha}` });
  const advisory = (rev = a, findings = []) => renderRedTeamComment({ pr: 1, rev, provider: 'codex', model: 'fixture', findings,
    recheckStatus: 'complete', foldedVerdict: 'accept', findingClasses: {} });
  const thread = () => [accept(a), { ...comment(advisory()), id: 'IC_advisory' }, clear(a),
    { ...comment(buildCarryRecordBody({ fromSha: a, toSha: b, fingerprint, actor: 'chalbert', headDiffText: diff,
      sourceId: `IC_clear_${a}` })), id: 'IC_carrier', author: { login: 'web-everything', ...gqlAccount('web-everything') } }];
  const find = comments => carry.findClearedHeadCarriableVerdict({ comments, headSha: b, pr: 1, unedited: [...unedited, 'IC_advisory', 'IC_carrier'] });
  const envelope = () => [buildVerdictCarriedMarker({ fromSha: a, toSha: b, patchId: p }),
    'Review verdict carried across an identical contribution.', advisory().replace(`rev=${a}`, `rev=${b}`)].join('\n');
  it.each(['carrier latest', 'lapse then re-clear', 'direct re-clear'])('F1: %s selects the direct source advisory', order => {
    const comments = thread();
    if (order === 'lapse then re-clear') comments.push(comment('<!-- drain-park-reason -->\nhuman clearance lapsed'), clear(b));
    if (order === 'direct re-clear') comments.splice(3, 1, clear(b));
    expect(findCarriableVerdict({ comments, headSha: b, pr: 1 })).toBeNull();
    expect(find(comments)).toMatchObject({ carry: true, prior: { sha: a, advisoryBody: advisory() } });
  });
  const negatives = [
    ['carrier diff mismatch', cs => { cs[3].body = cs[3].body.replaceAll(fingerprint, 'e'.repeat(64)); }],
    ['later invalid carrier', cs => { cs.push({ ...cs[3], id: 'IC_bad', body: cs[3].body.replaceAll(fingerprint, 'e'.repeat(64)) }); }],
    ['later plain accept on H', cs => cs.push(accept(b))],
    ['another head after first H', cs => cs.push(accept(p), clear(b))],
    ['ambiguous heads within one acceptance', cs => { cs[3].body += `\n<!-- reviewed-sha: ${p} --><!-- reviewed-sha: ${b} -->`; }],
    ...[true, false].map(confirmed => [`source finding confirmed=${confirmed}`, cs => { cs[1].body = advisory(a, [{
      confirmedByRecheck: confirmed, category: 'correctness', impactIfUnfixed: 'broken', summary: 'break', filesRead: ['x'],
    }]); }]),
    ['source policy clear', cs => { cs[1].body = `<!-- we:red-team-advisory pr=1 rev=${a} -->\n\nRed team not required on this head: not owed`; }],
    ...['sent-back', 'round-cap', 'card-queued', 'two records'].map(outcome => [`source gate ${outcome}`, cs => {
      const outcomes = outcome === 'two records' ? ['no-send-back', 'card-queued'] : [outcome];
      cs.splice(2, 0, ...outcomes.map(x => comment(redTeamGateMarker(1, a, x))));
    }]),
    ['chained source', cs => { cs[1].body = `${buildVerdictCarriedMarker({ fromSha: p, toSha: a, patchId: p })}\nReview verdict carried across an identical contribution.\n${advisory()}`; }],
    ['untrusted source', cs => { cs[1].author = { login: 'stranger' }; }],
    ['malformed source', cs => { cs[1].body = `<!-- we:red-team-advisory pr=1 rev=${a} -->`; }],
    ['source shaped line', cs => { cs[1].body += '\n1. [confirmed] malformed'; }],
    ['absent source', cs => cs.splice(1, 1)],
    ['newer source result', cs => cs.push(comment(advisory().replace('codex/fixture', 'codex/new')))],
    ['byte-identical later source', cs => cs.push({ ...cs[1], id: 'IC_duplicate' })],
    ['result already on H', cs => cs.push(comment(advisory(b)))],
    ['later verdict', cs => cs.push(comment('🔁 review — changes requested'))],
    ['later hold', cs => cs.push({ author: { login: 'someone' }, body: 'Do not merge' })],
    ['source accept superseded', cs => cs.splice(3, 0, comment('🔁 review — changes requested'))],
  ];
  it.each(negatives)('F2 refuses %s with a reason', (_name, mutate) => {
    const comments = thread(); mutate(comments);
    expect(find(comments)).toEqual({ carry: false, reason: expect.any(String) });
  });
  it('F2 permits a sole no-send-back gate, and refuses unreadable input', () => {
    const comments = thread(); comments.splice(2, 0, comment(redTeamGateMarker(1, a, 'no-send-back')));
    expect(find(comments).carry).toBe(true);
    for (const input of [undefined, null, {}, []]) expect(find(input).carry).toBe(false);
  });
  it('F3 prechecks the real acceptance, clearance and publishability readers', () => {
    const facts = { comments: thread(), reviews: [], pr: 1, headSha: b, fromSha: a, body: envelope() };
    expect(carry.clearedHeadCarryPrecheck(facts)).toBe(true);
    expect(carry.clearedHeadCarryPrecheck({ ...facts, body: `${redTeamGateMarker(1, b, 'no-send-back')}\n${facts.body}` })).toBe(false);
    expect(carry.clearedHeadCarryPrecheck({ ...facts, comments: [...facts.comments, comment('review paused: hold')] })).toBe(false);
    expect(carry.clearedHeadCarryPrecheck({ ...facts, reviews: [{ state: 'CHANGES_REQUESTED' }] })).toBe(false);
  });
  it.each(['on', 'off'])('F4 resolves env and settings %s without host reads', value => {
    const readFile = vi.fn(() => JSON.stringify({ carryAcrossClearedHead: value }));
    expect(carry.resolveCarryAcrossClearedHead({ env: {}, readFile })).toEqual({ value, source: 'settings' });
    expect(carry.resolveCarryAcrossClearedHead({ env: { WE_REVIEW_CARRY_ACROSS_CLEARED_HEAD: value }, readFile: () => { throw Error('must not read'); } }))
      .toEqual({ value, source: 'env' });
  });
  it.each(['{}', '{"carryAcrossClearedHead":"invalid"}', 'malformed', null])('F4 defaults off for absent or unreadable settings %s', text => {
    expect(carry.resolveCarryAcrossClearedHead({ env: {}, readFile: () => { if (text === null) throw Error('EACCES'); return text; } }))
      .toEqual({ value: 'off', source: 'default' });
  });
});
