import { afterAll, describe, expect, it, vi } from 'vitest';
import fixture from './fixtures/pr-7690-review-hold.json';

// No production dependency can read checkout/host state or launch a command, even at import time.
const sandbox = await vi.hoisted(async () => {
  const fs = await vi.importActual('node:fs');
  const os = (await vi.importActual('node:os')).default;
  const { join } = await vi.importActual('node:path');
  // Exercise initialization without TMPDIR while keeping all scratch IO in the runner's owned temp root.
  const fixtureBase = os.tmpdir();
  const savedTmpdir = process.env.TMPDIR;
  let tmpdirCalls = 0, withoutTmpdir = false, root;
  const tmpdirProbe = vi.spyOn(os, 'tmpdir').mockImplementation(() => {
    tmpdirCalls++;
    withoutTmpdir = process.env.TMPDIR === undefined;
    return fixtureBase;
  });
  try {
    delete process.env.TMPDIR;
    root = fs.mkdtempSync(join(os.tmpdir(), 'review-hold-owner-'));
  } finally {
    tmpdirProbe.mockRestore();
    if (savedTmpdir === undefined) delete process.env.TMPDIR;
    else process.env.TMPDIR = savedTmpdir;
  }
  // Immutable module data is copied to the fixture; production readers never reach the checkout.
  const moduleData = [
    ['review-policy.contract.json', (await vi.importActual('../../lib/review-policy.contract.json')).default],
    ['dispatch-routing-policy.json', (await vi.importActual('../../lib/dispatch-routing-policy.json')).default],
    ['card-batch-policy.json', (await vi.importActual('../../lib/card-batch-policy.json')).default],
    ['swept-repos.json', (await vi.importActual('../../lib/swept-repos.json')).default],
    ['provider-capacity.json', (await vi.importActual('../../settings/provider-capacity.json')).default],
    ['coroner-postmortem.json', (await vi.importActual('../../settings/coroner-postmortem.json')).default],
    ['review-precedents.seeds.json', (await vi.importActual('../../review-precedents.seeds.json')).default],
    ['worker-result.v1.json', (await vi.importActual('../../../schemas/worker-result.v1.json')).default],
  ];
  for (const [name, data] of moduleData) fs.writeFileSync(join(root, name), JSON.stringify(data));
  const command = vi.fn(() => { throw new Error('unexpected external command in owner-text test'); });
  return { fs, root, command, moduleNames: moduleData.map(([name]) => name),
    portability: { tmpdirCalls, withoutTmpdir } };
});
vi.mock('node:child_process', async original => ({
  ...await original(), execFileSync: sandbox.command, execSync: sandbox.command,
  spawn: sandbox.command, spawnSync: sandbox.command, exec: sandbox.command, execFile: sandbox.command,
}));
vi.mock('node:fs', async original => {
  const fs = await original();
  const guarded = name => (path, ...args) => {
    const moduleName = sandbox.moduleNames.find(n => String(path).endsWith(`/${n}`));
    if (name === 'readFileSync' && moduleName) return fs.readFileSync(`${sandbox.root}/${moduleName}`, ...args);
    // Unused seat-assessment definitions hash these bytes at import; no source scan is needed here.
    if (name === 'readFileSync' && ['gate-config.mjs', 'merge-queue-affected.mjs', 'test-selection.mjs',
      'review-escalation.mjs', 'dispatch-thresholds.mjs', 'settings-files.mjs', 'seat-assessment.mjs']
      .some(n => String(path).endsWith(`/${n}`))) return Buffer.from('// fixture digest input\n');
    if (String(path) === sandbox.root || String(path).startsWith(`${sandbox.root}/`)) return fs[name](path, ...args);
    if (name === 'existsSync') return false;
    if (name === 'realpathSync') return String(path);
    throw Object.assign(new Error(`fixture-only filesystem: ${name}`), { code: 'ENOENT' });
  };
  const io = Object.fromEntries(['readFileSync', 'existsSync', 'statSync', 'lstatSync', 'readdirSync',
    'realpathSync', 'writeFileSync', 'appendFileSync', 'mkdirSync'].map(name => [name, guarded(name)]));
  io.realpathSync.native = io.realpathSync;
  return { ...fs, ...io, default: { ...fs, ...io } };
});
vi.mock('node:os', async original => {
  const os = await original();
  const io = { homedir: () => sandbox.root, hostname: () => 'fixture-host',
    userInfo: () => ({ username: 'fixture', homedir: sandbox.root, uid: 1, gid: 1, shell: '/bin/fixture' }) };
  return { ...os, ...io, default: { ...os, ...io } };
});

