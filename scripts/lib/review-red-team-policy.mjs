import { isCardOnlyDiff } from '../ci-card-only.mjs';
/** Shared scheduling policy; importing it never loads a review dispatcher or CLI. */
import { redTeamRequired, VERDICTS } from './jury-core.mjs';
import { ADVISORY_OUTCOMES } from './advisory-labels.mjs';
import { advisoryLabelOutcome } from './review-advisory-outcome.mjs';
import { couldLetSomebodyIn } from './could-let-somebody-in.mjs';
import { completedRedTeamSeat, isRepoPath, isSecurityFinding, sealedBreakKeys } from './red-team-shared.mjs';
import { REVIEW_SEAT_DISPATCH_KIND } from './provider-routing.mjs';
import { FINDING_CLASSES } from './finding-class-policy.mjs';
const named = value => typeof value === 'string' && value.trim() !== '';

const plainObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const isText = v => typeof v === 'string';
const optionalText = v => v === undefined || v === null || isText(v);
const textOrNull = v => v === null || isText(v);

/** A file read as a comment can show it: a path of the repository, short enough to post whole, and not the word the
 *  writer puts for an empty list. One check for the writer and a stored row. PURE. */
export const isListedReadPath = p => isRepoPath(p) && p.length <= STORED_TEXT_LIMIT && p !== 'none';
const listedPaths = v => Array.isArray(v) && Array.from(v).every(isListedReadPath);

/** The files read behind a "no": at least one. One check for a re-check's answer and a stored finding. */
const readPaths = v => listedPaths(v) && v.length > 0;

/** A "no" is read only from a fixed form: every required field there, every value of its type, no other field. */
const inForm = (value, required, optional = {}) => plainObject(value)
  && Object.entries(required).every(([key, ok]) => Object.hasOwn(value, key) && ok(value[key]))
  && Object.keys(value).every(key => Object.hasOwn(required, key) || (Object.hasOwn(optional, key) && optional[key](value[key])));

/** A red-team finding as its reviewer wrote it (we:scripts/operations/review-extra-seats.mjs#parseSeatAnswer). */
const SEAT_FINDING = { summary: named, category: named, file: textOrNull, line: v => v === null || Number.isInteger(v),
  impactIfUnfixed: named, failure_scenario: isText, findingClass: v => FINDING_CLASSES.includes(v), classBasis: named };
export const seatFindingSaysNo = raw => inForm(raw, SEAT_FINDING) && !couldBeSecurity(raw);

/** The one re-check reason that agrees with "not confirmed". */
const REFUTED = 'relevant code refutes claim';
/** The two that contradict it; a stored row carrying one is no "no". */
const CONTRADICTS_REFUTAL = ['demonstrated break', 'insufficient evidence'];

/** One re-check answer as written: every field of the answer shape, both negatives explicit. */
const RECHECK_ENTRY = { index: Number.isInteger, confirmed: v => v === false, unverifiable: v => v === false, reason: v => v === REFUTED,
  filesRead: readPaths, findingClass: v => FINDING_CLASSES.includes(v), classBasis: named };
export const recheckEntrySaysNo = entry => inForm(entry, RECHECK_ENTRY) && !answerCouldBeSecurity(entry);

/** The whole re-check answer: exactly one such entry for each of the `count` findings, by index, and nothing else. */
export const recheckSaysNo = (value, count) => inForm(value, { checks: Array.isArray }) && value.checks.length === count
  && Array.from(value.checks).every(c => recheckEntrySaysNo(c) && c.index >= 0 && c.index < count)
  && new Set(value.checks.map(c => c.index)).size === count;

/** The fields a stored finding may carry, with the type each must have. */
const STORED_FINDING = { summary: named, category: named, confirmedByRecheck: v => v === false, couldBeSecurity: v => v === false,
  filesRead: Array.isArray };
const STORED_FINDING_OPTIONAL = { file: optionalText, line: v => v === null || v === undefined || Number.isInteger(v),
  impactIfUnfixed: optionalText, failure_scenario: optionalText, recheckReason: v => (v === undefined || v === null || isText(v)) && !CONTRADICTS_REFUTAL.includes(v), classBasis: optionalText,
  recheckOutcome: v => v === undefined || v === 'not confirmed', confirmed: v => v === undefined || v === false,
  unverifiable: v => v === undefined || v === false, confirmedByClaude: v => v === undefined || v === null || typeof v === 'boolean',
  findingClass: v => v === undefined || FINDING_CLASSES.includes(v), alsoClasses: v => v === undefined || Array.isArray(v),
  securityReachableToday: v => v === undefined || v === false };

/** A stored finding holds unless it is plainly not confirmed, names the repository files that were read for that
 *  answer, and is not about security, asked as of a published finding. PURE. */
