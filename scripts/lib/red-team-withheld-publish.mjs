/** Recover publication of a completed, head-bound red-team result without another model call. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { writeJsonAtomic, withFileLock } from './atomic-json-file.mjs';
import { redTeamStatusDir } from './drain-red-team-evidence.mjs';
import { renderRedTeamComment, redTeamCommentPosted as markerPosted, resumableRedTeamRow, headRedTeamRows, RED_TEAM_PUBLICATION_HOLD_MS } from '../operations/review-extra-seats.mjs';
import { withRedTeamCheckLock } from './red-team-check-run.mjs';
import { readStore, resolveScorecardStorePath } from '../conveyor/run-scorecard-store.mjs';
import { redTeamMarker, parseRedTeamComment, sealedBreakKeys, postedBreakKeys, redTeamBreaksAgree, redTeamHoldDecision, isFindingList } from './red-team-gate.mjs';
import { conflictingBreakFlags, publishableEvidence, breakOnAnotherRow, wholeRedTeamPass, rowsRecordBreak, recordedBreak } from './review-red-team-policy.mjs';
import { scrubPublish } from './secret-scrub.mjs';
import { createGhProvider } from './review-label-provider.mjs';
import { publishAttention } from '../operations/needs-you-feed.mjs';

export function needsPublish(status) {
  return status?.status === 'finished' && (status.result === 'ran'
    || (status.result?.status === 'ran' && ['withheld', 'error'].includes(status.result.comment)));
}

/** The fields of a finding that a status may leave out. */
const DETAIL_FIELDS = ['impactIfUnfixed', 'failure_scenario', 'findingClass', 'classBasis', 'alsoClasses',
  'securityReachableToday', 'reportedSecurityClass', 'couldBeSecurity'];
const written = v => v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && !v.length);
const keyOf = f => sealedBreakKeys([{ ...f, confirmedByRecheck: true }])[0];
const placeOf = f => { const [category, , file, line, summary] = JSON.parse(keyOf(f)); return JSON.stringify([category, file, line, summary]); };
const agrees = (shown, stored) => DETAIL_FIELDS.every(name => {
  // A "no" about security stands only where the row says "no" too; no answer there is not a "no".
  if (name === 'couldBeSecurity' && shown[name] === false) return stored[name] === false;
  if (!written(shown[name]) || !written(stored[name])) return true;
  if (name === 'reportedSecurityClass') return shown[name] === stored[name];
  return keyOf({ ...stored, [name]: shown[name] }) === keyOf(stored);
});

/** A status's findings with the fields they lack read back from the seat row's finding at the same place. A field both
 *  have must say the same; null when none of that place does, when a "no" about security has no row finding behind it,
 *  or when the status leaves out an unconfirmed finding of the row (a missing break is `breakOnAnotherRow`'s). PURE. */
function completeFromSeat(findings, seatFindings) {
  const unused = [...seatFindings];
  const out = [];
  for (const shown of findings) {
    const place = placeOf(shown);
    const here = unused.filter(s => recordedBreak(s) === recordedBreak(shown) && placeOf(s) === place);
    if (!here.length) { if (shown.couldBeSecurity === false) return null; out.push(shown); continue; }
    const stored = here.find(s => agrees(shown, s));
    if (!stored) return null;
    unused.splice(unused.indexOf(stored), 1);
    const added = DETAIL_FIELDS.filter(name => !written(shown[name]) && written(stored[name])
      && !(name === 'couldBeSecurity' && stored[name] === false));
    out.push({ ...shown, ...Object.fromEntries(added.map(name => [name, stored[name]])) });
  }
  return unused.every(recordedBreak) ? out : null;
}

/** Only fixed text plus scrubbed, single-line category/location fields; keep the gate's exact grammar. */
export function renderMinimalRedTeamComment({ pr, rev, findings, omitLocation = false }) {
  const one = value => String(value ?? '').replace(/[\r\n\p{Cc}\p{Cf}]/gu, ' ').trim();
  const category = value => {
    const text = one(value).replace(/[,()]/g, ' ');
    return !text || scrubPublish(text).length ? 'uncategorised' : text;
  };
  return [redTeamMarker(pr, rev), '### Post-accept red team', '', ...findings.map((f, i) => {
    const tag = f.confirmedByRecheck ? '**confirmed**' : 'unverifiable';
    const file = one(f.file).replaceAll('`', "'");
    const at = Number.isInteger(f.line) ? `:${f.line}` : '';
    const where = !omitLocation && file ? ` \`${file}${at}\`` : '';
    return `${i + 1}. [${tag}] (${category(f.category)}, impact?)${where} — [summary withheld: failed the secret scrub]`;
  })].join('\n');
}