const cwd = vi.spyOn(process, 'cwd').mockReturnValue(sandbox.root);
const { planReconcile, reviewHoldOwner } = await import('../reconcile-core.mjs');
const { evaluateStuck } = await import('../pass-daemons/stuck-rules.mjs');
const { explainPendingNotDispatched } = await import('../../../skills-src/conveyor/review-daemon.mjs');
cwd.mockRestore();
const fixturePath = `${sandbox.root}/pr.json`;
sandbox.fs.writeFileSync(fixturePath, JSON.stringify(fixture));
const fx = JSON.parse(sandbox.fs.readFileSync(fixturePath, 'utf8'));
afterAll(() => sandbox.fs.rmSync(sandbox.root, { recursive: true, force: true }));

const humanWhy = "held gates merge-gate wait on a person's review clear; the review daemon never accepts review:human";
const ranClause = '; its advisory review already ran on this head';
const carveWhy = "held gates merge-gate are not CI-healed; this PR carries advisory:changes, so the advisory-fix rules decide the next step (see this PR's next plan line)";
const cases = [
  { id: 'human-current', pr: fx.pr, setting: 'on' },
  { id: 'human-no-advisory-off', pr: { ...fx.pr, comments: [] }, setting: 'off' },
  { id: 'human-no-advisory-on', pr: { ...fx.pr, comments: [] }, setting: 'on' },
  { id: 'carve-finding', pr: { ...fx.pr, ...fx.phase1 }, setting: 'on' },
  { id: 'carve-no-findings', pr: { ...fx.pr, ...fx.phase1, comments: [] }, setting: 'on' },
  ...['review:pending', 'review:changes', 'review:held-mechanical'].map(label => ({
    id: label, pr: { ...fx.pr, labels: [{ name: label }], comments: [] }, setting: 'off',
  })),
  { id: 'human-advisory-refused', pr: { ...fx.pr, comments: [], rowsComplete: false }, setting: 'on' },
];
const run = ({ pr, setting, options = {} }) => {
  const cwd = vi.spyOn(process, 'cwd').mockReturnValue(sandbox.root);
  try {
    return planReconcile({ repo: 'we', prs: [structuredClone(pr)], agents: [], now: Date.parse(fx.observedAt),
      requiredChecks: ['test', 'smoke', 'daemon-soak', 'soak-replay-gate', 'merge-gate'],
      reviewTiming: { startAfter: 'ci-green' }, fixTiming: { joinCiAndReview: false },
      advisoryReviewOnHumanHandoff: setting,
      ...options,
      shadowDeps: { mode: 'off', appendLine: () => {}, readLocals: () => ({}) } });
  } finally { cwd.mockRestore(); }
};
const held = plan => plan.refusals.find(r => r.kind === 'review-hold-red');
const withoutOwnerText = plan => ({ dispatch: plan.dispatch, refusals: plan.refusals.map(row => {
  if (row.kind !== 'review-hold-red') return row;
  const { owner, why, ...rest } = row;
  return rest;
}) });

