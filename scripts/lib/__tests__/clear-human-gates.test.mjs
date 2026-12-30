import { gqlAccount } from './helpers/our-account-facts.mjs';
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
const advisory = (sha = head, outcome = 'accept', createdAt = '2026-11-29T00:00:00Z') => ({ author: { login: 'chalbert', ...gqlAccount('chalbert') },
  body: `**Verdict:** ${outcome}\n**Advisory outcome:** ${outcome}\nNet basis: \`${base}..${sha}\``, createdAt });
const reviewed = (sha, createdAt = '2026-11-28T00:00:00Z') => ({ author: { login: 'chalbert', ...gqlAccount('chalbert') }, body: `<!-- reviewed-sha: ${sha} -->`, createdAt });
const required = [...DECLARED_REQUIRED_STATUS_CHECKS[repo]];
const rows = [...required, 'CodeQL'].map(name => ({ name, status: 'COMPLETED', conclusion: 'SUCCESS' }));
const green = (extra = {}) => ({ repo, headSha: head, labels: ['review:human', 'review:accepted', 'advisory:accepted'],
  comments: [reviewed(head), advisory()], rollup: rows, requiredChecks: required, securityChecks: ['CodeQL'],
  codeScanning: [], redTeamClear: true, audit: { ok: true, record: { head } }, ...extra });
const refused = (extra, reason) => {
  const result = decideClearHumanGates(green(extra));
  expect(result.ok).toBe(false);
  expect(result.missing.join('; ')).toMatch(reason);
};
function assertNonCompletedChecks(decide) {
  for (const fields of [{ status: 'IN_PROGRESS' }, { status: 'QUEUED' }, {}]) {
    for (const name of [required[0], 'CodeQL', 'extra']) {
      const input = green({ rollup: [...rows.filter(row => row.name !== name), { name, ...fields, conclusion: 'SUCCESS' }] });
      expect(decide(input).ok, `${name}: ${fields.status ?? 'missing status'}`).toBe(false);
    }
  }
}