const mayBeBreak = f => !inForm(f, STORED_FINDING, STORED_FINDING_OPTIONAL) || f.confirmedByRecheck !== false
  // The other flag the seal reads as confirmed (`sealedBreakKeys`): only absent or `false` denies it.
  || (f.confirmed !== undefined && f.confirmed !== false)
  || (f.recheckOutcome !== undefined && f.recheckOutcome !== 'not confirmed') || f.unverifiable === true
  || !readPaths(f.filesRead)
  || f.category === 'uncategorised' || storedCouldBeSecurity(f);

/** The most text of one finding's field that is stored or posted. */
export const STORED_TEXT_LIMIT = 600;

/** The security question of a finding read back from a row or comment. `couldBeSecurity` on it is the answer taken from
 *  the full text; a stored text may be shortened, so without a stored "no" the finding is unsure. PURE. */
export const storedCouldBeSecurity = f => f.couldBeSecurity !== false || couldBeSecurity(f);

/** A finished row may still hold a break: its count does not match its list, its second check did not end well, or it
 *  lists a finding that may be one. A row that names no second check is judged by count, list and verdict. PURE. */
const heldByDetail = r => !(Number.isSafeInteger(r.findingsCount) && r.findingsCount >= 0 && r.findingsCount === r.findings?.length)
  || (r.droppedFindings !== undefined && r.droppedFindings !== 0)
  // "changes" with nothing listed contradicts itself.
  || (r.seatVerdict === 'changes' && !r.findings?.length)
  || (r.recheckStatus !== undefined && r.recheckStatus !== 'ok'
    && !(r.recheckStatus === 'not-needed' && Array.isArray(r.findings) && !r.findings.length))
  || (r.findings !== undefined && (!Array.isArray(r.findings) || r.findings.some(mayBeBreak)));

const isBoolean = v => typeof v === 'boolean';
const isFalse = v => v === false;
const writtenText = v => isText(v) && v.length <= STORED_TEXT_LIMIT;
const knownClass = v => FINDING_CLASSES.includes(v);

/** Every field a stored finding may hold, whatever it answers, as the writer stores it. Resume publishes a fixed list of
 *  fields and normalizes their values, so anything else could be lost on the way to the comment. */
const WRITTEN_FINDING = {
  summary: writtenText, category: writtenText, file: writtenText, line: Number.isInteger, impactIfUnfixed: writtenText,
  failure_scenario: writtenText, classBasis: writtenText, recheckReason: writtenText, reportedSecurityClass: named,
  confirmedByRecheck: isBoolean, couldBeSecurity: isBoolean, securityReachableToday: isBoolean, confirmedByClaude: isBoolean,
  confirmed: isFalse, unverifiable: isFalse, findingClass: knownClass,
  recheckOutcome: v => v === 'not confirmed' || v === 'unverifiable',
  filesRead: listedPaths,
  alsoClasses: v => Array.isArray(v) && Array.from(v).every(knownClass),
};
/** The fields the writer stores as `null` when it has no value; in any other field `null` is a damaged value. */
const MAY_BE_NULL = ['category', 'file', 'line', 'impactIfUnfixed', 'failure_scenario', 'classBasis', 'recheckReason', 'confirmedByClaude'];
const saysNoSecurity = f => f.couldBeSecurity === false;

/** May this finding be published from a stored row without saying more than the row does? A field may be missing (an
 *  older writer), but a finding that says "no" about security must carry what that "no" is published with. The comment
 *  readers do not parse the files read, so a "no" also needs those paths to say nothing about security. PURE. */
const publishableAsStored = f => Object.entries(f).every(([key, v]) => v === undefined
    || (Object.hasOwn(WRITTEN_FINDING, key) && (v === null ? MAY_BE_NULL.includes(key) : WRITTEN_FINDING[key](v))))
  && !(f.alsoClasses?.length && !f.findingClass)
  && (!saysNoSecurity(f) || (f.confirmedByRecheck === false && f.reportedSecurityClass === undefined
    && named(f.summary) && named(f.category) && !answerCouldBeSecurity({ filesRead: f.filesRead ?? [] })));

/** The same fields in evidence about to be published, confirmed breaks included: the renderer cuts long text, and a
 *  confirmed finding carries its flag and outcome. */
const EVIDENCE_FINDING = { ...WRITTEN_FINDING, summary: isText, category: isText, file: isText, impactIfUnfixed: isText,
  failure_scenario: isText, classBasis: isText, recheckReason: isText, confirmed: isBoolean,
  recheckOutcome: v => ['confirmed', 'not confirmed', 'unverifiable'].includes(v) };
