// @vitest-environment node
// A repository that is merged directly: what the whole drain pass asks the red team right before its own merge.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { prestagePorts } from '../../__tests__/fixtures/merge-ai-prs-fake-ports.mjs';
import { runInProcess } from '../../__tests__/fixtures/merge-ai-prs-cli-harness.mjs';
import { createPrestageWorld } from '../../__tests__/fixtures/merge-ai-prs-prestage-world.mjs';
import { renderRedTeamComment } from '../../operations/review-extra-seats.mjs';
import { directMergeRedTeamGate, directMergeRedTeamHold } from '../direct-merge-red-team.mjs';
import { liveResultGateState, redTeamGateMarker, redTeamMarker } from '../red-team-gate.mjs';
import { buildClearedHumanMarker, buildReviewedShaMarker } from '../review-escalation.mjs';
import { OUR_ACCOUNTS } from '../github-app-identity.mjs';
import { gqlAccount } from './helpers/our-account-facts.mjs';

vi.mock('node:child_process', async () => (await import('../../__tests__/fixtures/merge-ai-prs-cli-harness.mjs')).childProcessMock);
const stored = vi.hoisted(() => ({ evidence: null, asked: 0, mixed: false, reviewAfterMerge: false }));
// Synthetic sibling repositories use the same fake git/gh ports as the local repository.
// No real repository metadata is created or mutated by this fixture.
vi.mock('../sibling-clone-provision.mjs', async (original) => {
  const actual = await original();
  const statuses = (cwd) => ['frontierui', 'plateau-app'].map((name) => ({ name, dir: join(cwd, '..', name), present: true, reason: null }));
  return { ...actual,
    siblingCloneStatus: (options = {}) => stored.mixed ? statuses(options.cwd ?? process.cwd()) : actual.siblingCloneStatus(options),
    provisionMissingSiblingClones: (options) => stored.mixed ? { provisioned: [], failed: [] } : actual.provisionMissingSiblingClones(options),
  };
});
vi.mock('../settings-files.mjs', async (original) => {
  const actual = await original();
  return { ...actual, readDeclaredSettingsStrict: (options) => {
    const read = actual.readDeclaredSettingsStrict(options);
    return stored.reviewAfterMerge ? { ...read, settings: { ...read.settings, mergeGate: { reviewAfterMerge: 'on' } } } : read;
  } };
});
vi.mock('../drain-red-team-evidence.mjs', async (original) => ({ ...await original(),
  readDrainRedTeamEvidence: () => {
    stored.asked += 1;
    if (stored.evidence instanceof Error) throw stored.evidence;
    return stored.evidence;
  } }));
vi.setConfig({ testTimeout: 120_000 });

const WE = 'web-everything/web-everything';
const FUI = 'frontier-ui/frontierui';
const sha = 'a'.repeat(40), implSha = 'd'.repeat(40);
const NONE = { loopPayload: null, inFlight: false, scheduled: false, recorded: false };
const SENSITIVE = 'could-let-somebody-in: yes';
const AT = '2026-10-21T17:07:55Z';
const bot = (body, createdAt = AT) => ({ author: { login: 'web-everything', ...gqlAccount('web-everything') }, createdAt, body });
const human = (body, createdAt) => ({ author: { login: 'chalbert', ...gqlAccount('chalbert') }, createdAt, body });
const result = (pr, head = sha, findings = []) => bot(renderRedTeamComment({ pr, rev: head, findings, provider: 'codex', model: 'm',
  recheckStatus: 'ok', foldedVerdict: findings.length ? 'changes' : 'accept' }));
