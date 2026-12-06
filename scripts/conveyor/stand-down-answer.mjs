#!/usr/bin/env node
/** Explicit operator ceremony only. Contract: we:scripts/conveyor/stand-down-answer.md#head-commit-evidence. */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { rearmWindow } from './rearm-review.mjs';
import { readHeadCommitDate } from './head-commit-date.mjs';
import { standDownHead } from './stand-down.mjs';
import { OPERATOR_LOGINS } from '../lib/marker-authorship.mjs';
import { LIST_COMMENTS_PAGE_SIZE, readCompletePrComments } from './pr-comments-complete.mjs';
import { unresolvedStandDownIndices } from './reconcile-core.mjs';
import { buildOperatorAnswer, buildStandDownRelease, noAnswerBetween, latestUnresolvedStandDown, parseOperatorAnswer, isTerminalStandDown, noCodeRearmPlan, noCodeRearmWindowHonours, isNoCodeRearmAnswer, legacyReleaseCandidates, readNoCodeRedTeamStatus, redTeamPendingBlocksNoCodeRearm } from './stand-down-answer-core.mjs';

const namedStandDownHead = c => standDownHead(c.body)?.toLowerCase();
function requireNoCodeHead(snapshot, target) {
  const live = String(snapshot.headRefOid ?? '').toLowerCase();
  const named = namedStandDownHead(target);
  if (live.length !== 40 || !/^[0-9a-f]{40}$/.test(live)) throw new Error('rearm-review --no-code-owed refused: live head is not a 40-hex SHA');
  if (named && !live.startsWith(named)) throw new Error('rearm-review --no-code-owed refused: head moved since the stand-down');
  if (!named) throw new Error('rearm-review --no-code-owed refused: stand-down has no head; record a new stand-down with the current head');
  return live;
}

function failedNoCodeStandDownToRearm(snapshot, noCodeOwed) {
  if (!noCodeOwed) return null;
  const { comments, headRefOid } = snapshot;
  const plan = noCodeRearmPlan({ comments, headRefOid, labels: snapshot.labels?.map(l => l.name) });
  if (plan.state !== 'spent') return null;
  const prior = comments.find(c => String(c.id) === plan.answerId);
  const answer = parseOperatorAnswer(prior);
  const replacement = { ...answer, supersedes: plan.answerId };
  if (!noCodeRearmWindowHonours(comments, replacement, headRefOid)) return null;
  const target = comments.find(c => String(c.id) === answer.standDownId && isTerminalStandDown(c));
  return target ? { target, supersedes: plan.answerId } : null;
}

/**
 * ONLY an operator `rearm-review` may supersede an ALREADY-ANSWERED stand-down (#6748: the answer is exactly what
 * deadlocked the PR). Requires `status:answered-waiting-fixer` AND an unchanged head (no commit newer than the
 * stand-down). Fails closed on a missing label, id, or unreadable date. Returns {target, supersedes} or null.
 */
