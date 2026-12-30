/**
 * @file scripts/conveyor/__tests__/stand-down.test.mjs
 * @description Pins the durable STAND-DOWN marker (WE #3296) — the record that tells "a fixer proved the fix
 *   wrong and stood down" apart from "a fixer died".
 *
 *   This is cause 3 of #3296, the sharpest of its six. The fix-agent brief's two escalation exits are CORRECT
 *   behaviour — an agent that cannot safely make a judgment must not guess — and before this file they wrote
 *   NOTHING durable: the PR kept `review:changes`, no comment was posted, and the one-line return went to a
 *   calling session that then exited. On the PR itself the two cases were byte-identical, so any reconciler
 *   reading that PR re-dispatches the refusal forever.
 *
 *   THE MARKER IS THE WHOLE MECHANISM, so it is pinned three ways: the marker line itself (changing it orphans
 *   every existing record), the round trip (what `buildStandDownComment` writes is what `countStandDownComments`
 *   reads), and — the half that would otherwise rot — that the BRIEF'S TWO EXITS ACTUALLY CALL IT. A script
 *   nothing invokes is the #3095 defect arriving by a different door, and prose is exactly where that rot is
 *   invisible.
 */
import { gqlAccount } from '../../lib/__tests__/helpers/our-account-facts.mjs';
import { describe, it, expect, vi } from 'vitest';
import { readFileSync, mkdtempSync, writeFileSync, rmSync, mkdirSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { pidIdentity } from '../../lib/pid-alive.mjs';
import {
  standDownHead, standDownLapse, annotateLapsedStandDowns, resolveStandDownLapseOnNewHead,
  STAND_DOWN_MARKER, STAND_DOWN_REASONS, countStandDownComments, buildStandDownComment,
  standDownComments, standDownReason, WATCHER_STAND_DOWN_ACTOR, countTerminalStandDowns,
  SUPERSEDE_STAND_DOWN_MARKER, isStandDownSuperseded, isSelfAuthored, AUTOMATION_LOGINS,
  isLoadOnlyRedStandDown, loadFlakeHolds, flattenTimeoutDetail,
} from '../stand-down.mjs';
import { REARM_COMMENT_MARKER } from '../rearm-review.mjs';
import { CI_HEAL_COMMENT_MARKER } from '../ci-heal-mark.mjs';
import { runStandDownAnswer } from '../stand-down-answer.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const BRIEF = resolve(HERE, '../../../skills-src/conveyor/fix-agent-brief.md');
// Load the raw asset through Vitest: its related-test analyser tries to parse a static .md import as JS.
const { default: briefSource } = await vi.importActual('../../../skills-src/conveyor/fix-agent-brief.md?raw');
const { default: standDownSource } = await vi.importActual('../stand-down.mjs?raw');

// #3383 — every counter now also requires a TRUSTED author (`we:scripts/lib/marker-authorship.mjs`). This is the
// real automation login, confirmed live (`web-everything/web-everything#2578`/`#2602`/`#2607`); fixtures below that
// exercise "a legitimate marker counts" attach it explicitly rather than relying on an implicit default.
const AUTOMATION = { login: 'web-everything', ...gqlAccount('web-everything') };

describe('the marker — single-sourced, and distinct from its two siblings (#3296)', () => {
  it('build and count share ONE marker, so posting and counting can never drift', () => {
    expect(buildStandDownComment().split('\n')[0]).toBe(STAND_DOWN_MARKER);
    expect(countStandDownComments([{ body: buildStandDownComment(), author: AUTOMATION }])).toBe(1);
  });

  it('does NOT cross-count with the re-arm (#2643) or CI-heal (#2666) markers', () => {
    // Three durable counts read the same comment thread. If any two shared a prefix, a burned PR would read as
    // stood down, or a stood-down PR would read as re-armed — and each is a different wrong dispatch.
    const thread = [
      { body: REARM_COMMENT_MARKER, author: AUTOMATION },
      { body: CI_HEAL_COMMENT_MARKER, author: AUTOMATION },
      { body: buildStandDownComment(), author: AUTOMATION },
    ];
    expect(countStandDownComments(thread)).toBe(1);
    expect(STAND_DOWN_MARKER).not.toBe(REARM_COMMENT_MARKER);
    expect(STAND_DOWN_MARKER.startsWith(REARM_COMMENT_MARKER)).toBe(false);
    expect(STAND_DOWN_MARKER.startsWith(CI_HEAL_COMMENT_MARKER)).toBe(false);
  });

  it('counts only a LEADING marker line — a human quoting it in a reply never inflates the count', () => {
    expect(countStandDownComments([{ body: `> ${STAND_DOWN_MARKER}\n\nI'll take it.`, author: AUTOMATION }])).toBe(0);
    expect(countStandDownComments([{ body: `  ${STAND_DOWN_MARKER}\n…`, author: AUTOMATION }])).toBe(1); // leading whitespace is fine
  });

  it('tolerates the shapes `gh` and its callers actually produce', () => {
    expect(countStandDownComments(null)).toBe(0);
    expect(countStandDownComments(undefined)).toBe(0);
    expect(countStandDownComments([])).toBe(0);
    expect(countStandDownComments('not an array')).toBe(0);
    // #3383 — a bare string carries no author at all, so it is a TOLERATED SHAPE (never throws), never a count:
    // real `gh` output is never a bare string, and an untrusted/unknown author must fail closed.
    expect(countStandDownComments([STAND_DOWN_MARKER])).toBe(0);
    expect(countStandDownComments([{ body: null }, {}])).toBe(0);
  });
});

describe('the comment body — a marker, not a burial (#3296)', () => {
  it('names each of the brief\'s real escalation exits', () => {
    for (const [reason, clause] of Object.entries(STAND_DOWN_REASONS)) {
      expect(buildStandDownComment({ reason })).toContain(clause);
    }
  });

  it('an unknown reason still produces a valid, countable record rather than throwing', () => {
    const body = buildStandDownComment({ reason: 'something-new' });
    expect(body.split('\n')[0]).toBe(STAND_DOWN_MARKER);
    expect(countStandDownComments([{ body, author: AUTOMATION }])).toBe(1);
  });

  it('says the loop has stopped AND that a person is the intended exit', () => {
    // `stood-down` is terminal for the RECONCILER, not for a human. If the comment did not say so, the marker
    // would become a way to bury a PR — a worse defect than the one it fixes.
    const body = buildStandDownComment({ reason: 'needs-judgment' });
    expect(body).toMatch(/human is the intended next step/i);
    expect(body).toMatch(/will NOT try this PR again/i);
    expect(body).toMatch(/delete this comment/i);
  });

  it('records that NOTHING was changed on the PR — no label swap, no re-arm, no push', () => {
    const body = buildStandDownComment({ reason: 'gate-red' });
    expect(body).toMatch(/no label was changed/i);
    expect(body).toMatch(/not re-armed/i);
  });
});

describe('the fix-agent brief actually CALLS it — the half that would otherwise rot (#3296)', () => {
  const brief = readFileSync(BRIEF, 'utf8');
  const lines = brief.split('\n');
  /** The line numbers of every `stand-down.mjs` invocation in the brief. */
  const callLines = lines
    .map((l, i) => (l.includes('stand-down.mjs') ? i + 1 : 0))
    .filter(Boolean);

  it('invokes `scripts/conveyor/stand-down.mjs` at least three times — once per escalation exit', () => {
    // #xu2krte closed the named gap: the AUTOMATIC conflict exit (brief §3) used to call ONLY
    // `completion-cli.mjs`, never this script — so an auto-dispatched conflict escalation was silently
    // re-dispatched at the same unresolved conflict next tick, bounded only by the 5-attempt rearm cap rather
    // than this terminal stand-down exit. Three now: ambiguous-finding, conflict, gate-red.
    expect(callLines.length).toBeGreaterThanOrEqual(3);
  });

  it('the AUTOMATIC conflict exit calls it before returning (brief §3, #xu2krte)', () => {
    const exitAt = lines.findIndex((l) => l.includes('fix escalated (conflict with main)')) + 1;
    expect(exitAt).toBeGreaterThan(0);
    expect(callLines.some((n) => Math.abs(n - exitAt) <= 12)).toBe(true);
    // And it passes the SAME reason the manual `/finish` path already does — no new vocabulary invented.
    const nearby = lines.slice(Math.max(0, exitAt - 12), exitAt).join('\n');
    expect(nearby).toMatch(/stand-down\.mjs[^\n]*--reason=conflict/);
  });

  it('the AMBIGUOUS-FINDING exit calls it before returning (brief §2)', () => {
    // The exit that says "do NOT guess — leave the PR review:changes (do not re-arm) and RETURN
    // `fix escalated (finding needs human judgment)`". Correct, and silent until now.
    const exitAt = lines.findIndex((l) => l.includes('fix escalated (finding needs human judgment)')) + 1;
    expect(exitAt).toBeGreaterThan(0);
    expect(callLines.some((n) => Math.abs(n - exitAt) <= 12)).toBe(true);
  });

  it('the RED-GATE exit calls it before returning (brief §4)', () => {
    // "A red gate is a hard stop: leave the PR review:changes (do NOT re-arm) and RETURN `fix gate-red`."
    const exitAt = lines.findIndex((l) => l.includes('fix gate-red')) + 1;
    expect(exitAt).toBeGreaterThan(0);
    expect(callLines.some((n) => Math.abs(n - exitAt) <= 12)).toBe(true);
  });

  it('every `--reason=` the brief passes is a reason this script knows', () => {
    // A brief that passes a reason the script does not carry silently degrades to the generic clause; the
    // durable record then says less than the agent knew.
    const reasons = [...brief.matchAll(/stand-down\.mjs[^\n]*--reason=([a-z-]+)/g)].map((m) => m[1]);
    expect(reasons.length).toBeGreaterThanOrEqual(2);
    for (const r of reasons) expect(Object.keys(STAND_DOWN_REASONS)).toContain(r);
  });

  // PR #2518 / #3945 (2026-09-23) — a fix agent whose Edit/Write (or any tool call) was denied by a
  // permission/tool-use guard while applying an otherwise-CLEAR fix wrongly stood down under `needs-judgment`,
  // stalling a mechanically-clear repair on a human. The correct exit is `blocked-on-infra`
  // (`completion-cli.mjs`), which the reconciler retries — never a NEW stand-down reason, which would make it
  // terminal. Pin both halves of that: the vocabulary never grows a permission/infra-shaped reason, and the
  // brief's own denial-exit paragraph never calls this script.
  it('never carries a permission/infra-shaped reason — that case is blocked-on-infra, not a stand-down', () => {
    for (const key of Object.keys(STAND_DOWN_REASONS)) {
      expect(key).not.toMatch(/permission|infra/i);
    }
  });

  it('the brief\'s tool/permission-denial exit reports blocked-on-permission (PR #3964) and does not call this script', () => {
    const denialAt = lines.findIndex((l) => l.includes('If applying an otherwise-CLEAR fix is denied'));
    expect(denialAt).toBeGreaterThanOrEqual(0);
    const exitAt = lines.findIndex((l, i) => i > denialAt && l.includes('blocked-on-permission ('));
    expect(exitAt).toBeGreaterThan(denialAt);
    const paragraph = lines.slice(denialAt, exitAt + 1).join('\n');
    expect(paragraph).toMatch(/--outcome=blocked-on-permission --denied=/);
    // The paragraph is allowed to MENTION stand-down.mjs in prose (contrasting this exit with it) — it must
    // never actually INVOKE it, the shape every real escalation call takes (`node ".../stand-down.mjs" <pr>`).
    expect(paragraph).not.toMatch(/stand-down\.mjs"\s+\{\{PR_NUM\}\}/);
  });

  it('still tells the agent NOT to re-arm at an escalation — the marker is not a hand-back', () => {
    expect(brief).toMatch(/do \*\*not\*\* re-arm/i);   // markdown emphasis and all — the instruction is unchanged
  });
});

// `standDownComments`/`standDownReason` — the reader half, added for the operator queue's STOOD DOWN section
// (we:backlog/x6cjgz5). `countStandDownComments` is now built on `standDownComments`, so this also re-covers its
// existing contract from the inside.
describe('standDownComments and standDownReason — reading a stand-down comment back', () => {
  it('returns the matching comments, normalized to {body, createdAt}, leading-marker only', () => {
    const body = buildStandDownComment({ reason: 'gate-red' });
    expect(standDownComments([
      { body: 'unrelated', author: AUTOMATION },
      { body, createdAt: '2026-09-20T00:00:00Z', author: AUTOMATION },
      { body: `> ${STAND_DOWN_MARKER}\nquoted, not leading`, author: AUTOMATION },
    ])).toEqual([{ body, createdAt: '2026-09-20T00:00:00Z' }]);
  });

  it('tolerates bare strings as a SHAPE (never throws) — but a bare string has no author, so it never counts (#3383)', () => {
    expect(standDownComments([STAND_DOWN_MARKER])).toEqual([]);
  });

  it('tolerates non-array / empty input the same way countStandDownComments does', () => {
    for (const input of [null, undefined, [], 'not an array']) expect(standDownComments(input)).toEqual([]);
  });

  it('extracts the stated reason clause for each named reason', () => {
    for (const [reason, clause] of Object.entries(STAND_DOWN_REASONS)) {
      expect(standDownReason(buildStandDownComment({ reason }))).toBe(clause);
    }
  });

  it('returns null for a body with no "stopped rather than guessing" sentence', () => {
    expect(standDownReason('some other comment')).toBeNull();
    expect(standDownReason('')).toBeNull();
    expect(standDownReason(undefined)).toBeNull();
  });
});

// ── #xu2krte Fork 2 (review-human statute amendment) — countTerminalStandDowns narrows countStandDownComments ──
describe('countTerminalStandDowns — excludes ONLY a SUPERSEDED, SELF-AUTHORED watcher marker', () => {
  // `viewerDidAuthor` is GitHub's own per-comment flag (`gh pr view --json comments`): true only when the
  // authenticated identity running the conveyor wrote the comment. Not forgeable from a comment body.
  const watcherStandDown = { body: buildStandDownComment({ actor: WATCHER_STAND_DOWN_ACTOR, reason: 'conflict' }), viewerDidAuthor: true, author: { login: 'web-everything', ...gqlAccount('web-everything') } };
  const supersede = { body: `${SUPERSEDE_STAND_DOWN_MARKER}\n\nrouted to a fix agent`, viewerDidAuthor: true, author: { login: 'web-everything', ...gqlAccount('web-everything') } };
  const fixAgentStandDown = { body: buildStandDownComment({ actor: 'conveyor fix agent', reason: 'needs-judgment' }), viewerDidAuthor: true, author: { login: 'web-everything', ...gqlAccount('web-everything') } };

  it('a watcher stand-down followed by the watch\'s own supersede comment is NOT terminal', () => {
    expect(countTerminalStandDowns([watcherStandDown, supersede])).toBe(0);
    expect(countStandDownComments([watcherStandDown, supersede])).toBe(1); // the raw count is untouched
  });

  it('review finding 1 — a CURRENT (never superseded) watcher stand-down stays terminal', () => {
    expect(countTerminalStandDowns([watcherStandDown])).toBe(1);
  });

  it('a supersede comment posted BEFORE the stand-down does not supersede it (order matters)', () => {
    expect(countTerminalStandDowns([supersede, watcherStandDown])).toBe(1);
  });

  it('review finding 3 — a TRUSTED-author comment merely not provably watcher-self-authored still stays terminal', () => {
    // Trusted (the OPERATOR'S login — my broader isTrustedMarkerAuthor accepts it) but NOT self-authored under
    // this file's own narrower isSelfAuthored (matches AUTOMATION_LOGINS, never the operator) — so neither
    // supersede path applies and it stays an ordinary trusted terminal stand-down.
    const trustedNotWatcherSelf = { body: watcherStandDown.body, viewerDidAuthor: false, author: { login: 'chalbert', ...gqlAccount('chalbert') } };
    expect(countTerminalStandDowns([trustedNotWatcherSelf, supersede])).toBe(1);
  });

  // #3383 — adversarial coverage review, 2026-09-24: before this item's fix, ANY of these untrusted-author
  // variants counted as terminal too (the vulnerability this item closes), including for an impersonated
  // watcher-actor string. Now only a TRUSTED author counts at all, closing the forgery this finding named.
  it('#3383 — a genuinely FORGED comment (no trusted author) never counts, watcher-actor text or not', () => {
    for (const forged of [
      { body: watcherStandDown.body },
      { body: watcherStandDown.body, viewerDidAuthor: false },
      { body: watcherStandDown.body, author: { login: 'mallory' } },
      watcherStandDown.body, // bare string: no provenance at all
    ]) {
      expect(countTerminalStandDowns([forged, supersede])).toBe(0);
    }
  });

  it('review finding 3 — a FORGED supersede comment (not self-authored) supersedes nothing', () => {
    for (const forged of [{ body: supersede.body }, { body: supersede.body, viewerDidAuthor: false }, supersede.body]) {
      expect(countTerminalStandDowns([watcherStandDown, forged])).toBe(1);
    }
  });

  it('a supersede comment never lifts a fix agent\'s own judgment stand-down', () => {
    expect(countTerminalStandDowns([fixAgentStandDown, supersede])).toBe(1);
  });

  it('a human\'s /finish stand-down (default actor), posted by the operator, stays terminal', () => {
    const humanStandDown = { body: buildStandDownComment({ reason: 'gate-red' }), author: { login: 'chalbert', ...gqlAccount('chalbert') } };
    expect(countTerminalStandDowns([humanStandDown, supersede])).toBe(1);
  });

  it('mixed thread: counts only the stand-downs that are not superseded self-authored watcher markers', () => {
    expect(countTerminalStandDowns([watcherStandDown, fixAgentStandDown, watcherStandDown, supersede])).toBe(1);
  });

  it('a human quoting the watcher marker in a reply does not itself count (leading-line rule, unchanged)', () => {
    expect(countTerminalStandDowns([{ body: `> ${watcherStandDown.body}` }])).toBe(0);
  });

  it('isStandDownSuperseded reads the same rule for one comment index', () => {
    const thread = [watcherStandDown, fixAgentStandDown, supersede];
    expect(isStandDownSuperseded(thread, 0)).toBe(true);
    expect(isStandDownSuperseded(thread, 1)).toBe(false);
    expect(isStandDownSuperseded([watcherStandDown], 0)).toBe(false);
  });

  it('non-array / empty input reads as zero, same as countStandDownComments', () => {
    for (const input of [null, undefined, []]) expect(countTerminalStandDowns(input)).toBe(0);
  });
});

// xaer296 follow-up (epic #3383) — CONFIRMED LIVE, `web-everything/web-everything#2549`, 2026-09-24: `viewerDidAuthor`
// read `false` on EVERY marker comment this repo's own automation posted, from BOTH a personal-token read AND
// the resident daemon's own real production read (loading a candidate fix into the daemon clone and running
// `runReconcilePass` for real) — `reconcile-pass.mjs`'s discovery read never actually authenticates as the
// identity that posted those comments. `author.login` is the READ-stable signal that actually works; see
// `AUTOMATION_LOGINS`'s own docblock for the full incident.
describe('isSelfAuthored — author.login is the READ-stable signal, viewerDidAuthor is an additional accepted path (xaer296)', () => {
  it('a real comment shape (author.login, no viewerDidAuthor at all) is recognized — the actual production shape', () => {
    expect(isSelfAuthored({ author: { login: AUTOMATION_LOGINS[0], ...gqlAccount(AUTOMATION_LOGINS[0]) } })).toBe(true);
  });

  it('is case-insensitive on the login', () => {
    expect(isSelfAuthored({ author: { login: AUTOMATION_LOGINS[0].toUpperCase(), ...gqlAccount(AUTOMATION_LOGINS[0].toUpperCase()) } })).toBe(true);
  });

  it('a DIFFERENT author (a human, e.g. the repo operator) is not self-authored, even with no viewerDidAuthor field', () => {
    expect(isSelfAuthored({ author: { login: 'chalbert', ...gqlAccount('chalbert') } })).toBe(false);
  });

  it('viewerDidAuthor: true is STILL accepted (widened, not replaced) — a reader that genuinely is the posting identity', () => {
    expect(isSelfAuthored({ viewerDidAuthor: true, author: { login: 'someone-else' } })).toBe(true);
  });

  it('viewerDidAuthor: false with no matching login is not self-authored (both signals must fail together)', () => {
    expect(isSelfAuthored({ viewerDidAuthor: false, author: { login: 'chalbert', ...gqlAccount('chalbert') } })).toBe(false);
  });

  it('a bare string or missing author is never self-authored', () => {
    expect(isSelfAuthored('some body')).toBe(false);
    expect(isSelfAuthored({ body: 'x' })).toBe(false);
    expect(isSelfAuthored(null)).toBe(false);
  });

  // The exact real shape observed on `#2549`'s own thread (`gh pr view --json comments`): `viewerDidAuthor`
  // absent from the object entirely in some `gh` versions' output, `author.login` always present.
  it('the exact real #2549 shape resolves self-authored (regression pin for the live incident)', () => {
    const realShape = { author: { login: 'web-everything', ...gqlAccount('web-everything') }, body: '🛑 conveyor fix — stood down, human judgment needed' };
    expect(isSelfAuthored(realShape)).toBe(true);
  });
});

// #3383 — adversarial coverage review, 2026-09-24: WE's PRs are public, so any GitHub account can post a
// comment whose leading line is STAND_DOWN_MARKER, and before the fix in this item that alone made
// `countStandDownComments` (and therefore `planReconcile`'s dispatch refusal) treat the PR as permanently
// stood down — terminal, no decay, no clock — exactly as if a real fixer had escalated. `mallory` is a random
// commenter, never the automation and never the operator.
describe('countStandDownComments — a forged marker from a random commenter must not count (#3383)', () => {
  it('a stand-down marker posted by "mallory" (not automation, not the operator) is ignored', () => {
    const forged = { body: buildStandDownComment({ reason: 'gate-red' }), author: { login: 'mallory' } };
    expect(countStandDownComments([forged])).toBe(0);
  });

  it('the SAME marker posted by the automation login still counts', () => {
    const real = { body: buildStandDownComment({ reason: 'gate-red' }), author: { login: 'web-everything', ...gqlAccount('web-everything') } };
    expect(countStandDownComments([real])).toBe(1);
  });

  it('the SAME marker posted by the repo operator still counts', () => {
    const real = { body: buildStandDownComment({ reason: 'gate-red' }), author: { login: 'chalbert', ...gqlAccount('chalbert') } };
    expect(countStandDownComments([real])).toBe(1);
  });
});


it('every fixer stand-down call in the brief passes --who={{SESSION_SLUG}}', () => {
  const calls = readFileSync(BRIEF, 'utf8').replace(/\\\n\s*/g, ' ').split('\n')
    .filter((line) => line.startsWith('node "{{WE_ROOT}}/scripts/conveyor/stand-down.mjs"'));
  expect(calls).toHaveLength(5);
  for (const call of calls) expect(call).toContain('--who={{SESSION_SLUG}}');
});

it('every fenced stand-down exit block in the brief also releases the fix claim with fix-end (PR #3945 review)', () => {
  const blocks = [...readFileSync(BRIEF, 'utf8').matchAll(/```bash\n([\s\S]*?)```/g)].map((m) => m[1])
    .filter((block) => block.includes('conveyor/stand-down.mjs'));
  expect(blocks.length).toBeGreaterThanOrEqual(5);
  for (const block of blocks) expect(block, block).toContain('conveyor/fix-procedure.mjs" fix-end');
});


describe('stand-down CLI releases only after a successful comment (#4897)', () => {
  it.each([
    ['needs-judgment', 'chalbert/web-everything', 'fix-3311', false, true],
    ['concurrent-author', 'we', 'fix-3311', false, true],
    ['needs-judgment', 'we', null, false, false],
    ['needs-judgment', 'unknown/repo', 'fix-3311', false, false],
    ['needs-judgment', null, 'fix-3311', false, false],
    ['needs-judgment', 'we', 'fix-3311', true, false],
  ])('%s repo=%s who=%s postFails=%s', async (reason, repo, who, postFails, released) => {
    const fs = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { spawnSync } = await import('node:child_process');
    const root = fs.mkdtempSync(resolve(tmpdir(), 'stand-down-4897-'));
    const script = `
      import child from 'node:child_process';
      import { syncBuiltinESMExports } from 'node:module';
      import assert from 'node:assert/strict';
      const claims = await import(${JSON.stringify(resolve(HERE, '../fix-dispatch-claim.mjs'))});
      claims.acquireFixDispatchClaim({ repo: 'we', pr: 3311, owner: 'daemon:1' });
      child.execFileSync = (_cmd, args) => {
        if (args[0] === 'pr' && args[1] === 'comment') {
          assert.ok(claims.readFixDispatchClaim({ repo: 'we', pr: 3311 }));
          if (${postFails}) throw new Error('post failed');
        } else assert.equal(claims.readFixDispatchClaim({ repo: 'we', pr: 3311 }) === null, ${released});
        return '';
      };
      syncBuiltinESMExports();
      process.argv = ${JSON.stringify([process.execPath, resolve(HERE, '../stand-down.mjs'), '3311', `--reason=${reason}`,
        ...(repo ? [`--repo=${repo}`] : []), ...(who ? [`--who=${who}`] : [])])};
      // The dispatch graph has already imported the pure exports: select a fresh CLI module instance.
      await import(${JSON.stringify(resolve(HERE, '../stand-down.mjs') + '?cli-proof')});
    `;
    try {
      const result = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
        encoding: 'utf8', env: { ...process.env, WE_COORDINATION_ROOT: root }, timeout: 30_000,
      });
      expect(result.status, result.stderr).toBe(postFails ? 1 : 0);
      if (!postFails) {
        expect(JSON.parse(result.stdout).dispatchClaimReleased).toEqual(released ? [{ kind: 'fix', owner: 'daemon:1' }] : []);
        if (!released) expect(result.stderr).toContain('⚠');
      } else expect(result.stderr).toContain('post failed');
      const { readFixDispatchClaim } = await import('../fix-dispatch-claim.mjs');
      expect(readFixDispatchClaim({ repo: 'we', pr: 3311, lockRoot: resolve(root, 'fix-dispatch-claims') }) === null).toBe(released);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});

// #3881: legacy local verify flakes must not request human judgment.
import { loadFlakeHoldState, parseAltBranch, buildLoadFlakeHoldComment, buildLoadFlakeResolvedComment } from '../stand-down.mjs';
import { loadFlakeLegacyBody, loadTimeoutLegacyBody } from './load-flake-fixture.mjs';
const loadComment = (body, createdAt = '2026-10-04T18:51:50Z') => ({ body, createdAt, author: AUTOMATION });
describe('load-flake holds', () => {
  it('parses the real alt SHA and reclassifies only trusted pre-cutoff load flakes', () => {
    const c = loadComment(loadFlakeLegacyBody);
    expect(parseAltBranch(c.body)).toEqual({ branch: 'lane/fix-polluted-branch-scope-read-fix-3881-alt', sha: '9202eee8a' });
    expect(countTerminalStandDowns([c])).toBe(0);
    expect(loadFlakeHolds([c])[0]).toMatchObject({ head: null, legacy: true });
    expect(countTerminalStandDowns([{ ...c, createdAt: '2026-10-05T00:00:00Z' }])).toBe(1);
    expect(countTerminalStandDowns([loadComment(c.body.replace('load flakiness', 'test failure').replace('load timeouts', 'test failures'))])).toBe(1);
    expect(loadFlakeHolds([{ ...c, author: { login: 'stranger' } }])).toEqual([]);
  });
  it('reclassifies only where the reverify pass works: a legacy comment on another repo stays terminal (PR #3945 review)', () => {
    const on = (slug) => ({ ...loadComment(loadFlakeLegacyBody), url: `https://github.com/${slug}/pull/12#issuecomment-1` });
    for (const slug of ['frontier-ui/frontierui', 'plateauapp/plateau-app']) {
      expect(countTerminalStandDowns([on(slug)])).toBe(1);
      expect(loadFlakeHolds([on(slug)])).toEqual([]);
      expect(loadFlakeHoldsFull([on(slug)])).toEqual([]);
    }
    expect(countTerminalStandDowns([on('web-everything/web-everything')])).toBe(0);
    expect(loadFlakeHolds([on('web-everything/web-everything')])).toHaveLength(1);
  });
  it('reclassifies #3932\'s "load timeouts" wording too (17:06 ET stand-down)', () => {
    const c = loadComment(loadTimeoutLegacyBody, '2026-10-04T21:06:04Z');
    expect(countTerminalStandDowns([c])).toBe(0);
    expect(loadFlakeHolds([c])[0]).toMatchObject({ legacy: true, alt: { branch: 'lane/heavy-enforce-guard-fix-3932-alt', sha: 'ea104d91e' } });
  });
  it('holds until pushed or moved; red-again stays live; exhausted is terminal', () => {
    const c = loadComment(buildLoadFlakeHoldComment({ head: 'abc0001', alt: 'lane/fix-alt', altSha: '9202eee8a' }));
    expect(loadFlakeHoldState({ comments: [c], headRefOid: 'abc0001' }).live).toBe(true);
    expect(loadFlakeHoldState({ comments: [c], headRefOid: 'def0002' }).live).toBe(false);
    for (const result of ['pushed', 'red-again', 'exhausted']) {
      const comments = [c, loadComment(buildLoadFlakeResolvedComment({ altSha: '9202eee8a', result }), '2026-10-04T20:00:00Z')];
      expect(loadFlakeHoldState({ comments, headRefOid: 'abc0001' }).live).toBe(result === 'red-again');
      expect(countTerminalStandDowns(comments)).toBe(result === 'exhausted' ? 1 : 0);
    }
    expect(buildLoadFlakeHoldComment({ head: 'old' })).toContain('stand-down reason=gate-red');
  });
});

// PR #3945 review: a legacy gate-red load-flake stand-down that the thread has since superseded must stay inactive.
import { buildOperatorAnswer } from '../stand-down-answer-core.mjs';
import { loadFlakeHolds as loadFlakeHoldsFull, loadFlakeHoldState as loadFlakeHoldStateFull } from '../load-flake-hold.mjs';
import { ADVISORY_FIX_COMMENT_MARKER } from '../advisory-fix-mark.mjs';
import { ADVISORY_NOTE_MARKER } from '../advisory-round-count.mjs';
describe('superseded legacy load-flake holds', () => {
  const legacy = { ...loadComment(loadFlakeLegacyBody), id: 'IC_legacy_hold' };
  const answer = {
    id: 'IC_answer', author: AUTOMATION, createdAt: '2026-10-04T22:00:00Z',
    body: buildOperatorAnswer({ standDownId: 'IC_legacy_hold', reason: 'ship the alt branch by hand', actor: 'chalbert', channel: 'test' }),
  };
  const note = { body: `${ADVISORY_NOTE_MARKER}\n\nadvisory note`, author: AUTOMATION, createdAt: '2026-10-04T18:00:00Z' };
  const fixMark = { body: `${ADVISORY_FIX_COMMENT_MARKER}\n\nfixed`, author: AUTOMATION, createdAt: '2026-10-04T18:30:00Z' };
  it('an operator answer naming the legacy hold ends it', () => {
    expect(loadFlakeHoldsFull([legacy])).toHaveLength(1);
    expect(loadFlakeHoldsFull([legacy, answer])).toEqual([]);
    expect(loadFlakeHoldStateFull({ comments: [legacy], headRefOid: 'advanced-past-alt' }).live).toBe(true);
    expect(loadFlakeHoldStateFull({ comments: [legacy, answer], headRefOid: 'advanced-past-alt' }).live).toBe(false);
  });
  it('an answer naming a different comment does not end it', () => {
    const other = { ...answer, body: buildOperatorAnswer({ standDownId: 'IC_other', reason: 'x', actor: 'chalbert', channel: 'test' }) };
    expect(loadFlakeHoldsFull([legacy, other])).toHaveLength(1);
  });
  it('an advisory finding already addressed before the hold ends it', () => {
    expect(loadFlakeHoldsFull([note, fixMark, legacy])).toEqual([]);
    expect(loadFlakeHoldsFull([note, legacy])).toHaveLength(1);
  });
  it('stand-down.mjs stays import-light: the operator queue stages it alone', () => {
    const src = readFileSync(resolve(HERE, '..', 'stand-down.mjs'), 'utf8');
    expect(src).not.toMatch(/from '\.\/(advisory-fix-mark|stand-down-answer-core)\.mjs'/);
  });
});

// PR #3945 advisory (round 3): the recorded head may be abbreviated; GitHub reports the full 40-char OID.
import { loadFlakeHoldRequest, LOAD_FLAKE_REVERIFY_REPOS } from '../stand-down.mjs';
describe('load-flake hold head comparison and supported repos', () => {
  const full = 'abc0001'.padEnd(40, '0');
  const at = (head) => [loadComment(buildLoadFlakeHoldComment({ head, alt: 'lane/x-alt', altSha: 'bbb2222' }))];
  it('an abbreviated recorded head matches the full PR head oid', () => {
    expect(loadFlakeHoldState({ comments: at('abc0001'), headRefOid: full }).live).toBe(true);
    expect(loadFlakeHoldState({ comments: at(full), headRefOid: 'abc0001' }).live).toBe(true);
    expect(loadFlakeHoldState({ comments: at(full), headRefOid: full }).live).toBe(true);
  });
  it('a genuinely different head still ends the hold', () => {
    expect(loadFlakeHoldState({ comments: at('abc0001'), headRefOid: 'def0002'.padEnd(40, '0') }).live).toBe(false);
  });
  it('only repositories with a registered reverify worker may record a load-flake hold', () => {
    expect(LOAD_FLAKE_REVERIFY_REPOS).toEqual(['we']);
    expect(loadFlakeHoldRequest({ reason: 'load-flake', alt: 'lane/x-alt', altSha: 'bbb2222', repoKey: 'we' })).toBe(true);
    for (const repoKey of ['frontierui', 'plateau-app', null, undefined]) {
      expect(loadFlakeHoldRequest({ reason: 'load-flake', alt: 'lane/x-alt', altSha: 'bbb2222', repoKey })).toBe(false);
    }
    expect(loadFlakeHoldRequest({ reason: 'load-flake', alt: undefined, altSha: 'bbb2222', repoKey: 'we' })).toBe(false);
    expect(loadFlakeHoldRequest({ reason: 'gate-red', alt: 'lane/x-alt', altSha: 'bbb2222', repoKey: 'we' })).toBe(false);
  });
});


it('counts a live load-flake hold alongside terminal stand-downs, until the head moves or it resolves', () => {
  const c = loadComment(buildLoadFlakeHoldComment({ head: 'abc0001', alt: 'lane/fix-alt', altSha: 'bbb2222' }));
  expect(countStandDownComments([c], { headRefOid: 'abc0001' })).toBe(1);
  expect(countStandDownComments([c])).toBe(1);
  expect(countStandDownComments([c, loadComment(buildStandDownComment())])).toBe(2);
  expect(countStandDownComments([c], { headRefOid: 'def0002' })).toBe(0);
  expect(countStandDownComments([c, loadComment(buildLoadFlakeResolvedComment({ altSha: 'bbb2222', result: 'pushed' }), '2026-10-04T22:00:00Z')])).toBe(0);
  expect(standDownComments([c])).toEqual([]);
});

// PRs #4992/#4993/#4965, 2026-10-12: exhaustion is a visible operator handoff.
it('builds a durable stand-down for an exhausted CI-heal loop', () => {
  const body = buildStandDownComment({ actor: 'ci-heal fix-loop hold', reason: 'fix-loop-exhausted',
    detail: '3 sessions on head abc1234; the Claude re-arm also produced nothing.' });
  expect(body.startsWith(STAND_DOWN_MARKER)).toBe(true);
  expect(body).toContain(STAND_DOWN_REASONS['fix-loop-exhausted']);
  expect(body).toContain('<!-- stand-down reason=fix-loop-exhausted -->');
});


describe('stand-down head lapse', () => {
  const old = '27dfad20a631ff4a3ea0d60fe8da01f6e18fe07d';
  const head = '922a19a18cd6f25f6838b98b79127277247bd5bc';
  const trusted = (body) => ({ body, author: { login: 'web-everything', ...gqlAccount('web-everything') } });
  const legacy = trusted(buildStandDownComment({ reason: 'fix-loop-exhausted', detail: `Head: ${old}.` }));
  it('lapses the #5045 legacy head only when it moves', () => {
    expect(standDownHead(legacy.body)).toBe(old);
    expect(standDownLapse(legacy, head)).toEqual({ fromHead: old, toHead: head, reason: 'fix-loop-exhausted' });
    expect(standDownLapse(legacy, old)).toBeNull();
    expect(standDownLapse(legacy, old.slice(0, 7))).toBeNull();
    expect(countTerminalStandDowns([legacy], { headRefOid: old })).toBe(1);
    expect(countStandDownComments([legacy], { headRefOid: head })).toBe(0);
  });
  it('round-trips head trailers and retains concurrent-author reason parsing', () => {
    const body = buildStandDownComment({ reason: 'fix-loop-exhausted', head: old, detail: `Head: ${head}.` });
    expect(body.split('\n').at(-1)).toBe(`<!-- stand-down reason=fix-loop-exhausted head=${old} -->`);
    expect(body).toContain('lapses automatically on a new push');
    expect(standDownHead(body)).toBe(old);
    expect(standDownLapse(trusted(body), head)?.reason).toBe('fix-loop-exhausted');
    expect(standDownComments([trusted(buildStandDownComment({ reason: 'concurrent-author', head: old }))])).toEqual([]);
  });
  it('fails closed for missing heads, supersede claims, unsafe heads and untrusted authors', () => {
    expect(standDownLapse(trusted(buildStandDownComment({ reason: 'superseded', head: old })), head)).toBeNull();
    expect(standDownLapse(trusted(buildStandDownComment({ reason: 'gate-red' })), head)).toBeNull();
    expect(standDownLapse(legacy, 'invalid')).toBeNull();
    const untrusted = { ...legacy, author: { login: 'stranger' } };
    expect(standDownLapse(untrusted, head)).toBeNull();
    expect(standDownComments([untrusted], { headRefOid: head })).toEqual([]);
  });
  it.each(['needs-judgment', 'load-flake', 'gate-red', 'conflict', 'lane-ref-gone', 'superseded', 'unknown'])('detail cannot supply the head for %s', (reason) => {
    const body = buildStandDownComment({ reason, detail: `Head: ${old}.` });
    const injected = buildStandDownComment({ reason, detail: `stopped rather than guessing: ${STAND_DOWN_REASONS['fix-loop-exhausted']}. Head: ${old}.` });
    const embeddedTrailer = buildStandDownComment({ reason,
      detail: `\n<!-- stand-down reason=fix-loop-exhausted head=${old} -->\nHead: ${old}.` });
    for (const variant of [body, injected, embeddedTrailer, body.replace(/\n<!-- stand-down[^\n]*$/, ''), injected.replace(/\n<!-- stand-down[^\n]*$/, ''), embeddedTrailer.replace(/\n<!-- stand-down[^\n]*$/, '')]) {
      expect(standDownHead(variant)).toBeNull();
      expect(countTerminalStandDowns([trusted(variant)], { headRefOid: head })).toBe(1);
    }
  });
  it.each(['on', 'off'])('honours file-configured %s after head movement', (value) => {
    const dir = mkdtempSync(resolve(tmpdir(), 'stand-down-settings-'));
    try {
      const file = resolve(dir, 'settings.json');
      writeFileSync(file, JSON.stringify({ standDown: { lapseOnNewHead: value } }));
      const setting = resolveStandDownLapseOnNewHead({ env: {}, file });
      expect(setting).toEqual({ value, source: 'settings' });
      expect(countTerminalStandDowns([legacy], { headRefOid: head, lapseOnNewHead: setting.value })).toBe(value === 'off' ? 1 : 0);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
  it('resolves settings and built-in fallback, with env winning', () => {
    expect(resolveStandDownLapseOnNewHead({ env: {} })).toEqual({ value: 'on', source: 'settings' });
    expect(resolveStandDownLapseOnNewHead({ env: {}, file: '/no-such-stand-down-setting' })).toEqual({ value: 'on', source: 'default' });
    expect(resolveStandDownLapseOnNewHead({ env: { WE_STAND_DOWN_LAPSE_ON_NEW_HEAD: 'invalid' } })).toEqual({ value: 'on', source: 'settings' });
  });
  it('uses the actual env override and logs each distinct lapse once', () => {
    const previous = process.env.WE_STAND_DOWN_LAPSE_ON_NEW_HEAD;
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      process.env.WE_STAND_DOWN_LAPSE_ON_NEW_HEAD = 'off';
      expect(standDownLapse(legacy, head)).toBeNull();
      process.env.WE_STAND_DOWN_LAPSE_ON_NEW_HEAD = 'on';
      const pr = { number: 504500, headRefOid: head, comments: [legacy, legacy] };
      annotateLapsedStandDowns(pr);
      annotateLapsedStandDowns(pr);
      expect(log).toHaveBeenCalledTimes(1);
    } finally {
      if (previous === undefined) delete process.env.WE_STAND_DOWN_LAPSE_ON_NEW_HEAD;
      else process.env.WE_STAND_DOWN_LAPSE_ON_NEW_HEAD = previous;
      log.mockRestore();
    }
  });
  it('honours env override and annotation without mutating the snapshot', () => {
    expect(resolveStandDownLapseOnNewHead({ env: { WE_STAND_DOWN_LAPSE_ON_NEW_HEAD: 'off' } })).toEqual({ value: 'off', source: 'env' });
    expect(standDownLapse(legacy, head, { lapseOnNewHead: 'off' })).toBeNull();
    const pr = { number: 5045, headRefOid: head, comments: [legacy] };
    const lapses = [];
    const result = annotateLapsedStandDowns(pr, { onLapse: (l) => lapses.push(l) });
    expect(result.comments[0].standDownLapsed).toEqual({ fromHead: old, toHead: head });
    expect(result.standDownLapses).toEqual([{ fromHead: old, toHead: head, reason: 'fix-loop-exhausted' }]);
    expect(lapses[0].pr).toBe(5045);
    expect(standDownComments(result.comments)).toEqual([]);
    expect(countTerminalStandDowns(result.comments)).toBe(0);
    expect(legacy.standDownLapsed).toBeUndefined();
    expect(annotateLapsedStandDowns(pr, { lapseOnNewHead: 'off' })).toBe(pr);
  });
});

it('lapses only trusted current-head exhaustion when the red-main predicate proves release', () => {
  const head = 'a'.repeat(40);
  const comment = reason => ({ body: buildStandDownComment({ reason, head }), author: AUTOMATION });
  const options = { lapseOnNewHead: 'off', redMainLapse: () => true };
  const lapse = { fromHead: head, toHead: head, reason: 'fix-loop-exhausted', lapse: 'red-main-only' };
  expect(standDownLapse(comment('fix-loop-exhausted'), head, options)).toEqual(lapse);
  expect(standDownLapse(comment('fix-loop-exhausted'), head, { redMainLapse: () => false })).toBeNull();
  expect(standDownLapse(comment('fix-loop-exhausted'), head)).toBeNull();
  expect(standDownLapse({ ...comment('fix-loop-exhausted'), author: { login: 'stranger' } }, head, options)).toBeNull();
  for (const reason of Object.keys(STAND_DOWN_REASONS).filter(r => r !== 'fix-loop-exhausted')) {
    expect(standDownLapse(comment(reason), head, options)).toBeNull();
  }
  const result = annotateLapsedStandDowns({ number: 5195, headRefOid: head, comments: [comment('fix-loop-exhausted')] },
    { ...options, onLapse: () => {} });
  expect(result.standDownLapses).toEqual([lapse]);
  expect(countTerminalStandDowns(result.comments)).toBe(0);
});

// #6469 live: the fixer stood down (gate-red) on an out-of-diff test timeout and nothing re-armed it, because the
// classifier only read "red only on ... host load" wording. Pins the evidence shape that now counts as a load flake.
describe('out-of-diff timeout stand-down is a re-armable load-flake hold (#6469)', () => {
  const author = { login: AUTOMATION_LOGINS[0], ...gqlAccount(AUTOMATION_LOGINS[0]) };
  const mk = (detail) => ({ body: buildStandDownComment({ reason: 'gate-red', detail }), createdAt: '2026-11-08T01:22:11Z', author });
  const LIVE = "constellation-ownership.test.mjs 'runs classify --json against git ls-files' timed out at 15000ms (unrelated to this change; same timeout on 81ab808ef); all 515 other tests incl. review-red-team-on-skip pass";
  it('the exact #6469 text reads as a redispatch load-flake hold, not a terminal stand-down', () => {
    const c = mk(LIVE);
    expect(isLoadOnlyRedStandDown(c)).toBe(true);
    expect(standDownComments([c])).toEqual([]);
    expect(loadFlakeHolds([c])).toHaveLength(1);
  });
  it('states-the-evidence form (outside the diff, passes alone) also counts', () => {
    expect(isLoadOnlyRedStandDown(mk("red only on foo.test.mjs 'x' timed out at 15000ms, a file outside the PR diff; it passes alone"))).toBe(true);
  });
  it('a diff-touched or assertion failure stays terminal', () => {
    expect(isLoadOnlyRedStandDown(mk("review-red-team-on-skip.test.mjs 'x' timed out at 15000ms in a file this PR touches; 3 other tests pass"))).toBe(false);
    expect(isLoadOnlyRedStandDown(mk("foo.test.mjs 'x' failed: AssertionError expected 1 to be 2 (unrelated to this change); all 515 other tests pass"))).toBe(false);
    expect(standDownComments([mk('foo.test.mjs timed out at 15000ms in a diff-touched file')])).toHaveLength(1);
  });
  it('mixed timeout plus a real failure, or negated corroboration, stays terminal (audit)', () => {
    expect(isLoadOnlyRedStandDown(mk("foo.test.mjs timed out at 15000ms outside the diff; other tests pass; bar.test.mjs failed: received 2 instead of 1"))).toBe(false);
    expect(isLoadOnlyRedStandDown(mk("foo.test.mjs timed out at 15000ms (unrelated to this change); all 3 other tests fail"))).toBe(false);
    expect(isLoadOnlyRedStandDown(mk("foo.test.mjs (changed by this PR) timed out; unrelated to this change; other tests pass"))).toBe(false);
    expect(isLoadOnlyRedStandDown(mk("foo.test.mjs timed out (unrelated to this change); other tests pass; bar.test.mjs comparison mismatch: 1 versus 2"))).toBe(false);
    expect(isLoadOnlyRedStandDown(mk("foo.test.mjs timed out at 15000ms (unrelated to this change); other tests do not pass"))).toBe(false);
  });
  it('unlisted wording stays terminal: whitelist, not blacklist (audit)', () => {
    expect(isLoadOnlyRedStandDown(mk("foo.test.mjs timed out outside the diff; other tests pass; foo.test.mjs was modified in this PR"))).toBe(false);
    expect(isLoadOnlyRedStandDown(mk("foo.test.mjs timed out (unrelated to this change); other tests pass; equality check: 1 !== 2"))).toBe(false);
  });
  it('quoted text cannot hide a failure or a diff-touched claim (audit)', () => {
    expect(isLoadOnlyRedStandDown(mk("foo.test.mjs timed out (unrelated to this change); other tests pass; 'bar assertion failed: 1 !== 2'"))).toBe(false);
    expect(isLoadOnlyRedStandDown(mk("foo.test.mjs timed out (unrelated to this change); other tests pass; 'this file is modified by the PR'"))).toBe(false);
    expect(isLoadOnlyRedStandDown(mk("foo.test.mjs 'a' timed out (unrelated to this change); other tests pass; 'b'"))).toBe(false);
  });
  it('numbers and operators left over stay terminal; a diff-touched note stays terminal (audit)', () => {
    expect(isLoadOnlyRedStandDown(mk("foo.test.mjs timed out outside the diff; other tests pass; 1 !== 2"))).toBe(false);
    expect(isLoadOnlyRedStandDown(mk("foo.test.mjs timed out at 15000ms (unrelated to this change); other tests pass (a file in this PR's diff)"))).toBe(false);
  });
  it('no named file, or a quoted comparison, stays terminal (audit)', () => {
    expect(isLoadOnlyRedStandDown(mk("test timed out outside the diff; other tests pass"))).toBe(false);
    expect(isLoadOnlyRedStandDown(mk("foo.test.mjs timed out (unrelated to this change); other tests pass; 'comparison mismatch: 1 versus 2'"))).toBe(false);
  });
  it('a multi-line detail cannot hide a failure below the first line (audit)', () => {
    const d = flattenTimeoutDetail('gate-red', "foo.test.mjs timed out outside the diff; other tests pass\nAssertionError: expected 1 to be 2");
    expect(d).not.toContain('\n');
    expect(isLoadOnlyRedStandDown(mk(d))).toBe(false);
    expect(flattenTimeoutDetail('needs-judgment', 'a\nb')).toBe('a\nb');
  });
  it('a persisted multi-line comment with a failure below the reason line stays terminal (audit)', () => {
    const c = mk("foo.test.mjs timed out outside the diff; other tests pass\nbar.test.mjs AssertionError: expected 1 to be 2");
    expect(isLoadOnlyRedStandDown(c)).toBe(false);
    expect(standDownComments([c])).toHaveLength(1);
  });
  it('a bare timeout with no unrelated/other-tests-pass evidence stays terminal', () => {
    expect(isLoadOnlyRedStandDown(mk("foo.test.mjs 'x' timed out at 15000ms"))).toBe(false);
  });
});


// Pinned from 0df17aa8b956de8a8aab80e8951d49ea58600cb5; no git read at test time.
const BASELINE_EXITS = {
  'needs-judgment': String.raw`
node "{{WE_ROOT}}/scripts/conveyor/stand-down.mjs" {{PR_NUM}} --repo={{REPO}} --who={{SESSION_SLUG}} --reason=needs-judgment \
  --finding-refs="$(cat -- "$FINDING_REFS_FILE")" \
  --detail="<one line — what you could not decide>"
node "{{WE_ROOT}}/scripts/operations/completion-cli.mjs" report --repo={{REPO}} --session={{SESSION_SLUG}} --status=done --outcome=escalated-needs-judgment
node "{{WE_ROOT}}/scripts/conveyor/fix-procedure.mjs" fix-end {{PR_NUM}} --repo={{REPO}} --who={{SESSION_SLUG}}
`,
  conflict: String.raw`
node "{{WE_ROOT}}/scripts/conveyor/stand-down.mjs" {{PR_NUM}} --repo={{REPO}} --who={{SESSION_SLUG}} --reason=conflict \
  --detail="<one line — what made the overlap unsafe to resolve automatically>"
node "{{WE_ROOT}}/scripts/operations/completion-cli.mjs" report --repo={{REPO}} --session={{SESSION_SLUG}} --status=done --outcome=escalated-conflict
node "{{WE_ROOT}}/scripts/conveyor/fix-procedure.mjs" fix-end {{PR_NUM}} --repo={{REPO}} --who={{SESSION_SLUG}}
`,
  'gate-red': String.raw`
node "{{WE_ROOT}}/scripts/conveyor/stand-down.mjs" {{PR_NUM}} --repo={{REPO}} --who={{SESSION_SLUG}} --reason=gate-red \
  --detail="<one line — which check stayed red>"
node "{{WE_ROOT}}/scripts/operations/completion-cli.mjs" report --repo={{REPO}} --session={{SESSION_SLUG}} --status=done --outcome=gate-red
node "{{WE_ROOT}}/scripts/conveyor/fix-procedure.mjs" fix-end {{PR_NUM}} --repo={{REPO}} --who={{SESSION_SLUG}}
`,
};
const FIXTURE_HEAD = 'abcdef0123456789abcdef0123456789abcdef01';
const FIXTURE_TIME = '2026-11-27T12:00:00Z';
const EXIT_REASONS = Object.keys(BASELINE_EXITS);
// Linux CI runners ship no /bin/zsh (spawnSync ENOENT); the zsh leg runs wherever it is installed (macOS
// operator hosts, where the brief's blocks actually execute). bash must always be present.
const SHELLS = ['/bin/bash', '/bin/zsh'].filter(shell => existsSync(shell));
if (!SHELLS.includes('/bin/bash')) throw new Error('/bin/bash is required for the exit-block fixtures');
const BRIEF_PATH = 'skills-src/conveyor/fix-agent-brief.md';

function terminalExit(source, reason) {
  const blocks = [...source.matchAll(/```bash\n([\s\S]*?)```/g)]
    .map(m => m[1]).filter(block => block.includes('conveyor/stand-down.mjs')
      && block.includes(`--reason=${reason} `));
  expect(blocks, reason).toHaveLength(1);
  return blocks[0];
}

// Raw imports are source dependencies. All new test filesystem reads use the injected temporary root.
function withExitFixture(run, { source = briefSource, head = FIXTURE_HEAD, gitStatus = 0, mode = 'normal' } = {}) {
  const root = mkdtempSync(resolve(tmpdir(), 'stand-down-head-'));
  const put = (path, text, executable = false) => {
    const dest = resolve(root, path);
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, text, executable ? { mode: 0o755 } : undefined);
    return dest;
  };
  const nodeShim = body => `#!${process.execPath}\n${body}\n`;
  put('package.json', '{"type":"module"}');
  const log = resolve(root, 'calls.jsonl');
  const pids = resolve(root, 'pids');
  const gitLog = resolve(root, 'git.jsonl');
  const brief = put(BRIEF_PATH, source);
  const refs = put('finding-refs.json', '[{"runId":"fixture-run","key":"fixture-key"}]');
  const recorder = `
    import { appendFileSync } from 'node:fs';
    appendFileSync(process.env.FIXTURE_CALLS, JSON.stringify({
      script: process.argv[1].split('/').at(-1), args: process.argv.slice(2)
    }) + '\\n');
  `;
  for (const script of ['conveyor/stand-down.mjs', 'operations/completion-cli.mjs', 'conveyor/fix-procedure.mjs']) {
    put(`scripts/${script}`, recorder);
  }
  put('bin/node', nodeShim(`
    import { spawnSync } from 'node:child_process';
    const r = spawnSync(${JSON.stringify(process.execPath)}, process.argv.slice(2), {
      env: process.env, cwd: process.env.FIXTURE_ROOT, encoding: 'utf8', timeout: 2000, maxBuffer: 65536
    });
    if (r.error) throw r.error;
    process.stdout.write(r.stdout); process.stderr.write(r.stderr); process.exit(r.status ?? 99);
  `), true);
  put('bin/date', nodeShim(`process.stdout.write(${JSON.stringify(FIXTURE_TIME + '\n')});`), true);
  put('bin/mktemp', nodeShim(`
    import { writeFileSync } from 'node:fs';
    const file = process.env.FIXTURE_ROOT + '/lookup-output';
    writeFileSync(file, '', { flag: 'wx', mode: 0o600 });
    process.stdout.write(file + '\\n');
  `), true);
  for (const command of ['gh', 'pgrep', 'ps', 'launchctl']) {
    put(`bin/${command}`, nodeShim(`throw new Error('unexpected external command: ${command}');`), true);
  }
  put('bin/git', `#!/bin/sh
 test "$*" = "ls-remote --exit-code origin refs/heads/lane/fixture-head" || exit 97
 test "$GIT_TERMINAL_PROMPT" = 0 || exit 98
 printf '%s\\n' "$*" >> "$FIXTURE_GIT_LOG"
 ${mode === 'normal' ? '' : `echo "$$" >> "$FIXTURE_PIDS"
 sleep 600 &
 child=$!
 echo "$child" >> "$FIXTURE_PIDS"
 ${mode === 'hang' ? 'wait "$child"' : ''}`}
 ${head ? `printf '%s\\trefs/heads/x\\n' '${head}'` : ''}
 exit ${gitStatus}
 `, true);
  put('home/.keep', '');
  const env = {
    PATH: `${resolve(root, 'bin')}:/usr/bin:/bin`, HOME: resolve(root, 'home'),
    ZDOTDIR: resolve(root, 'empty-zdotdir'), TMPDIR: root, LC_ALL: 'C',
    FIXTURE_ROOT: root, FIXTURE_CALLS: log, FIXTURE_PIDS: pids, FIXTURE_GIT_LOG: gitLog,
    FINDING_REFS_FILE: refs,
  };
  const execute = (block, shell, flags = '-e') => {
    writeFileSync(log, '');
    const bindings = { WE_ROOT: root, PR_NUM: '123', REPO: 'fixture/repo', SESSION_SLUG: 'fixture-session', LANE_REF: 'lane/fixture-head' };
    const rendered = block.replace(/\{\{(\w+)\}\}/g, (_, name) => {
      if (!(name in bindings)) throw new Error(`unbound placeholder ${name}`);
      return bindings[name];
    });
    const start = performance.now();
    const result = spawnSync(shell, ['-f', flags, '-c', rendered], {
      cwd: root, env, encoding: 'utf8', timeout: 8000, maxBuffer: 65536, killSignal: 'SIGKILL',
    });
    if (result.error) throw result.error;
    return { ...result, elapsed: performance.now() - start,
      calls: readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) };
  };
  try {
    return run({ root, put, execute, env, source: readFileSync(brief, 'utf8'), pids, gitLog });
  } finally {
    // Inspect/clean only PIDs this fixture created; never scan host processes.
    if (existsSync(pids)) {
      for (const pid of readFileSync(pids, 'utf8').trim().split('\n').map(Number)) {
        try { process.kill(pid, 'SIGKILL'); } catch (e) { if (e.code !== 'ESRCH') throw e; }
      }
    }
    rmSync(root, { recursive: true, force: true });
  }
}


describe('STANDDOWN-HEAD-TRAILER fix-brief contract', () => {
  it.each(EXIT_REASONS)('SH6 %s uses the bounded R1 lookup and conditionally passes --head', reason => {
    withExitFixture(({ source }) => {
      const block = terminalExit(source, reason);
      expect(block).toContain('HEAD_SHA="$(set +e; LSF="$(mktemp)";');
      expect(block).toContain('GIT_TERMINAL_PROMPT=0 perl');
      expect(block).toContain('git ls-remote --exit-code origin "refs/heads/{{LANE_REF}}" >"$LSF"');
      expect(block).toContain('for _ in $(seq 1 40)');
      expect(block).toContain('sleep 0.5');
      expect(block).toContain('kill -KILL -- "-$LSP"');
      expect(block).toContain("grep -Eqx '[0-9a-f]{40}'");
      expect(block).toContain('|| HEAD_SHA=""');
      expect(block.match(/node "[^\n]*stand-down\.mjs"[^\n]*/)?.[0])
        .toContain('${HEAD_SHA:+--head="$HEAD_SHA"}');
    });
  });
  it('SH9 has no runnable stand-down suggestion outside the five command blocks', () => {
    withExitFixture(({ source }) => {
      const blocks = [...source.matchAll(/```bash\n([\s\S]*?)```/g)]
        .filter(m => m[1].includes('conveyor/stand-down.mjs'));
      expect(blocks).toHaveLength(5);
      const prose = blocks.reduce((text, block) => text.replace(block[0], ''), source);
      expect(prose.split('\n').filter(line => /stand-down\.mjs"?\s+\{\{PR_NUM\}\}/.test(line))).toEqual([]);
    });
  });
  for (const shell of SHELLS) {
    for (const reason of EXIT_REASONS) {
      it(`SH11a ${reason} passes the looked-up head under ${shell} -e`, () => {
        withExitFixture(({ execute, source, gitLog }) => {
          const baseline = execute(BASELINE_EXITS[reason], shell);
          const result = execute(terminalExit(source, reason), shell);
          expect(baseline.status, baseline.stderr).toBe(0);
          expect(result.status, result.stderr).toBe(0);
          expect(result.calls).toHaveLength(3);
          expect(result.calls[0].args, result.stderr).toContain(`--head=${FIXTURE_HEAD}`);
          expect(result.calls.map(call => ({ ...call, args: call.args.filter(a => !a.startsWith('--head=')) }))).toEqual(baseline.calls);
          expect(readFileSync(gitLog, 'utf8').trim().split('\n')).toEqual(['ls-remote --exit-code origin refs/heads/lane/fixture-head']);
          expect(result.stderr).toContain(`HEAD-LOOKUP rc=0 head=${FIXTURE_HEAD} at=${FIXTURE_TIME}`);
        });
      });
      it.each([
        ['exit 2', '', 2], ['empty output', '', 0], ['not hex', 'nothex', 0],
        ['exit 128 with a head', FIXTURE_HEAD, 128], ['uppercase', FIXTURE_HEAD.toUpperCase(), 0],
        ['39 hex', 'a'.repeat(39), 0], ['41 hex', 'a'.repeat(41), 0],
      ])(`SH11b ${reason} preserves baseline calls under ${shell} -e for %s`, (_label, head, gitStatus) => {
        withExitFixture(({ execute, source }) => {
          const baseline = execute(BASELINE_EXITS[reason], shell);
          const result = execute(terminalExit(source, reason), shell);
          expect(baseline.status, baseline.stderr).toBe(0);
          expect(result.status, result.stderr).toBe(0);
          expect(result.calls).toEqual(baseline.calls);
          expect(result.calls.map(c => c.script)).toEqual(['stand-down.mjs', 'completion-cli.mjs', 'fix-procedure.mjs']);
          expect(result.calls[0].args.some(a => a.startsWith('--head='))).toBe(false);
        }, { head, gitStatus });
      });
      it.each(['hang', 'stdout-child'])(`SH11c ${reason} exit block runs stand-down, completion and fix-end when ls-remote hangs (${shell}, %s)`, mode => {
        withExitFixture(({ execute, source, pids }) => {
          const block = terminalExit(source, reason);
          expect(block).toContain('for _ in $(seq 1 40)');
          const baseline = execute(BASELINE_EXITS[reason], shell);
          const result = execute(block.replace('for _ in $(seq 1 40)', 'for _ in $(seq 1 6)'), shell);
          expect(result.status, result.stderr).toBe(0);
          expect(existsSync(pids), result.stderr).toBe(true);
          const recorded = readFileSync(pids, 'utf8').trim().split('\n').map(Number);
          expect(recorded).toHaveLength(2);
          // SIGKILL lands asynchronously, and a killed orphan stays a zombie (still answering kill(pid, 0)) until
          // init reaps it. Dead means gone or zombie; poll briefly, and an unreadable probe is not dead.
          const deadBy = performance.now() + 2000;
          for (const pid of recorded) {
            let state = pidIdentity(pid);
            while (state.alive !== false && performance.now() < deadBy) {
              Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
              state = pidIdentity(pid);
            }
            expect(state, `fixture descendant ${pid} survived`).toMatchObject({ alive: false });
          }
          expect(result.elapsed).toBeLessThan(mode === 'hang' ? 6000 : 3000);
          const expected = structuredClone(baseline.calls);
          if (mode !== 'hang') expected[0].args.splice(4, 0, `--head=${FIXTURE_HEAD}`);
          expect(result.calls).toEqual(expected);
          expect(result.stderr).toContain(mode === 'hang'
            ? 'HEAD-LOOKUP rc=124 head=none' : `HEAD-LOOKUP rc=0 head=${FIXTURE_HEAD}`);
        }, { mode });
      }, 10000);
    }
  }
  it.each(EXIT_REASONS)('SH11a %s also survives bash -eu', reason => {
    withExitFixture(({ execute, source }) => {
      const result = execute(terminalExit(source, reason), '/bin/bash', '-eu');
      expect(result.status, result.stderr).toBe(0);
      expect(result.calls[0].args).toContain(`--head=${FIXTURE_HEAD}`);
      expect(result.calls.map(c => c.script)).toEqual(['stand-down.mjs', 'completion-cli.mjs', 'fix-procedure.mjs']);
    });
  });
});

it('SH5 CLI posts once with the supplied full head at the end of the trailer', () => {
  withExitFixture(({ root, put, env }) => {
    // Exercise actual CLI source with explicit ports, including repo identity and claim release.
    const cli = put('scripts/conveyor/stand-down.mjs', standDownSource);
    put('scripts/lib/constellation-repos.mjs', "export const repoKeyForSlug = slug => slug === 'fixture/repo' ? 'fixture' : null;");
    put('scripts/lib/bounded-child.mjs', 'export const resolveChildTimeoutMs = () => 2000;');
    put('scripts/lib/marker-authorship.mjs', "export const isTrustedMarkerAuthor = c => c?.author?.login === 'fixture-bot';\nexport const isAutomationAuthored = isTrustedMarkerAuthor;");
    put('scripts/lib/github-app-identity.mjs', "export const readBotLogins = () => ['fixture-bot'];");
    put('scripts/lib/policy-cascade.mjs', "export const cascadePolicy = () => { throw new Error('unexpected settings read'); };");
    put('scripts/conveyor/fix-dispatch-claim.mjs', 'export const releaseSessionFixDispatchClaims = () => ({ released: [] });');
    const driver = put('driver.mjs', `
      import child from 'node:child_process';
      import { syncBuiltinESMExports } from 'node:module';
      import { appendFileSync } from 'node:fs';
      child.execFileSync = (cmd, args) => {
        if (cmd !== 'gh') throw new Error('unexpected command: ' + cmd);
        appendFileSync(process.env.FIXTURE_CALLS, JSON.stringify(args) + '\\n');
        return '';
      };
      syncBuiltinESMExports();
      process.argv = [process.execPath, ${JSON.stringify(cli)}, '123', '--repo=fixture/repo',
        '--who=s', '--reason=needs-judgment', '--head=${FIXTURE_HEAD}'];
      await import(${JSON.stringify(cli)});
    `);
    const result = spawnSync(process.execPath, [driver], { cwd: root, env, encoding: 'utf8', timeout: 5000, maxBuffer: 65536 });
    expect(result.error).toBeUndefined();
    expect(result.status, result.stderr).toBe(0);
    const calls = readFileSync(env.FIXTURE_CALLS, 'utf8').trim().split('\n').map(JSON.parse);
    const posts = calls.filter(args => args[0] === 'pr' && args[1] === 'comment');
    expect(posts).toHaveLength(1);
    expect(posts[0][posts[0].indexOf('--body') + 1]).toMatch(new RegExp(`head=${FIXTURE_HEAD} -->$`));
  });
});

it.each(['on', 'off'])('SH12/SH12b moved head with lapseOnNewHead=%s still refuses a no-code preview', lapseOnNewHead => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(FIXTURE_TIME));
  try {
    const live = 'b'.repeat(40);
    const trusted = (body, id) => ({ body, id, author: { login: 'web-everything', __typename: 'Bot', databaseId: 332649731 }, createdAt: FIXTURE_TIME });
    const stop = trusted(buildStandDownComment({ reason: 'needs-judgment', head: FIXTURE_HEAD }), 'stop');
    expect(standDownLapse(stop, live, { lapseOnNewHead })).toEqual(lapseOnNewHead === 'on'
      ? { fromHead: FIXTURE_HEAD, toHead: live, reason: 'needs-judgment' } : null);
    const begin = trusted(`🔒 conveyor fix-begin — fix claim held\n\n**Branch:** \`lane/fixture-head\` at \`${FIXTURE_HEAD}\`\n<!-- fix-claim who=fixture-session -->`, 'begin');
    const gh = vi.fn(args => {
      expect(args).toEqual(['pr', 'view', '123', '--repo=fixture/repo', '--json', 'comments,labels,headRefOid']);
      return JSON.stringify({ comments: [begin, stop], labels: [], commits: [], headRefOid: live });
    });
    expect(() => runStandDownAnswer(['123', '--repo=fixture/repo', '--actor=fixture-operator',
      '--channel=probe', '--reason=fixture', '--disposition=rearm-review', '--no-code-owed', '--preview'], { gh })).toThrow('head moved');
    expect(gh).toHaveBeenCalledTimes(1);
  } finally { vi.useRealTimers(); }
});


describe('exact head commit date (bounded, injected reads)', () => {
  const head = 'a'.repeat(40);
  const date = '2026-11-25T13:02:59Z';
  const canonicalDate = new Date(date).toISOString();
  const clock = Date.parse(date);
  const response = { sha: head, committer: { date } };
  const read = async (over = {}, output = response, live = { headRefOid: head }) => {
    const helperPath = '../head-commit-date.mjs';
    const { readHeadCommitDate } = await import(/* @vite-ignore */ helperPath);
    const exec = vi.fn((_file, args) => {
      const value = args[0] === 'api' ? output : live;
      if (value instanceof Error) throw value;
      return typeof value === 'string' ? value : JSON.stringify(value);
    });
    const value = readHeadCommitDate({ repo: 'o/n', number: 225, headRefOid: head, exec, now: () => clock, ...over });
    return { value, exec };
  };
  it('head-date-exact-sha', async () => {
    const { value, exec } = await read({ headRefOid: head.toUpperCase() });
    expect(value).toEqual({ ok: true, value: canonicalDate });
    expect(exec.mock.calls.map(c => c[1])).toEqual([
      ['api', `repos/o/n/git/commits/${head}`],
      ['pr', 'view', '225', '--json', 'headRefOid', '--repo=o/n'],
    ]);
    for (const [file, , opts] of exec.mock.calls) {
      expect(file).toBe('gh');
      expect(opts).toMatchObject({ encoding: 'utf8', timeout: 60_000, maxBuffer: 1_048_576 });
    }
  });
  it.each([undefined, null])('head-date-requires-explicit-repo %s', async repo => {
    const { value, exec } = await read({ repo });
    expect(value).toBeNull();
    expect(exec).not.toHaveBeenCalled();
  });
  it.each(['o', 'o/n/x', '../x', './x', 'o/..', 'o/.', 'o/n/', '', {}, 'o/n\n'])('head-date-invalid-repo %j', async repo => {
    const { value, exec } = await read({ repo }); expect(value).toBeNull(); expect(exec).not.toHaveBeenCalled();
  });
  it.each(['not-hex', 'a'.repeat(6), 'a'.repeat(12), 'a'.repeat(41), '../x', '-x'])('head-date-unsafe-sha %s', async headRefOid => {
    const { value, exec } = await read({ headRefOid }); expect(value).toEqual({ ok: false, reason: 'invalid arguments' }); expect(exec).not.toHaveBeenCalled();
  });
  it.each([0, -1, 1.5, '225', null])('head-date-invalid-number %j', async number => {
    const { value, exec } = await read({ number }); expect(value).toEqual({ ok: false, reason: 'invalid arguments' }); expect(exec).not.toHaveBeenCalled();
  });
  it.each([
    ['head-date-malformed-json', '{'], ['head-date-missing-date', { sha: head }],
    ['head-date-invalid-date', { sha: head, committer: { date: 'not-a-date' } }],
    ...[1, null, {}].map(date => ['head-date-non-string-date', { sha: head, committer: { date } }]),
    ['head-date-wrong-returned-sha', { ...response, sha: 'b'.repeat(40) }],
    ['head-date-timeout', Object.assign(new Error('timeout'), { code: 'timeout' })],
  ])('%s', async (_name, output) => {
    const { value, exec } = await read({}, output); expect(value).toEqual({ ok: false, reason: expect.any(String) }); expect(exec).toHaveBeenCalledTimes(1);
  });
  it.each([
    ['head-date-head-moved-after-read', { headRefOid: 'b'.repeat(40) }],
    ['head-date-live-head-reread-fails', new Error('head unreadable')],
    ['head-date-live-head-malformed', '{'], ['head-date-live-head-abbreviated', { headRefOid: 'a'.repeat(12) }],
  ])('%s', async (_name, live) => {
    const { value, exec } = await read({}, response, live); expect(value).toEqual({ ok: false, reason: expect.any(String) }); expect(exec).toHaveBeenCalledTimes(2);
  });
  it.each([
    ['head-date-future-dated-refused', 86_400_000, false], ['head-date-within-skew-tolerance-accepted', 240_000, true],
    ['head-date-future-boundary', 300_000, true], ['head-date-future-boundary-plus-one', 300_001, false],
  ])('%s', async (_name, offset, accepted) => {
    const future = new Date(clock + offset).toISOString();
    const { value, exec } = await read({}, { ...response, committer: { date: future } });
    expect(value).toEqual(accepted ? { ok: true, value: future } : { ok: false, reason: 'head commit date in the future' });
    expect(exec).toHaveBeenCalledTimes(accepted ? 2 : 1);
  });
  it.each([NaN, Infinity, -Infinity, '1', null])('head-date-invalid-clock %j', async ms => {
    expect((await read({ now: () => ms })).value).toEqual({ ok: false, reason: 'clock unreadable' });
  });
  it.each([NaN, Infinity, -1, '300000', null])('head-date-invalid-tolerance %j', async toleranceMs => {
    expect((await read({ toleranceMs })).value).toEqual({ ok: false, reason: 'invalid arguments' });
  });
  it('head-date-required-injection', async () => {
    expect((await read({ exec: undefined })).value).toEqual({ ok: false, reason: 'invalid arguments' });
    expect((await read({ now: undefined })).value).toEqual({ ok: false, reason: 'clock unreadable' });
    expect((await read({ now: () => { throw Error('clock'); } })).value).toEqual({ ok: false, reason: 'clock unreadable' });
  });
  it('head-date-equal-timestamp', async () => {
    const { value } = await read(); expect(value).toEqual({ ok: true, value: canonicalDate });
    const c = { body: buildStandDownComment({ reason: 'needs-judgment' }), author: AUTOMATION, createdAt: date };
    expect(standDownLapse(c, head, { headChangedAt: value.value, lapseOnNewHead: 'on' })).toBeNull();
  });
});


it('fake-gh caps the oldest commits independently of the exact head route', async () => {
  const { listCommits, createFakeGithub } = await import('./helpers/fake-gh.mjs');
  const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-11-27T00:00:00Z'));
  const root = mkdtempSync(resolve(tmpdir(), 'head-route-fixture-'));
  const git = args => {
    const r = spawnSync('git', args, { cwd: root, encoding: 'utf8', timeout: 10_000, maxBuffer: 4 * 1024 * 1024,
      env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_TERMINAL_PROMPT: '0' } });
    expect(r.status, r.stderr).toBe(0); return r.stdout.trim();
  };
  try {
    git(['init', '-b', 'main']);
    const data = Array.from({ length: 226 }, (_, i) => `commit refs/heads/${i === 0 ? 'main' : 'fixture'}\nmark :${i + 1}\nauthor Fixture <fixture@example.test> ${1700000000 + i} +0000\ncommitter Fixture <fixture@example.test> ${1700000000 + i} +0000\ndata 1\nx\n${i ? `from :${i}\n` : ''}\n`).join('') + 'done\n';
    const imported = spawnSync('git', ['fast-import', '--quiet'], { cwd: root, input: data, encoding: 'utf8', timeout: 10_000,
      env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' } });
    expect(imported.status, imported.stderr).toBe(0);
    const head = git(['rev-parse', 'fixture']);
    const commits = listCommits(root, 'main', 'fixture', { commitsLimit: 100 });
    expect(commits).toHaveLength(100); expect(commits.some(c => c.oid === head)).toBe(false);
    expect(commits.every(c => Number.isFinite(Date.parse(c.committedDate)))).toBe(true);
    expect(Date.parse(commits[0].committedDate)).toBeLessThan(Date.parse(commits.at(-1).committedDate));
    const date = '2026-11-25T13:02:59Z';
    const fake = createFakeGithub({ root: resolve(root, 'fake'), repos: [{ slug: 'o/n', originPath: root, commitsLimit: 100,
      headCommitDates: { [head]: date } }] });
    const number = fake.openPr({ repo: 'o/n', head: 'fixture' });
    const shim = resolve(HERE, 'helpers/fake-gh-shim.mjs');
    const clockPreload = resolve(root, 'clock.mjs');
    writeFileSync(clockPreload, `Date.now = () => ${Date.parse('2026-11-27T00:00:00Z')};`);
    const run = args => spawnSync(process.execPath, ['--import', clockPreload, shim, ...args], { cwd: root, env: { ...process.env, ...fake.env },
      encoding: 'utf8', timeout: 10_000, maxBuffer: 4 * 1024 * 1024 });
    const capped = run(['pr', 'view', String(number), '--repo', 'o/n', '--json', 'commits']);
    expect(capped.status, capped.stderr).toBe(0); expect(JSON.parse(capped.stdout).commits).toEqual(commits);
    const direct = run(['api', `repos/{owner}/{repo}/git/commits/${head}`]);
    expect(direct.status, direct.stderr).toBe(0); expect(JSON.parse(direct.stdout)).toEqual({ sha: head, committer: { date } });
    const unknown = run(['api', `repos/o/n/git/commits/${'f'.repeat(40)}`]); expect(unknown.status).not.toBe(0);
    fake.fault({ verb: 'api', kind: 'network' });
    expect(run(['api', `repos/o/n/git/commits/${head}`]).status).not.toBe(0);
    for (const call of fake.calls()) expect(call.argv).not.toContain('');
  } finally { clock.mockRestore(); rmSync(root, { recursive: true, force: true }); }
}, 30_000);