const BREAK = [{ summary: 'break', category: 'edge-case', impactIfUnfixed: 'broken', file: 'scripts/x.mjs', line: 1, confirmedByRecheck: true }];
/** A confirmed break that a person has since ruled on: the round-cap gate and then the operator's clearance. */
const ruled = (pr) => {
  const found = result(pr, sha, BREAK);
  const id = liveResultGateState([found], pr, sha).resultId;
  return [found,
    bot(`${redTeamGateMarker(pr, sha, 'round-cap', id)}\n**Red-team gate** (setting \`redTeam.confirmedBreaks\`) on head \`${sha.slice(0, 12)}\`:\n- 1 confirmed break(s) NOT sent back: cap (#1).`, '2026-10-21T17:12:20Z'),
    human(['✅ review — `review:human` cleared via the sanctioned path', '', 'Cleared by chalbert via `review-set-label.mjs --to=clear-human` (gate-self).', '',
      buildReviewedShaMarker(sha), buildClearedHumanMarker('chalbert')].join('\n'), '2026-10-21T20:00:00Z')];
};
const notOwed = (pr) => [bot(`${redTeamMarker(pr, sha)}\nRed team not required on this head: card-only diff.`)];

/** One drain pass with direct merges. `comments(num)` is each request's thread; `couple` adds an impl half (#42) ahead of its carrier (#43). */
async function pass({ body = SENSITIVE, comments = () => [], recordHead, couple = false, liveLabels,
  mixed = false, wait = 'on', classificationFailure, files, changedFiles = 1, liveHead } = {}) {
  const merged = [], labelled = [];
  stored.mixed = mixed;
  const ports = { ...prestagePorts, node: () => ({ status: 0, stdout: '', stderr: '' }),
    git: (args, env, input) => prestagePorts.git(args, mixed && args.some((arg) => arg.endsWith('/frontierui'))
      ? { ...env, PRESTAGE_REPO: FUI, PRESTAGE_PR: join(dirname(env.PRESTAGE_PR), 'impl.json') } : env, input),
    gh: (args, env, input) => {
    const ok = (value) => ({ status: 0, stdout: JSON.stringify(value), stderr: '' });
    if (mixed && args.some((arg) => arg.includes('/contents/.lane-manifest.json')))
      return { status: 0, stdout: '', stderr: '' }; // The impl has no legacy tree manifest.
    const fileRead = args.includes('--slurp') && args.some((arg) => /\/pulls\/\d+\/files/.test(arg));
    const request = /^repos\/[^/]+\/[^/]+\/pulls\/(\d+)$/.exec(args[1] ?? '');
    if ((classificationFailure === 'files' && fileRead) || (classificationFailure === 'request' && args[0] === 'api' && request))
      return { status: 1, stdout: '', stderr: 'isolated classification read failed' };
    if (fileRead && files) return ok([files]);
    if (args[0] === 'api' && request) {
      const head = recordHead ?? (couple && Number(request[1]) !== 43 ? implSha : sha);
      return ok({ user: { type: OUR_ACCOUNTS[0].type, id: OUR_ACCOUNTS[0].id }, head: { sha: head, repo: { full_name: WE } },
        base: { repo: { full_name: WE } }, body, changed_files: changedFiles, labels: [{ name: 'ready-to-merge' }, { name: 'review:accepted' }] });
    }
    if (args[0] === 'pr' && args[1] === 'edit' && args.includes('--add-label')) { labelled.push(args.at(-1)); return ok(''); }
    if (args[0] === 'pr' && args[1] === 'merge') { merged.push(Number(args[2])); return ok(''); }
    if (mixed) {
      const slug = args[args.indexOf('--repo') + 1];
      const fui = slug === FUI || args.some((arg) => arg.includes(`repos/${FUI}/`) || arg === 'owner=frontier-ui'
        || arg.includes('repository(owner:"frontier-ui"'));
      if (fui) env = { ...env, PRESTAGE_REPO: FUI, PRESTAGE_PR: join(dirname(env.PRESTAGE_PR), 'impl.json') };
    }
    const response = prestagePorts.gh(args, env, input);
    if ((liveLabels !== undefined || liveHead !== undefined) && args[0] === 'pr' && args[1] === 'view'
      && args.includes('headRefOid,labels,reviews')) {
      return ok({ ...JSON.parse(response.stdout), ...(liveLabels !== undefined ? { labels: liveLabels } : {}),
        ...(liveHead !== undefined ? { headRefOid: liveHead } : {}) });
    }
    return response;
  } };
  let out;
  await createPrestageWorld((argv, options) => runInProcess(argv, { ...options, ports }))(async ({ pr, run, dir }) => {
    writeFileSync(join(dir, 'settings.json'), JSON.stringify({ mergeDelivery: { strategy: mixed ? 'github-merge-queue' : 'drain-direct' } }));
    pr.mergeStateStatus = 'CLEAN';
    const accepted = pr.comments;
    pr.comments = [...accepted, ...comments(42)];
    pr.statusCheckRollup[0] = { name: 'test', status: 'COMPLETED', conclusion: 'SUCCESS', head_sha: sha };
    if (couple) {
      const carrier = { ...structuredClone(pr), number: 43, id: 'PR_CARRIER', headRefName: 'lane/carrier' };
      carrier.body += '\n<!-- lane-manifest:begin -->\n```json\n' + JSON.stringify({ item: 'xabc123',
        repos: [{ repo: 'we', ref: 'lane/carrier' }, { repo: 'fui', ref: 'lane/readme' }], blockedBy: [], stackParents: [] }) + '\n```\n<!-- lane-manifest:end -->';
      pr.headRefOid = implSha;
      pr.commits = [{ ...pr.commits[0], oid: implSha }];
      pr.statusCheckRollup[0] = { ...pr.statusCheckRollup[0], head_sha: implSha };
      carrier.comments = [...accepted, ...comments(43)];
      // The impl half was accepted on its own head.
      pr.comments = [{ ...accepted[0], body: buildReviewedShaMarker(implSha) }, ...comments(42)];
      pr.peers = [carrier];
      if (mixed) {
        writeFileSync(join(dir, 'impl.json'), JSON.stringify({ ...pr, peers: [] }));
        Object.assign(pr, carrier, { peers: [] });
      }
    }
    const next = await run(false, { mainOnlyEnv: { WE_DRAIN_WAIT_FOR_RED_TEAM_BEFORE_ENQUEUE: wait === 'default' ? undefined : wait },
      ...(mixed ? { thisRepo: false, args: [`--repos=${WE},${FUI}`] } : {}) });
    out = { ...next, merged, labelled };
  }, { slug: WE, overlapYield: couple });
  return out;
}

