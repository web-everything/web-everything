import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { URL as NodeURL } from 'node:url';
import { decideClearHumanGates } from '../clear-human-gates.mjs';
import { evaluateEligibility } from '../../conveyor/delegated-clear-human.mjs';
import { DECLARED_REQUIRED_STATUS_CHECKS } from '../required-status-checks.mjs';
import { renderNetBasisLine, renderAdvisoryNote } from '../../operations/review-pr.mjs';

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-11-29T00:00:00Z')); });
afterEach(() => { vi.useRealTimers(); });

const repo = 'web-everything/web-everything', head = 'a'.repeat(40), base = 'b'.repeat(40);
const advisory = (sha = head, outcome = 'accept') => ({ author: { login: 'chalbert' },
  body: `**Verdict:** ${outcome}\n**Advisory outcome:** ${outcome}\nNet basis: \`${base}..${sha}\``, createdAt: '2026-11-29T00:00:00Z' });
const reviewed = sha => ({ author: { login: 'chalbert' }, body: `<!-- reviewed-sha: ${sha} -->` });
const required = [...DECLARED_REQUIRED_STATUS_CHECKS[repo]];
const rows = [...required, 'CodeQL'].map(name => ({ name, conclusion: 'SUCCESS' }));
const green = (extra = {}) => ({ repo, headSha: head, labels: ['review:human', 'review:accepted', 'advisory:accepted'],
  comments: [reviewed(head), advisory()], rollup: rows, requiredChecks: required, securityChecks: ['CodeQL'],
  codeScanning: [], redTeamClear: true, audit: { ok: true, record: { head } }, ...extra });
const refused = (extra, reason) => {
  const result = decideClearHumanGates(green(extra));
  expect(result.ok).toBe(false);
  expect(result.missing.join('; ')).toMatch(reason);
};
function assertNonCompletedChecks(decide) {
  for (const status of ['IN_PROGRESS', 'QUEUED']) {
    for (const name of [required[0], 'CodeQL', 'extra']) {
      const input = green({ rollup: [...rows.filter(row => row.name !== name), { name, status, conclusion: 'SUCCESS' }] });
      expect(decide(input).ok, `${name}: ${status}`).toBe(false);
    }
  }
}