/** Older names a comment does not show. Read only on a finding that records a break, which holds the head anyway. */
const OLDER_NAMES = ['impact', 'scenario'];
const publishableFinding = f => plainObject(f) && Object.entries(f).every(([key, v]) => v === undefined
    || (Object.hasOwn(EVIDENCE_FINDING, key) && (v === null ? MAY_BE_NULL.includes(key) : EVIDENCE_FINDING[key](v)))
    || (OLDER_NAMES.includes(key) && recordedBreak(f) && isText(v)))
  && !(f.alsoClasses?.length && !f.findingClass)
  // The two flags, where both are written, say the same, and a "confirmed" outcome has one of them.
  && !(typeof f.confirmed === 'boolean' && typeof f.confirmedByRecheck === 'boolean' && f.confirmed !== f.confirmedByRecheck)
  && (f.recheckOutcome !== 'confirmed' || recordedBreak(f))
  && (recordedBreak(f) || !saysNoSecurity(f) || (f.confirmedByRecheck === false && f.reportedSecurityClass === undefined
    && named(f.summary) && named(f.category) && !answerCouldBeSecurity({ filesRead: f.filesRead ?? [] })));

/** THE check before a red-team result is rendered or sealed, for a stored row and a stored result alike: a verdict and a
 *  miss count that agree with the list, and every finding in a form that publishes whole. Anything else is left where it
 *  is for a person. PURE. */
export const publishableEvidence = e => Array.isArray(e?.findings) && Array.from(e.findings).every(publishableFinding)
  && ['accept', 'changes', 'needs-human'].includes(e.foldedVerdict)
  && Number.isInteger(e.confirmedMissCount) && e.confirmedMissCount === e.findings.filter(recordedBreak).length
  && (e.foldedVerdict === 'accept' || e.confirmedMissCount > 0);

/** A list that is not empty holds up: every finding publishes as it stands, and the row-level values agree with it. A
 *  `null` second check would read as `ok`; with findings left out no kept one says "no"; and a published "no", which
 *  needs the refuting reason, needs the recorded miss count of 0. PURE. */
const listHoldsUp = r => r.findings.every(publishableAsStored) && r.recheckStatus !== null
  && (r.droppedFindings === undefined || r.droppedFindings === 0 || !r.findings.some(saysNoSecurity))
  && (r.confirmedMissCount === 0 || !r.findings.some(f => saysNoSecurity(f) && f.recheckReason === REFUTED));

/** Either confirmation flag records a break: the seal counts both (`sealedBreakKeys`). PURE. */
export const recordedBreak = f => f?.confirmedByRecheck === true || f?.confirmed === true;
/** The two flags disagree: a break is recorded that the second check's flag does not show. Nothing is published from
 *  such a finding and nothing replaces it; a person reads the stored evidence. PURE. */
export const conflictingBreakFlags = f => f?.confirmed === true && f.confirmedByRecheck !== true;

const listed = r => (Array.isArray(r?.findings) ? r.findings : []);
const isMissRow = r => r?.dispatchKind === RED_TEAM_MISS_DISPATCH_KIND;
const isReleaseRow = r => r?.dispatchKind === RED_TEAM_RELEASE_DISPATCH_KIND;
/** Both independently written record kinds can prove a break on this head, beside the proof that a ruled rerun's
 *  result was published. Keep their store order for rulings. */
export const headRedTeamRows = (records, pr, rev, repo) => (Array.isArray(records) ? records : [])
  .filter(r => (isMissRow(r) || isReleaseRow(r) || (r?.dispatchKind === REVIEW_SEAT_DISPATCH_KIND && r.seat === 'red-team'))
    && r.repo === repo && Number(r.pr) === Number(pr) && r.rev === rev);
// Miss rows carry only these finding fields, with confirmation implicit in their dispatch kind.
const missFinding = f => ({ summary: f.summary, category: f.category, file: f.file, line: f.line,
  impactIfUnfixed: f.impactIfUnfixed, confirmedByRecheck: true });
const unreadableMiss = r => !Array.isArray(r.findings) || !r.findings.length
  || !r.findings.every(plainObject) || r.missCount !== r.findings.length;
/** A miss count the row's list does not show in full. PURE. */
const missCountUnshown = r => r?.confirmedMissCount !== undefined && r.confirmedMissCount !== 0
  && !(listed(r).every(plainObject) && r.confirmedMissCount === listed(r).filter(recordedBreak).length);
/** A row whose record of breaks cannot be trusted: a miss count not shown, a confirmation flag that is no boolean, or a
 *  verdict or outcome that says there is a break where no flag does. Beside a newer row it is read as holding a break,
 *  never as clean. PURE. */
const damagedBreakRecord = r => !Array.isArray(r?.findings) || !Array.from(r.findings).every(plainObject)
  || missCountUnshown(r)
  || (r?.foldedVerdict === 'changes' && !listed(r).some(recordedBreak))
  || listed(r).some(f => (f?.recheckOutcome === 'confirmed' && !recordedBreak(f))
    || [f?.confirmed, f?.confirmedByRecheck].some(v => v !== undefined && typeof v !== 'boolean'))
  // Counted as a finished and whole pass, and still not publishable: resume refuses such a row when it stands alone.
  || (r.ruledResult == null && finishedWholeRedTeamSeat(r) && !publishableEvidence(storedRowEvidence(r)));