const heldBy = (out, words) => {
  expect(out.merged, out.stderr).toEqual([]);
  expect(out.report.enqueueOutcomes, out.stderr).toMatchObject([{ num: 42, outcome: 'not-enqueued', kind: 'red-team-pending' }]);
  expect(out.report.enqueueOutcomes[0].reason).toContain(words);
};

beforeEach(() => { stored.evidence = NONE; stored.asked = 0; stored.mixed = false; stored.reviewAfterMerge = false; });

describe('a direct merge of a change that could let somebody in', () => {
  it('holds by default with no wait override', async () => {
    heldBy(await pass({ wait: 'default' }), 'unknown(missing)');
  });

  it('holds with reviewAfterMerge enabled', async () => {
    stored.reviewAfterMerge = true;
    const out = await pass();
    heldBy(out, 'unknown(missing)');
    expect(out.stderr).toContain('change-kind (on)');
  });

  it('merges on the next pass after current-head clearance', async () => {
    heldBy(await pass(), 'unknown(missing)');
    const released = await pass({ comments: (pr) => [result(pr)] });
    expect(released.merged, released.stderr).toEqual([42]);
  });

  it('holds for an incomplete file list', async () => {
    heldBy(await pass({ body: 'Update the readme.', changedFiles: 2 }), 'file list missing or cut off');
  });

  it('classifies a guarded previous filename conservatively', async () => {
    heldBy(await pass({ body: 'Update the readme.', files: [{ filename: 'README.md', previous_filename: '.github/guard.yml' }] }), '.github/guard.yml');
  });

  it('holds when the live head changes', async () => {
    heldBy(await pass({ liveHead: 'c'.repeat(40), comments: (pr) => [result(pr)] }), 'the head changed');
  });

  // Unreadable facts make a request kind B: a clear result on this head still releases it.
  it.each(['files', 'request'])('requires current-head clearance when the classification %s read fails', async (classificationFailure) => {
    heldBy(await pass({ body: 'Update the readme.', classificationFailure }), 'request facts unreadable');
    const cleared = await pass({ body: 'Update the readme.', classificationFailure, comments: (pr) => [result(pr)] });
    expect(cleared.merged, cleared.stderr).toEqual([42]);
  });

  it('is held while there is no red-team result', async () => {
    const out = await pass();
    heldBy(out, 'unknown(missing)');
    expect(out.labelled).toEqual([]);
  });

  it('is held while the red team is running', async () => {
    stored.evidence = { ...NONE, inFlight: true, scheduled: true };
    heldBy(await pass(), 'no recorded result');
  });

  it('is held on an open confirmed break', async () => {
    heldBy(await pass({ comments: (pr) => [result(pr, sha, BREAK)] }), 'requiring send-back');
  });

  it.each(['red-team:blocked', 'red-team:pending', 'review:changes', 'review:human', 'review:pending'])(
    'holds a live %s label despite current-head clearance', async (label) => {
      heldBy(await pass({ comments: (pr) => [result(pr)],
        liveLabels: ['ready-to-merge', 'review:accepted', label].map((name) => ({ name })) }), `state is ${label}`);
    });

  it('holds when ready-to-merge was removed despite current-head clearance', async () => {
    heldBy(await pass({ comments: (pr) => [result(pr)], liveLabels: [{ name: 'review:accepted' }] }), 'ready-to-merge was removed');
  });

  it.each([[null], [{}], [[null]], [[{ name: 7 }]], [['ready-to-merge', {}]]])(
    'holds when live labels are unreadable (%j) despite current-head clearance', async (liveLabels) => {
      heldBy(await pass({ comments: (pr) => [result(pr)], liveLabels }), 'live labels could not be read');
    });

  it('retries a pending label hold after current-head labels are reconciled', async () => {
    const comments = (pr) => [result(pr)];
    const held = await pass({ comments, liveLabels: ['ready-to-merge', 'review:accepted', 'red-team:pending'] });
    heldBy(held, 'state is red-team:pending');
    expect(held.report.enqueueOutcomes[0].reason).toContain('reconcile the labels for this head before retrying');
    const released = await pass({ comments, liveLabels: ['ready-to-merge', 'review:accepted', 'red-team:clear'] });
    expect(released.merged, released.stderr).toEqual([42]);
  });

  it.each([
    ['is unknown', { ok: false, reason: 'scan-capped' }, 'evidence unknown'],
    ['cannot be read', new Error('damaged status file'), 'evidence unreadable'],
  ])('is held when the run evidence %s', async (_, evidence, words) => {
    stored.evidence = evidence;
    heldBy(await pass(), words);
  });

  it('is held when the request is on another head than the one pinned', async () => {
    heldBy(await pass({ recordHead: 'c'.repeat(40), comments: (pr) => [result(pr)] }), 'the head changed');
  });

  it('is not released by a result for another head', async () => {
    heldBy(await pass({ comments: (pr) => [result(pr, 'b'.repeat(40))] }), 'unknown(missing)');
  });

  it.each([
    ['a result without a break', (pr) => [result(pr)]],
    ['a break a person has ruled on', ruled],
    ['a record that none is owed', notOwed],
  ])('merges with %s', async (_, comments) => {
    const out = await pass({ comments });
    expect(out.merged, out.stderr).toEqual([42]);
  });
});