describe('clear-human exact-head five-gate decider', () => {
  it('admits all five gates', () => expect(decideClearHumanGates(green())).toEqual({ ok: true, missing: [] }));
  it('refuses a trusted accept with contradictory full-head Net basis lines', () => {
    const comment = { ...advisory(), body: `**Verdict:** accept\nNet basis: \`${base}..${head}\`\nNet basis: \`${base}..${'c'.repeat(40)}\`` };
    refused({ labels: ['advisory:accepted'], comments: [comment] }, /review:/);
  });
  it('refuses a trusted accept with a second unpinned Net basis line', () => {
    const comment = { ...advisory(), body: `**Verdict:** accept\nNet basis: \`${base}..${head}\`\nNet basis: \`${base}..?\`` };
    refused({ labels: ['advisory:accepted'], comments: [comment] }, /review:/);
  });
  it('admits a trusted accept with a single exact-head Net basis line', () => {
    const comment = { ...advisory(), body: `**Verdict:** accept\nNet basis: \`${base}..${head}\`` };
    expect(decideClearHumanGates(green({ labels: ['advisory:accepted'], comments: [comment] })))
      .toEqual({ ok: true, missing: [] });
  });

  it('refuses contradictory Verdict lines under the reviewed-sha route', () => {
    const note = { ...advisory(), body: `**Verdict:** accept\n**Verdict:** changes\nNet basis: \`${base}..${head}\`` };
    refused({ labels: ['review:human', 'review:accepted'], comments: [reviewed(head), note] }, /malformed trusted advisory/);
  });
  it('refuses contradictory Verdict lines under the advisory route', () => {
    const note = { ...advisory(), body: `**Verdict:** accept\n**Verdict:** changes\nNet basis: \`${base}..${head}\`` };
    refused({ labels: ['advisory:accepted'], comments: [note] }, /review:/);
  });
  it('refuses a note with no Verdict line', () => {
    const note = { ...advisory(), body: `Net basis: \`${base}..${head}\`` };
    refused({ labels: ['review:human', 'review:accepted'], comments: [reviewed(head), note] }, /review:/);
  });
  it('refuses a degraded-basis note under the reviewed-sha route', () => {
    const note = { ...advisory(), body: `${advisory().body}\n⚠️ DEGRADED BASIS (\`x\`) — the net diff vs current main could not be resolved, review is unpinned.` };
    refused({ labels: ['review:human', 'review:accepted'], comments: [reviewed(head), note] }, /exact full head/);
  });
  it('refuses a degraded-basis note under the advisory route', () => {
    const note = { ...advisory(), body: `${advisory().body}\n⚠️ DEGRADED BASIS (\`x\`) — the net diff vs current main could not be resolved, review is unpinned.` };
    refused({ labels: ['advisory:accepted'], comments: [note] }, /exact full head/);
  });
  it('the single-basis and single-verdict contracts fail when the counts are removed', async () => {
    // Mutate only this fixed module in memory; never enumerate repository files or read live evidence.
    const url = new NodeURL('../clear-human-gates.mjs', import.meta.url);
    const source = readFileSync(url, 'utf8');
    const mutant = async guard => {
      expect(source.split(guard)).toHaveLength(2);
      const body = source.replace(guard, guard === 'malformed || unpinnedNewest' ? 'malformed' : '')
        .replace(/from '(\.[^']+)'/g, (_match, specifier) => `from '${new NodeURL(specifier, url).href}'`);
      return (await import(/* @vite-ignore */ `data:text/javascript;base64,${Buffer.from(body).toString('base64')}`)).decideClearHumanGates;
    };
    const contradictory = { ...advisory(), body: `**Verdict:** accept\nNet basis: \`${base}..${head}\`\nNet basis: \`${base}..${'c'.repeat(40)}\`` };
    const unresolved = { ...advisory(), body: `**Verdict:** accept\nNet basis: \`${base}..${head}\`\nNet basis: \`${base}..?\`` };
    const single = { ...advisory(), body: `**Verdict:** accept\nNet basis: \`${base}..${head}\`` };
    const duplicateVerdict = { ...advisory(), body: `**Verdict:** accept\n**Verdict:** changes\nNet basis: \`${base}..${head}\`` };
    const degraded = { ...advisory(), body: `${advisory().body}\n⚠️ DEGRADED BASIS (\`x\`) — the net diff vs current main could not be resolved, review is unpinned.` };
    const advisoryInput = note => green({ labels: ['advisory:accepted'], comments: [note] });
    const reviewedInput = note => green({ labels: ['review:human', 'review:accepted'], comments: [reviewed(head), note] });
    const basisCount = await mutant('|| basisLines.length !== 1');
    expect(decideClearHumanGates(advisoryInput(contradictory)).ok).toBe(false);
    expect(basisCount(advisoryInput(contradictory)).ok).toBe(true);
    expect(basisCount(advisoryInput(unresolved)).ok).toBe(false);
    expect(basisCount(advisoryInput(single))).toEqual({ ok: true, missing: [] });
    const verdictCount = await mutant('|| newestVerdictLines.length !== 1');
    expect(decideClearHumanGates(reviewedInput(duplicateVerdict)).ok).toBe(false);
    expect(verdictCount(reviewedInput(duplicateVerdict)).ok).toBe(true);
    const pinnedBasis = await mutant('malformed || unpinnedNewest');
    expect(decideClearHumanGates(reviewedInput(degraded)).ok).toBe(false);
    expect(pinnedBasis(reviewedInput(degraded)).ok).toBe(true);
  });
  it('requires positive advisory acceptance rather than defaulting unknown legacy verdicts to accept', () => {
    const decide = body => decideClearHumanGates(green({ labels: ['advisory:accepted'],
      comments: [{ ...advisory(), body: `${body}\nNet basis: \`${base}..${head}\`` }] }));
    for (const verdict of ['inconclusive', 'unknown', '', 'not accept', 'acceptance unavailable']) {
      const result = decide(`**Verdict:** ${verdict}`);
      expect(result.ok, verdict).toBe(false);
      expect(result.missing.join('; ')).toMatch(/review: no full-head record/);
    }
    for (const outcome of ['inconclusive', '', '`accept', 'accept unavailable', 'accept\n**Advisory outcome:** inconclusive']) {
      const result = decide(`**Verdict:** accept\n**advisory outcome:** ${outcome}`);
      expect(result.ok, outcome).toBe(false);
      expect(result.missing.join('; ')).toMatch(/review: no full-head record/);
    }
    for (const body of ['**Verdict:** accept', '**Verdict:** ✅ pass — no blocking findings',
      '**Verdict:** 🚦 human review required\n**Advisory outcome:** `accept` — no blocking findings']) {
      expect(decide(body)).toEqual({ ok: true, missing: [] });
    }
  });
  it('normalizes an uppercase full head', () => expect(decideClearHumanGates(green({ headSha: head.toUpperCase() })).ok).toBe(true));
  it.each(['aaaaaaa', 'g'.repeat(40), '', null])('refuses invalid head %s', headSha => refused({ headSha }, /head/));
  it('refuses the #7451 shape with no review record', () => refused({ labels: ['review:pending'], comments: [] }, /review/));
  it.each([base, head.slice(0, 7), head.slice(0, 39)])('refuses reviewed-sha %s', sha =>
    refused({ labels: ['review:accepted'], comments: [reviewed(sha), advisory(head, 'changes')] }, /review: no full-head record/));
  it.each([base, head.slice(0, 7), head.slice(0, 39), `${head}a`, ''])('refuses advisory head %s', sha =>
    refused({ comments: [advisory(sha)] }, /review/));
  it('requires the advisory even with a reviewed-sha acceptance', () => refused({ comments: [reviewed(head)] }, /advisory/));
  it('accepts a reviewed-sha record with a current-head changes advisory', () =>
    expect(decideClearHumanGates(green({ comments: [reviewed(head), advisory(head, 'changes')] })).ok).toBe(true));
  it.each([null, {}, [{ body: 'text' }], [{ author: { login: 'chalbert' } }]])('refuses malformed comments %j', comments =>
    refused({ comments }, /comments/));
  it.each([reviewed(head), advisory()])('refuses forged records %j', comment =>
    refused({ comments: [{ ...comment, author: { login: 'attacker' } }] }, /review/));
  it('refuses a newer malformed trusted advisory beside an older accept', () =>
    refused({ comments: [advisory(), { ...advisory(), body: '**Verdict:** accept\nNet basis: corrupt' }] }, /malformed.*advisory/));
  it('refuses missing or invalid trusted advisory timestamps instead of exposing an older acceptance', () => {
    const malformed = { ...advisory(), body: '**Verdict:** accept\nNet basis: corrupt' };
    const newer = '2026-11-30T00:00:00Z';
    const reason = 'review: trusted advisory timestamp missing or invalid; obtain complete timestamped comments before retrying';
    for (const labels of [['advisory:accepted'], ['review:accepted']]) {
      for (const note of [advisory(), advisory(head, 'changes'), malformed]) {
        for (const createdAt of [undefined, null, '', 'not-a-date', {}, ['2026-11-30T00:00:00Z'], 2026]) {
          const uncertain = { ...note, createdAt };
          if (createdAt === undefined) delete uncertain.createdAt;
          for (const thread of [[advisory(), uncertain], [uncertain, advisory()]]) {
            expect(decideClearHumanGates(green({ labels, comments: [reviewed(head), ...thread] })))
              .toEqual({ ok: false, missing: [reason] });
          }
        }
      }
      const datedMalformed = { ...malformed, createdAt: newer };
      refused({ labels, comments: [reviewed(head), advisory(), datedMalformed] }, /malformed.*advisory/);
      refused({ labels, comments: [reviewed(head), datedMalformed, advisory()] }, /malformed.*advisory/);
      const untrusted = { ...malformed, author: { login: 'attacker' }, createdAt: undefined };
      expect(decideClearHumanGates(green({ labels, comments: [reviewed(head), advisory(), untrusted] })))
        .toEqual({ ok: true, missing: [] });
    }
    const datedChanges = { ...advisory(head, 'changes'), createdAt: newer };
    refused({ labels: ['advisory:accepted'], comments: [advisory(), datedChanges] }, /no full-head record/);
    expect(decideClearHumanGates(green({ labels: ['advisory:accepted'], comments: [datedChanges,
      { ...advisory(), createdAt: '2026-12-01T00:00:00Z' }] }))).toEqual({ ok: true, missing: [] });
  });
  it('an exact-head advisory remedies a malformed trusted advisory', () => {
    const corrupt = { ...advisory(), body: 'Net basis: corrupt' };
    refused({ comments: [corrupt] }, /malformed.*advisory/);
    expect(decideClearHumanGates(green({ comments: [corrupt, advisory()] })).ok).toBe(true);
  });
  it.each([[base, head], [null, head], [base, null], [null, null]])('accepts or ignores producer basis shapes base=%s rev=%s', (base, rev) => {
    const read = { repo, pr: 7, disposition: 'needs-human', netBasis: { base, rev }, netChangedFiles: [] };
    const bodies = [
      `**Verdict:** 🚦 human review required\n**Advisory outcome:** accept\n${renderNetBasisLine(read)}`,
      renderAdvisoryNote({ read, verdict: { verdict: 'accept', findings: [], lensVerdicts: { correctness: 'accept', security: 'accept' } } }),
    ];
    for (const body of bodies) {
      const note = { ...advisory(), body };
      const result = decideClearHumanGates(green({ comments: [note] }));
      expect(result.missing.join('; ')).not.toMatch(/malformed/);
      if (base === null || rev === null) expect(result.ok).toBe(false);
      expect(decideClearHumanGates(green({ comments: [note, advisory()] })).ok).toBe(true);
    }
  });
  it.each(['ref-unresolved', 'diff-failed'])('ignores the producer degraded advisory basis: %s', degradedReason => {
    const body = renderAdvisoryNote({ read: { repo, pr: 7, disposition: 'needs-human', degraded: true, degradedReason },
      verdict: { verdict: 'accept', findings: [] } });
    const note = { ...advisory(), body };
    const result = decideClearHumanGates(green({ comments: [note] }));
    expect(result.ok).toBe(false); expect(result.missing.join('; ')).not.toMatch(/malformed/);
    expect(decideClearHumanGates(green({ comments: [note, advisory()] })).ok).toBe(true);
    refused({ comments: [advisory(), note] }, /newest trusted advisory/);
  });
  it('reads a blocking advisory at comment 101', () => refused({ labels: ['advisory:accepted'],
    comments: [advisory(), ...Array.from({ length: 99 }, () => ({ author: { login: 'attacker' }, body: 'noise' })), advisory(head, 'changes')] }, /review/));
  it.each([undefined, false, 'clear', { roundCapped: true }])('refuses red team %j', redTeamClear =>
    refused({ redTeamClear }, /red team.*record-red-team-ruling/));
  it.each(['PENDING', 'FAILURE', 'NEUTRAL', 'SKIPPED', ''])('requires SUCCESS for required and security rows: %s', conclusion => {
    for (const name of [required[0], 'CodeQL']) refused({ rollup: rows.map(r => r.name === name ? { ...r, conclusion } : r) }, /CI|security/);
  });
  it.each(['IN_PROGRESS', 'QUEUED'])('refuses non-completed checks despite SUCCESS: %s', status => {
    for (const name of [required[0], 'CodeQL', 'extra']) {
      refused({ rollup: [...rows.filter(row => row.name !== name), { name, status, conclusion: 'SUCCESS' }] }, /CI/);
    }
  });
  it('the non-completed-check contract fails when the status guard is removed', async () => {
    // A module held in memory only: never edit the working tree's admission guard.
    const url = new NodeURL('../clear-human-gates.mjs', import.meta.url);
    const source = readFileSync(url, 'utf8');
    const guard = "(row.status !== undefined && row.status !== 'COMPLETED')";
    expect(source.split(guard)).toHaveLength(2);
    const mutant = source.replace(guard, 'false').replace(/from '(\.[^']+)'/g,
      (_match, specifier) => `from '${new NodeURL(specifier, url).href}'`);
    const module = await import(/* @vite-ignore */ `data:text/javascript;base64,${Buffer.from(mutant).toString('base64')}`);
    assertNonCompletedChecks(decideClearHumanGates);
    expect(() => assertNonCompletedChecks(module.decideClearHumanGates)).toThrow();
  });
  it.each([[], null, {}, Array.from({ length: 100 }, () => rows[0])])('refuses missing or truncated rollup %j', rollup => refused({ rollup }, /CI/));
  it.each([required[0], 'CodeQL'])('refuses missing check %s', name => refused({ rollup: rows.filter(r => r.name !== name) }, /CI|security/));
  it('refuses a superseded failure beside a success', () => refused({ rollup: [...rows, { name: 'extra', conclusion: 'FAILURE' }, { name: 'extra', conclusion: 'SUCCESS' }] }, /CI/));
  it.each([[], null, {}, [''], ['review-gate']])('refuses invalid live required set %j', requiredChecks => refused({ requiredChecks }, /CI/));
  it.each(['merge-gate', 'review-gate', 'MERGE-GATE', 'REVIEW-GATE'])('excludes the hold check %s from live requirements', name => {
    const requiredChecks = [...required, name];
    expect(decideClearHumanGates(green({ requiredChecks }))).toEqual({ ok: true, missing: [] });
    expect(decideClearHumanGates(green({ requiredChecks, rollup: [...rows, { name, conclusion: 'FAILURE' }] })).ok).toBe(true);
    refused({ requiredChecks, rollup: rows.filter(row => row.name !== required[0]) }, /CI/);
  });
  it.each([['merge-gate'], ['merge-gate', 'review-gate'], ['test', 'merge-gate', null],
    ['test', 'merge-gate', ''], ['test', 'merge-gate '], ['test', 'merge-gate\n']].map(requiredChecks => ({ requiredChecks })))(
    'still refuses invalid live requirements beside hold checks $requiredChecks', ({ requiredChecks }) => refused({ requiredChecks }, /CI/));
  it('unions the live and declared sets', () => refused({ requiredChecks: [...required, 'new-required'] }, /new-required/));
  it.each(['merge-gate-v2', 'pre-review-gate', 'deploy-gate'])('requires live-only near-miss hold check %s', name => {
    const requiredChecks = [...required, name];
    expect(required).not.toContain(name);
    refused({ requiredChecks }, /CI/);
    refused({ requiredChecks, rollup: [...rows, { name, status: 'COMPLETED', conclusion: 'FAILURE' }] }, /CI/);
    expect(decideClearHumanGates(green({ requiredChecks,
      rollup: [...rows, { name, status: 'COMPLETED', conclusion: 'SUCCESS' }] }))).toEqual({ ok: true, missing: [] });
  });
  it('refuses undeclared repositories', () => refused({ repo: 'unknown/repo' }, /undeclared/));
  it.each([undefined, null, {}, [{ number: 1 }]])('refuses unreadable or open code-scanning %j', codeScanning => refused({ codeScanning }, /security/));
  it.each([undefined, [], ['']])('refuses undeclared or invalid security checks %j', securityChecks => refused({ securityChecks }, /security/));
  it.each([null, {}, { ok: false, reason: 'WEAKENED' }, { ok: true, record: { head: base } }])('refuses missing, weakened or carried audit %j', audit => refused({ audit }, /audit/));
  it.each(['SUCCESS', 'NEUTRAL', 'SKIPPED'])('CI mirror through evaluateEligibility: %s', conclusion => {
    const rollup = rows.map(r => r.name === required[0] ? { ...r, conclusion } : r);
    const delegated = evaluateEligibility({ number: 7, headRefOid: head, labels: ['review:human', 'review:accepted', 'red-team:clear'], statusCheckRollup: rollup },
      { scoreNet: () => ({ scored: true, humanRequired: false }), redTeamClearAtHead: () => true, requiredChecks: required });
    expect(delegated.failed).toEqual([]);
    expect(decideClearHumanGates(green({ rollup })).ok).toBe(conclusion === 'SUCCESS');
  });
  it('the missing CodeQL fixture is intentionally stricter than delegated CI', () => {
    const rollup = rows.filter(r => r.name !== 'CodeQL');
    expect(evaluateEligibility({ headRefOid: head, labels: ['review:human', 'review:accepted', 'red-team:clear'], statusCheckRollup: rollup },
      { scoreNet: () => ({ scored: true, humanRequired: false }), redTeamClearAtHead: () => true, requiredChecks: required }).failed).toEqual([]);
    refused({ rollup }, /CodeQL/);
  });
});