function answeredStandDownToRearm(snapshot, noCodeOwed, { readDate }) {
  const { comments, labels } = snapshot;
  if (!Array.isArray(labels) || !labels.some((l) => l?.name === 'status:answered-waiting-fixer')) return null;
  for (let i = comments.length - 1; i >= 0; i -= 1) {
    const c = comments[i];
    if (!isTerminalStandDown(c)) continue;
    // The guard (rearm-review.mjs#rearmWindow) honours only ITS window's latest stand-down: any other target is refused.
    const win = rearmWindow(comments);
    if (!win.wouldHonour({ standDownId: String(c.id), disposition: 'rearm-review', noCodeOwed })) return null;
    let prior = null;
    for (let j = i + 1; j < comments.length; j += 1) {
      if (parseOperatorAnswer(comments[j])?.standDownId === String(c.id)) prior = comments[j]; // LAST answer wins
    }
    if (!c.id || !prior?.id) return null;
    // Replay guard: only a cap-ignored answer may be replaced by an explicit no-code ruling.
    if (parseOperatorAnswer(prior).disposition === 'rearm-review' && !(noCodeOwed && win.capBlocked)) return null;
    // Same head: SHA identity when the stand-down names its head; else the head's commit must not post-date it
    // using exact commit evidence followed by a live-head re-read.
    if (noCodeOwed) requireNoCodeHead(snapshot, c);
    const named = namedStandDownHead(c); // shared machine-trailer / legacy-head reader
    const live = String(snapshot.headRefOid ?? '').toLowerCase();
    if (!/^[0-9a-f]{40}$/.test(live)) return null;
    if (named) return live.startsWith(named) ? { target: c, supersedes: String(prior.id) } : null;
    const standAt = Date.parse(c.createdAt);
    const date = readDate();
    const headAt = date?.ok ? Date.parse(date.value) : NaN;
    if (!Number.isFinite(standAt) || !Number.isFinite(headAt) || headAt > standAt) return null;
    return prior.id ? { target: c, supersedes: String(prior.id), legacyHead: live } : null;
  }
  return null;
}