/** Synchronous IO shell, like the sweep. Persist retry/escalation state atomically, with a two-attempt bound. */
export function publishStoredRedTeamResult({ status, listComments, postComment, sealOnly = false,
  renderFull = renderRedTeamComment, renderMinimal = renderMinimalRedTeamComment,
  redTeamCommentPosted = markerPosted, scrub = scrubPublish,
  statusDir = redTeamStatusDir(), withLock = withFileLock,
  readStatus = path => JSON.parse(readFileSync(path, 'utf8')),
  storePath = resolveScorecardStorePath(process.env),
  readHeadRows = ({ repo, pr, head }) => headRedTeamRows(readStore({ path: storePath, strict: true }).records, pr, head, repo),
  readSeatRow,
  writeStatus,
  publishNeedsYou = publishAttention, now = () => new Date().toISOString(),
  // The lock of this head that evidence writes and publications share.
  withHeadLock = (key, fn) => withRedTeamCheckLock({ repo: key.repo, pr: key.pr, headSha: key.head }, fn),
  clock = Date.now,
} = {}) {
  const { repo, pr, head } = status;
  if (typeof repo !== 'string' || !Number.isInteger(Number(pr)) || Number(pr) <= 0
    || !/^[a-f0-9]{40}$/i.test(head ?? '')) throw Error('invalid red-team publication identity');
  const statusPath = join(statusDir, `${encodeURIComponent(repo)}-${Number(pr)}-${head}.json`);
  writeStatus ??= next => writeJsonAtomic(statusPath, next);
  return withLock(`${statusPath}.lock`, () => {
    status = readStatus(statusPath);
    if (!status || status.repo !== repo || Number(status.pr) !== Number(pr) || status.head !== head) {
      throw Error('red-team publication status identity mismatch');
    }
    if (!needsPublish(status)) return { status: 'skipped' };
    const provider = (!listComments || !postComment) ? createGhProvider() : null;
    // The slow comment read comes first, outside the head lock.
    let comments, commentsError;
    try {
      comments = listComments ? listComments() : provider.readComments(repo, pr);
      if (!Array.isArray(comments)) throw Error('red-team comments unreadable');
    } catch (error) { commentsError = error; }
    // Everything from here runs under the head lock: the rows are read inside it, and no evidence write lands between
    // that read and the post. Held for file work and one comment post; another publisher gives up after 3 s and is run
    // again, an evidence write waits (see RED_TEAM_EVIDENCE_LOCK_TRIES).
    let lockedAt, outcome, thrown;
    const decide = () => {
    let headRows;
    const rows = () => headRows ??= readHeadRows({ repo, pr, head });
    // The stored evidence's confirmed breaks, sealed into the status: the single authority every disposition reader holds on.
    let sealDirty = false;
    const seal = findings => {
      // Stored findings that cannot be read seal as unreadable (every reader holds), never as "no breaks".
      if (!isFindingList(findings)) {
        if (status.sealedBreaks !== 'unreadable') { const { sealedPosted: _p, ...rest } = status; status = { ...rest, sealedBreaks: 'unreadable' }; sealDirty = true; }
        return;
      }
      const keys = sealedBreakKeys(findings);
      // An empty list is sealed too: an unsealed status that owes publication holds every reader (red-team-sealed-status).
      if (JSON.stringify(status.sealedBreaks ?? null) !== JSON.stringify(keys)) {
        // New breaks invalidate a fallback body sealed for the old ones.
        const { sealedPosted: _stale, ...rest } = status;
        status = { ...rest, sealedBreaks: keys }; sealDirty = true;
      }
    };
    // Evidence that does not pass the one check is sealed as unreadable, never as its break list: every reader holds.
    const sealable = res => (publishableEvidence(res) ? res.findings : undefined);
    const holdLegacy = () => {
      // Its own flag: an earlier publish-failed alert must not silence this one (they name different problems).
      if (!status.legacyHoldPublished) {
        publishNeedsYou({ kind: 'red-team-legacy-ran-unreadable', pr, repo, head,
          reason: 'Legacy red-team evidence is unreadable or conflicts with the posted comment; operator review required. If another row of this head records a break, the head needs a new commit.' });
        status = { ...status, legacyHoldPublished: true };
        writeStatus(status);
      } else if (sealDirty) writeStatus(status);
      return { status: 'held' };
    };
    // THE question for the whole head, asked on every way out that seals, posts or skips. `shown` is the result about to
    // be sealed or passed over, or null when none could be read. It is compared in full, like the rows with each other.
    // Rows that cannot be read hold.
    const heldForHead = shown => {
      try {
        const all = rows(), own = wholeRedTeamPass(all);
        if (own && breakOnAnotherRow(all, own)) return true;
        if (!shown && all.length < 2 && !rowsRecordBreak(all)) return false;
        return breakOnAnotherRow(all, shown);
      } catch { return true; }
    };
    // Sealed as unreadable and written before the alert, so a failing alert write leaves the hold in place.
    const holdHead = () => {
      seal(undefined);
      if (sealDirty) { writeStatus(status); sealDirty = false; }
      return holdLegacy();
    };
    const legacy = status.result === 'ran';
    let result = status.result;
    // Throws unless the exact-head seat row is complete and self-consistent.
    const recoverLegacy = () => {
      const row = readSeatRow ? readSeatRow({ repo, pr, head }) : resumableRedTeamRow(rows(), pr, head, repo);
      // A row never writes `confirmed`, so one that says yes on its own is a conflict too.
      if (!row || row.rev !== head || !publishableEvidence(row) || row.findings.some(conflictingBreakFlags)) {
        throw Error('invalid legacy red-team evidence');
      }
      return { status: 'ran', comment: 'withheld', provider: row.provider, model: row.model,
        callId: row.callId, foldedVerdict: row.foldedVerdict, confirmedMissCount: row.confirmedMissCount,
        recheckStatus: row.recheckStatus,
        findings: row.findings.map(f => ({ ...f, confirmed: f.confirmedByRecheck === true })) };
    };
    const renderInput = res => ({ ...res, pr, rev: head, findings: res.findings.map(f => ({ ...f,
      confirmedByRecheck: f.confirmed === true || f.confirmedByRecheck === true })) });
    const escalate = () => {
      if (!status.needsYouPublished) {
        publishNeedsYou({ kind: 'red-team-publish-failed', pr, repo, head,
          reason: 'Red-team result publication failed twice; operator publication required.' });
        status = { ...status, needsYouPublished: true };
        writeStatus(status);
      } else if (sealDirty) writeStatus(status);
      return { status: 'failed' };
    };
    const failedAttempt = () => {
      // Never copy gh/model error text to the status or needs-you feed: it may contain secrets.
      if (!(status.publishAttempts >= 2)) {
        status = { ...status, publishAttempts: (status.publishAttempts ?? 0) + 1 };
        writeStatus(status);
      }
      return status.publishAttempts >= 2 ? escalate() : { status: 'retry' };
    };
    // A status may keep only some fields of a finding: the rest is read back from the newest finished seat row before
    // anything is compared, sealed or rendered. A status that says something else than that row holds the head.
    if (!legacy && isFindingList(result?.findings)) {
      let seat = null;
      try { seat = wholeRedTeamPass(rows()); } catch { /* unreadable rows hold in heldForHead */ }
      if (seat && isFindingList(seat.findings)) {
        const findings = completeFromSeat(result.findings, seat.findings);
        if (!findings) return holdHead();
        result = { ...result, findings };
      }
    }
    let conflict = false, headHeld = false;
    try {
      if (commentsError) throw commentsError;
      if (redTeamCommentPosted(comments, pr, head)) {
        // The exact-head seat row is the single authority for a bare `ran`: when it cannot be read, nothing proves the
        // posted comment shows its breaks, so the head is held (with an operator alert), never cleared by the comment.
        let recovered = null;
        if (legacy) try { recovered = recoverLegacy(); } catch { /* held below */ }
        headHeld = heldForHead(legacy ? recovered : result);
        if (!headHeld) {
          if (!legacy) {
            // A comment is already up (a crash after the post, or a hand-posted marker): the stored result is still the
            // authority, so seal it before stepping aside. The shared hold decision compares the comment to it.
            seal(sealable(result));
            if (sealDirty) writeStatus(status);
            return { status: 'skipped' };
          }
          // The readable row is sealed as the authority; the shared hold decision compares WHOLE normalized lists (not
          // counts, not a marker), so the posted comment can only add holds.
          if (recovered) seal(recovered.findings);
          // Here an empty seal against a comment that shows a break is a conflict too (the operator hears of every
          // difference). Otherwise the shared hold decision rules (it also accepts this publisher's own sealed
          // scrub-fallback body).
          const sealedNow = { breaks: status.sealedBreaks ?? [], ...(status.sealedPosted ? { posted: status.sealedPosted } : {}) };
          conflict = !recovered || !(redTeamBreaksAgree({ comments, pr, head, breaks: sealedNow.breaks }).agree
            || (sealedNow.breaks.length > 0 && !redTeamHoldDecision({ comments, pr, head, sealed: sealedNow }).held));
          if (!conflict) {
            // The posted comment now agrees with the stored evidence: lift a hold an earlier pass recorded.
            if (status.legacyHoldPublished) {
              const { legacyHoldPublished: _lifted, ...rest } = status;
              status = rest;
              sealDirty = true;
            }
            if (sealDirty) writeStatus(status);
            return { status: 'skipped' };
          }
        }
      }
    } catch { return sealOnly ? { status: 'retry' } : failedAttempt(); }
    // Outside the try: a failing alert write must not be counted as a publish attempt.
    if (headHeld) return holdHead();
    if (conflict) return holdLegacy();
    if (legacy) {
      try { result = recoverLegacy(); } catch { return heldForHead(null) ? holdHead() : holdLegacy(); }
    }
    if (heldForHead(result)) return holdHead();
    // Sealed before any post (unreadable findings seal as unreadable), so a crash or a failed post leaves the hold in place.
    seal(sealable(result));
    // `sealOnly` (a superseded head a carried result came from): record the seal, never post or escalate for it.
    if (sealOnly) {
      // Reached only with the row recovered and no posted comment in conflict (e.g. the stale one was deleted): nothing
      // is left for the legacy flag to hold on, and no post will ever lift it for a superseded head, so lift it here.
      // The carried head still holds on this seal (redTeamHoldDecision compares it with the carried comment).
      if (legacy && status.legacyHoldPublished) {
        const { legacyHoldPublished: _lifted, ...rest } = status;
        status = rest;
        sealDirty = true;
      }
      if (sealDirty) writeStatus(status);
      return { status: 'sealed' };
    }
    if (status.publishAttempts >= 2) return escalate();
    try {
      if (!publishableEvidence(result)) throw Error('red-team evidence not publishable as stored');
      const input = renderInput(result);
      const full = renderFull(input);
      let body = full;
      if (scrub(body).length) body = renderMinimal(input);
      if (scrub(body).length) body = renderMinimal({ ...input, omitLocation: true });
      if (scrub(body).length) throw Error('red-team minimal comment failed secret scrub');
      // A rendered body must still show every confirmed break to the gate, or clear would be guessed.
      const breaks = sealedBreakKeys(result.findings).length;
      if (parseRedTeamComment(body).findings.filter(f => f.confirmed).length !== breaks
        || (legacy && breaks !== result.confirmedMissCount)) {
        throw Error('red-team comment drops confirmed findings');
      }
      // A scrub fallback cannot show the sealed fields: seal the exact body posted beside the breaks, so the publisher's
      // own comment agrees with its seal (the hold decision still demands every break shown as confirmed).
      if (body !== full && breaks) {
        const posted = postedBreakKeys(parseRedTeamComment(body));
        if (JSON.stringify(status.sealedPosted ?? null) !== JSON.stringify(posted)) { status = { ...status, sealedPosted: posted }; sealDirty = true; }
      }
      if (sealDirty) { writeStatus(status); sealDirty = false; }
      // A writer stops waiting for the lock at some point: after this long, nothing read here is posted.
      if (clock() - lockedAt > RED_TEAM_PUBLICATION_HOLD_MS) return { status: 'retry' };
      if (postComment) postComment({ repo, pr, body });
      else provider.postComment(repo, pr, body);
    } catch { return failedAttempt(); }
    const { legacyHoldPublished: _posted, ...kept } = status;
    writeStatus({ ...kept, publishedAt: now(), result: { ...result, comment: 'posted' } });
    return { status: 'posted' };
    };
    withHeadLock({ repo, pr, head }, () => {
      lockedAt = clock();
      // The lock turns a throw into a failure value; carry it out unchanged.
      try { outcome = decide(); } catch (error) { thrown = { error }; }
      return { ok: true };
    });
    if (thrown) throw thrown.error;
    // Lock not taken: nothing read, sealed or posted; the next sweep runs this again.
    return outcome ?? { status: 'retry' };
  });
}