// Captured from origin/main@aed60e245fea33cba6acf5f33fbd7298f7bc19a5 before implementation.
const BASELINES = {
  "human-current": {
    "dispatch": [],
    "refusals": [
      {
        "prNumber": 7690,
        "headRefName": "lane/7690-review-hold",
        "headRefOid": "f7f23a4e4f4f64a391a44249b3776057a3451dab",
        "baseRefName": "main",
        "baseRefSha": null,
        "transcriptMtimeMs": null,
        "body": null,
        "requiredCheckCompletedAt": null,
        "aheadByOnMain": null,
        "requiredCheckName": null,
        "systemFixLanded": false,
        "prContainsMainGreenSha": null,
        "mergeBaseCheckRuns": null,
        "mainFixedSignature": null,
        "mergeBaseRunConclusion": null,
        "files": null,
        "kind": "review-hold-red",
        "phase": "needs-human",
        "check": "red",
        "labels": [
          "review:human",
          "advisory:accepted",
          "red-team:pending",
          "review-round:1",
          "size:over-cap"
        ]
      }
    ]
  },
  "human-no-advisory-off": {
    "dispatch": [],
    "refusals": [
      {
        "prNumber": 7690,
        "headRefName": "lane/7690-review-hold",
        "headRefOid": "f7f23a4e4f4f64a391a44249b3776057a3451dab",
        "baseRefName": "main",
        "baseRefSha": null,
        "transcriptMtimeMs": null,
        "body": null,
        "requiredCheckCompletedAt": null,
        "aheadByOnMain": null,
        "requiredCheckName": null,
        "systemFixLanded": false,
        "prContainsMainGreenSha": null,
        "mergeBaseCheckRuns": null,
        "mainFixedSignature": null,
        "mergeBaseRunConclusion": null,
        "files": null,
        "kind": "review-hold-red",
        "phase": "needs-human",
        "check": "red",
        "labels": [
          "review:human",
          "advisory:accepted",
          "red-team:pending",
          "review-round:1",
          "size:over-cap"
        ]
      }
    ]
  },
  "human-no-advisory-on": {
    "dispatch": [
      {
        "prNumber": 7690,
        "headRefName": "lane/7690-review-hold",
        "headRefOid": "f7f23a4e4f4f64a391a44249b3776057a3451dab",
        "baseRefName": "main",
        "baseRefSha": null,
        "transcriptMtimeMs": null,
        "body": null,
        "requiredCheckCompletedAt": null,
        "aheadByOnMain": null,
        "requiredCheckName": null,
        "systemFixLanded": false,
        "prContainsMainGreenSha": null,
        "mergeBaseCheckRuns": null,
        "mainFixedSignature": null,
        "mergeBaseRunConclusion": null,
        "files": null,
        "phase": "needs-human",
        "check": "red",
        "labels": [
          "review:human",
          "advisory:accepted",
          "red-team:pending",
          "review-round:1",
          "size:over-cap"
        ],
        "kind": "review",
        "findings": 0,
        "humanHandoffAdvisory": true,
        "advisoryReview": {
          "head": "f7f23a4e4f4f64a391a44249b3776057a3451dab",
          "reason": "review-hold",
          "ciWaived": true
        },
        "why": "review holds handed this head to review, so one advisory AI review supplies its verdict; it never accepts a review:human PR"
      }
    ],
    "refusals": [
      {
        "prNumber": 7690,
        "headRefName": "lane/7690-review-hold",
        "headRefOid": "f7f23a4e4f4f64a391a44249b3776057a3451dab",
        "baseRefName": "main",
        "baseRefSha": null,
        "transcriptMtimeMs": null,
        "body": null,
        "requiredCheckCompletedAt": null,
        "aheadByOnMain": null,
        "requiredCheckName": null,
        "systemFixLanded": false,
        "prContainsMainGreenSha": null,
        "mergeBaseCheckRuns": null,
        "mainFixedSignature": null,
        "mergeBaseRunConclusion": null,
        "files": null,
        "kind": "review-hold-red",
        "phase": "needs-human",
        "check": "red",
        "labels": [
          "review:human",
          "advisory:accepted",
          "red-team:pending",
          "review-round:1",
          "size:over-cap"
        ]
      }
    ]
  },
  "carve-finding": {
    "dispatch": [
      {
        "prNumber": 7690,
        "headRefName": "lane/7690-review-hold",
        "headRefOid": "6f7615952c42ca42a2c1ac416735d502b18f15bd",
        "baseRefName": "main",
        "baseRefSha": null,
        "transcriptMtimeMs": null,
        "body": null,
        "requiredCheckCompletedAt": null,
        "aheadByOnMain": null,
        "requiredCheckName": null,
        "systemFixLanded": false,
        "prContainsMainGreenSha": null,
        "mergeBaseCheckRuns": null,
        "mainFixedSignature": null,
        "mergeBaseRunConclusion": null,
        "files": null,
        "phase": "needs-human",
        "check": "red",
        "labels": [
          "review:human",
          "advisory:changes"
        ],
        "kind": "fix",
        "mode": "advisory-fix",
        "findings": 1,
        "attempts": 0,
        "cap": 3,
        "why": "carries an admitted advisory:changes finding, 0 of 3 advisory-fix attempts are spent, and nothing live is working it — the fixer addresses the advisory finding only, never review:human, never a verdict",
        "waitingSince": "2026-11-30T15:00:00.000Z"
      }
    ],
    "refusals": [
      {
        "prNumber": 7690,
        "headRefName": "lane/7690-review-hold",
        "headRefOid": "6f7615952c42ca42a2c1ac416735d502b18f15bd",
        "baseRefName": "main",
        "baseRefSha": null,
        "transcriptMtimeMs": null,
        "body": null,
        "requiredCheckCompletedAt": null,
        "aheadByOnMain": null,
        "requiredCheckName": null,
        "systemFixLanded": false,
        "prContainsMainGreenSha": null,
        "mergeBaseCheckRuns": null,
        "mainFixedSignature": null,
        "mergeBaseRunConclusion": null,
        "files": null,
        "kind": "review-hold-red",
        "phase": "needs-human",
        "check": "red",
        "labels": [
          "review:human",
          "advisory:changes"
        ]
      }
    ]
  },
  "carve-no-findings": {
    "dispatch": [],
    "refusals": [
      {
        "prNumber": 7690,
        "headRefName": "lane/7690-review-hold",
        "headRefOid": "6f7615952c42ca42a2c1ac416735d502b18f15bd",
        "baseRefName": "main",
        "baseRefSha": null,
        "transcriptMtimeMs": null,
        "body": null,
        "requiredCheckCompletedAt": null,
        "aheadByOnMain": null,
        "requiredCheckName": null,
        "systemFixLanded": false,
        "prContainsMainGreenSha": null,
        "mergeBaseCheckRuns": null,
        "mainFixedSignature": null,
        "mergeBaseRunConclusion": null,
        "files": null,
        "kind": "review-hold-red",
        "phase": "needs-human",
        "check": "red",
        "labels": [
          "review:human",
          "advisory:changes"
        ]
      },
      {
        "prNumber": 7690,
        "headRefName": "lane/7690-review-hold",
        "headRefOid": "6f7615952c42ca42a2c1ac416735d502b18f15bd",
        "baseRefName": "main",
        "baseRefSha": null,
        "transcriptMtimeMs": null,
        "body": null,
        "requiredCheckCompletedAt": null,
        "aheadByOnMain": null,
        "requiredCheckName": null,
        "systemFixLanded": false,
        "prContainsMainGreenSha": null,
        "mergeBaseCheckRuns": null,
        "mainFixedSignature": null,
        "mergeBaseRunConclusion": null,
        "files": null,
        "kind": "no-findings",
        "phase": "needs-human",
        "check": "red",
        "labels": [
          "review:human",
          "advisory:changes"
        ],
        "findings": 0,
        "comments": 0,
        "why": "labelled advisory:changes but no admitted finding is on the thread — refusing to invent one",
        "head": "6f7615952c42ca42a2c1ac416735d502b18f15bd",
        "readAt": "2026-11-30T16:20:00.000Z"
      }
    ]
  },
  "review:pending": {
    "dispatch": [],
    "refusals": [
      {
        "prNumber": 7690,
        "headRefName": "lane/7690-review-hold",
        "headRefOid": "f7f23a4e4f4f64a391a44249b3776057a3451dab",
        "baseRefName": "main",
        "baseRefSha": null,
        "transcriptMtimeMs": null,
        "body": null,
        "requiredCheckCompletedAt": null,
        "aheadByOnMain": null,
        "requiredCheckName": null,
        "systemFixLanded": false,
        "prContainsMainGreenSha": null,
        "mergeBaseCheckRuns": null,
        "mainFixedSignature": null,
        "mergeBaseRunConclusion": null,
        "files": null,
        "kind": "review-hold-red",
        "phase": "ci-red",
        "check": "red",
        "labels": [
          "review:pending"
        ]
      }
    ]
  },
  "review:changes": {
    "dispatch": [],
    "refusals": [
      {
        "prNumber": 7690,
        "headRefName": "lane/7690-review-hold",
        "headRefOid": "f7f23a4e4f4f64a391a44249b3776057a3451dab",
        "baseRefName": "main",
        "baseRefSha": null,
        "transcriptMtimeMs": null,
        "body": null,
        "requiredCheckCompletedAt": null,
        "aheadByOnMain": null,
        "requiredCheckName": null,
        "systemFixLanded": false,
        "prContainsMainGreenSha": null,
        "mergeBaseCheckRuns": null,
        "mainFixedSignature": null,
        "mergeBaseRunConclusion": null,
        "files": null,
        "kind": "no-findings",
        "phase": "bounced",
        "check": "red",
        "labels": [
          "review:changes"
        ],
        "findings": 0,
        "comments": 0,
        "why": "no reviewer finding on this PR — a fix agent would invent work. A review, not a fix, is what an unreviewed PR is owed.",
        "head": "f7f23a4e4f4f64a391a44249b3776057a3451dab",
        "readAt": "2026-11-30T16:20:00.000Z"
      }
    ]
  },
  "review:held-mechanical": {
    "dispatch": [],
    "refusals": [
      {
        "prNumber": 7690,
        "headRefName": "lane/7690-review-hold",
        "headRefOid": "f7f23a4e4f4f64a391a44249b3776057a3451dab",
        "baseRefName": "main",
        "baseRefSha": null,
        "transcriptMtimeMs": null,
        "body": null,
        "requiredCheckCompletedAt": null,
        "aheadByOnMain": null,
        "requiredCheckName": null,
        "systemFixLanded": false,
        "prContainsMainGreenSha": null,
        "mergeBaseCheckRuns": null,
        "mainFixedSignature": null,
        "mergeBaseRunConclusion": null,
        "files": null,
        "kind": "review-hold-red",
        "phase": "ci-red",
        "check": "red",
        "labels": [
          "review:held-mechanical"
        ]
      }
    ]
  },
  "human-advisory-refused": {
    "dispatch": [],
    "refusals": [
      {
        "prNumber": 7690,
        "headRefName": "lane/7690-review-hold",
        "headRefOid": "f7f23a4e4f4f64a391a44249b3776057a3451dab",
        "baseRefName": "main",
        "baseRefSha": null,
        "transcriptMtimeMs": null,
        "body": null,
        "requiredCheckCompletedAt": null,
        "aheadByOnMain": null,
        "requiredCheckName": null,
        "systemFixLanded": false,
        "prContainsMainGreenSha": null,
        "mergeBaseCheckRuns": null,
        "mainFixedSignature": null,
        "mergeBaseRunConclusion": null,
        "files": null,
        "kind": "review-hold-red",
        "phase": "needs-human",
        "check": "red",
        "labels": [
          "review:human",
          "advisory:accepted",
          "red-team:pending",
          "review-round:1",
          "size:over-cap"
        ],
        "reviewRefusal": {
          "kind": "review-ci",
          "ci": {
            "allowed": false,
            "headSha": "f7f23a4e4f4f64a391a44249b3776057a3451dab",
            "reason": "rows-incomplete",
            "affected": [],
            "unknown": true
          },
          "why": "rows-incomplete: "
        }
      }
    ]
  }
};