/** What a seat row says, as the publication check reads it. An older row may name no miss count and no verdict: its
 *  list then speaks for both. A verdict written as null is not a missing one. PURE. */
export const storedRowEvidence = r => ({ findings: r.findings,
  foldedVerdict: r.foldedVerdict === undefined ? 'accept' : r.foldedVerdict,
  confirmedMissCount: r.confirmedMissCount === undefined ? r.findings.filter(recordedBreak).length : r.confirmedMissCount });

/** A seat that did not complete and holds a damaged record of a break. One that wrote no list at all records none. A
 *  completed seat with a damaged flag is no finished pass and runs once more instead. PURE. */
const damagedFailedSeat = r => !completedRedTeamSeat(r)
  && damagedBreakRecord({ ...r, findings: r?.findings === undefined ? [] : r.findings });

/** Does any of one head's rows record a break, by either flag, or does a failed seat hold a damaged record of one?
 *  Every row is looked at, not only the newest. Then no new pass is started there: a person reads the stored evidence,
 *  or has ruled on the break (the ruled rerun). PURE. */
export const rowsRecordBreak = rows => rows.some(r => !isReleaseRow(r)
  && (isMissRow(r) || missCountUnshown({ ...r, findings: listed(r) }) || listed(r).some(recordedBreak) || damagedFailedSeat(r)));

/** One break key exactly as the seal writes it (`red-team-shared.mjs#breakKey`): ten fields, each of its type. */
const releaseKey = key => {
  try {
    const parsed = JSON.parse(key);
    if (!Array.isArray(parsed) || parsed.length !== 10 || JSON.stringify(parsed) !== key) return false;
    const [category, impact, file, line, summary, scenario, findingClass, basis, also, security] = parsed;
    return named(category) && textOrNull(impact) && textOrNull(file) && (line === null || Number.isInteger(line))
      && isText(summary) && textOrNull(scenario) && (findingClass === null || knownClass(findingClass))
      && textOrNull(basis) && Array.isArray(also) && also.every(knownClass) && isBoolean(security);
  } catch { return false; }
};
/** A release list counts only whole: one unreadable key and it releases nothing. */
const releaseKeys = list => (Array.isArray(list) && list.every(releaseKey) ? list : []);
const rulingIdentity = v => plainObject(v) && (named(v.id) || Number.isSafeInteger(v.id))
  && (Number.isFinite(v.at) || (named(v.at) && Number.isFinite(Date.parse(v.at))));

/** The break keys one seat row releases: a completed ruled rerun only. A row that awaits publication releases the keys
 *  that both it and its publication proof name, and nothing without that proof. A row without the field names its keys
 *  itself. PURE. */
const releasedBy = (r, rows) => {
  if (!(completedRedTeamSeat(r) && named(r.callId) && rulingIdentity(r.ruledResult))) return [];
  if (r.releaseAwaitsPublication === undefined) return releaseKeys(r.releasedBreakKeys);
  const proof = rows.find(p => isReleaseRow(p) && p.redTeamCallId === r.callId
    && p.ruledResult?.id === r.ruledResult.id && p.ruledResult?.at === r.ruledResult.at);
  const own = releaseKeys(r.releasedBreakKeys);
  return releaseKeys(proof?.releasedBreakKeys).filter(key => own.includes(key));
};

/** Does another of one head's rows record a break that `last` does not hold? Breaks are compared by the keys the seal
 *  uses, and a damaged row counts. A later ruled rerun releases only its proven break keys (`releasedNow`: the keys a
 *  ruling proven just now releases); missing release evidence never discards history. `rows` in the order written. PURE. */
export const breakOnAnotherRow = (rows, last, releasedNow = []) => {
  const held = new Set(sealedBreakKeys(listed(last)));
  const heldMisses = new Set(sealedBreakKeys(listed(last).filter(recordedBreak).map(missFinding)));
  const released = new Set(), releasedMisses = new Set();
  // Keep impact in the miss projection; these rows omit scenario and classification fields.
  const missKey = key => JSON.stringify(JSON.parse(key).slice(0, 5));
  const release = keys => { for (const key of keys) { released.add(key); releasedMisses.add(missKey(key)); } };
  release(releaseKeys(releasedNow));
  for (const r of [...rows].reverse()) {
    if (isReleaseRow(r)) continue;
    if (r !== last && (isMissRow(r)
      ? unreadableMiss(r) || sealedBreakKeys(r.findings.map(missFinding))
        .filter(key => !releasedMisses.has(missKey(key))).some(key => !heldMisses.has(key))
      : damagedBreakRecord(r) || sealedBreakKeys(listed(r))
        .filter(key => !released.has(key)).some(key => !held.has(key)))) return true;
    if (!isMissRow(r)) release(releasedBy(r, rows));
  }
  return false;
};