// All chronology evidence is supplied in memory; no host, checkout, cwd or remote reads.
const chronologyCases = (() => {
  const cases = [];
  const labelSets = [['advisory:accepted'], ['review:human', 'review:accepted']];
  const reviewLabels = [labelSets[1]];
  const t1 = '2026-11-29T00:00:01Z', t2 = '2026-11-29T00:00:02Z', t5 = '2026-11-29T00:00:05Z';
  const sameT5 = '2026-11-29T00:00:05.000Z', later = '2026-11-29T01:00:00Z';
  const other = 'c'.repeat(40);
  const note = (body, createdAt = later) => ({ ...advisory(), body, createdAt });
  const degraded = '⚠️ DEGRADED BASIS (`x`) — the net diff vs current main could not be resolved, x';
  const add = (group, name, comments, reason, labels = labelSets, missing) => {
    for (const set of labels) cases.push({ group, name: `${name}: ${set.join(',')}`, comments, labels: set, reason, missing });
  };
  const olderAcceptance = body => [reviewed(head), advisory(), note(body)];
  for (const body of ['net basis: corrupt', 'NET BASIS: corrupt', '**verdict:** changes',
    `**VERDICT:** accept\nnet basis: \`${base}..${other}\``]) {
    add(1, body, olderAcceptance(body), /review:/);
  }
  const undated = note('net basis: corrupt');
  delete undated.createdAt;
  add(1, 'undated lowercase basis', [reviewed(head), advisory(), undated], /timestamp/,
    labelSets, ['review: trusted advisory timestamp missing or invalid; obtain complete timestamped comments before retrying']);
  add(2, 'newer other-head marker precedes older head marker in the array',
    [reviewed(other, t5), advisory(head, 'changes', t2), reviewed(head, t1)], /no full-head record/, reviewLabels);
  for (const createdAt of [undefined, null, '', 'not-a-date', {}, ['2026-11-30T00:00:00Z'], 2026]) {
    add(3, `invalid marker time ${JSON.stringify(createdAt)}`, [advisory(), { ...reviewed(head), createdAt }], /timestamp/,
      labelSets, ['review: trusted reviewed-sha timestamp missing or invalid; obtain complete timestamped comments before retrying']);
  }
  for (const verdict of ['**verdict:** changes', '**VERDICT:** changes']) {
    add(4, verdict, [reviewed(head), note(`**Verdict:** accept\n${verdict}\nNet basis: \`${base}..${head}\``)],
      /malformed trusted advisory/, reviewLabels);
  }
  add(5, 'lowercase degraded line in a parsed acceptance',
    [note(`${advisory().body}\n${degraded.toLowerCase()}`)], /exact full head/, [labelSets[0]]);
  const malformedMarkers = [
    `<!-- REVIEWED-SHA: ${other} -->`,
    `<!-- reviewed-sha: ${other} -->\n<!-- reviewed-sha: ${head} -->`,
    `<!-- reviewed-sha: ${head} -->\n<!-- reviewed-sha: ${head} -->`,
    `<!-- reviewed-sha: corrupt -->\n<!-- reviewed-sha: ${head} -->`,
    '<!-- reviewed-sha: corrupt -->',
    `<!-- reviewed-sha : ${head} -->`,
  ];
  for (const body of malformedMarkers) {
    add(6, body, [reviewed(head), advisory(head, 'changes'), note(body)], /malformed trusted reviewed-sha/);
  }
  for (const body of ['**Advisory outcome:** changes', '**advisory outcome:** changes', degraded, degraded.toLowerCase()]) {
    add(7, body, olderAcceptance(body), body.startsWith('**') ? /malformed trusted advisory/ : /exact full head/);
  }
  for (const outcome of ['accept', 'changes']) {
    for (const timestamp of [t5, sameT5]) {
      add(8, `advisory tie accept + ${outcome} at ${timestamp}`,
        [reviewed(head), advisory(head, 'accept', t5), advisory(head, outcome, timestamp)], /share the newest timestamp/);
    }
  }
  for (const timestamp of [t5, sameT5]) {
    add(8, `marker tie with different heads at ${timestamp}`,
      [advisory(head, 'changes'), reviewed(other, t5), reviewed(head, timestamp)],
      /share the newest timestamp with different heads/, reviewLabels);
  }
  for (const body of ['Net basis: corrupt', degraded]) {
    add(9, body, [reviewed(head), advisory(head, 'accept', t5), note(body, sameT5)], /share the newest timestamp/);
  }
  add('c1', 'newer exact-head marker',
    [reviewed(other, t1), advisory(head, 'changes', t2), reviewed(head, t5)], null, reviewLabels);
  for (const timestamp of [t5, sameT5]) {
    add('c2', `same-head marker tie at ${timestamp}`,
      [advisory(head, 'changes'), reviewed(head, t5), reviewed(head, timestamp)], null, reviewLabels);
  }
  for (const body of malformedMarkers.slice(0, 2)) {
    add('c3', `older malformed marker ${body}`,
      [note(body, t1), advisory(head, 'changes', t2), reviewed(head, t5)], null, reviewLabels);
    add('c3', `newer malformed marker ${body}`,
      [reviewed(head, t1), advisory(head, 'changes', t2), note(body, t5)], /malformed trusted reviewed-sha/, reviewLabels);
  }
  for (const [body, createdAt] of [
    [`<!-- REVIEWED-SHA: ${other} -->`, later],
    [`<!-- reviewed-sha: ${other} -->`, undefined],
    [`<!-- reviewed-sha: ${other} -->\n<!-- reviewed-sha: ${head} -->`, later],
  ]) {
    add('c4', `untrusted ${body}`, [reviewed(head), advisory(), { ...note(body), author: { login: 'attacker' }, createdAt }], null);
  }
  add('c5', 'empty thread', [], /review:/);
  add('c5', 'marker-only thread', [reviewed(head)], /advisory/);
  return cases;
})();