const stuckPr = { number: fx.pr.number, headSha: fx.pr.headRefOid, labels: fx.pr.labels.map(l => l.name) };
const evaluate = (review, fix) => evaluateStuck({ now: fx.observedAt, prs: [stuckPr], claims: [],
  logs: { review: review.map(line => ({ at: fx.observedAt, line })),
    fix: fix.map(line => ({ at: fx.observedAt, line })) } });
const daemonLines = plan => {
  const [pending] = explainPendingNotDispatched({ prs: [fx.pr], plan });
  const row = held(plan);
  return {
    review: `review-daemon: web-everything/web-everything#${pending.prNumber} ${pending.labels.join('+')}, no review dispatched — ${pending.reasons.join('; ')}`,
    fix: `reconcile-refused ${row.kind} web-everything/web-everything#${row.prNumber} — ${row.why}`,
  };
};

describe('review-held gate owner diagnostics (#7690)', () => {
  it('initializes its fixture through os.tmpdir() with TMPDIR unset', () => {
    expect(sandbox.portability).toEqual({ tmpdirCalls: 1, withoutTmpdir: true });
    expect(sandbox.fs.statSync(sandbox.root).isDirectory()).toBe(true);
  });
  it("a review:human held gate names the person's clear, not the review daemon (#7690)", () => {
    const plan = run(cases[0]);
    expect(held(plan)).toMatchObject({ owner: 'human', why: humanWhy + ranClause });
    expect(plan.dispatch).toEqual([]);
  });
  it('row 2 claims an advisory only when one ran on this head', () => {
    for (const c of cases.slice(1, 3)) {
      const plan = run(c);
      expect(held(plan)).toMatchObject({ owner: 'human', why: humanWhy });
      expect(plan.dispatch).toEqual(BASELINES[c.id].dispatch);
    }
  });
  it('unknown, stale, malformed or untrusted advisory evidence makes no advisory claim', () => {
    const note = fx.pr.comments[0];
    const commentSets = [null, [], [null], [{ ...note, author: { login: 'untrusted' } }],
      [{ ...note, body: note.body.replaceAll(fx.pr.headRefOid, fx.phase1.headRefOid) }],
      [{ ...note, body: '**Advisory outcome:** `accept`\nno pinned basis' }]];
    for (const comments of commentSets) {
      expect(held(run({ pr: { ...fx.pr, comments }, setting: 'off' })))
        .toMatchObject({ owner: 'human', why: humanWhy });
    }
  });
  it('keeps the complete folded review refusal when advisory dispatch is held', () => {
    const plan = run(cases.at(-1));
    expect(held(plan)).toMatchObject({ owner: 'human', why: humanWhy,
      reviewRefusal: { kind: 'review-ci' } });
    expect(withoutOwnerText(plan)).toEqual(BASELINES['human-advisory-refused']);
  });
  it('the carve-out names the advisory-fix rules, not a fix', () => {
    for (const c of cases.slice(3, 5)) {
      const plan = run(c);
      expect(held(plan)).toMatchObject({ owner: 'advisory-rules', why: carveWhy });
      expect(withoutOwnerText(plan)).toEqual(BASELINES[c.id]);
      if (c.id === 'carve-finding') expect(plan.dispatch).toMatchObject([{ kind: 'fix', mode: 'advisory-fix' }]);
      else expect(plan.refusals.some(r => r.kind === 'no-findings')).toBe(true);
    }
  });
  it("other hold labels keep today's text", () => {
    for (const c of cases.slice(5, 8)) {
      expect(reviewHoldOwner({ labels: c.pr.labels.map(l => l.name), carve: false,
        heldGates: ['merge-gate'], advisoryRan: false }))
        .toEqual({ owner: 'review', why: 'review daemon owns held gates: merge-gate' });
      // A pure review:changes bounce never enters this held-gate branch; preserve its no-findings refusal.
      const plan = run(c);
      if (c.id === 'review:changes') expect(plan.refusals.map(r => r.kind)).toEqual(['no-findings']);
      else expect(held(plan)).toMatchObject({ owner: 'review', why: 'review daemon owns held gates: merge-gate' });
    }
  });
  it('owner text never changes what is dispatched', () => {
    for (const c of cases) expect(withoutOwnerText(run(c)), c.id).toEqual(BASELINES[c.id]);
  });
  it('the stuck evaluator does not read the new text as a clear', () => {
    for (const why of [humanWhy, humanWhy + ranClause, carveWhy, 'review daemon owns held gates: merge-gate']) {
      const review = `review-daemon: web-everything/web-everything#7690 review:human, no review dispatched — review-hold-red: ${why}`;
      const fix = `reconcile-refused review-hold-red web-everything/web-everything#7690 — ${why}`;
      expect(evaluate([review], [fix]).filter(r => r.rule === 'R-d')).toEqual([]);
      const boundReview = `${review} head=${fx.pr.headRefOid}`, boundFix = `${fix} head=${fx.pr.headRefOid}`;
      expect(evaluate([boundReview], [boundFix]).filter(r => r.rule === 'R-d')).toEqual([]);
      const clear = `review-daemon: web-everything/web-everything#7690 clear-human head=${fx.pr.headRefOid}`;
      expect(evaluate([boundReview, clear], [boundFix]).filter(r => r.rule === 'R-d')).toHaveLength(1);
    }
  });
  it('integration: both daemon lines and the stuck evaluator carry the owner text', () => {
    const lines = daemonLines(run(cases[0]));
    expect(lines.review).toContain(humanWhy + ranClause);
    expect(lines.fix).toContain(humanWhy + ranClause);
    const records = evaluate([lines.review], [lines.fix]);
    expect(records.filter(r => r.rule === 'R-d')).toEqual([]);
    console.info('fixture integration evidence:', JSON.stringify({ ...lines, stuck: records }));
  });
  it('does not launch gh, git, process probes or launchctl', () => {
    expect(sandbox.command).not.toHaveBeenCalled();
  });
});