/** Does a row that holds no record of a break fail to hold up, so that the pass is run once more? A row with a break, a
 *  verdict other than `accept`, a ruling or an unreadable list is never run again; those stay for a person. Of the rest,
 *  one whose count does not match its list, or whose list cannot be published as it stands, is unfinished. PURE. */
export const redTeamRowUnfinished = r => Array.isArray(r?.findings)
  && !((r.confirmedMissCount !== undefined && r.confirmedMissCount !== 0) || ![undefined, null, 'accept'].includes(r.foldedVerdict)
    || r.findings.some(recordedBreak) || r.ruledResult != null || !r.findings.every(plainObject))
  && !(r.findingsCount === r.findings.length
    && (r.findings.length > 0 ? listHoldsUp(r)
      : !heldByDetail(r) && r.confirmedMissCount === 0 && r.foldedVerdict === 'accept'));

/** THE question "is this pass finished and whole?", for one seat row. Planner, guard and resume all ask it. PURE. */
export const finishedWholeRedTeamSeat = row => completedRedTeamSeat(row) && !redTeamRowUnfinished(row);

/** The finished and whole pass among one head's red-team rows, or null. The newest finished row decides: an older one
 *  never stands in for it. PURE. */
export const wholeRedTeamPass = rows => {
  const last = rows.filter(r => !isMissRow(r) && completedRedTeamSeat(r)).at(-1);
  return last && finishedWholeRedTeamSeat(last) ? last : null;
};

/** Two passes on one head came out unfinished (unreadable answer, or a row that does not hold up): no further one is
 *  started. A call that failed (quota, timeout, error) is not one. PURE. */
const unfinishedPasses = rows => rows.filter(row => row?.status === 'unparseable'
  || (completedRedTeamSeat(row) && !finishedWholeRedTeamSeat(row))).length;
export const redTeamUnfinishedTwice = rows => unfinishedPasses(rows) >= 2;
/** Would the next pass on this head be the one further pass after an unfinished one? PURE. */
export const redTeamNextPassIsRetry = rows => unfinishedPasses(rows) === 1;

/** Did a red team already break this PR, on any head? Then its fix is rechecked, whatever the paths say. Only a finished
 *  pass that says 0 confirmed breaks and `accept` is harmless; records that are no list, and a row that cannot be read,
 *  count as a break. A row whose kind, seat, pull request or repository is missing, blank or of the wrong type may be
 *  about this one. A `red-team-miss` row is a confirmed break by itself: the seat row beside it may have failed to
 *  write. PURE. */
export function redTeamBrokePr(records, pr, repo) {
  const mayBeThisPr = r => (!(Number.isSafeInteger(r.pr) && r.pr > 0) || r.pr === Number(pr)) && (!named(r.repo) || r.repo === repo);
  return !Array.isArray(records) || records.some(r => !r || typeof r !== 'object' || Array.isArray(r)
    || !named(r.dispatchKind) || (r.dispatchKind === RED_TEAM_MISS_DISPATCH_KIND && mayBeThisPr(r))
    || (r.dispatchKind === REVIEW_SEAT_DISPATCH_KIND && (!named(r.seat) || r.seat === 'red-team') && mayBeThisPr(r)
      && !(completedRedTeamSeat(r) && r.confirmedMissCount === 0 && r.foldedVerdict === 'accept' && !heldByDetail(r))));
}

/** The kind of the confirmed-miss rows we:scripts/operations/review-extra-seats.mjs writes. */
export const RED_TEAM_MISS_DISPATCH_KIND = 'red-team-miss';
/** The kind of the row that proves a ruled rerun's result was published, with the break keys it releases. */
export const RED_TEAM_RELEASE_DISPATCH_KIND = 'red-team-release';

/** Kill switch: `0` (or `off`/`false`) turns every added seat off. Unset = on. */
export const EXTRA_SEATS_ENV = 'WE_REVIEW_EXTRA_SEATS';
export const RED_TEAM_ENV = 'WE_REVIEW_RED_TEAM';

/** @returns {boolean} false only when the kill switch is explicitly thrown. PURE. */
export function extraSeatsEnabled(env = process.env) {
  const raw = String(env?.[EXTRA_SEATS_ENV] ?? '').trim().toLowerCase();
  return !['0', 'off', 'false', 'no'].includes(raw);
}

/** @returns {boolean} false when either kill switch is thrown. PURE. */
export function redTeamEnabled(env = process.env) {
  const raw = String(env?.[RED_TEAM_ENV] ?? '').trim().toLowerCase();
  return extraSeatsEnabled(env) && !['0', 'off', 'false', 'no'].includes(raw);
}