function assertChronologyGroup(group) {
  for (const entry of chronologyCases.filter(entry => entry.group === group)) {
    const result = decideClearHumanGates(green({ labels: entry.labels, comments: entry.comments }));
    if (entry.missing) expect(result, entry.name).toEqual({ ok: false, missing: entry.missing });
    else if (entry.reason) {
      expect(result.ok, entry.name).toBe(false);
      expect(result.missing.join('; '), entry.name).toMatch(entry.reason);
    } else expect(result, entry.name).toEqual({ ok: true, missing: [] });
  }
}

describe('clear-human exact-head five-gate decider', () => {
  it('a newer trusted advisory-shaped note in any letter case supersedes an older acceptance', () => assertChronologyGroup(1));
  it('reviewed-sha is chosen by parsed timestamp, not array order', () => assertChronologyGroup(2));
  it('an unparseable reviewed-sha timestamp refuses', () => assertChronologyGroup(3));
  it('a Verdict line in any letter case counts toward the single-Verdict rule', () => assertChronologyGroup(4));
  it('a degraded-basis line in any letter case is never acceptance', () => assertChronologyGroup(5));
  it('a malformed or multiple newest reviewed-sha marker refuses', () => assertChronologyGroup(6));
  it('a newer standalone outcome or degraded-basis note supersedes an older acceptance', () => assertChronologyGroup(7));
  it('same newest advisory time refuses, whatever the notes say', () => assertChronologyGroup(8));
  it('a tie is decided before any body is read', () => {
    assertChronologyGroup(9);
    for (const entry of chronologyCases.filter(entry => entry.group === 9)) {
      const result = decideClearHumanGates(green({ labels: entry.labels, comments: entry.comments }));
      expect(decideClearHumanGates(green({ labels: entry.labels, comments: [...entry.comments].reverse() })), entry.name).toEqual(result);
      expect(result.missing.join('; '), entry.name).not.toMatch(/malformed trusted advisory/);
    }
  });
  it('the decision does not depend on comment order', () => {
    for (const entry of chronologyCases) {
      const result = decideClearHumanGates(green({ labels: entry.labels, comments: entry.comments }));
      expect(decideClearHumanGates(green({ labels: entry.labels, comments: [...entry.comments].reverse() })), entry.name).toEqual(result);
    }
  });
  it('a newer exact-head marker supersedes an older other-head marker', () => assertChronologyGroup('c1'));
  it('same-time reviewed-sha records naming the same head accept', () => assertChronologyGroup('c2'));
  it('a newer valid marker supersedes an older malformed marker', () => assertChronologyGroup('c3'));
  it('untrusted malformed or undated markers are inert', () => assertChronologyGroup('c4'));
  it('empty and marker-only threads refuse without throwing', () => assertChronologyGroup('c5'));
  it('admits all five gates', () => expect(decideClearHumanGates(green())).toEqual({ ok: true, missing: [] }));
  it('refuses a trusted advisory whose Net basis base is not a full 40-hex SHA', () => {
    for (const labels of [['advisory:accepted'], ['review:human', 'review:accepted']]) {
      const noteWithBase = value => ({ ...advisory(), body: advisory().body.replace(`${base}..`, `${value}..`) });
      for (const value of ['b', base.slice(1), `${base}b`, 'g'.repeat(40), '']) {
        const note = noteWithBase(value);
        const result = decideClearHumanGates(green({ labels, comments: [reviewed(head), note] }));
        expect(result.ok, `${labels.join(',')}: base ${JSON.stringify(value)}`).toBe(false);
        expect(result.missing).toContain('review: malformed trusted advisory; dispatch an exact-head advisory review');
        expect(decideClearHumanGates(green({ labels,
          comments: [reviewed(head), note, advisory(head, 'accept', '2026-11-29T01:00:00Z')] })))
          .toEqual({ ok: true, missing: [] });
      }
      for (const value of [base, base.toUpperCase()]) {
        expect(decideClearHumanGates(green({ labels, comments: [reviewed(head), noteWithBase(value)] })))
          .toEqual({ ok: true, missing: [] });
      }
    }
  });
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
  it.each([null, {}, [{ body: 'text' }], [{ author: { login: 'chalbert', ...gqlAccount('chalbert') } }]])('refuses malformed comments %j', comments =>
    refused({ comments }, /comments/));
  it.each([reviewed(head), advisory()])('refuses forged records %j', comment =>
    refused({ comments: [{ ...comment, author: { login: 'attacker' } }] }, /review/));
  it('refuses a newer malformed trusted advisory beside an older accept', () =>
    refused({ comments: [advisory(), { ...advisory(head, 'accept', '2026-11-29T01:00:00Z'), body: '**Verdict:** accept\nNet basis: corrupt' }] }, /malformed.*advisory/));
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
    expect(decideClearHumanGates(green({ comments: [corrupt, advisory(head, 'accept', '2026-11-29T01:00:00Z')] })).ok).toBe(true);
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
      expect(decideClearHumanGates(green({ comments: [note, advisory(head, 'accept', '2026-11-29T01:00:00Z')] })).ok).toBe(true);
    }
  });
  it.each(['ref-unresolved', 'diff-failed'])('ignores the producer degraded advisory basis: %s', degradedReason => {
    const body = renderAdvisoryNote({ read: { repo, pr: 7, disposition: 'needs-human', degraded: true, degradedReason },
      verdict: { verdict: 'accept', findings: [] } });
    const note = { ...advisory(), body };
    const result = decideClearHumanGates(green({ comments: [note] }));
    expect(result.ok).toBe(false); expect(result.missing.join('; ')).not.toMatch(/malformed/);
    expect(decideClearHumanGates(green({ comments: [note, advisory(head, 'accept', '2026-11-29T01:00:00Z')] })).ok).toBe(true);
    refused({ comments: [advisory(), { ...note, createdAt: '2026-11-29T01:00:00Z' }] }, /newest trusted advisory/);
  });
  it('reads a blocking advisory at comment 101', () => refused({ labels: ['advisory:accepted'],
    comments: [advisory(), ...Array.from({ length: 99 }, () => ({ author: { login: 'attacker' }, body: 'noise' })), advisory(head, 'changes', '2026-11-29T01:00:00Z')] }, /review/));
  it.each([undefined, false, 'clear', { roundCapped: true }])('refuses red team %j', redTeamClear =>
    refused({ redTeamClear }, /red team.*record-red-team-ruling/));
  it.each(['PENDING', 'FAILURE', 'NEUTRAL', 'SKIPPED', ''])('requires SUCCESS for required and security rows: %s', conclusion => {
    for (const name of [required[0], 'CodeQL']) refused({ rollup: rows.map(r => r.name === name ? { ...r, conclusion } : r) }, /CI|security/);
  });
  it('a check run without status is incomplete evidence', () => {
    for (const name of [required[0], 'CodeQL', 'extra']) {
      const incomplete = [{ name, conclusion: 'SUCCESS' },
        ...[undefined, null, '', 'completed'].map(status => ({ name, status, conclusion: 'SUCCESS' }))];
      for (const row of incomplete) refused({ rollup: [...rows.filter(row => row.name !== name), row] }, /CI/);
    }
    refused({ rollup: rows.map(({ status, ...row }) => row) }, /CI/);
  });
  it('an empty or missing conclusion never falls back to state', () => {
    for (const name of [required[0], 'CodeQL', 'extra']) {
      const incomplete = [{ name, status: 'COMPLETED', state: 'SUCCESS' },
        ...[undefined, null, ''].map(conclusion => ({ name, status: 'COMPLETED', conclusion, state: 'SUCCESS' }))];
      for (const row of incomplete) refused({ rollup: [...rows.filter(row => row.name !== name), row] }, /CI/);
    }
  });
  it.each([required[0], 'CodeQL', 'extra'])('missing conclusion refuses without state: %s', name => {
    for (const row of [{ name, status: 'COMPLETED' }, { name, status: 'COMPLETED', conclusion: '' }]) {
      refused({ rollup: [...rows.filter(row => row.name !== name), row] }, /CI/);
    }
  });
  it('each check row is read as exactly one kind', () => {
    for (const name of [required[0], 'CodeQL', 'extra']) {
      const malformed = [
        { name, context: name, status: 'COMPLETED', conclusion: 'SUCCESS' },
        { __typename: 'CheckRun', context: name, state: 'SUCCESS' },
        { __typename: 'StatusContext', context: name, state: 'PENDING', conclusion: 'SUCCESS' },
        { __typename: 'Other', name, status: 'COMPLETED', conclusion: 'SUCCESS' },
        { context: name, state: '' },
        { context: name },
        { __typename: 'StatusContext', context: name, state: 'SUCCESS', status: 'COMPLETED' },
        { __typename: 'StatusContext', name, context: name, state: 'SUCCESS' },
        { __typename: null, name, status: 'COMPLETED', conclusion: 'SUCCESS' },
        Object.assign(Object.create({ name }), { status: 'COMPLETED', conclusion: 'SUCCESS' }),
      ];
      for (const row of malformed) refused({ rollup: [...rows.filter(row => row.name !== name), row] }, /CI/);
    }
    for (const row of [undefined, null, [], 'SUCCESS', 1, true, {}, { name: '' }, { name: ' ' }, { context: '' }, { context: ' ' }]) {
      refused({ rollup: [...rows, row] }, /malformed check row/);
    }
    refused({ rollup: [...rows, { name: 'merge-gate', context: 'merge-gate' }] }, /malformed check row/);
  });
  it('a successful commit status and the live row shapes are valid evidence', () => {
    const liveRows = rows.map(row => ({ ...row, __typename: 'CheckRun', workflowName: 'CI', detailsUrl: '',
      startedAt: '2026-11-29T00:00:00Z', completedAt: '2026-11-29T00:00:01Z' }));
    const publication = { __typename: 'StatusContext', context: 'red-team/publication #7', state: 'SUCCESS',
      startedAt: '2026-11-29T00:00:00Z', targetUrl: '' };
    expect(decideClearHumanGates(green({ rollup: [...liveRows, publication] }))).toEqual({ ok: true, missing: [] });
    for (const name of [required[0], 'CodeQL', 'extra']) {
      for (const __typename of [undefined, 'StatusContext']) {
        const rest = rows.filter(row => row.name !== name);
        expect(decideClearHumanGates(green({ rollup: [...rest, { __typename, context: name, state: 'SUCCESS' }] })))
          .toEqual({ ok: true, missing: [] });
        refused({ rollup: [...rest, { __typename, context: name, state: 'FAILURE' }] }, /CI/);
      }
    }
    for (const verdict of ['SUCCESS', 'NEUTRAL', 'SKIPPED']) {
      for (const row of [{ name: 'extra', status: 'COMPLETED', conclusion: verdict }, { context: 'extra', state: verdict }]) {
        expect(decideClearHumanGates(green({ rollup: [...rows, row] }))).toEqual({ ok: true, missing: [] });
      }
    }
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
    const guard = "row.status === 'COMPLETED'";
    expect(source.split(guard)).toHaveLength(2);
    const mutant = source.replace(guard, 'true').replace(/from '(\.[^']+)'/g,
      (_match, specifier) => `from '${new NodeURL(specifier, url).href}'`);
    const module = await import(/* @vite-ignore */ `data:text/javascript;base64,${Buffer.from(mutant).toString('base64')}`);
    assertNonCompletedChecks(decideClearHumanGates);
    expect(() => assertNonCompletedChecks(module.decideClearHumanGates)).toThrow();
  });
  it.each([[], null, {}, Array.from({ length: 100 }, () => rows[0])])('refuses missing or truncated rollup %j', rollup => refused({ rollup }, /CI/));
  it.each([required[0], 'CodeQL'])('refuses missing check %s', name => refused({ rollup: rows.filter(r => r.name !== name) }, /CI|security/));
  it('refuses a superseded failure beside a success', () => refused({ rollup: [...rows, { name: 'extra', status: 'COMPLETED', conclusion: 'FAILURE' }, { name: 'extra', status: 'COMPLETED', conclusion: 'SUCCESS' }] }, /CI/));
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