describe('a direct merge of a plain change', () => {
  it('merges without the question', async () => {
    stored.evidence = { ...NONE, inFlight: true, scheduled: true };
    const out = await pass({ body: 'Update the readme.' });
    expect(out.merged, out.stderr).toEqual([42]);
    expect(stored.asked).toBe(0);
  });

  it.each(['red-team:blocked', 'red-team:pending', 'review:changes'])('is held by a live %s label, and merges once it is gone', async (label) => {
    const names = (...more) => ['ready-to-merge', 'review:accepted', ...more].map((name) => ({ name }));
    heldBy(await pass({ body: 'Update the readme.', liveLabels: names(label) }), 'reconcile the labels');
    const released = await pass({ body: 'Update the readme.', liveLabels: names() });
    expect(released.merged, released.stderr).toEqual([42]);
    expect(stored.asked).toBe(0);
  });
});

describe('two requests held together', () => {
  it('holds a direct half when its queued carrier lacks clearance', async () => {
    const out = await pass({ couple: true, mixed: true, comments: (pr) => pr === 42 ? [result(pr, implSha)] : [] });
    expect(out.merged, out.stderr).toEqual([]);
    expect(out.calls.filter((args) => args.some((arg) => arg.includes('enqueuePullRequest'))), out.stderr).toEqual([]);
    expect(out.report.enqueueOutcomes, out.stderr).toEqual(expect.arrayContaining([
      expect.objectContaining({ num: 42, kind: 'red-team-pending', reason: expect.stringContaining('#43:') }),
    ]));
  });

  it('merges the direct half and enqueues its cleared carrier', async () => {
    const out = await pass({ couple: true, mixed: true, comments: (pr) => [result(pr, pr === 43 ? sha : implSha)] });
    expect(out.merged, out.stderr).toEqual([42]);
    expect(out.report.enqueueOutcomes, out.stderr).toEqual(expect.arrayContaining([
      expect.objectContaining({ num: 43, outcome: 'enqueued' }),
    ]));
  });

  it('holds the mixed couple when only the queued carrier has clearance', async () => {
    const out = await pass({ couple: true, mixed: true, comments: (pr) => pr === 43 ? [result(pr)] : [] });
    expect(out.merged, out.stderr).toEqual([]);
    expect(out.calls.filter((args) => args.some((arg) => arg.includes('enqueuePullRequest'))), out.stderr).toEqual([]);
    expect(out.report.enqueueOutcomes, out.stderr).toEqual(expect.arrayContaining([
      expect.objectContaining({ num: 42, kind: 'red-team-pending', reason: expect.stringContaining('#42:') }),
    ]));
  });

  it('both merge when both have a result', async () => {
    const out = await pass({ couple: true, comments: (pr) => [result(pr, pr === 43 ? sha : implSha)] });
    expect(out.merged, out.stderr).toEqual([42, 43]);
  });

  it.each([[42], [43]])('neither merges while #%s has none', async (missing) => {
    const out = await pass({ couple: true, comments: (pr) => (pr === missing ? [] : [result(pr, pr === 43 ? sha : implSha)]) });
    expect(out.merged, out.stderr).toEqual([]);
  });
});