/**
 * Card xyyuvyz — IS THE RED TEAM OWED FOR THIS FINISHED REVIEW? PURE. The one gate the job, the sequential pass and
 * the speculative finish all read, so they can never disagree. Owed on EVERY head the panel accepts:
 *   - a recorded accept ({@link redTeamRequired}); or
 *   - a `review:human` ADVISORY accept: the run reduced to `needs-human` only because the human gate applies
 *     (`verdict.humanRequired`), and the panel itself reduces to accept — the SAME `advisoryLabelOutcome` the advisory
 *     note states and the `advisory:accepted` label applies (a pinned, non-degraded read; no blocked or pending
 *     referral). Live gap #4722: the red team broke head ea117e881, the fix landed as e125ac999, the panel accepted
 *     it under `review:human`, and no red team ran on the fixed head.
 * Once per head is not decided here: the pass keys its row and comment by `(pr, netBasis.rev)` and resumes, never
 * re-runs, a head that already has a clean row.
 * @param {object|null} loopPayload - `review-loop-cli.mjs --json`'s payload.
 * @returns {boolean}
 * @verdicts-partial Plain acceptance is delegated to redTeamRequired; only confirmed prevention and
 * human-gated advisory acceptance need special handling here. Other verdicts owe no red team.
 */
export function redTeamOwedFor(loopPayload) {
  const verdict = loopPayload?.verdict;
  if (!verdict || typeof verdict !== 'object') return false;
  if (redTeamRequired(verdict.verdict ?? null)) return true;
  // Only the red-team-only job's fresh trusted-accept proof supplies this flag.
  const trustedAcceptHead = loopPayload?.trustedAcceptHead;
  if (verdict.verdict === VERDICTS.CHANGES && loopPayload.carriedFrom == null
    && typeof trustedAcceptHead === 'string' && /^[a-f0-9]{40}$/.test(trustedAcceptHead)
    && trustedAcceptHead === loopPayload.findings?.read?.netBasis?.rev) return true;
  // An operator clearance on a review of this exact head owes one pass, whatever that review said. Only the review job
  // and dead-owner recovery set this flag, after proving the clearance; it only adds a check and never lifts a hold.
  const operatorClearedHead = loopPayload?.operatorClearedHead;
  if (Object.values(VERDICTS).includes(verdict.verdict) && loopPayload.carriedFrom == null
    && typeof operatorClearedHead === 'string' && /^[a-f0-9]{40}$/.test(operatorClearedHead)
    && operatorClearedHead === loopPayload.findings?.read?.netBasis?.rev) return true;
  // A confirm-step accept of a `prevention-outstanding` run is an accepted head too (live #6949).
  if (verdict.verdict === VERDICTS.PREVENTION_OUTSTANDING && loopPayload?.findings?.confirm === 'accept') return true;
  if (verdict.verdict !== VERDICTS.NEEDS_HUMAN || verdict.humanRequired !== true) return false;
  return advisoryLabelOutcome({ read: loopPayload?.findings?.read, verdict }) === ADVISORY_OUTCOMES.ACCEPT;
}


/** Net diff includes rename/copy sources; unknown paths cannot justify skipping. */
export function redTeamCardOnly(read) {
  if (read?.headUnpinned === true) return false;
  const paths = Array.isArray(read?.netChangedFiles) && read.netChangedFiles.length
    && (read.netRenameSources == null || Array.isArray(read.netRenameSources))
    ? [...read.netChangedFiles, ...(read.netRenameSources ?? [])] : null;
  return isCardOnlyDiff(paths);
}

/** The recorded reason code of a red team skipped because no fault here could let somebody in. */
export const NO_WAY_IN = 'no-way-in';

/** Words that make a finding one about security. Matched on lower-cased text with `-`, `_`, `/` and `.` read as blanks,
 *  once as written and once with camelCase taken apart. Too many hits only cost time; a miss costs security. */
const SECURITY_WORDS = new RegExp([
  'secur', 'withheld', 'xss', 'xsrf', 'csrf', 'ssrf', 'cross ?site', 'inject', 'auth(?!or(?!i[sz]))', 'bypass',
  'access ?control', 'permission', 'privilege', 'secret', 'token', 'credential', 'password', 'api ?key', 'private ?key',
  'travers', 'escap', 'sand ?box', 'redirect', 'deseriali[sz]', 'vulnerab', 'exploit', 'attack', 'malicious', 'untrusted',
  'saniti[sz]', 'spoof', 'forg(?:e|ing)', 'tamper', 'leak', 'disclos', 'remote ?code', 'code ?execution', '\\brce\\b',
  'prototype ?pollution', 'cookie',
  'login', '\\blog(?:s|ged|ging)? ?ins?\\b', '\\bsign(?:s|ed|ing)? ?(?:in|out)s?\\b', 'session', 'impersonat', 'hijack', 'admin',
  'expos', 'inner ?html', 'wrong ?origin', 'post ?message', 'click ?jack', 'sym ?link', 'allow ?list', 'signature', 'unsigned',
  'certificate', 'another ?user', 'another ?tenant', 'who ?calls', 'authority', 'shell', 'command ?execution', 'plain ?text',
  'clear ?text', 'unencrypt', 'denial ?of ?service', 'toctou', 'race ?condition', 'overflow', 'use ?after ?free',
  'anyone', 'any ?visitor', 'publicly', 'arbitrary', 'user ?input', '(?:another|other) ?customer', 'unvalidated',
  '\\beval\\b', '\\bacls?\\b', '\\bcaller\\b',
  // Effects said in plain words, taken from reviews.
  'another ?account',
  'different ?user',
  'raw ?html',
  'without (?:an? )?approval',
  'to every ?one',
  'ownership',
  'javascript ?:',
  'fail(?:s|ed|ing)? ?open',
  ...['cors', 'csp', 'jwt', 'sso', 'sqli', 'sql injection', 'xxe', 'idor', 'redos', 'dos', 'roles?'].map(w => `\\b${w}\\b`),
].join('|'));