export function runStandDownAnswer(argv, { now = Date.now, readRedTeamStatus = readNoCodeRedTeamStatus, gh = (args, opts = {}) => execFileSync('gh', args, {
  encoding: 'utf8', timeout: 60_000, maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'], ...opts,
}) } = {}) {
  const [pr, ...args] = argv;
  if (!/^[1-9]\d*$/.test(pr ?? '')) throw new Error('PR must be a positive integer');
  const flags = {};
  for (const arg of args) {
    const booleanFlag = arg === '--no-code-owed' ? 'noCodeOwed' : arg === '--preview' ? 'preview' : null;
    if (booleanFlag && !Object.hasOwn(flags, booleanFlag)) {
      flags[booleanFlag] = true;
      continue;
    }
    const m = arg.match(/^--(repo|reason|actor|channel|disposition|release-for|releases)=([\s\S]*)$/);
    if (!m || Object.hasOwn(flags, m[1])) throw new Error(`unknown or duplicate argument: ${arg}`);
    flags[m[1]] = m[2];
  }
  for (const key of ['repo', 'reason', 'actor', 'channel']) {
    if (!flags[key]?.trim()) throw new Error(`--${key} is required and must be non-empty`);
  }
  if (!/^[\w.-]+\/[\w.-]+$/.test(flags.repo)) throw new Error('--repo must be owner/name');
  const releaseMode = Object.hasOwn(flags, 'release-for') || Object.hasOwn(flags, 'releases');
  if (Object.hasOwn(flags, 'release-for') && (!/^[\w=-]+$/.test(flags['release-for']) || /[\r\n]/.test(flags['release-for']))) {
    throw new Error('release refused: --release-for must be a comment id');
  }
  let releases;
  if (Object.hasOwn(flags, 'releases')) {
    releases = flags.releases.split(',');
    if (releases.length < 1 || releases.length > 20 || releases.some(r => !/^([\w=-]+)@([0-9a-f]{64})$/.test(r) || /[\r\n]/.test(r))
      || new Set(releases.map(r => r.split('@')[0])).size !== releases.length) {
      throw new Error('release refused: --releases must list 1-20 unique <id>@<sha256> entries');
    }
  }
  // Validate the ceremony before any IO. --reason is deliberately never trimmed or paraphrased.
  buildOperatorAnswer({ standDownId: 'validation', ...flags, ...(releaseMode ? { noCodeOwed: undefined } : {}) });
  if (releaseMode && !flags.preview && (!flags['release-for'] || !releases)) {
    throw new Error('release refused: a write requires both --release-for and --releases; preview the complete eligible set first');
  }
  if (flags['release-for'] && (Object.hasOwn(flags, 'disposition') || flags.noCodeOwed)) {
    throw new Error('release refused: --release-for forbids --disposition and --no-code-owed');
  }
  if (releases && !flags['release-for'] && (flags.disposition !== 'rearm-review' || !flags.noCodeOwed)) {
    throw new Error('release refused: --releases requires --disposition=rearm-review --no-code-owed');
  }
  let snapshot;
  try {
    snapshot = JSON.parse(gh(['pr', 'view', pr, `--repo=${flags.repo}`, '--json', 'comments,labels,headRefOid']));
  } catch (error) {
    throw new Error(`Could not read comments for ${flags.repo} PR #${pr}: ${String(error.message || error).split(/[\r\n]/)[0]}`);
  }
  if (releaseMode || (Array.isArray(snapshot?.comments) && snapshot.comments.length >= LIST_COMMENTS_PAGE_SIZE)) {
    try {
      snapshot.comments = readCompletePrComments(pr, { repo: flags.repo, gh: args => JSON.parse(gh(args)), maxPages: 10 });
    } catch (error) {
      throw new Error(`${releaseMode ? 'release' : 'answer'} refused: the complete comment thread could not be read (${String(error.message || error).split(/[\r\n]/)[0]})`);
    }
  }
  if (flags.noCodeOwed || releaseMode) {
    if (!Array.isArray(snapshot.labels) || snapshot.labels.some(l => typeof l?.name !== 'string')) {
      throw new Error('rearm-review --no-code-owed refused: PR labels were not returned completely');
    }
    if (snapshot.labels.some(l => l.name === 'red-team:blocked')) {
      throw new Error('rearm-review --no-code-owed refused: red-team:blocked stands, a fix is owed');
    }
    if (snapshot.labels.some(l => l.name === 'red-team:pending')) {
      const message = 'rearm-review --no-code-owed refused: red-team:pending, a security verdict is not final';
      if (releaseMode) throw new Error(message);
      let redTeamStatus;
      try { redTeamStatus = readRedTeamStatus({ repo: flags.repo, pr: Number(pr), head: snapshot.headRefOid }); }
      catch { redTeamStatus = { unreadable: true }; }
      if (redTeamStatus === undefined) redTeamStatus = { unreadable: true };
      const pending = redTeamPendingBlocksNoCodeRearm({ labels: snapshot.labels.map(l => l.name),
        comments: snapshot.comments, headRefOid: snapshot.headRefOid, redTeamStatus });
      if (pending.blocks) throw new Error(`${message} (${pending.reason})`);
    }
  }
  let dateRead = false, dateEvidence;
  const readDate = () => {
    if (!dateRead) {
      dateRead = true;
      dateEvidence = readHeadCommitDate({ repo: flags.repo, number: Number(pr), headRefOid: snapshot.headRefOid,
        exec: (_file, args, opts) => gh(args, opts), now });
    }
    return dateEvidence;
  };
  const headDate = () => { const date = readDate(); return date?.ok ? date.value : null; };
  const refuseLeftovers = (comments, headChangedAt, excluded = new Set()) => {
    const leftover = unresolvedStandDownIndices(comments, { headRefOid: snapshot.headRefOid, headChangedAt })
      .filter(i => !excluded.has(i));
    if (leftover.length) throw new Error(`answer refused: it would leave stand-down(s) ${leftover.map(i => String(comments[i].id)).join(', ')} unresolved, so the PR would stay held`);
  };
  const releaseRows = (current, target, answer, headChangedAt) => {
    const rows = legacyReleaseCandidates(current.comments, {
      candidateIndices: unresolvedStandDownIndices(current.comments), targetIndex: current.comments.indexOf(target),
      answer, headRefOid: current.headRefOid, headChangedAt,
    });
    const eligible = rows.filter(r => r.eligible), exact = eligible.map(r => `${r.id}@${r.digest}`);
    if (releases && (releases.length !== exact.length || releases.some(r => !exact.includes(r)))) {
      throw new Error(`release refused: eligible releases are ${exact.join(',') || 'none'}; --releases must equal them`);
    }
    if (!exact.length) throw new Error('release refused: no earlier stand-down is eligible for release');
    return { rows, eligible, exact };
  };
  const releasePreview = (target, answer, pending) => {
    const headChangedAt = headDate();
    const { rows, eligible, exact } = releaseRows(snapshot, target, answer, headChangedAt);
    refuseLeftovers([...snapshot.comments, ...(pending ? [pending] : [])], headChangedAt, new Set(eligible.map(r => r.index)));
    return JSON.stringify({ ok: true, preview: true, pr: Number(pr),
      ...(flags['release-for'] ? { releaseFor: flags['release-for'] } : { target: String(target.id) }),
      head: snapshot.headRefOid.toLowerCase(), commentsComplete: true,
      eligibleReleases: rows.map(({ id, eligible, why, digest }) => ({ id, eligible, why, digest })),
      releasesFlag: `--releases=${exact.join(',')}`, leftover: [] });
  };
  if (flags['release-for']) {
    const at = snapshot.comments.findIndex(c => String(c.id) === flags['release-for']);
    if (at < 0) throw new Error('release refused: answer was not found');
    const answer = parseOperatorAnswer(snapshot.comments[at]);
    if (!isNoCodeRearmAnswer(answer) || typeof answer.head !== 'string' || !/^[a-f0-9]{40}$/i.test(answer.head)) {
      throw new Error('release refused: --release-for must name a head-bound no-code rearm-review answer');
    }
    if (typeof snapshot.headRefOid !== 'string' || answer.head.toLowerCase() !== snapshot.headRefOid.toLowerCase()) {
      throw new Error('release refused: answer head does not match the live head');
    }
    const namesEarlier = (answer, index) => snapshot.comments.slice(0, index)
      .find(c => String(c.id) === answer.standDownId && isTerminalStandDown(c));
    if (!noAnswerBetween(snapshot.comments, at, snapshot.comments.length)) {
      throw new Error('release refused: a later operator answer stands; preview against it (--release-for must name the latest operator answer)');
    }
    const target = namesEarlier(answer, at);
    if (!target) throw new Error('release refused: answer must name an earlier terminal stand-down');
    if (flags.preview) return releasePreview(target, answer);
    const headChangedAt = headDate();
    const { exact } = releaseRows(snapshot, target, answer, headChangedAt);
    const body = buildStandDownRelease({ answerId: String(snapshot.comments[at].id),
      answerDigest: createHash('sha256').update(snapshot.comments[at].body).digest('hex'), standDownId: answer.standDownId,
      releases: releases.map(r => { const [id, digest] = r.split('@'); return { id, digest }; }),
      head: answer.head, reason: flags.reason, actor: flags.actor, channel: flags.channel });
    if (body.length > 65536) throw new Error('release refused: record exceeds GitHub comment limit; shorten the reason and re-run the preview');
    const pending = { id: '__pending__', body, author: { login: OPERATOR_LOGINS[0] } };
    refuseLeftovers([...snapshot.comments, pending], headChangedAt);
    let fresh;
    try {
      fresh = JSON.parse(gh(['pr', 'view', pr, `--repo=${flags.repo}`, '--json', 'labels,headRefOid']));
      fresh.comments = readCompletePrComments(pr, { repo: flags.repo, gh: args => JSON.parse(gh(args)), maxPages: 10 });
    } catch (error) {
      throw new Error(`release refused: fresh PR evidence could not be read; re-run (${String(error.message || error).split(/[\r\n]/)[0]})`);
    }
    const labelSet = labels => {
      if (!Array.isArray(labels) || labels.some(l => typeof l?.name !== 'string')) return null;
      return JSON.stringify([...new Set(labels.map(l => l.name))].sort());
    };
    if (typeof fresh.headRefOid !== 'string' || !/^[0-9a-f]{40}$/i.test(fresh.headRefOid)
      || fresh.headRefOid.toLowerCase() !== snapshot.headRefOid.toLowerCase()
      || labelSet(fresh.labels) === null || labelSet(fresh.labels) !== labelSet(snapshot.labels)
      || fresh.comments.length !== snapshot.comments.length
      || fresh.comments.some((c, i) => String(c.id) !== String(snapshot.comments[i].id) || c.body !== snapshot.comments[i].body)) {
      throw new Error('release refused: the PR changed since it was read; re-run');
    }
    const freshTarget = fresh.comments.find(c => String(c.id) === answer.standDownId);
    const freshAnswer = parseOperatorAnswer(fresh.comments[at]);
    const freshRows = releaseRows(fresh, freshTarget, freshAnswer, headChangedAt);
    if (JSON.stringify(freshRows.exact) !== JSON.stringify(exact)) throw new Error('release refused: the PR changed since it was read; re-run');
    refuseLeftovers([...fresh.comments, pending], headChangedAt);
    return gh(['pr', 'comment', pr, `--repo=${flags.repo}`, '--body', body]);
  }
  let target = latestUnresolvedStandDown(snapshot.comments);
  let supersedes, legacyHead;
  if (!target && flags.disposition === 'rearm-review') ({ target, supersedes, legacyHead } = failedNoCodeStandDownToRearm(snapshot, flags.noCodeOwed)
    ?? answeredStandDownToRearm(snapshot, flags.noCodeOwed, { readDate }) ?? {});
  if (!target) throw new Error('no unresolved stand-down on this PR');
  if (flags.disposition === 'rearm-review' && !supersedes) {
    // Every rearm-review answer is checked by the guard's own window (rearm-review.mjs#rearmWindow): refuse what it would ignore.
    const win = rearmWindow(snapshot.comments);
    if (!win.wouldHonour({ ...flags, standDownId: String(target.id) })) {
      throw new Error('rearm-review refused: the guard would ignore it (stand-down is outside the guard window, or a rearm-review already stands)');
    }
  }
  if (!target.id) throw new Error('unresolved stand-down has no durable comment id');
  const head = flags.noCodeOwed ? requireNoCodeHead(snapshot, target) : null;
  const body = buildOperatorAnswer({ standDownId: String(target.id), ...flags, ...(supersedes ? { supersedes } : {}), ...(head ? { head } : {}) });
  if (body.length > 65536) throw new Error('operator answer exceeds GitHub comment limit');
  const pending = { id: '__pending__', body, author: { login: OPERATOR_LOGINS[0] } };
  if (releaseMode) return releasePreview(target, parseOperatorAnswer(pending), pending);
  const withPending = [...snapshot.comments, pending];
  const needsDate = unresolvedStandDownIndices(withPending, { headRefOid: snapshot.headRefOid })
    .some(i => !standDownHead(withPending[i].body));
  refuseLeftovers(withPending, needsDate ? headDate() : dateEvidence?.ok ? dateEvidence.value : null);
  if (legacyHead) {
    let live;
    try {
      live = JSON.parse(gh(['pr', 'view', pr, '--json', 'headRefOid', '--repo', flags.repo], {
        encoding: 'utf8', timeout: 60_000, maxBuffer: 4 * 1024 * 1024,
      }))?.headRefOid;
    } catch { throw new Error('legacy rearm-review refused: live head unreadable before post; inspect the PR before retrying'); }
    if (typeof live !== 'string' || !/^[0-9a-f]{40}$/i.test(live) || live.toLowerCase() !== legacyHead) {
      throw new Error('legacy rearm-review refused: head changed or unreadable before post; inspect the PR before retrying');
    }
  }
  if (flags.preview) return JSON.stringify({ ok: true, preview: true, pr: Number(pr), target: String(target.id), supersedes: supersedes ?? null, head, body });
  // ONE durable write; no label swap, deletion, or automatic retry after an ambiguous write failure.
  return gh(['pr', 'comment', pr, `--repo=${flags.repo}`, '--body', body]);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { process.stdout.write(String(runStandDownAnswer(process.argv.slice(2)) ?? '')); }
  catch (error) { process.stderr.write(`stand-down-answer: ${error.message}\n`); process.exitCode = 1; }
}