describe('the wait switch', () => {
  it('reads no facts or evidence when disabled', () => {
    const gh = vi.fn(() => { throw new Error('unexpected request read'); });
    const readEvidence = vi.fn(() => { throw new Error('unexpected evidence read'); });
    const readStanding = vi.fn(() => { throw new Error('unexpected standing read'); });
    expect(directMergeRedTeamHold({ slug: WE, num: 42, headSha: sha,
      env: { WE_DRAIN_WAIT_FOR_RED_TEAM_BEFORE_ENQUEUE: 'off' }, gh, readEvidence, readStanding })).toBeNull();
    expect(gh).not.toHaveBeenCalled();
    expect(readEvidence).not.toHaveBeenCalled();
    expect(readStanding).not.toHaveBeenCalled();
  });
});

describe('a head nobody reviews', () => {
  const gh = ({ labels, edits }) => (args) => {
    if (args[1] === 'edit') { edits.push(args); return ''; }
    if (args[1] === 'view') return JSON.stringify({ headRefOid: sha, labels: labels.map((name) => ({ name })), reviews: [] });
    if (args.includes('--slurp')) return JSON.stringify([[{ filename: 'package.json' }]]);
    if (args.includes('graphql')) return JSON.stringify({ data: { repository: { pullRequest: { comments: { totalCount: 0 } } } } });
    if (/\/comments/.test(args.join(' '))) return '';
    return JSON.stringify({ user: {}, head: { sha }, body: '', changed_files: 1, labels: [] });
  };
  const ask = (labels, evidence = NONE) => {
    const edits = [];
    const reason = directMergeRedTeamHold({ slug: WE, num: 7, headSha: sha, env: {}, gh: gh({ labels, edits }),
      readEvidence: () => evidence, readStanding: () => null, readSafety: () => ({ value: { waitForRedTeamBeforeEnqueue: true } }) });
    return { reason, edits };
  };

  it('is handed to review, which the red team starts from', () => {
    const { reason, edits } = ask(['ready-to-merge']);
    expect(reason).toContain('review:pending was added');
    expect(edits).toEqual([['pr', 'edit', '7', '--repo', WE, '--add-label', 'review:pending']]);
  });

  it.each([['has a review label', ['ready-to-merge', 'review:accepted'], NONE], ['has a run under way', ['ready-to-merge'], { ...NONE, inFlight: true, scheduled: true }]])(
    'is left alone when it %s', (_, labels, evidence) => {
      const { reason, edits } = ask(labels, evidence);
      expect(reason).toBeTruthy();
      expect(edits).toEqual([]);
    });
});