/** The most text of one finding that is looked at; a finding with more counts as security. */
export const SECURITY_TEXT_LIMIT = 20_000;

/** Every text field of a finding, nested ones included, or null when there is too much to look at. PURE. */
function findingText(finding) {
  const parts = [];
  let length = 0;
  const walk = (v, depth) => {
    if (typeof v === 'string') { length += v.length; parts.push(v); return length <= SECURITY_TEXT_LIMIT; }
    if (v === null || typeof v !== 'object') return true;
    return depth < 6 && Object.values(v).every(x => walk(x, depth + 1));
  };
  // The re-check's own words (`recheck` as read from a comment, `recheckReason` as stored) may be replaced by the comment
  // writer's placeholder, which says nothing about the finding. In any other field, withheld text holds.
  const seen = Object.entries(finding).filter(([k, v]) => !(['recheck', 'recheckReason'].includes(k) && v === 'reason withheld'));
  return walk(Object.fromEntries(seen), 0) ? parts.join(' \n ') : null;
}

/**
 * THE ONE SECURITY TEST of a finding, for the follow-up rule, the comment's mark and the exemption alike: its category,
 * classes and every text field. Unsure is yes: no category, too much text, or anything that cannot be read. PURE.
 */
export function couldBeSecurity(f) {
  if (isSecurityFinding(f)) return true;
  if (typeof f.category !== 'string' || !f.category.trim()) return true;
  const text = findingText(f);
  if (text === null) return true;
  // Both splits look a fixed distance ahead, so a long run of capitals costs one pass.
  const apart = text.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z])(?=[A-Z][a-z])/g, '$1 ');
  return [text, apart].some(t => SECURITY_WORDS.test(t.toLowerCase().replace(/[-_./\s]+/g, ' ')));
}

/** The same question of a finding as its reviewer wrote it, every field still on it; the lens is part of its category,
 *  as in the panel's list. Ask before the finding is shortened. PURE. */
export const rawCouldBeSecurity = (raw, lens) => !raw || typeof raw !== 'object' || Array.isArray(raw)
  || couldBeSecurity({ ...raw, category: raw.category ? `${lens}/${raw.category}` : lens, reviewerCategory: [raw.reviewerCategory, raw.category] });

/** The same question of a re-check's answer about a finding: it has no category of its own. */
export const answerCouldBeSecurity = answer => couldBeSecurity({ ...answer, category: 'check' });

/** The sentence a review comment's `Net basis` line carries to say whether that round raised a security finding. It is
 *  read back by we:scripts/lib/review-security-history.mjs. */
export const SECURITY_MARKS = Object.freeze({ NONE: ' Security findings: none.', SEEN: ' Security findings: seen.' });

/** The mark for one reduced verdict. Anything it cannot read is `seen`. PURE. */
export function securityMark(verdict) {
  const { lenses, findings, deferredAdvisory, referrals } = verdict ?? {};
  const clean = Array.isArray(lenses) && lenses.includes('security') && [findings, deferredAdvisory, referrals].every(Array.isArray)
    && verdict.securityRaised === false && !verdict.uncorroboratedRetirements?.length && !verdict.referrals.some(r => r?.seat === 'judgeSecurity')
    && [...findings, ...deferredAdvisory, ...(verdict.admittedFindings ?? []), ...referrals.map(r => r?.original)]
      .every(f => !couldBeSecurity(f));
  return clean ? SECURITY_MARKS.NONE : SECURITY_MARKS.SEEN;
}

/**
 * May the red team be skipped because nothing in this change could let somebody in? PURE. The producer, the accept
 * effect and the settlement retry all ask here. True only when the whole net diff was read, every path (rename sources
 * included) answers no, and the review has a security answer that raised nothing: one security finding makes it a yes,
 * in this round or any earlier one (`read.hadSecurityFinding`, which must say `false`).
 * A head whose pass was added by proof (trusted accept, operator clearance) keeps that pass.
 * @param {{repo: string, read: object, loopPayload?: object}} o - `loopPayload` (verdict and flags) of the finished review.
 */