describe('a failed read is said without the error text', () => {
  const leaks = [
    ['a quoted value with blanks', 'token="made up secret value"', 'made up'],
    ['a lowercase variable name', 'gh_token=madeupvalue123abc', 'madeupvalue'],
    ['a value over several lines', 'password: madeup\nsecondmadeupline', 'madeup'],
    ['a value cut short', 'Bearer ghp_madeUpCut', 'madeUp'],
  ];
  const fail = (text) => () => { throw new Error(text); };
  const safety = () => ({ value: { waitForRedTeamBeforeEnqueue: true } });
  const facts = (args) => {
    if (args[1] === 'edit') return '';
    if (args[1] === 'view') return JSON.stringify({ headRefOid: sha, labels: [{ name: 'ready-to-merge' }], reviews: [] });
    if (args.includes('--slurp')) return JSON.stringify([[{ filename: 'package.json' }]]);
    if (args.includes('graphql')) return JSON.stringify({ data: { repository: { pullRequest: { comments: { totalCount: 0 } } } } });
    if (/\/comments/.test(args.join(' '))) return '';
    return JSON.stringify({ user: {}, head: { sha }, body: '', changed_files: 1, labels: [] });
  };

  it.each(leaks)('keeps %s out of the reason and the log', (_, text, secret) => {
    const lines = [];
    const ask = (over) => directMergeRedTeamHold({ slug: WE, num: 7, headSha: sha, env: {}, gh: facts,
      readEvidence: () => NONE, readStanding: () => null, readSafety: safety, log: (line) => lines.push(line), ...over });
    const said = [
      ask({ gh: fail(text) }),
      ask({ readEvidence: fail(text) }),
      ask({ gh: (args) => (args[1] === 'edit' ? fail(text)() : facts(args)) }),
    ];
    expect(said.every(Boolean)).toBe(true);
    expect(lines).toHaveLength(1);
    expect([...said, ...lines].join('\n')).not.toContain(secret);
  });
});

describe('a repository behind the merge queue', () => {
  it('holds a queued candidate when its direct peer lacks clearance', () => {
    const c = { num: 42, repo: FUI };
    const carrier = { num: 43, repo: WE, listedHeadSha: sha };
    const hold = vi.fn(({ slug }) => slug === WE ? 'no current-head clearance' : null);
    expect(directMergeRedTeamGate({ c, halves: [carrier], headSha: implSha, localSlug: FUI,
      enqueues: (repo) => repo === FUI, env: {}, hold })).toMatchObject({ skipped: 'red-team-pending', reason: `${WE}#43: no current-head clearance` });
    expect(hold.mock.calls.map(([request]) => [request.slug, request.headSha])).toEqual([[FUI, implSha], [WE, sha]]);
  });

  it('leaves a couple with only queued members to queue admission', () => {
    const hold = vi.fn(() => 'held');
    expect(directMergeRedTeamGate({ c: { num: 1, repo: null }, halves: [{ num: 2, repo: null }],
      headSha: sha, localSlug: WE, enqueues: () => true, env: {}, hold })).toBeNull();
    expect(hold).not.toHaveBeenCalled();
  });

  it('is the queue\'s to judge', () => {
    const hold = vi.fn(() => 'held');
    expect(directMergeRedTeamGate({ c: { num: 1, repo: null }, headSha: sha, localSlug: WE, enqueues: () => true, env: {}, hold })).toBeNull();
    expect(hold).not.toHaveBeenCalled();
  });
});