export function redTeamNoWayIn({ repo, read, loopPayload } = {}) {
  const verdict = loopPayload?.verdict;
  if (loopPayload?.trustedAcceptHead || loopPayload?.operatorClearedHead || loopPayload?.carriedFrom != null) return false;
  // A review with a missing field is no result, never "no harm": the pass is owed.
  if (!Object.values(VERDICTS).includes(verdict?.verdict) || ![verdict.lenses, verdict.findings, verdict.deferredAdvisory, verdict.referrals].every(Array.isArray)) return false;
  // The panel writes a finding's category as `<lens>` or `<lens>/<category>`; a referral is a confirmed serious claim.
  if (!verdict.lenses.includes('security') || verdict.referrals.length) return false;
  // Asked of the findings as written; the shortened ones below cannot take that answer back. A verdict that does not
  // say is no answer.
  if (verdict.securityRaised !== false) return false;
  if ([...verdict.findings, ...verdict.deferredAdvisory].some(couldBeSecurity)) return false;
  return redTeamPathsNoWayIn({ repo, read });
}

/**
 * A finding its reviewer labelled `COVERAGE:`, exactly so: a missing test and nothing else. A word in a sentence is no
 * label, and a finding rated unrecoverable is never only a missing test. PURE.
 */
export const missingTestOnly = f => String(f?.summary ?? '').startsWith('COVERAGE:') && f?.impactIfUnfixed !== 'unrecoverable';

/**
 * The only categories that may become a follow-up: any other one, and none, holds. In one of these, the impact must be
 * cosmetic or degraded, except a broken finding labelled exactly `COVERAGE:`. Unrecoverable, unrated and security hold.
 */
const HARMLESS_CATEGORIES = new Set(['coverage', 'test-coverage', 'missing-test', 'wording', 'style', 'speed', 'performance',
  'simplification', 'layout']);
/** A panel category is `<lens>` or `<lens>/<category>`: the last part says what the finding is. PURE. */
const harmlessCategory = f => HARMLESS_CATEGORIES.has(String(f?.category ?? '').split('/').at(-1).trim().toLowerCase().replace(/[_\s]+/g, '-'));

/**
 * Does this finding still hold a change with no way in? A security finding, one whose category is not plainly harmless,
 * one with no stated impact, and a broken or unrecoverable one that is more than a missing test. PURE.
 */
export function holdsNoWayIn(f) {
  return couldBeSecurity(f) || !harmlessCategory(f) || !['cosmetic', 'degraded', 'broken', 'unrecoverable'].includes(f?.impactIfUnfixed)
    || (['broken', 'unrecoverable'].includes(f.impactIfUnfixed) && !missingTestOnly(f));
}

/**
 * Patch 2 of the ruling: may this review of a change with no way in leave findings as follow-ups? PURE. Asks
 * {@link redTeamNoWayIn} about the review as it would be without the referrals. Never for a `review:human` head, an open
 * operator send-back or a claim about security. Which findings still hold is {@link holdsNoWayIn}.
 */
export function followUpOnly({ repo, read, verdict, referrals = [] } = {}) {
  if (read?.humanRequired === true || read?.openOperatorSendBacks?.length) return false;
  if (!Array.isArray(referrals) || referrals.some(r => r?.seat === 'judgeSecurity' || couldBeSecurity(r?.original))) return false;
  return redTeamNoWayIn({ repo, read, loopPayload: { verdict: { ...verdict, referrals: [] } } });
}

/** The path half alone: enough for an early pass not to start, never enough to settle a head. */
export function redTeamPathsNoWayIn({ repo, read } = {}) {
  // A serious claim was referred on this pull request: a later run leaves a repeated claim out of every list, also after its
  // ruling. A read that does not say so is no result.
  if (read?.hasReferralRecord !== false) return false;
  // The commit that was read is not the head GitHub named: these paths are not that head's.
  if (read.headMismatch) return false;
  // A security finding of an earlier round is not forgotten on a clean later head. Unknown counts as yes.
  if (read.hadSecurityFinding !== false) return false;
  if (!read || read.repo !== repo || !Array.isArray(read.netChangedFiles) || !read.netChangedFiles.length || !Array.isArray(read.netRenameSources)) return false;
  return !couldLetSomebodyIn({ repo, paths: [...read.netChangedFiles, ...read.netRenameSources],
    complete: read.degraded === false && read.netBasis?.scored === true && read.diffScored === true }).answer;
}

/**
 * Is a red-team result owed on this head? A pass that started or finished is always owed its result. A card-only
 * head is exempt only while the producer skips it: the skip decision the producer's process recorded with the
 * head's status (`evidence.skipCardOnly`) wins over `skipCardOnly`, the caller's own resolved setting.
 */
export function redTeamOwedOnHead({ read, evidence = {}, skipCardOnly = true } = {}) {
  if (evidence.inFlight || evidence.recorded) return true;
  const skip = typeof evidence.skipCardOnly === 'boolean' ? evidence.skipCardOnly : skipCardOnly;
  if (skip && redTeamCardOnly(read)) return false;
  return !!evidence.scheduled;
}
