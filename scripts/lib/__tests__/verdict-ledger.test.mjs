/**
 * @file scripts/lib/__tests__/verdict-ledger.test.mjs
 * @description Unit tests for the #3007 PHASE-1 verdict ledger — the schema, the append-only fold, the
 *   ledger↔label checker core, and the two claims this slice makes that the card got wrong (the key is not
 *   the content digest; the writers are not single).
 *
 * NOTE ON LOCATION. #3007's `scope` names `we:scripts/__tests__/verdict-ledger.test.mjs`. The module lives at
 * `scripts/lib/verdict-ledger.mjs`, and every sibling library test in this repo sits in `scripts/lib/__tests__/`
 * (`review-escalation.test.mjs`, `jury-ledger.test.mjs`, …). The card's path is corrected rather than followed.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { existsSync, mkdtempSync, rmSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { appendLedgerRows, ledgerGitPath, LEDGER_TRANSPORT_BRANCH } from '../verdict-ledger-io.mjs';
import { withBareOrigin, git } from '../../operations/__tests__/helpers/real-repo.mjs';

import {
  VERDICTS, VERDICT_VALUES, VERDICT_LEDGER_VERSION, VERDICT_LEDGER_KIND, ACTOR_PROVES,
  AGREEMENT, DISAGREE_DIRECTION,
  buildVerdictRecord, validateVerdictRecord, serializeVerdictRecord, parseVerdictLog,
  verdictClears, verdictLabel, verdictForLabelTarget, labelVerdictOf, foldVerdictLedger, ledgerCoversHead,
  compareLedgerToLabels, summarizeAgreement, summarizeShadowAgreement,
  NON_BEARING, verdictBears,
  appendVerdictAsync, appendVerdictBatch, ledgerWriteErrorSummary, ledgerEventId, checkLedgerAppendRows, homeLedgerStore, appendVerdict, resolveLedgerBoard, resolveLedgerStore, resolveLedgerStoreChoice, resetLedgerDowngradeWarning, DEFAULT_VERDICT_LEDGER_STORE, readVerdictLedger, foldRepo, verdictLedgerPath, verdictLedgerDir, defaultVerdictLedgerDir,
  listLedgerRepos, DEFAULT_VERDICT_LEDGER_READ_STORE, resolveLedgerReadStore, readLedgerEventsFromStore, foldRepoFromStore,
  EVENT_TYPES, EVENT_TYPE_VALUES, LEDGER_EVENT_VERSION, eventBears,
  buildLedgerEvent, validateLedgerEvent, serializeLedgerEvent, parseLedgerEvents,
  FINDING_STATUS_VALUES, FINDING_SOURCE_RED_TEAM,
} from '../verdict-ledger.mjs';
import { foldFindingStatuses, foldFindingDispositions, findingIdentity, bindingRoundDecision, reviewScope } from '../review-round-rules.mjs';
import { derivePrState } from '../pr-state.mjs';
import { netInterdiff } from '../net-interdiff.mjs';
import { registerLedgerStore } from '../verdict-ledger-store.mjs';
import { createHash } from 'node:crypto';
import { REVIEW_LABELS, normalizeContributionFingerprint, decideReviewGate } from '../review-escalation.mjs';
import { REVIEW_LABEL_TARGETS } from '../../review-set-label.mjs';
import { lockDirFor, makeLockEntry } from '../../readiness/file-locks.mjs';
import { buildRows } from '../../review-ledger-check.mjs';
import { ROUND_VERDICTS, reviewRoundsFromVerdictLedger, owedFromLedgerVerdict } from '../../pr-status.mjs';

const REPO = 'web-everything/web-everything';
const AT = '2026-08-10T12:00:00.000Z';

/** #3329 — the BEARING subset, DERIVED from the module's own two exports rather than listed here. A local
 *  list would be a third copy of the enum and would drift the first time a seventh member lands. */
const BEARING_VERDICTS = VERDICT_VALUES.filter((v) => !NON_BEARING.includes(v));

/** A minimal valid record, with overrides. */
const rec = (over = {}) => buildVerdictRecord({
  repo: REPO, pr: 1, verdict: VERDICTS.ACCEPTED, at: AT, source: 'test', ...over,
});

const shadow = (over = {}) => rec({ verdict: VERDICTS.OBSERVED, mode: 'shadow', wouldClear: true, ...over });

describe('#3217 shadow records remain observations', () => {
  it('retains the shadow marker and prediction, deriving clears as false even if forged', () => {
    expect(validateVerdictRecord({ ...shadow(), clears: true }).record).toMatchObject({
      verdict: 'observed', clears: false, mode: 'shadow', wouldClear: true, applied: false, mutated: false,
    });
    expect(verdictClears(shadow().verdict)).toBe(false);
    expect(verdictBears(shadow().verdict)).toBe(false);
  });

  it.each([
    { verdict: VERDICTS.ACCEPTED }, { verdict: VERDICTS.CHANGES }, { mode: 'enforce' },
    { wouldClear: 'true' }, { applied: true }, { mutated: true }, { mode: undefined },
  ])('rejects an ambiguous or applied shadow row: %j', (over) => {
    expect(validateVerdictRecord({ ...shadow(), ...over }).valid).toBe(false);
  });

  it('refuses building a shadow clearance', () => {
    expect(() => shadow({ verdict: VERDICTS.ACCEPTED })).toThrow(/shadow predictions/);
  });

  it.each([VERDICTS.ACCEPTED, VERDICTS.CHANGES])('does not supersede a real %s or change its holds', (verdict) => {
    const real = rec({ verdict });
    const before = foldVerdictLedger([real]).get(1);
    const folded = foldVerdictLedger([real, shadow(), shadow({ wouldClear: false })]);
    expect(folded.get(1)).toMatchObject({ current: real, clears: before.clears, outstandingHolds: before.outstandingHolds });
    expect(compareLedgerToLabels({ pr: 1, labels: [verdictLabel(verdict)], folded: folded.get(1) }).status).toBe('agree');
    expect(reviewRoundsFromVerdictLedger(folded.get(1).history, 1)).toBe(1);
  });

  it('does not admit a shadow-only PR into live label drift comparisons', () => {
    expect(buildRows({ prs: [{ number: 1, labels: [] }], folded: foldVerdictLedger([shadow()]) })).toEqual([]);
  });
});

describe('#3217 shadow-vs-human agreement', () => {
  it.each([
    [true, VERDICTS.ACCEPTED, 'agree'], [true, VERDICTS.CHANGES, 'disagree'],
    [false, VERDICTS.ACCEPTED, 'disagree'], [false, VERDICTS.CHANGES, 'agree'],
  ])('compares wouldClear=%s against %s as %s', (wouldClear, verdict, status) => {
    const summary = summarizeShadowAgreement([
      shadow({ wouldClear }), rec({ verdict, declaredActor: 'nic' }),
    ], { humanActor: 'nic' });
    expect(summary.total).toBe(1);
    expect(summary[status]).toBe(1);
    expect(summary.rows[0]).toMatchObject({ repo: REPO, pr: 1, wouldClear, humanVerdict: verdict, status });
    expect(summary.unmatched).toEqual([]);
  });

  it('defaults only to the explicit human ceremony, not any agent acceptance', () => {
    const rows = [shadow(), rec({ declaredActor: 'agent' })];
    expect(summarizeShadowAgreement(rows)).toMatchObject({ total: 0, unmatched: [shadow()] });
    expect(summarizeShadowAgreement([...rows, rec({ verdict: VERDICTS.CLEAR_HUMAN })])).toMatchObject({ total: 1, agree: 1 });
  });

  it('joins by both repo and PR, never using a human verdict preceding the prediction', () => {
    const rows = [rec({ verdict: VERDICTS.CLEAR_HUMAN }), shadow(),
      rec({ pr: 2, verdict: VERDICTS.CLEAR_HUMAN }),
      rec({ repo: 'other/repo', verdict: VERDICTS.CLEAR_HUMAN })];
    expect(summarizeShadowAgreement(rows)).toMatchObject({ total: 0, unmatched: [shadow()] });
  });

  it('counts repeated predictions and human outcomes only once per matched pair', () => {
    const rows = [shadow({ wouldClear: false }), shadow(), rec({ verdict: VERDICTS.CLEAR_HUMAN }),
      rec({ verdict: VERDICTS.CLEAR_HUMAN }), shadow({ pr: 2 })];
    expect(summarizeShadowAgreement(rows)).toMatchObject({ total: 1, agree: 1, superseded: 1, unmatched: [shadow({ pr: 2 })] });
  });
});

describe('#3007 schema — versioned, closed, and total over the label targets', () => {
  it('stamps the version + kind on every record', () => {
    const r = rec();
    expect(r.v).toBe(VERDICT_LEDGER_VERSION);
    expect(r.kind).toBe(VERDICT_LEDGER_KIND);
    expect(VERDICT_LEDGER_VERSION).toBeGreaterThanOrEqual(1);
  });

  it('carries every field #3007 requires: PR, content key, verdict, reviewer identity, timestamp, reason', () => {
    const r = rec({ reason: 'reviewer accepted', headSha: 'A'.repeat(40), declaredActor: 'nic', session: 's-1' });
    expect(r.pr).toBe(1);
    expect(r.repo).toBe(REPO);
    expect(r.verdict).toBe(VERDICTS.ACCEPTED);
    expect(r.at).toBe(AT);
    expect(r.reason).toBe('reviewer accepted');
    expect(r.coverage).toEqual({ headSha: 'a'.repeat(40), reviewedDiff: null, reviewedContribution: null });
    expect(r.actor.declared).toBe('nic');
    expect(r.actor.session).toBe('s-1');
  });

  it('the verdict set covers every REVIEW_LABEL_TARGETS member the single home can write', () => {
    // A label target with no ledger verdict is a ledger that is silently narrower than the labels it replaces.
    // Taken through the ONE mapping both the writer and the reconciling sink use — a local table here would be
    // a third copy, and copies of this mapping are what made the reconciler unsound (PR #1149 review).
    for (const target of REVIEW_LABEL_TARGETS) {
      expect(VERDICT_VALUES, `no ledger verdict for --to=${target}`).toContain(verdictForLabelTarget(target));
    }
    // …and the two hold labels the DRAIN parks under are expressible too, which Phase 2 requires.
    expect(VERDICT_VALUES).toContain(VERDICTS.PENDING);
    expect(VERDICT_VALUES).toContain(VERDICTS.HUMAN);
  });

  it('verdictForLabelTarget is total over the targets, fails closed, and inverts verdictLabel', () => {
    expect(verdictForLabelTarget('accepted')).toBe(VERDICTS.ACCEPTED);
    expect(verdictForLabelTarget('changes')).toBe(VERDICTS.CHANGES);
    expect(verdictForLabelTarget('clear-human')).toBe(VERDICTS.CLEAR_HUMAN);
    // `rearm` swaps review:changes → review:pending: a HOLD awaiting review, not a verdict on the diff.
    expect(verdictForLabelTarget('rearm')).toBe(VERDICTS.PENDING);
    // #x5e2ldj — `restamp` re-witnesses an EXISTING acceptance at a head the drain's own rebase moved. It gets
    // its own verdict rather than reusing ACCEPTED, so a reader counting acceptances does not count a carried
    // marker as a review that happened.
    expect(verdictForLabelTarget('restamp')).toBe(VERDICTS.RESTAMPED);
    expect(verdictForLabelTarget('restamp')).not.toBe(VERDICTS.ACCEPTED);
    // FAIL CLOSED. The old private copy of this ternary defaulted an unrecognised target to a verdict, which
    // is how a `clear-human` clearance would have been recorded as a `changes` hold.
    for (const bad of ['', 'merge-it', 'ACCEPTED', null, undefined, 0]) {
      expect(verdictForLabelTarget(bad), `\`${String(bad)}\` must not map to a verdict`).toBeNull();
    }
    // Round-trip: the verdict a target implies mirrors to the label that target's swap actually applies.
    for (const target of REVIEW_LABEL_TARGETS) {
      expect(verdictLabel(verdictForLabelTarget(target))).toBe(
        target === 'clear-human' || target === 'restamp' ? REVIEW_LABELS.accepted
          : target === 'rearm' ? REVIEW_LABELS.pending : REVIEW_LABELS[target],
      );
    }
  });

  it('verdictLabel is total over the BEARING set and matches decideSetLabel\'s applied labels', () => {
    // #3329 narrowed this from VERDICT_VALUES to BEARING_VERDICTS, and the narrowing is the claim, not a
    // weakening: every verdict that bears on the merge still MUST mirror a label, and the one that does not
    // bear is asserted to have no label just below. Derived from the enum + NON_BEARING so a seventh member
    // lands on one side or the other rather than escaping both.
    expect(BEARING_VERDICTS).toEqual(VERDICT_VALUES.filter((v) => v !== VERDICTS.OBSERVED));
    for (const v of BEARING_VERDICTS) expect(verdictLabel(v), `no label for bearing verdict ${v}`).toBeTruthy();
    expect(verdictLabel(VERDICTS.ACCEPTED)).toBe(REVIEW_LABELS.accepted);
    // `clear-human` ADDS review:accepted (decideSetLabel), so it mirrors to the same label.
    expect(verdictLabel(VERDICTS.CLEAR_HUMAN)).toBe(REVIEW_LABELS.accepted);
    expect(verdictLabel(VERDICTS.CHANGES)).toBe(REVIEW_LABELS.changes);
    expect(verdictLabel(VERDICTS.HUMAN)).toBe(REVIEW_LABELS.human);
    expect(verdictLabel(VERDICTS.PENDING)).toBe(REVIEW_LABELS.pending);
    expect(verdictLabel('nonsense')).toBeNull();
  });

  it('only accepted / clear-human clear; an unknown verdict never clears (fail closed)', () => {
    expect(verdictClears(VERDICTS.ACCEPTED)).toBe(true);
    expect(verdictClears(VERDICTS.CLEAR_HUMAN)).toBe(true);
    expect(verdictClears(VERDICTS.CHANGES)).toBe(false);
    expect(verdictClears(VERDICTS.PENDING)).toBe(false);
    expect(verdictClears(VERDICTS.HUMAN)).toBe(false);
    expect(verdictClears('')).toBe(false);
    expect(verdictClears('accepted-ish')).toBe(false);
  });

  it('refuses a malformed record rather than writing a half-shaped row', () => {
    expect(() => rec({ repo: 'not-a-repo' })).toThrow(/owner\/name/);
    expect(() => rec({ pr: 0 })).toThrow(/positive integer/);
    expect(() => rec({ verdict: 'merged' })).toThrow(/unknown verdict/);
    expect(() => rec({ at: 'yesterday' })).toThrow(/ISO-8601/);
    expect(() => buildVerdictRecord({ repo: REPO, pr: 1, verdict: VERDICTS.CHANGES, at: AT })).toThrow(/`source`/);
  });

  it('a malformed content witness degrades to null instead of failing the row', () => {
    // Losing a witness costs a fail-closed coverage test later; losing the ROW costs the verdict itself.
    const r = rec({ headSha: 'zzz', reviewedDiff: 'nope', reviewedContribution: 'f'.repeat(63) });
    expect(r.coverage).toEqual({ headSha: null, reviewedDiff: null, reviewedContribution: null });
  });

  it('caps and single-lines free text so one record is one small append', () => {
    const r = rec({ reason: `${'x'.repeat(5000)}\nsecond line`, declaredActor: 'a\nb' });
    expect(r.reason.length).toBeLessThanOrEqual(500);
    expect(r.reason).not.toContain('\n');
    expect(r.actor.declared).toBe('a b');
    expect(JSON.stringify(r).length).toBeLessThan(4096);
  });
});

describe('#3007 identity — what the actor block can and cannot prove', () => {
  it('every row states its claim, and the claim is only `sanctioned-path`', () => {
    expect(rec().actor.proves).toBe(ACTOR_PROVES);
    expect(ACTOR_PROVES).toBe('sanctioned-path');
  });

  it('`proves` is derived on read, so a forged row cannot upgrade its own claim', () => {
    const forged = { ...rec(), actor: { ...rec().actor, proves: 'human-verified-by-webauthn' } };
    const { valid, record } = validateVerdictRecord(forged);
    expect(valid).toBe(true);
    expect(record.actor.proves).toBe(ACTOR_PROVES);
  });

  it('`clears` is derived on read too — a row cannot say "changes, but it clears"', () => {
    const forged = { ...rec({ verdict: VERDICTS.CHANGES }), clears: true };
    const { record } = validateVerdictRecord(forged);
    expect(record.verdict).toBe(VERDICTS.CHANGES);
    expect(record.clears).toBe(false);
  });

  it('records the machine-checked independence status verbatim, including the benign self-clear', () => {
    // A subagent inherits its parent session id, so `self-clear` on a clear-human row is the ORDINARY
    // operator workflow (#2844 exemption), not an alarm. The ledger records the status; it does not judge it.
    const r = rec({ verdict: VERDICTS.CLEAR_HUMAN, independence: 'self-clear' });
    expect(r.actor.independence).toBe('self-clear');
    expect(r.clears).toBe(true);
  });
});

describe('#3007 append-only — records are added, never edited, and latest wins', () => {
  it('a newer verdict supersedes an older one for the same PR, with both rows retained', () => {
    const folded = foldVerdictLedger([
      rec({ pr: 7, verdict: VERDICTS.PENDING, at: '2026-08-10T10:00:00.000Z' }),
      rec({ pr: 7, verdict: VERDICTS.ACCEPTED, at: '2026-08-10T11:00:00.000Z' }),
    ]).get(7);
    expect(folded.current.verdict).toBe(VERDICTS.ACCEPTED);
    expect(folded.clears).toBe(true);
    expect(folded.history).toHaveLength(2);
    expect(folded.history[0].verdict).toBe(VERDICTS.PENDING);
  });

  it('a hold is cleared by a LATER clearing record, never by removing the hold', () => {
    const stream = [
      rec({ pr: 9, verdict: VERDICTS.HUMAN, at: '2026-08-10T10:00:00.000Z' }),
      rec({ pr: 9, verdict: VERDICTS.CLEAR_HUMAN, at: '2026-08-10T11:00:00.000Z', declaredActor: 'nic' }),
    ];
    const folded = foldVerdictLedger(stream).get(9);
    expect(folded.clears).toBe(true);
    expect(folded.outstandingHolds).toEqual([]);
    // The hold row is STILL THERE — clearing is an addition, not a deletion.
    expect(folded.history.map((r) => r.verdict)).toEqual([VERDICTS.HUMAN, VERDICTS.CLEAR_HUMAN]);
  });

  it('a hold appended AFTER a clearance is outstanding again (the re-hold shape)', () => {
    const folded = foldVerdictLedger([
      rec({ pr: 9, verdict: VERDICTS.CLEAR_HUMAN, at: '2026-08-10T10:00:00.000Z' }),
      rec({ pr: 9, verdict: VERDICTS.HUMAN, at: '2026-08-10T11:00:00.000Z', reason: 'stale acceptance' }),
    ]).get(9);
    expect(folded.clears).toBe(false);
    expect(folded.outstandingHolds).toHaveLength(1);
    expect(folded.outstandingHolds[0].reason).toBe('stale acceptance');
  });

  it('folds many PRs independently and keeps append order per PR', () => {
    const folded = foldVerdictLedger([
      rec({ pr: 1, verdict: VERDICTS.CHANGES }),
      rec({ pr: 2, verdict: VERDICTS.ACCEPTED }),
      rec({ pr: 1, verdict: VERDICTS.ACCEPTED }),
    ]);
    expect(folded.get(1).current.verdict).toBe(VERDICTS.ACCEPTED);
    expect(folded.get(1).history).toHaveLength(2);
    expect(folded.get(2).history).toHaveLength(1);
  });

  it('an empty / garbage stream folds to an empty ledger rather than throwing', () => {
    expect(foldVerdictLedger([]).size).toBe(0);
    expect(foldVerdictLedger(null).size).toBe(0);
    expect(foldVerdictLedger([null, 42, {}]).size).toBe(0);
  });
});

describe('#3007 log parsing — tolerant, never throws', () => {
  it('skips blank, unparseable and schema-invalid lines and keeps the rest in order', () => {
    const good = serializeVerdictRecord(rec({ pr: 3 }));
    const good2 = serializeVerdictRecord(rec({ pr: 4, verdict: VERDICTS.CHANGES }));
    expect(good.ok).toBe(true);
    const text = [
      '',
      '   ',
      '{not json',
      JSON.stringify({ v: 1, kind: 'something.else', repo: REPO, pr: 5, verdict: 'accepted', at: AT }),
      JSON.stringify({ v: 1, kind: VERDICT_LEDGER_KIND, repo: REPO, pr: 6, verdict: 'bogus', at: AT }),
      good.line,
      good2.line,
    ].join('\n');
    const parsed = parseVerdictLog(text);
    expect(parsed.map((r) => r.pr)).toEqual([3, 4]);
  });

  it('serialize refuses an invalid record and reports why (nothing is written)', () => {
    const bad = serializeVerdictRecord({ v: 1, kind: VERDICT_LEDGER_KIND, repo: 'x', pr: -1, verdict: 'nope', at: 'no' });
    expect(bad.ok).toBe(false);
    expect(bad.line).toBeNull();
    expect(bad.errors.join(' ')).toMatch(/repo/);
    expect(bad.errors.join(' ')).toMatch(/pr/);
  });

  it('round-trips a record through serialize → parse unchanged', () => {
    const r = rec({ pr: 11, headSha: 'b'.repeat(40), reviewedDiff: 'c'.repeat(64), findingCount: 3 });
    const [back] = parseVerdictLog(serializeVerdictRecord(r).line);
    expect(back).toEqual(r);
  });
});

describe('#3007 THE KEY — a rebase that breaks the fingerprint must NOT break the record', () => {
  // The card asked for records "keyed by PR + the diff content-hash the verdict covered". #3046 and #3052
  // proved that digest DIVERGED on a byte-identical contribution; #3054 has since repaired it, and the key is
  // STILL `repo` + `pr` + append order — see the first test for the reason that outlived the repair.

  it('#3046 is FIXED — that same base move no longer diverges the digest, and the key still is not it', () => {
    // One contribution, two bases: `main` grew a DIFFERENT number of lines above each of the two hunks
    // (a non-uniform base move). Every `+`/`-` line, hunk length and section heading is identical.
    const diffAt = (startA, startB) => [
      'diff --git a/src/thing.mjs b/src/thing.mjs',
      'index 1111111..2222222 100644',
      '--- a/src/thing.mjs',
      '+++ b/src/thing.mjs',
      `@@ -${startA},6 +${startA},7 @@ export function alpha() {`,
      '   one();',
      '   two();',
      '   three();',
      '+  guard();',
      '   four();',
      '   five();',
      `@@ -${startB},6 +${startB},7 @@ export function beta() {`,
      '   six();',
      '   seven();',
      '   eight();',
      '+  guard();',
      '   nine();',
      '   ten();',
      '',
    ].join('\n');
    // accept-time: hunks at 100 and 200 (gap 100). post-rebase: main grew 15 lines above the first hunk and 4
    // above the second → 115 and 219 (gap 104). Same contribution, different digest.
    const before = normalizeContributionFingerprint(diffAt(100, 200));
    const after = normalizeContributionFingerprint(diffAt(115, 219));
    expect(before).toBeTruthy();
    expect(after).toBeTruthy();
    // #3054 (via #3046/#3052) dropped both base-derived position signals, so this now HOLDS. The key decision
    // below is unchanged by that, and this test is kept rather than deleted to say why: the digest is a
    // COVERAGE witness, not an identity. It is still not usable as a lookup key, for a reason the repair did
    // not remove and deliberately widened — two DIFFERENT contributions collide whenever one is a relocation of
    // the other (#3021, open, pinned in `we:scripts/lib/__tests__/review-escalation.test.mjs`). A key that two
    // different verdicts can share is worse than one that a rebase breaks.
    expect(after).toBe(before);
  });

  it('the ledger record for that PR is still found after the digest diverges', () => {
    // THE WHOLE POINT. A record keyed on the digest would be unreachable after the rebase above. Keyed on
    // repo + pr + append order, the clearance is still the live verdict, and the stale witness is visible as
    // data rather than as a lost row.
    const cleared = rec({ pr: 1106, verdict: VERDICTS.CLEAR_HUMAN, reviewedContribution: 'a'.repeat(64) });
    const folded = foldVerdictLedger([cleared]).get(1106);
    expect(folded.current.verdict).toBe(VERDICTS.CLEAR_HUMAN);
    expect(folded.clears).toBe(true);
    expect(folded.current.coverage.reviewedContribution).toBe('a'.repeat(64));
  });

  it('ledgerCoversHead delegates to acceptanceCoversHead — one staleness rule, not a second one', () => {
    const r = rec({ pr: 5, headSha: 'a'.repeat(40), reviewedContribution: 'c'.repeat(64) });
    // Same head → covered.
    expect(ledgerCoversHead({ record: r, headSha: 'a'.repeat(40) }).covers).toBe(true);
    // Head moved, contribution witness matches → covered by the #x9xqexm escape, inherited not re-derived.
    expect(ledgerCoversHead({
      record: r, headSha: 'b'.repeat(40), headContribution: 'c'.repeat(64),
    }).covers).toBe(true);
    // Head moved, witnesses differ → stale, exactly as the shared gate says.
    const stale = ledgerCoversHead({ record: r, headSha: 'b'.repeat(40), headContribution: 'd'.repeat(64) });
    expect(stale.covers).toBe(false);
    expect(stale.reason).toMatch(/head advanced/);
    // No record → nothing to contradict, fails OPEN like the shared gate on a missing marker.
    expect(ledgerCoversHead({ record: null, headSha: 'b'.repeat(40) }).covers).toBe(true);
  });
});

describe('#3007 PHASE-1 CHECKER — ledger vs label', () => {
  const folded = (verdict, over = {}) => foldVerdictLedger([rec({ pr: 1, verdict, ...over })]).get(1);
  const L = (...names) => names.map((name) => ({ name }));

  it('labelVerdictOf uses decideReviewGate precedence: accepted → changes → human → pending', () => {
    expect(labelVerdictOf(L(REVIEW_LABELS.accepted, REVIEW_LABELS.human))).toBe(VERDICTS.ACCEPTED);
    expect(labelVerdictOf(L(REVIEW_LABELS.changes, REVIEW_LABELS.human))).toBe(VERDICTS.CHANGES);
    expect(labelVerdictOf(L(REVIEW_LABELS.human, REVIEW_LABELS.pending))).toBe(VERDICTS.HUMAN);
    expect(labelVerdictOf(L(REVIEW_LABELS.pending))).toBe(VERDICTS.PENDING);
    expect(labelVerdictOf(L('size/S'))).toBeNull();
    expect(labelVerdictOf([])).toBeNull();
  });

  it('agrees when the two sides match', () => {
    const row = compareLedgerToLabels({ pr: 1, labels: L(REVIEW_LABELS.accepted), folded: folded(VERDICTS.ACCEPTED) });
    expect(row.status).toBe(AGREEMENT.AGREE);
    expect(row.direction).toBeNull();
  });

  it('agrees when a clear-human row faces the review:accepted label it applies', () => {
    const row = compareLedgerToLabels({
      pr: 1, labels: L(REVIEW_LABELS.accepted), folded: folded(VERDICTS.CLEAR_HUMAN),
    });
    expect(row.status).toBe(AGREEMENT.AGREE);
  });

  it('flags the DANGEROUS direction: the ledger holds while the label clears', () => {
    const row = compareLedgerToLabels({ pr: 1, labels: L(REVIEW_LABELS.accepted), folded: folded(VERDICTS.HUMAN) });
    expect(row.status).toBe(AGREEMENT.DISAGREE);
    expect(row.direction).toBe(DISAGREE_DIRECTION.LEDGER_HOLDS_LABEL_CLEARS);
    expect(row.ledgerClears).toBe(false);
    expect(row.labelClears).toBe(true);
  });

  it('flags the safe direction separately: the ledger clears while the label holds', () => {
    const row = compareLedgerToLabels({ pr: 1, labels: L(REVIEW_LABELS.human), folded: folded(VERDICTS.CLEAR_HUMAN) });
    expect(row.status).toBe(AGREEMENT.DISAGREE);
    expect(row.direction).toBe(DISAGREE_DIRECTION.LEDGER_CLEARS_LABEL_HOLDS);
  });

  it('flags a same-side divergence (both hold, different labels) without calling it dangerous', () => {
    const row = compareLedgerToLabels({ pr: 1, labels: L(REVIEW_LABELS.pending), folded: folded(VERDICTS.CHANGES) });
    expect(row.status).toBe(AGREEMENT.DISAGREE);
    expect(row.direction).toBe(DISAGREE_DIRECTION.SAME_SIDE);
  });

  it('reports an unledgered label separately from a disagreement', () => {
    const row = compareLedgerToLabels({ pr: 1, labels: L(REVIEW_LABELS.pending), folded: null });
    expect(row.status).toBe(AGREEMENT.UNLEDGERED);
    expect(row.detail).toMatch(/park path/);
  });

  it('reports an orphan ledger row with no label at all', () => {
    const row = compareLedgerToLabels({ pr: 1, labels: L('size/M'), folded: folded(VERDICTS.ACCEPTED) });
    expect(row.status).toBe(AGREEMENT.UNLABELED);
  });

  it('a PR with neither a row nor a label is agreement, not a finding', () => {
    const row = compareLedgerToLabels({ pr: 1, labels: [], folded: null });
    expect(row.status).toBe(AGREEMENT.AGREE);
  });

  it('summarizes into the Phase-2 decision, counting the two hazards apart', () => {
    const rows = [
      compareLedgerToLabels({ pr: 1, labels: L(REVIEW_LABELS.accepted), folded: folded(VERDICTS.ACCEPTED) }),
      compareLedgerToLabels({ pr: 2, labels: L(REVIEW_LABELS.accepted), folded: folded(VERDICTS.HUMAN) }),
      compareLedgerToLabels({ pr: 3, labels: L(REVIEW_LABELS.pending), folded: null }),
    ];
    const s = summarizeAgreement(rows);
    expect(s.total).toBe(3);
    expect(s.counts).toEqual({ agree: 1, disagree: 1, unledgered: 1, unlabeled: 0 });
    expect(s.dangerous.map((r) => r.pr)).toEqual([2]);
    expect(s.owedBeforePhase2).toBe(1);
    expect(s.phase2Safe).toBe(false);
  });

  it('phase2Safe is true only with zero disagreements AND zero unledgered labels', () => {
    const clean = summarizeAgreement([
      compareLedgerToLabels({ pr: 1, labels: L(REVIEW_LABELS.accepted), folded: folded(VERDICTS.ACCEPTED) }),
    ]);
    expect(clean.phase2Safe).toBe(true);
    const owed = summarizeAgreement([compareLedgerToLabels({ pr: 1, labels: L(REVIEW_LABELS.human), folded: null })]);
    expect(owed.phase2Safe).toBe(false);
    expect(owed.counts.disagree).toBe(0);
  });
});

describe('#3007 IO — the machine-global home, the locked append, the tolerant read', () => {
  let dir;
  const prevDir = process.env.WE_VERDICT_LEDGER_DIR;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'we-verdict-ledger-'));
    process.env.WE_VERDICT_LEDGER_DIR = dir;
  });
  afterEach(() => {
    if (prevDir === undefined) delete process.env.WE_VERDICT_LEDGER_DIR;
    else process.env.WE_VERDICT_LEDGER_DIR = prevDir;
    rmSync(dir, { recursive: true, force: true });
    rmSync(`${dir}-locks`, { recursive: true, force: true });
  });

  it('anchors the ledger to HOME, not to the checkout — a per-clone ledger cannot be a merge authority', () => {
    // A lane clone, the primary and the drain's own dedicated clone must all read ONE file, so the home is
    // HOME-anchored exactly like `DRAIN_LOCK_ROOT`. Asserted on the pure resolver: `verdictLedgerDir()` is
    // deliberately redirected under vitest so no test can write to the operator's real ledger.
    expect(defaultVerdictLedgerDir('/Users/someone')).toBe(join('/Users/someone', '.claude', 'verdict-ledger'));
    expect(defaultVerdictLedgerDir('/Users/someone').startsWith(process.cwd())).toBe(false);
  });

  it('never resolves to the real home under a test run, even with no explicit redirect', () => {
    delete process.env.WE_VERDICT_LEDGER_DIR;
    const underTest = verdictLedgerDir();
    process.env.WE_VERDICT_LEDGER_DIR = dir;
    expect(process.env.VITEST).toBeTruthy();
    expect(underTest).not.toBe(defaultVerdictLedgerDir());
    expect(underTest).toBe(join(tmpdir(), 'we-verdict-ledger-vitest'));
  });

  it('one file per repo, named reversibly', () => {
    expect(verdictLedgerPath(REPO)).toBe(join(dir, 'web-everything-web-everything.jsonl'));
  });

  it('appends, reads back, and folds', () => {
    expect(appendVerdict(rec({ pr: 20, verdict: VERDICTS.PENDING })).ok).toBe(true);
    expect(appendVerdict(rec({ pr: 20, verdict: VERDICTS.ACCEPTED })).ok).toBe(true);
    expect(appendVerdict(rec({ pr: 21, verdict: VERDICTS.CHANGES })).ok).toBe(true);
    expect(readVerdictLedger(REPO)).toHaveLength(3);
    const folded = foldRepo(REPO);
    expect(folded.get(20).current.verdict).toBe(VERDICTS.ACCEPTED);
    expect(folded.get(20).history).toHaveLength(2);
    expect(folded.get(21).clears).toBe(false);
    expect(listLedgerRepos()).toEqual(['web-everything-web-everything']);
  });

  it('reads persisted shadow/human evidence through the offline agreement CLI', () => {
    expect(appendVerdict(shadow()).ok).toBe(true);
    expect(appendVerdict(rec({ verdict: VERDICTS.CHANGES, declaredActor: 'nic' })).ok).toBe(true);
    expect(readVerdictLedger(REPO)[0]).toMatchObject({ mode: 'shadow', wouldClear: true, clears: false });
    const out = execFileSync(process.execPath, ['scripts/lib/verdict-ledger.mjs', 'shadow-agreement',
      `--repo=${REPO}`, '--human-actor=nic', '--json'], { encoding: 'utf8', env: process.env });
    expect(JSON.parse(out)).toMatchObject({ total: 1, agree: 0, disagree: 1, unmatched: [] });
  });

  it('each append is exactly one newline-terminated line (so one write is one record)', () => {
    appendVerdict(rec({ pr: 30 }));
    appendVerdict(rec({ pr: 31 }));
    const text = readFileSync(verdictLedgerPath(REPO), 'utf8');
    expect(text.endsWith('\n')).toBe(true);
    expect(text.trim().split('\n')).toHaveLength(2);
    for (const line of text.trim().split('\n')) expect(() => JSON.parse(line)).not.toThrow();
  });

  it('takes the writer lock — the card\'s "the drain lease guarantees a single writer" does not hold here', () => {
    // Every writer reaches the ledger through review-set-label.mjs, whose callers (the /review ceremony, the
    // #3035 operation, the console, the conveyor rearm) hold NO drain lease. So the append locks for itself.
    const r = appendVerdict(rec({ pr: 40 }));
    expect(r.ok).toBe(true);
    expect(r.locked).toBe(true);
    expect(r.record.unlocked).toBeUndefined();
  });

  it('a lock it cannot take costs the ROW A FLAG, never the record', () => {
    // Simulate a live holder by planting the lock dir the primitive uses, then confirm the verdict survives.
    const lockRoot = `${dir}-locks`;
    const held = lockDirFor(lockRoot, '<verdict-ledger:append>');
    mkdirSync(held, { recursive: true });
    writeFileSync(join(held, 'lock.json'), `${JSON.stringify(
      makeLockEntry('someone-else', '<verdict-ledger:append>', new Date().toISOString(), 999999), null, 2,
    )}\n`, 'utf8');

    const r = appendVerdict(rec({ pr: 41, verdict: VERDICTS.CHANGES }));
    expect(r.ok).toBe(true);
    expect(r.locked).toBe(false);
    // The record landed AND says the weaker case applied, rather than being silently dropped.
    expect(readVerdictLedger(REPO).map((x) => x.pr)).toContain(41);
    expect(readVerdictLedger(REPO).find((x) => x.pr === 41).unlocked).toBe(true);
  });

  it('refuses an invalid record and writes nothing', () => {
    const bad = appendVerdict({ v: 1, kind: VERDICT_LEDGER_KIND, repo: REPO, pr: 1, verdict: 'nope', at: AT });
    expect(bad.ok).toBe(false);
    expect(bad.errors.length).toBeGreaterThan(0);
    expect(readVerdictLedger(REPO)).toEqual([]);
  });

  it('a missing ledger reads as empty rather than throwing', () => {
    expect(readVerdictLedger('someone/else')).toEqual([]);
    expect(foldRepo('someone/else').size).toBe(0);
  });

  it('#3329 — an observed row round-trips through the real append/read/fold path', () => {
    expect(appendVerdict(rec({ pr: 60, verdict: VERDICTS.ACCEPTED })).ok).toBe(true);
    expect(appendVerdict(rec({ pr: 60, verdict: VERDICTS.OBSERVED, reason: 'advisory look' })).ok).toBe(true);
    expect(readVerdictLedger(REPO)).toHaveLength(2);
    const folded = foldRepo(REPO).get(60);
    expect(folded.history.map((r) => r.verdict)).toEqual([VERDICTS.ACCEPTED, VERDICTS.OBSERVED]);
    expect(folded.current.verdict).toBe(VERDICTS.ACCEPTED);
    expect(folded.clears).toBe(true);
    expect(folded.outstandingHolds).toEqual([]);
  });
});

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
// #3329 — THE NON-BEARING `observed` VERDICT.
//
// The happy path (the enum validates, the label is null) is the easy half and would ship the bug on its own.
// The half that matters is the ENFORCEMENT: `observed` must not satisfy anything `accepted` satisfies, and it
// must not create a hold either. Every question this repo asks of the verdict ledger is enumerated below and
// answered for `observed` — including the ones asked from OUTSIDE this module, which is where a "soft accept"
// would actually do its damage.
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** A label array in the `{name}` shape `hasReviewLabel` reads. */
const LBL = (...names) => names.map((name) => ({ name }));

describe('#3329 `observed` — the vocabulary', () => {
  it('buildVerdictRecord accepts it and stamps clears:false', () => {
    const r = rec({ pr: 3329, verdict: VERDICTS.OBSERVED, reason: 'advisory look, nothing actionable' });
    expect(r.verdict).toBe('observed');
    expect(r.clears).toBe(false);
    expect(VERDICT_VALUES).toContain(VERDICTS.OBSERVED);
    // A review that ran and found nothing still says so: zero findings is a number, not an absence.
    expect(rec({ verdict: VERDICTS.OBSERVED, findingCount: 0 }).findingCount).toBe(0);
  });

  it('is NON-BEARING, and bearingness fails closed the opposite way to clearing', () => {
    expect(verdictBears(VERDICTS.OBSERVED)).toBe(false);
    expect(NON_BEARING).toEqual([VERDICTS.OBSERVED]);
    for (const v of BEARING_VERDICTS) expect(verdictBears(v), `${v} must bear`).toBe(true);
    // The export is a genuinely immutable list, not a frozen Set an importer could still `.add()` to — which
    // would be a public handle for making a CLEARING verdict non-bearing.
    expect(Object.isFrozen(NON_BEARING)).toBe(true);
    expect(() => { NON_BEARING.push(VERDICTS.ACCEPTED); }).toThrow();
    expect(verdictBears(VERDICTS.ACCEPTED)).toBe(true);
    // Only an ENROLLED member is non-bearing. An unknown word BEARS (→ a hold, since it does not clear), which
    // is the safe direction: a typo'd verdict must not vanish from the disposition.
    expect(verdictBears('observd')).toBe(true);
    expect(verdictClears('observd')).toBe(false);
  });

  it('does not clear, by any spelling', () => {
    expect(verdictClears(VERDICTS.OBSERVED)).toBe(false);
    expect(verdictClears('observed')).toBe(false);
  });

  it('mirrors NO label — explicitly, not by falling through the default', () => {
    expect(verdictLabel(VERDICTS.OBSERVED)).toBeNull();
    // …and no review label projects BACK to it either, so the label side cannot manufacture one.
    for (const label of Object.values(REVIEW_LABELS)) {
      expect(labelVerdictOf(LBL(label)), `${label} must not project to observed`).not.toBe(VERDICTS.OBSERVED);
    }
  });

  it('has no label-swap target — an invented `--to=observed` fails closed to null', () => {
    // The single home derives a row's verdict from `--to` through THIS function, and the reconciling sink
    // (`we:scripts/operations/review-pr-io.mjs`) refuses a null verdict rather than guessing — so there is no
    // path by which a label swap writes an `observed` row. The producer (#3330) writes it directly.
    expect(verdictForLabelTarget('observed')).toBeNull();
    expect(REVIEW_LABEL_TARGETS).not.toContain('observed');
  });
});

describe('#3329 `observed` — the fold, which is where non-bearing is ENFORCED', () => {
  it('THE REGRESSION THAT MATTERS: [accepted, observed] stays cleared with no phantom hold', () => {
    // Marking `observed` merely non-CLEARING would have shipped this bug. The fold assigns clears for EVERY
    // row, last-wins, then calls every non-clearing row after the last clear an outstanding hold — so an
    // advisory note appended after an acceptance would have re-held a cleared PR.
    const folded = foldVerdictLedger([
      rec({ pr: 100, verdict: VERDICTS.ACCEPTED, at: '2026-08-26T10:00:00.000Z' }),
      rec({ pr: 100, verdict: VERDICTS.OBSERVED, at: '2026-08-26T11:00:00.000Z', reason: 'advisory look' }),
    ]).get(100);
    expect(folded.clears).toBe(true);
    expect(folded.outstandingHolds).toEqual([]);
    expect(folded.current.verdict).toBe(VERDICTS.ACCEPTED);
    // It IS recorded — it is simply invisible to the disposition. That is the whole shape of the item.
    expect(folded.history.map((r) => r.verdict)).toEqual([VERDICTS.ACCEPTED, VERDICTS.OBSERVED]);
  });

  it('never becomes `current`, however many of them are appended', () => {
    const folded = foldVerdictLedger([
      rec({ pr: 101, verdict: VERDICTS.ACCEPTED, at: '2026-08-26T10:00:00.000Z' }),
      rec({ pr: 101, verdict: VERDICTS.OBSERVED, at: '2026-08-26T11:00:00.000Z' }),
      rec({ pr: 101, verdict: VERDICTS.OBSERVED, at: '2026-08-26T12:00:00.000Z' }),
    ]).get(101);
    expect(folded.current.verdict).toBe(VERDICTS.ACCEPTED);
    expect(folded.clears).toBe(true);
    expect(folded.history).toHaveLength(3);
  });

  it('does not ANSWER a standing hold either — a hold is only ever ended by a clearing row', () => {
    const folded = foldVerdictLedger([
      rec({ pr: 102, verdict: VERDICTS.CHANGES, at: '2026-08-26T10:00:00.000Z', reason: 'fix the guard' }),
      rec({ pr: 102, verdict: VERDICTS.OBSERVED, at: '2026-08-26T11:00:00.000Z' }),
    ]).get(102);
    expect(folded.clears).toBe(false);
    expect(folded.current.verdict).toBe(VERDICTS.CHANGES);
    // Exactly ONE outstanding hold: the `changes`. The observed row is neither a second hold nor an answer.
    expect(folded.outstandingHolds.map((r) => r.verdict)).toEqual([VERDICTS.CHANGES]);
  });

  it('a PR with ONLY observed rows has no live verdict and does not clear', () => {
    const folded = foldVerdictLedger([
      rec({ pr: 103, verdict: VERDICTS.OBSERVED, at: '2026-08-26T10:00:00.000Z', reason: 'reviewed, nothing actionable' }),
    ]).get(103);
    expect(folded.current).toBeNull();
    expect(folded.clears).toBe(false);
    expect(folded.outstandingHolds).toEqual([]);
    // The review IS on the record — this is the situation the item exists for: a review ran and, before this,
    // the ledger held no evidence it had happened at all.
    expect(folded.history).toHaveLength(1);
    expect(folded.history[0].reason).toBe('reviewed, nothing actionable');
  });

  it('an observed-only PR is not made mergeable by the Phase-2 coverage affordance', () => {
    // `ledgerCoversHead({record: null})` answers `covers: true`, and that is safe: coverage is the SECOND
    // question, asked of a verdict that already clears. The folded `clears` is what gates, and it says no.
    const folded = foldVerdictLedger([rec({ pr: 104, verdict: VERDICTS.OBSERVED })]).get(104);
    expect(ledgerCoversHead({ record: folded.current, headSha: 'a'.repeat(40) }).covers).toBe(true);
    expect(folded.clears).toBe(false);
  });
});

describe('#3329 `observed` satisfies NOTHING that `accepted` satisfies', () => {
  // Each row is one live question meaning "has this been reviewed / may this land?". `accepted` answers yes;
  // `observed` must answer no to every one of them. Written as a table so a NEW gate added later is a one-line
  // addition here rather than a question nobody re-asked.
  const asked = [
    ['verdictClears', (v) => verdictClears(v)],
    ['fold → clears', (v) => foldVerdictLedger([rec({ pr: 200, verdict: v })]).get(200).clears],
    ['fold → current is a verdict', (v) => foldVerdictLedger([rec({ pr: 201, verdict: v })]).get(201).current != null],
    ['verdictLabel (mirrors any label)', (v) => verdictLabel(v) != null],
    ['verdictLabel === review:accepted', (v) => verdictLabel(v) === REVIEW_LABELS.accepted],
    ['pr-status ROUND_VERDICTS (counts as a review round)', (v) => ROUND_VERDICTS.includes(v)],
    ['pr-status owedFromLedgerVerdict === none (nothing owed)', (v) => owedFromLedgerVerdict(v) === 'none'],
  ];

  for (const [name, ask] of asked) {
    it(`${name}: accepted → yes, observed → no`, () => {
      expect(ask(VERDICTS.ACCEPTED), `accepted must satisfy: ${name}`).toBe(true);
      expect(ask(VERDICTS.OBSERVED), `observed must NOT satisfy: ${name}`).toBe(false);
    });
  }

  it('the drain\'s real merge gate is label-driven, and observed writes no label to drive it', () => {
    // `decideReviewGate` (`we:scripts/lib/review-escalation.mjs`) is what actually decides whether the drain
    // lands a PR today, and it reads ONLY labels. An `observed` row mirrors no label, so the gate cannot see
    // it however many rows exist — the PR parks exactly as it would with an empty ledger.
    // xvzc4v4: a matching accepted/head SHA — the SHA-coverage gate is a separate concern from this test.
    expect(decideReviewGate({ escalate: true, labels: LBL(REVIEW_LABELS.accepted), acceptedSha: 'abc1234', headSha: 'abc1234' }).action).toBe('merge');
    expect(decideReviewGate({ escalate: true, labels: [] }).action).toBe('park');
    expect(verdictLabel(VERDICTS.OBSERVED)).toBeNull();
  });

  it('does not inflate the review-round count either consumer reports', () => {
    // pr-status counts one qualifying ROW as one round. An advisory look is a review that happened, but it is
    // not a round of the fix loop, and counting it would put a round on the board against a cap.
    const records = [
      rec({ pr: 300, verdict: VERDICTS.CHANGES }),
      rec({ pr: 300, verdict: VERDICTS.OBSERVED }),
      rec({ pr: 300, verdict: VERDICTS.OBSERVED }),
    ];
    expect(reviewRoundsFromVerdictLedger(records, 300)).toBe(1);
    // …and the review-pr operation's own round count (`priorRoundsFor`) reads `outstandingHolds`, which holds
    // exactly the one `changes` row.
    expect(foldVerdictLedger(records).get(300).outstandingHolds).toHaveLength(1);
  });
});

describe('#3329 `observed` and the Phase-1 drift checker', () => {
  it('is never reported as a disagreement or as an orphan row', () => {
    const folded = foldVerdictLedger([
      rec({ pr: 400, verdict: VERDICTS.ACCEPTED }),
      rec({ pr: 400, verdict: VERDICTS.OBSERVED }),
    ]);
    const row = compareLedgerToLabels({ pr: 400, labels: LBL(REVIEW_LABELS.accepted), folded: folded.get(400) });
    expect(row.status).toBe(AGREEMENT.AGREE);
    expect(row.ledgerVerdict).toBe(VERDICTS.ACCEPTED);
    expect(summarizeAgreement([row]).counts.disagree).toBe(0);
  });

  it('an observed-only PR with NO label is kept out of the comparison set entirely', () => {
    // Admitting it would add a row whose ledger side is empty and whose label side is empty — scored `agree`,
    // inflating the total with a PR that was never a comparison and diluting the ratio Phase 2 is decided on.
    const folded = foldVerdictLedger([rec({ pr: 401, verdict: VERDICTS.OBSERVED })]);
    expect(folded.has(401)).toBe(true);
    expect(buildRows({ prs: [{ number: 401, labels: [] }], folded })).toEqual([]);
    // The control: the same PR with a BEARING row IS admitted, so the filter narrows on bearingness and not on
    // something incidental.
    const bearing = foldVerdictLedger([rec({ pr: 401, verdict: VERDICTS.CHANGES })]);
    expect(buildRows({ prs: [{ number: 401, labels: [] }], folded: bearing })).toHaveLength(1);
  });

  it('an observed row does not excuse a label that has no verdict behind it', () => {
    // The label side is still unbacked, and `unledgered` is a Phase-2 precondition count. An advisory look
    // must not quietly discharge it.
    const folded = foldVerdictLedger([rec({ pr: 402, verdict: VERDICTS.OBSERVED })]);
    const rows = buildRows({ prs: [{ number: 402, labels: LBL(REVIEW_LABELS.pending) }], folded });
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe(AGREEMENT.UNLEDGERED);
    expect(summarizeAgreement(rows).owedBeforePhase2).toBe(1);
    expect(summarizeAgreement(rows).phase2Safe).toBe(false);
  });
});

describe('#3329 a MALFORMED observed row is caught by the ledger check', () => {
  const wellFormed = () => JSON.parse(JSON.stringify(rec({ pr: 500, verdict: VERDICTS.OBSERVED })));

  it('the well-formed row validates, so the negatives below are about the defect and not the shape', () => {
    const { valid, errors } = validateVerdictRecord(wellFormed());
    expect(valid).toBe(true);
    expect(errors).toEqual([]);
  });

  it.each([
    ['bad kind', (r) => { r.kind = 'we.something-else'; }, /kind/],
    ['bad repo', (r) => { r.repo = 'not-a-repo'; }, /repo/],
    ['bad pr', (r) => { r.pr = 0; }, /pr/],
    ['bad timestamp', (r) => { r.at = 'yesterday'; }, /at/],
    ['near-miss verdict', (r) => { r.verdict = 'observe'; }, /verdict/],
    ['missing version', (r) => { delete r.v; }, /v/],
  ])('rejects an observed row with a %s', (_name, mangle, pattern) => {
    const raw = wellFormed();
    mangle(raw);
    const { valid, errors } = validateVerdictRecord(raw);
    expect(valid).toBe(false);
    expect(errors.join(' ')).toMatch(pattern);
    // …nothing is serialized for it, and a file containing it folds to nothing for that PR.
    expect(serializeVerdictRecord(raw).ok).toBe(false);
    expect(parseVerdictLog(JSON.stringify(raw))).toEqual([]);
  });

  it('a FORGED observed row claiming clears:true is neutralized on read AND on write', () => {
    // This is the one malformation that would matter: a hand-edited or forged row asserting that an advisory
    // look cleared the merge. `clears` is DERIVED, never trusted from the line, in both directions.
    const forged = { ...wellFormed(), clears: true };
    expect(validateVerdictRecord(forged).record.clears).toBe(false);
    expect(JSON.parse(serializeVerdictRecord(forged).line).clears).toBe(false);
    expect(parseVerdictLog(JSON.stringify(forged))[0].clears).toBe(false);
    // And the fold ignores the claim whatever the line says, because bearingness is read off the VERDICT.
    expect(foldVerdictLedger(parseVerdictLog(JSON.stringify(forged))).get(500).clears).toBe(false);
  });

  it('a malformed observed row never takes a valid neighbour down with it', () => {
    const text = [
      JSON.stringify(rec({ pr: 501, verdict: VERDICTS.ACCEPTED })),
      JSON.stringify({ ...wellFormed(), pr: 501, verdict: 'observe' }),
      JSON.stringify(rec({ pr: 501, verdict: VERDICTS.OBSERVED })),
    ].join('\n');
    const parsed = parseVerdictLog(text);
    expect(parsed.map((r) => r.verdict)).toEqual([VERDICTS.ACCEPTED, VERDICTS.OBSERVED]);
    expect(foldVerdictLedger(parsed).get(501).clears).toBe(true);
  });
});

describe('plan slice B: v2 event types round-trip, and the v1 fold is byte-identical', () => {
  const SHA = 'b'.repeat(40);
  const base = { repo: REPO, pr: 7, at: AT, source: 'test', writer: 'h:1:w', declaredActor: 'op', session: 's1', channel: 'c' };
  const payloads = {
    'review-exempt': { headSha: SHA, basis: 'no review needed' },
    referral: { headSha: SHA, findingKeys: ['f1', 'f2'] },
    ruling: { findingKey: 'f1', ruling: 'block' },
    'review-run': { headSha: SHA, phase: 'completed', posted: false },
    hold: { reasonCode: 'load-flake', holdSource: 'drain' },
    release: { reasonCode: 'load-flake', holdSource: 'drain' },
    approval: { approval: 'judge', delegation: { by: 'op', scope: 'pr:7', expires: '2026-12-01T00:00:00.000Z' } },
    'send-back': { cause: 'block-ruling' },
    author: { author: 'agent-1' },
    'label-input': { label: 'review:human', sender: 'op', change: 'added' },
    finding: { headSha: SHA, findingId: 'fi-0123456789ab', path: 'scripts/a.mjs', symbol: 'run', defectClass: 'fail-open', status: 'raised', round: 2, lines: [12] },
  };

  it('covers every non-verdict type in the closed set', () => {
    expect(Object.keys(payloads).sort()).toEqual(EVENT_TYPE_VALUES.filter((t) => t !== 'verdict').sort());
    expect(LEDGER_EVENT_VERSION).toBe(2);
  });

  it.each(Object.keys(payloads))('round-trips a %s event through serialize and parse', (type) => {
    const ev = buildLedgerEvent({ ...base, type, ...payloads[type] });
    expect(ev).toMatchObject({ v: 2, type, repo: REPO, pr: 7 });
    expect(ev).not.toHaveProperty('clears');
    const { ok, line } = serializeLedgerEvent(ev);
    expect(ok).toBe(true);
    expect(parseLedgerEvents(`${line}\n`)).toEqual([ev]);
    expect(serializeLedgerEvent(parseLedgerEvents(line)[0]).line).toBe(line);
  });

  it('defaults optional payload fields so they round-trip', () => {
    expect(buildLedgerEvent({ ...base, type: 'review-run', headSha: SHA, phase: 'started' }).posted).toBeNull();
    expect(buildLedgerEvent({ ...base, type: 'approval', approval: 'clear-human' }).delegation).toBeNull();
    // Card 5469 — a finding row written without cited lines reads back with an empty list.
    expect(buildLedgerEvent({ ...base, type: 'finding', headSha: SHA, findingId: 'fi-0123456789ab', path: '', symbol: '', defectClass: 'x', status: 'tolerated', round: 1 }).lines).toEqual([]);
  });

  it('normalizes and round-trips approval head and hold bindings, copying basis', () => {
    const basis = ['hold:12345678'];
    const row = buildLedgerEvent({ ...base, type: 'approval', ...payloads.approval, headSha: ` ${SHA.toUpperCase()} `, basis });
    expect(row.headSha).toBe(SHA);
    expect(row.basis).toEqual(basis);
    expect(row.basis).not.toBe(basis);
    basis.push('hold:87654321');
    expect(row.basis).toEqual(['hold:12345678']);
    expect(parseLedgerEvents(serializeLedgerEvent(row).line)).toEqual([row]);
  });

  it('keeps legacy approval bindings absent through a round trip', () => {
    const row = buildLedgerEvent({ ...base, type: 'approval', ...payloads.approval });
    expect(row.headSha).toBeUndefined();
    expect(row.basis).toBeUndefined();
    expect(parseLedgerEvents(serializeLedgerEvent(row).line)).toEqual([row]);
  });

  it.each([
    ['malformed head', { headSha: 'not-a-sha' }],
    ['null head', { headSha: null }],
    ['empty basis', { basis: [] }],
    ['non-array basis', { basis: 'hold:12345678' }],
    ['null basis', { basis: null }],
    ['non-string basis entry', { basis: [12345678] }],
    ['short basis entry', { basis: ['short'] }],
    ['oversized basis entry', { basis: ['a'.repeat(129)] }],
    ['invalid basis characters', { basis: ['hold id:123'] }],
  ])('rejects approval bindings with %s', (_name, binding) => {
    expect(() => buildLedgerEvent({ ...base, type: 'approval', ...payloads.approval, ...binding })).toThrow(TypeError);
  });

  it.each([
    ['unknown type', { type: 'nope' }],
    ['verdict via the event builder', { type: 'verdict' }],
    ['bad ruling value', { type: 'ruling', findingKey: 'f', ruling: 'maybe' }],
    ['empty finding keys', { type: 'referral', headSha: SHA, findingKeys: [] }],
    ['bad head sha', { type: 'review-run', headSha: 'zz', phase: 'started' }],
    ['bad delegation', { type: 'approval', approval: 'judge', delegation: { by: 'x' } }],
    ['bad label change', { type: 'label-input', label: 'l', sender: 's', change: 'moved' }],
    ['bad finding status', { type: 'finding', headSha: SHA, findingId: 'fi-0123456789ab', path: '', symbol: '', defectClass: 'x', status: 'maybe', round: 1 }],
    ['bad finding id', { type: 'finding', headSha: SHA, findingId: 'f-0123456789ab', path: '', symbol: '', defectClass: 'x', status: 'raised', round: 1 }],
    ['bad finding round', { type: 'finding', headSha: SHA, findingId: 'fi-0123456789ab', path: '', symbol: '', defectClass: 'x', status: 'raised', round: 0 }],
  ])('refuses %s', (_n, over) => {
    expect(() => buildLedgerEvent({ ...base, ...over })).toThrow(TypeError);
  });

  it('never throws on a bad raw line, and skips it', () => {
    expect(validateLedgerEvent(null).valid).toBe(false);
    expect(validateLedgerEvent({ v: 2, kind: VERDICT_LEDGER_KIND, type: 'ruling' }).valid).toBe(false);
    expect(parseLedgerEvents('not json\n{"type":"ruling"}\n\n')).toEqual([]);
  });

  it('reads a v1 row as type verdict without changing the row', () => {
    const v1 = rec();
    const [ev] = parseLedgerEvents(JSON.stringify(v1));
    expect(ev).toEqual({ type: 'verdict', ...v1 });
    expect(serializeLedgerEvent(v1).line).toBe(serializeVerdictRecord(v1).line);
    expect(validateVerdictRecord({ ...v1, type: 'verdict' }).valid).toBe(true);
  });

  it('bears: verdicts, review exemptions, referrals, rulings, holds, releases, approvals, send-backs; not review-run, author, label-input', () => {
    const bearing = EVENT_TYPE_VALUES.filter((t) => eventBears(t));
    expect(bearing).toEqual(['verdict', 'review-exempt', 'referral', 'ruling', 'hold', 'release', 'approval', 'send-back']);
    expect(EVENT_TYPES.REVIEW_RUN).toBe('review-run');
  });

  describe('the v1 readers never see a v2 event', () => {
    const D = 'a'.repeat(64);
    const mk = (pr, verdict, n, o = {}) => buildVerdictRecord({
      repo: 'o/r', pr, verdict, at: `2026-08-10T12:00:0${n}.000Z`, source: 't', writer: 'h:1:w', reason: 'r',
      headSha: SHA, reviewedDiff: D, declaredActor: 'x', session: 's', channel: 'c', ...o,
    });
    const v1 = [mk(1, 'pending', 1), mk(1, 'accepted', 2), mk(1, 'observed', 3, { mode: 'shadow', wouldClear: true }),
      mk(2, 'changes', 4, { findingCount: 2 }), mk(2, 'human', 5), mk(2, 'clear-human', 6), mk(3, 'observed', 7),
      mk(3, 'restamped', 8)];
    const v1Text = v1.map((r) => serializeVerdictRecord(r).line).join('\n');
    // Captured from the fold BEFORE the v2 types existed (main 803e314e2).
    const GOLDEN_SHA256 = '2841dea2f03f42e30baeccae09cfd9f83728446203f313dd71fa8d68fb46475a';
    const foldHash = (text) => createHash('sha256')
      .update(JSON.stringify([...foldVerdictLedger(parseVerdictLog(text)).values()])).digest('hex');

    it('v1 fold output matches the golden captured before v2', () => {
      expect(foldHash(v1Text)).toBe(GOLDEN_SHA256);
    });

    it('interleaving every v2 type leaves the v1 fold byte-identical', () => {
      const v2Lines = Object.keys(payloads)
        .map((type) => serializeLedgerEvent(buildLedgerEvent({ ...base, pr: 1, type, ...payloads[type] })).line);
      const mixed = [...v2Lines, ...v1Text.split('\n').flatMap((l, i) => [l, v2Lines[i % v2Lines.length]])].join('\n');
      expect(foldHash(mixed)).toBe(GOLDEN_SHA256);
      expect(parseVerdictLog(mixed)).toEqual(parseVerdictLog(v1Text));
      expect(parseLedgerEvents(mixed).filter((e) => e.type === 'verdict')).toHaveLength(v1.length);
    });
  });
});

describe('#3255 C2 dual-write: appendVerdict behind verdictLedger.store', () => {
  let dir;
  const prevDir = process.env.WE_VERDICT_LEDGER_DIR;
  const mk = (verdict, pr = 11) => buildVerdictRecord({
    repo: 'web-everything/web-everything', pr, verdict, at: '2026-10-07T12:00:00.000Z', source: 'test',
  });
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'we-verdict-ledger-c2-'));
    process.env.WE_VERDICT_LEDGER_DIR = dir;
  });
  afterEach(() => {
    if (prevDir === undefined) delete process.env.WE_VERDICT_LEDGER_DIR;
    else process.env.WE_VERDICT_LEDGER_DIR = prevDir;
    rmSync(dir, { recursive: true, force: true });
    rmSync(`${dir}-locks`, { recursive: true, force: true });
  });
  const seam = () => {
    const calls = [];
    return { calls, gitAppend: (a) => { calls.push(a); return { status: 'appended' }; }, warn: () => {} };
  };

  it('store=dual finds the row in BOTH stores', () => {
    const s = seam();
    const r = appendVerdict(mk('accepted'), { store: 'dual', board: '/board', ...s });
    expect(r.ok).toBe(true);
    expect(readVerdictLedger('web-everything/web-everything')).toHaveLength(1);
    expect(s.calls).toHaveLength(1);
    expect(s.calls[0]).toMatchObject({ board: '/board', repo: 'web-everything/web-everything' });
    expect(s.calls[0].records[0].verdict).toBe('accepted');
  });

  it('store=home leaves git untouched', () => {
    const s = seam();
    const r = appendVerdict(mk('accepted'), { store: 'home', board: '/board', ...s });
    expect(r.ok).toBe(true);
    expect(s.calls).toHaveLength(0);
    expect(readVerdictLedger('web-everything/web-everything')).toHaveLength(1);
  });

  it('default store is dual outside tests, home under a test run; both branches asserted explicitly', () => {
    expect(resolveLedgerStore('git', {})).toBe('git');
    // Outside a test run (an injected env bag with no under-test flag) the default — and any unrecognised value — is dual.
    expect(resolveLedgerStore(undefined, {})).toBe('dual');
    expect(resolveLedgerStore('nonsense', {})).toBe('dual');
    expect(resolveLedgerStore(undefined, { WE_VERDICT_LEDGER_STORE: 'bogus' })).toBe('dual');
    expect(resolveLedgerStore(undefined, { WE_VERDICT_LEDGER_STORE: ' HOME ' })).toBe('home');
    // Under a test run (either runner flag) an unconfigured store is home, but a named store is honoured.
    expect(resolveLedgerStore(undefined, { VITEST: 'true' })).toBe('home');
    expect(resolveLedgerStore('nonsense', { WE_UNDER_TEST: '1' })).toBe('home');
    expect(resolveLedgerStore('dual', { VITEST: 'true' })).toBe('dual');
    expect(DEFAULT_VERDICT_LEDGER_STORE).toBe('dual');
  });

  it('store=git writes git only', () => {
    const s = seam();
    const r = appendVerdict(mk('accepted'), { store: 'git', board: '/board', ...s });
    expect(r.ok).toBe(true);
    expect(s.calls).toHaveLength(1);
    expect(readVerdictLedger('web-everything/web-everything')).toHaveLength(0);
  });

  it('F4: a CLEARING row that misses git does not clear, is loud, and leaves NO home row (home is what the fold reads)', () => {
    const warns = [];
    const r = appendVerdict(mk('accepted'), {
      store: 'dual', board: '/board', gitAppend: () => { throw new Error('push exhausted'); }, warn: (m) => warns.push(m),
    });
    expect(r.ok).toBe(false);
    expect(r.ledgerWriteMiss).toBe(true);
    expect(r.errors.join()).toMatch(/ledger-write-miss: push exhausted/);
    expect(warns.join()).toMatch(/GIT WRITE MISS/);
    expect(readVerdictLedger('web-everything/web-everything')).toHaveLength(0);
  });

  it('F4: a long multiline git cause is bounded to its first 200 characters and writes no home row', () => {
    const cause = `fatal: permission denied ${'word '.repeat(50)}\nprivate second line`;
    const warns = [];
    const r = appendVerdict(mk('accepted'), {
      store: 'dual', board: '/board', gitAppend: () => { throw new Error(cause); }, warn: (m) => warns.push(m),
    });
    expect(r).toMatchObject({ ok: false, ledgerWriteMiss: true, record: null, path: null });
    expect(r.errors).toEqual([`ledger-write-miss: ${cause.slice(0, 200)}`]);
    expect(warns.join()).toContain(`${cause.slice(0, 200)} — clearing event does NOT clear (F4)`);
    expect(warns.join()).not.toContain('private second line');
    expect(readVerdictLedger('web-everything/web-everything')).toHaveLength(0);
  });

  it('F4: a credential-bearing git cause is redacted in the error and the warning', () => {
    const cause = "fatal: unable to access 'https://user:ghp_ABCDEF123456@example.invalid/r.git/': token=sekret123";
    const warns = [];
    const r = appendVerdict(mk('accepted'), {
      store: 'dual', board: '/board', gitAppend: () => { throw new Error(cause); }, warn: (m) => warns.push(m),
    });
    expect(r).toMatchObject({ ok: false, ledgerWriteMiss: true });
    const seen = `${r.errors.join()} ${warns.join()}`;
    expect(seen).not.toMatch(/ghp_ABCDEF|user:|sekret123/);
    expect(seen).toContain('[redacted]');
  });

  it('F4: bearer headers, query-string and fragment tokens, URL userinfo and opaque long strings are redacted', () => {
    for (const cause of [
      'fatal: unable to access https://h.invalid/r.git/?auth=SYNTHCRED2',
      'fatal: Authorization: Bearer SYNTHETIC_CREDENTIAL_ONE failed',
      'fatal: unable to access https://h.invalid/r.git/?access_token=SYNTHCRED2&x=1',
      'error: bearer SYNTHCRED3 rejected',
      `fatal: https://alice:s.e.c.r.e.t${'!'.repeat(400)}@example.invalid/r.git`,
      'fatal: Authorization: "Bearer SYNTHETIC_CREDENTIAL_ONE" shortsecret',
      `fatal: bad ${'A1b2'.repeat(10)} value`,
    ]) {
      const out = ledgerWriteErrorSummary(cause);
      expect(out).not.toMatch(/SYNTHETIC_CREDENTIAL_ONE|SYNTHCRED2|SYNTHCRED3|A1b2A1b2A1b2|s\.e\.c\.r\.e\.t/);
      expect(out).toContain('[redacted]');
    }
  });

  it('F4: a HOLDING row that misses git still holds (ok) but flags ledgerWriteMiss', () => {
    const warns = [];
    const r = appendVerdict(mk('human'), {
      store: 'dual', board: '/board', gitAppend: () => { throw new Error('unreachable'); }, warn: (m) => warns.push(m),
    });
    expect(r.ok).toBe(true);
    expect(r.ledgerWriteMiss).toBe(true);
    expect(warns).toHaveLength(1);
  });

  it('a missing board is a loud miss, not a silent skip; store=git spills the row to home', () => {
    const warns = [];
    const r = appendVerdict(mk('human'), { store: 'git', warn: (m) => warns.push(m) });
    expect(r.ledgerWriteMiss).toBe(true);
    expect(warns.join()).toMatch(/no git board/);
    expect(readVerdictLedger('web-everything/web-everything')).toHaveLength(1);
  });

  it('an invalid record is refused and written nowhere', () => {
    const s = seam();
    const r = appendVerdict({ nope: true }, { store: 'dual', board: '/board', ...s });
    expect(r.ok).toBe(false);
    expect(s.calls).toHaveLength(0);
  });
});

describe('#3255 C2 review fix: the production default path, home-fails-too spill, store=git visibility', () => {
  let dir;
  const FLAGS = ['VITEST', 'WE_UNDER_TEST', 'WE_VERDICT_LEDGER_STORE', 'WE_VERDICT_LEDGER_BOARD'];
  const saved = {};
  const REPO = 'web-everything/web-everything';
  const mk = (verdict, pr = 21) => buildVerdictRecord({ repo: REPO, pr, verdict, at: '2026-10-07T12:00:00.000Z', source: 'test' });
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'we-verdict-ledger-c2fix-'));
    for (const k of [...FLAGS, 'WE_VERDICT_LEDGER_DIR']) saved[k] = process.env[k];
    process.env.WE_VERDICT_LEDGER_DIR = dir;
  });
  afterEach(() => {
    for (const k of [...FLAGS, 'WE_VERDICT_LEDGER_DIR']) {
      if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k];
    }
    rmSync(dir, { recursive: true, force: true });
    rmSync(`${dir}-locks`, { recursive: true, force: true });
  });
  /** Run `fn` as production would see it: the under-test shims and every ledger env knob unset. */
  const asProduction = (fn) => {
    for (const k of FLAGS) delete process.env[k];
    return fn();
  };

  // This checkout is the real web-everything clone, so a production-shaped call would resolve it as the REAL board and
  // push for real. Every `asProduction` test that wants "no board" therefore says the checkout is not this repo's.
  const NOT_THE_BOARD = { originRepo: () => 'some-other/repo' };

  it('production default, no board resolves (the checkout is another repo): a clearing verdict is still ok:true and writes home, with no git attempt and no miss', () => {
    const r = asProduction(() => appendVerdict(mk('accepted'), { warn: () => {}, ...NOT_THE_BOARD }));
    expect(r.ok).toBe(true);
    expect(r.ledgerWriteMiss).toBeUndefined();
    expect(r.store).toBe('home');
    expect(readVerdictLedger(REPO)).toHaveLength(1);
  });

  it('production default with a board configured: dual-writes both stores', () => {
    const calls = [];
    const r = asProduction(() => appendVerdict(mk('accepted'), {
      board: '/board', gitAppend: (a) => { calls.push(a); return { status: 'appended' }; }, warn: () => {},
    }));
    expect(r.ok).toBe(true);
    expect(r.store).toBe('dual');
    expect(calls).toHaveLength(1);
    expect(readVerdictLedger(REPO)).toHaveLength(1);
  });

  it('production default with the board in env: dual-writes both stores', () => {
    const calls = [];
    const r = asProduction(() => {
      process.env.WE_VERDICT_LEDGER_BOARD = '/env-board';
      return appendVerdict(mk('accepted'), { gitAppend: (a) => { calls.push(a); return { status: 'appended' }; }, warn: () => {} });
    });
    expect(r.ok).toBe(true);
    expect(calls[0].board).toBe('/env-board');
  });

  it('an EXPLICIT dual/git store with no board stays a loud miss (only the unconfigured default falls back to home)', () => {
    const warns = [];
    const r = asProduction(() => appendVerdict(mk('accepted'), { store: 'dual', warn: (m) => warns.push(m), ...NOT_THE_BOARD }));
    expect(r.ok).toBe(false);
    expect(r.ledgerWriteMiss).toBe(true);
    expect(warns.join()).toMatch(/no git board/);
    const viaEnv = asProduction(() => {
      process.env.WE_VERDICT_LEDGER_STORE = 'dual';
      return appendVerdict(mk('accepted', 22), { warn: () => {}, ...NOT_THE_BOARD });
    });
    expect(viaEnv.ok).toBe(false);
  });

  it('store=git where git misses AND the home spill fails: ok:false, and the home failure reason is kept (clearing and holding)', () => {
    // Point the home ledger at a path under a regular file so every home write throws ENOTDIR.
    const blocker = join(dir, 'blocker');
    writeFileSync(blocker, 'x');
    process.env.WE_VERDICT_LEDGER_DIR = join(blocker, 'ledger');
    for (const verdict of ['accepted', 'human']) {
      const warns = [];
      const r = appendVerdict(mk(verdict), {
        store: 'git', board: '/board', gitAppend: () => { throw new Error('push exhausted'); }, warn: (m) => warns.push(m),
      });
      expect(r.ok, verdict).toBe(false);
      // A clearing verdict never reaches home (nothing to spill), so only its git miss is reported; a holding one
      // spills, and the spill's reason is what surfaces.
      expect(r.errors.join('; '), verdict).toMatch(verdict === 'accepted' ? /ledger-write-miss: push exhausted/ : /ENOTDIR|not a directory|home/i);
      expect(r.errors.length, verdict).toBeGreaterThan(0);
      expect(warns.join(), verdict).toMatch(/GIT WRITE MISS/);
    }
  });

  it('store=git where git misses: a CLEARING verdict makes no home write at all (only the miss is reported); a HOLDING one keeps every error (home errors first)', () => {
    let homeCalls = 0;
    const r = appendVerdict(mk('accepted'), {
      store: 'git', board: '/board', gitAppend: () => { throw new Error('push exhausted'); }, warn: () => {},
      homeAppend: () => { homeCalls += 1; return { ok: false, path: null, record: null, locked: false, errors: ['home boom'] }; },
    });
    expect(r.ok).toBe(false);
    expect(r.errors).toEqual(['ledger-write-miss: push exhausted']);
    expect(homeCalls).toBe(0);
    const hold = appendVerdict(mk('human'), {
      store: 'git', board: '/board', gitAppend: () => { throw new Error('push exhausted'); }, warn: () => {},
      homeAppend: () => ({ ok: false, path: null, record: null, locked: false, errors: ['home boom'] }),
    });
    expect(hold.ok).toBe(false);
    expect(hold.errors).toEqual(['home boom']);
  });

  it('store=git success is announced loudly: the home-only fold (review-pr) does not see a git-only row', () => {
    const warns = [];
    const r = appendVerdict(mk('human'), {
      store: 'git', board: '/board', gitAppend: () => ({ status: 'appended' }), warn: (m) => warns.push(m),
    });
    expect(r.ok).toBe(true);
    expect(warns.join()).toMatch(/store=git/);
    expect(warns.join()).toMatch(/home-only readers \(review-pr's foldRepo\) do not/);
    // The documented consequence the warning names: the home-only fold does not see the git-only hold.
    expect(foldRepo(REPO).get(21)).toBeUndefined();
  });
  it('a THROWING home write in dual/home mode is an ok:false result with its reason, never an escape (and the reason is one capped line)', () => {
    const boom = () => { throw new Error('disk full\nsecond line'.padEnd(2000, 'x')); };
    for (const store of ['home', 'dual']) {
      const r = appendVerdict(mk('accepted'), { store, board: '/board', homeAppend: boom, gitAppend: () => ({ status: 'appended' }), warn: () => {} });
      expect(r.ok, store).toBe(false);
      expect(r.errors, store).toHaveLength(1);
      expect(r.errors[0], store).toMatch(/^home ledger write failed: disk full/);
      expect(r.errors[0].length, store).toBeLessThan(400);
      expect(r.errors[0], store).not.toMatch(/second line/);
    }
  });

  it('the unconfigured-default downgrade to home is announced once per process; a named store never triggers it', () => {
    resetLedgerDowngradeWarning();
    const warns = [];
    asProduction(() => {
      appendVerdict(mk('accepted', 31), { warn: (m) => warns.push(m), ...NOT_THE_BOARD });
      appendVerdict(mk('accepted', 32), { warn: (m) => warns.push(m), ...NOT_THE_BOARD });
    });
    expect(warns).toHaveLength(1);
    expect(warns[0]).toMatch(/running as `home`/);
    resetLedgerDowngradeWarning();
    const named = [];
    asProduction(() => appendVerdict(mk('accepted', 33), { store: 'home', warn: (m) => named.push(m) }));
    expect(named).toHaveLength(0);
  });

  it('ruling (PR 4311): a real production process, NO opts at all, for a repo this checkout is not the board of, clears with ok:true on home', () => {
    // A child process, so nothing of the test runner leaks in: no VITEST, no WE_UNDER_TEST, no store or board knob.
    // The record is for ANOTHER repo on purpose: for this checkout's own repo the board now resolves and the call
    // would push for real. (The own-repo case is covered with a fixture remote below.)
    const sibling = 'acme/widgets';
    const env = { ...process.env, WE_VERDICT_LEDGER_DIR: dir };
    for (const k of FLAGS) delete env[k];
    // Repo-root cwd, like the shadow-agreement CLI test above (import.meta.url is not a file: URL under this runner).
    const src = `const m = await import('./scripts/lib/verdict-ledger.mjs');
      const r = m.appendVerdict(m.buildVerdictRecord({ repo: ${JSON.stringify(sibling)}, pr: 41, verdict: 'accepted', at: '2026-10-07T12:00:00.000Z', source: 'test' }));
      process.stdout.write(JSON.stringify({ ok: r.ok, store: r.store, miss: r.ledgerWriteMiss ?? null, errors: r.errors }));`;
    const out = execFileSync(process.execPath, ['--input-type=module', '-e', src], { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    expect(JSON.parse(out)).toEqual({ ok: true, store: 'home', miss: null, errors: [] });
    expect(readVerdictLedger(sibling)).toHaveLength(1);
  });

  it('a BLANK board (empty or whitespace-only, env or opts) is no board: the production default clears on home and never calls the transport', () => {
    for (const [i, place] of [['env', '   '], ['env', ''], ['env', '\t\n'], ['opts', '  '], ['opts', '']].entries()) {
      const calls = [];
      const r = asProduction(() => {
        const o = { gitAppend: (a) => { calls.push(a); throw new Error(`git spawned with cwd ${JSON.stringify(a.board)}`); }, warn: () => {}, ...NOT_THE_BOARD };
        if (place[0] === 'env') process.env.WE_VERDICT_LEDGER_BOARD = place[1]; else o.board = place[1];
        return appendVerdict(mk('accepted', 50 + i), o);
      });
      const label = `${place[0]}=${JSON.stringify(place[1])}`;
      expect(r.ok, label).toBe(true);
      expect(r.store, label).toBe('home');
      expect(r.ledgerWriteMiss, label).toBeUndefined();
      expect(calls, label).toHaveLength(0);
    }
  });

  it('a board padded with whitespace is trimmed before it reaches the transport', () => {
    const calls = [];
    const r = asProduction(() => {
      process.env.WE_VERDICT_LEDGER_BOARD = '  /env-board \n';
      return appendVerdict(mk('accepted'), { gitAppend: (a) => { calls.push(a); return { status: 'appended' }; }, warn: () => {} });
    });
    expect(r.ok).toBe(true);
    expect(r.store).toBe('dual');
    expect(calls[0].board).toBe('/env-board');
  });

  it('resolveLedgerStoreChoice derives store and named-ness together', () => {
    expect(resolveLedgerStoreChoice(undefined, {})).toEqual({ store: 'dual', named: false });
    expect(resolveLedgerStoreChoice('bogus', { WE_VERDICT_LEDGER_STORE: 'git' })).toEqual({ store: 'dual', named: false });
    expect(resolveLedgerStoreChoice(undefined, { WE_VERDICT_LEDGER_STORE: ' Git ' })).toEqual({ store: 'git', named: true });
    expect(resolveLedgerStoreChoice(undefined, { VITEST: '1' })).toEqual({ store: 'home', named: false });
  });

});

describe('ledger plan follow-up: the git store accepts every v2 event type (dual writes events to both stores)', () => {
  let dir;
  const prevDir = process.env.WE_VERDICT_LEDGER_DIR;
  const SHA = 'c'.repeat(40);
  const ev = (type, extra) => buildLedgerEvent({ repo: REPO, pr: 9, at: AT, source: 'test', declaredActor: 'op', channel: 'c', type, ...extra });
  const payloads = {
    referral: { headSha: SHA, findingKeys: ['f1'] },
    ruling: { findingKey: 'f1', ruling: 'card' },
    'review-run': { headSha: SHA, phase: 'completed', posted: false },
    hold: { reasonCode: 'load-flake', holdSource: 'drain' },
    release: { reasonCode: 'load-flake', holdSource: 'drain' },
    approval: { approval: 'clear-human', source: 'review-set-label', headSha: SHA },
    'send-back': { cause: 'block-ruling' },
    author: { author: 'agent-1' },
    'label-input': { label: 'review:human', sender: 'op', change: 'added' },
    finding: { headSha: SHA, findingId: 'fi-0123456789ab', path: 'scripts/a.mjs', symbol: 'run', defectClass: 'fail-open', status: 'raised', round: 2, lines: [12] },
  };
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'we-verdict-ledger-v2git-'));
    process.env.WE_VERDICT_LEDGER_DIR = dir;
  });
  afterEach(() => {
    if (prevDir === undefined) delete process.env.WE_VERDICT_LEDGER_DIR;
    else process.env.WE_VERDICT_LEDGER_DIR = prevDir;
    rmSync(dir, { recursive: true, force: true });
    rmSync(`${dir}-locks`, { recursive: true, force: true });
  });

  it('a ruling row reaches the git store in dual mode (and the home ledger)', () => {
    const calls = [];
    const r = appendVerdict(ev('ruling', payloads.ruling), {
      store: 'dual', board: '/board', gitAppend: (a) => { calls.push(a); return { status: 'appended' }; }, warn: () => {},
    });
    expect(r.ok).toBe(true);
    expect(r.git).toEqual({ status: 'appended' });
    expect(calls).toHaveLength(1);
    expect(calls[0].records[0]).toMatchObject({ type: 'ruling', findingKey: 'f1', ruling: 'card' });
    expect(parseLedgerEvents(readFileSync(verdictLedgerPath(REPO), 'utf8'))).toHaveLength(1);
  });

  it.each(Object.keys(payloads))('dual writes a %s event to both stores', (type) => {
    const calls = [];
    const r = appendVerdict(ev(type, payloads[type]), {
      store: 'dual', board: '/board', gitAppend: (a) => { calls.push(a); return { status: 'appended' }; }, warn: () => {},
    });
    expect(r.ok).toBe(true);
    expect(calls[0].records[0].type).toBe(type);
    expect(parseLedgerEvents(readFileSync(verdictLedgerPath(REPO), 'utf8')).map((e) => e.type)).toEqual([type]);
  });

  it('an invalid event is refused and written nowhere', () => {
    const calls = [];
    const r = appendVerdict({ v: 2, kind: VERDICT_LEDGER_KIND, type: 'ruling', repo: REPO, pr: 9, at: AT, ruling: 'maybe' },
      { store: 'dual', board: '/board', gitAppend: (a) => { calls.push(a); }, warn: () => {} });
    expect(r.ok).toBe(false);
    expect(calls).toHaveLength(0);
  });

  it('a clearing ruling that misses git does not clear (F4); a block ruling still applies', () => {
    const miss = () => { throw new Error('push rejected'); };
    const clear = appendVerdict(ev('ruling', payloads.ruling), { store: 'dual', board: '/board', gitAppend: miss, warn: () => {} });
    expect(clear).toMatchObject({ ok: false, ledgerWriteMiss: true });
    const block = appendVerdict(ev('ruling', { findingKey: 'f2', ruling: 'block' }), { store: 'dual', board: '/board', gitAppend: miss, warn: () => {} });
    expect(block).toMatchObject({ ok: true, ledgerWriteMiss: true });
  });

  it('a release or approval that misses git does not clear and leaves no home row (F4); a hold still applies', () => {
    const miss = () => { throw new Error('push rejected'); };
    for (const type of ['release', 'approval']) {
      expect(appendVerdict(ev(type, payloads[type]), { store: 'dual', board: '/board', gitAppend: miss, warn: () => {} }), type)
        .toMatchObject({ ok: false, ledgerWriteMiss: true });
    }
    expect(existsSync(verdictLedgerPath(REPO))).toBe(false);
    expect(appendVerdict(ev('hold', payloads.hold), { store: 'dual', board: '/board', gitAppend: miss, warn: () => {} }))
      .toMatchObject({ ok: true, ledgerWriteMiss: true });
  });
});

describe('PR 4311 operator ruling: the default dual reaches git in production, and a failed git write never lets a clearing verdict through', () => {
  let dir;
  const FLAGS = ['VITEST', 'WE_UNDER_TEST', 'WE_VERDICT_LEDGER_STORE', 'WE_VERDICT_LEDGER_BOARD'];
  const saved = {};
  const REPO = 'web-everything/web-everything';
  const mk = (verdict, pr = 61) => buildVerdictRecord({ repo: REPO, pr, verdict, at: '2026-10-07T12:00:00.000Z', source: 'test' });
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'we-verdict-ledger-ruling-'));
    for (const k of [...FLAGS, 'WE_VERDICT_LEDGER_DIR']) saved[k] = process.env[k];
    process.env.WE_VERDICT_LEDGER_DIR = dir;
  });
  afterEach(() => {
    for (const k of [...FLAGS, 'WE_VERDICT_LEDGER_DIR']) {
      if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k];
    }
    rmSync(dir, { recursive: true, force: true });
    rmSync(`${dir}-locks`, { recursive: true, force: true });
  });
  const asProduction = (fn) => { for (const k of FLAGS) delete process.env[k]; return fn(); };
  const gitRows = (ctx) => ctx.showOnOrigin(LEDGER_TRANSPORT_BRANCH, ledgerGitPath(REPO)).trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));

  describe('must-fix 1: the board resolves from the repo\'s own checkout', () => {
    it('PRODUCTION-SHAPED caller (no board, no store, no gitAppend, test flags off): the default dual writes BOTH stores, through real git', async () => {
      await withBareOrigin(async (ctx) => {
        ctx.seedOriginBranch(LEDGER_TRANSPORT_BRANCH, { 'README.md': 'transport\n' });
        // `boardRoot` stands in for "the checkout this module lives in"; the origin probe is the REAL one (no seam).
        const r = asProduction(() => appendVerdict(mk('accepted'), { boardRoot: ctx.clone, warn: () => {} }));
        expect(r).toMatchObject({ ok: true, store: 'dual' });
        expect(r.ledgerWriteMiss).toBeUndefined();
        expect(readVerdictLedger(REPO)).toHaveLength(1);
        expect(gitRows(ctx).map((x) => [x.pr, x.verdict])).toEqual([[61, 'accepted']]);
      });
    });

    it('resolveLedgerBoard: explicit opts, then env, then the checkout whose origin is the record\'s repo; never a checkout of another repo', () => {
      const own = { boardRoot: '/checkout', originRepo: () => REPO };
      expect(resolveLedgerBoard(REPO, { board: ' /explicit ', ...own }, {})).toBe('/explicit');
      expect(resolveLedgerBoard(REPO, own, { WE_VERDICT_LEDGER_BOARD: ' /env \n' })).toBe('/env');
      expect(resolveLedgerBoard(REPO, own, {})).toBe('/checkout');
      expect(resolveLedgerBoard(REPO, { board: '  ', ...own }, { WE_VERDICT_LEDGER_BOARD: '\t' })).toBe('/checkout');
      // origin compared case-insensitively and through the legacy-slug canonicalizer
      expect(resolveLedgerBoard(REPO, { boardRoot: '/c', originRepo: () => 'Web-Everything/Web-Everything' }, {})).toBe('/c');
      // another repo's checkout is never the board (each repo owns its own notes, #3261)
      expect(resolveLedgerBoard('acme/widgets', own, {})).toBeNull();
      expect(resolveLedgerBoard(REPO, { boardRoot: '/c', originRepo: () => '' }, {})).toBeNull();
      expect(resolveLedgerBoard('', own, {})).toBeNull();
      expect(resolveLedgerBoard(undefined, own, {})).toBeNull();
    });

    it('a SIBLING repo\'s record resolves that sibling\'s own checkout (constellation path), not this one', () => {
      const probed = [];
      const originRepo = (root) => { probed.push(root); return root.endsWith('/plateau-app') ? 'plateauapp/plateau-app' : REPO; };
      const board = resolveLedgerBoard('plateauapp/plateau-app', { originRepo }, {});
      expect(board).toMatch(/\/workspace\/plateau-app$/);
      expect(probed.length).toBeGreaterThan(1); // this checkout was probed first and rejected
      expect(resolveLedgerBoard('unknown/repo', { originRepo }, {})).toBeNull();
    });

    it('on a GitHub Actions runner (the read-only applier) the checkout is NOT the board unless named; an explicit board still wins', () => {
      const own = { originRepo: () => REPO };
      expect(resolveLedgerBoard(REPO, own, { GITHUB_ACTIONS: 'true' })).toBeNull();
      expect(resolveLedgerBoard(REPO, { ...own, boardRoot: '/c' }, { GITHUB_ACTIONS: 'true' })).toBe('/c');
      expect(resolveLedgerBoard(REPO, own, { GITHUB_ACTIONS: 'true', WE_VERDICT_LEDGER_BOARD: '/named' })).toBe('/named');
      expect(resolveLedgerBoard(REPO, own, { GITHUB_ACTIONS: 'false' })).not.toBeNull();
    });

    it('a failed origin probe is not pinned: the next call probes again', () => {
      let calls = 0;
      const flaky = () => { calls += 1; return calls === 1 ? '' : REPO; };
      // The injected seam bypasses the memo, so assert the contract on the real probe with a missing directory:
      // it returns null both times and (via the memo guard `if (have)`) leaves nothing cached to read back stale.
      const missing = join(dir, 'does-not-exist');
      expect(resolveLedgerBoard(REPO, { boardRoot: missing }, {})).toBeNull();
      expect(resolveLedgerBoard(REPO, { boardRoot: missing }, {})).toBeNull();
      expect(resolveLedgerBoard(REPO, { originRepo: flaky, boardRoot: '/c' }, {})).toBeNull();
      expect(resolveLedgerBoard(REPO, { originRepo: flaky, boardRoot: '/c' }, {})).toBe('/c');
    });

    it('under a test run the checkout is NOT probed unless the test names a boardRoot (a suite never reaches the real remote)', () => {
      let probed = 0;
      const originRepo = () => { probed += 1; return REPO; };
      expect(resolveLedgerBoard(REPO, { originRepo }, { VITEST: 'true' })).toBeNull();
      expect(probed).toBe(0);
      expect(resolveLedgerBoard(REPO, { originRepo, boardRoot: '/c' }, { VITEST: 'true' })).toBe('/c');
    });

    it('a repo this checkout is not the board of still falls back to home (unconfigured default), with the loud once-per-process notice', () => {
      resetLedgerDowngradeWarning();
      const warns = [];
      const r = asProduction(() => appendVerdict(mk('accepted'), { boardRoot: '/checkout', originRepo: () => 'acme/widgets', warn: (m) => warns.push(m) }));
      expect(r).toMatchObject({ ok: true, store: 'home' });
      expect(warns.join()).toMatch(/no git board configured/);
    });
  });

  describe('must-fix 2: a failed git write never lets a clearing verdict through', () => {
    const missing = () => { throw new Error('push exhausted'); };

    it('CLEARING + git miss: ok:false, NO home row, so the fold sees no verdict (a home row would read as "already decided")', () => {
      const r = appendVerdict(mk('accepted'), { store: 'dual', board: '/board', gitAppend: missing, warn: () => {} });
      expect(r).toMatchObject({ ok: false, ledgerWriteMiss: true, record: null, path: null });
      expect(readVerdictLedger(REPO)).toHaveLength(0);
      expect(foldRepo(REPO).get(61)).toBeUndefined();
    });

    it('every clearing verdict is refused the same way (accepted, clear-human, restamp-class members of the CLEARING set)', () => {
      const clearing = VERDICT_VALUES.filter((v) => verdictClears(v));
      expect(clearing.length).toBeGreaterThan(0);
      for (const [i, verdict] of clearing.entries()) {
        const row = mk(verdict, 70 + i);
        if (verdict === 'clear-human') { row.source = 'review-set-label'; row.coverage.headSha = 'a'.repeat(40); }
        const r = appendVerdict(row, { store: 'dual', board: '/board', gitAppend: missing, warn: () => {} });
        expect(r.ok, verdict).toBe(false);
        expect(r.ledgerWriteMiss, verdict).toBe(true);
      }
      expect(readVerdictLedger(REPO)).toHaveLength(0);
    });

    it('the result is NOT authoritative on any path: store=git and an unresolved named board refuse a clearing verdict with no home row too', () => {
      const viaGit = appendVerdict(mk('accepted', 62), { store: 'git', board: '/board', gitAppend: missing, warn: () => {} });
      const noBoard = appendVerdict(mk('accepted', 63), { store: 'dual', warn: () => {} });
      for (const r of [viaGit, noBoard]) expect(r).toMatchObject({ ok: false, ledgerWriteMiss: true });
      expect(readVerdictLedger(REPO)).toHaveLength(0);
    });

    it('a HOLDING verdict is still written home-first and still holds when git misses', () => {
      const r = appendVerdict(mk('human'), { store: 'dual', board: '/board', gitAppend: missing, warn: () => {} });
      expect(r).toMatchObject({ ok: true, ledgerWriteMiss: true });
      expect(readVerdictLedger(REPO)).toHaveLength(1);
      expect(foldRepo(REPO).get(61).clears).toBe(false);
    });

    it('a home row never suppresses the git retry: after a miss, the very next append (transport back) lands in BOTH stores exactly once', () => {
      const calls = [];
      let up = false;
      const gitAppend = (a) => { calls.push(a); if (!up) throw new Error('unreachable'); return { status: 'appended' }; };
      const first = appendVerdict(mk('accepted'), { store: 'dual', board: '/board', gitAppend, warn: () => {} });
      expect(first.ok).toBe(false);
      up = true;
      const retry = appendVerdict(mk('accepted'), { store: 'dual', board: '/board', gitAppend, warn: () => {} });
      expect(retry).toMatchObject({ ok: true, store: 'dual' });
      expect(retry.ledgerWriteMiss).toBeUndefined();
      expect(calls).toHaveLength(2);
      expect(readVerdictLedger(REPO)).toHaveLength(1);
      expect(foldRepo(REPO).get(61).clears).toBe(true);
    });

    it('ORDER: a clearing verdict reaches git BEFORE home; a holding one reaches home BEFORE git', () => {
      for (const [verdict, expected] of [['accepted', ['git', 'home']], ['human', ['home', 'git']]]) {
        const order = [];
        const homeAppend = (r) => { order.push('home'); return { ok: true, path: '/h', record: r, locked: true, errors: [] }; };
        const gitAppend = () => { order.push('git'); return { status: 'appended' }; };
        appendVerdict(mk(verdict), { store: 'dual', board: '/board', gitAppend, homeAppend, warn: () => {} });
        expect(order, verdict).toEqual(expected);
      }
    });

    it('a clearing verdict whose git write landed but whose home write failed is ok:false with the home reason', () => {
      const r = appendVerdict(mk('accepted'), {
        store: 'dual', board: '/board', gitAppend: () => ({ status: 'appended' }), warn: () => {},
        homeAppend: () => ({ ok: false, path: null, record: null, locked: false, errors: ['home boom'] }),
      });
      expect(r.ok).toBe(false);
      expect(r.errors).toEqual(['home boom']);
    });

    it('an invalid record is refused before any write, in either order', () => {
      const calls = [];
      const r = appendVerdict({ nope: true }, { store: 'dual', board: '/board', gitAppend: (a) => { calls.push(a); }, homeAppend: () => { calls.push('home'); }, warn: () => {} });
      expect(r.ok).toBe(false);
      expect(calls).toEqual([]);
    });

    it('REAL git: the transport rejecting every push leaves the clearing verdict unwritten in both stores', async () => {
      await withBareOrigin(async (ctx) => {
        ctx.seedOriginBranch(LEDGER_TRANSPORT_BRANCH, { 'README.md': 'transport\n' });
        // A pre-receive hook that refuses everything: a real, persistent push failure (not an injected throw).
        const hook = join(ctx.origin, 'hooks', 'pre-receive');
        writeFileSync(hook, '#!/bin/sh\nexit 1\n', { mode: 0o755 });
        const r = asProduction(() => appendVerdict(mk('accepted'), {
          boardRoot: ctx.clone, warn: () => {},
          gitAppend: (a) => appendLedgerRows({ ...a, attempts: 2, sleep: () => {} }),
        }));
        expect(r).toMatchObject({ ok: false, ledgerWriteMiss: true });
        expect(readVerdictLedger(REPO)).toHaveLength(0);
      });
    });
  });
});


describe('event identity and async writes (Part A)', () => {
  let dir;
  const prev = process.env.WE_VERDICT_LEDGER_DIR;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'we-ledger-async-'));
    process.env.WE_VERDICT_LEDGER_DIR = dir;
  });
  afterEach(() => {
    if (prev === undefined) delete process.env.WE_VERDICT_LEDGER_DIR;
    else process.env.WE_VERDICT_LEDGER_DIR = prev;
    rmSync(dir, { recursive: true, force: true });
    rmSync(`${dir}-locks`, { recursive: true, force: true });
  });

  it('hashes normalized canonical records, ignoring unlocked and input key order', () => {
    const row = rec();
    const reversed = Object.fromEntries(Object.entries(row).reverse());
    reversed.actor = Object.fromEntries(Object.entries(row.actor).reverse());
    expect(ledgerEventId(row)).toMatch(/^sha256:[a-f0-9]{64}$/);
    expect(ledgerEventId(reversed)).toBe(ledgerEventId(row));
    expect(ledgerEventId({ ...row, unlocked: true, ignored: 'extra' })).toBe(ledgerEventId(row));
    expect(ledgerEventId({ ...row, reason: 'different event' })).not.toBe(ledgerEventId(row));
    const sorted = (v) => v && typeof v === 'object'
      ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v;
    expect(ledgerEventId(row)).toBe('sha256:' + createHash('sha256')
      .update(JSON.stringify(sorted(validateLedgerEvent(row).record))).digest('hex'));
  });

  it('honours explicit ids and rejects every present invalid id for both schemas', () => {
    const event = buildLedgerEvent({ type: 'ruling', repo: REPO, pr: 1, at: AT, source: 'test', findingKey: 'f', ruling: 'block' });
    for (const row of [rec(), event]) {
      expect(ledgerEventId({ ...row, id: 'event:explicit-1' })).toBe('event:explicit-1');
      expect(validateLedgerEvent({ ...row, id: 'event:explicit-1' }).record.id).toBe('event:explicit-1');
      for (const id of [undefined, null, 7, '', 'short', 'a'.repeat(129), 'invalid space']) {
        expect(validateLedgerEvent({ ...row, id }).valid).toBe(false);
        if (!row.type) expect(validateVerdictRecord({ ...row, id }).valid).toBe(false);
      }
    }
    const checked = checkLedgerAppendRows([rec(), event], REPO);
    expect(checked.ids).toEqual([ledgerEventId(rec()), ledgerEventId(event)]);
    expect(checked.lines.map((line) => JSON.parse(line).id)).toEqual(checked.ids);
  });

  it('sync home append skips legacy rows and repeats without writing bytes', () => {
    const row = rec();
    writeFileSync(verdictLedgerPath(REPO), JSON.stringify(row) + '\n');
    const before = readFileSync(verdictLedgerPath(REPO), 'utf8');
    expect(appendVerdict(row, { store: 'home' })).toMatchObject({ ok: true, duplicate: true });
    expect(readFileSync(verdictLedgerPath(REPO), 'utf8')).toBe(before);
    expect(appendVerdict(rec({ pr: 2 }), { store: 'home' }).record.id).toBe(ledgerEventId(rec({ pr: 2 })));
  });

  it.each(['accepted', 'human'])('async dual shares F4 order and miss posture for %s', async (verdict) => {
    const order = [];
    const row = rec({ verdict });
    const opts = {
      store: 'dual', board: '/board', warn: () => {},
      homeAppend: async (r) => { order.push('home'); return { ok: true, record: r, errors: [] }; },
      gitAppend: () => { order.push('git'); return { status: 'appended' }; },
    };
    expect((await appendVerdictAsync(row, opts)).ok).toBe(true);
    expect(order).toEqual(verdict === 'accepted' ? ['git', 'home'] : ['home', 'git']);
    const miss = await appendVerdictAsync(row, { ...opts, homeAppend: undefined, gitAppend: () => { throw new Error('down'); } });
    expect(miss).toMatchObject({ ok: verdict !== 'accepted', ledgerWriteMiss: true });
    expect(readVerdictLedger(REPO)).toHaveLength(verdict === 'accepted' ? 0 : 1);
  });

  it('async git-only and dual writes persist through the real store contract', async () => {
    await withBareOrigin(async (ctx) => {
      ctx.seedOriginBranch(LEDGER_TRANSPORT_BRANCH, { 'README.md': 'transport\n' });
      for (const store of ['git', 'dual']) {
        const row = rec({ pr: store === 'git' ? 91 : 92 });
        expect(await appendVerdictAsync(row, { store, board: ctx.clone, warn: () => {} }))
          .toMatchObject({ ok: true, store });
        const stored = JSON.parse(ctx.showOnOrigin(LEDGER_TRANSPORT_BRANCH, ledgerGitPath(REPO)).trim().split('\n').at(-1));
        expect(stored.id).toBe(ledgerEventId(row));
      }
      expect(readVerdictLedger(REPO).map((row) => row.pr)).toEqual([92]);
    });
  });

  it('async built-in home writes use the contract and remain idempotent', async () => {
    const original = homeLedgerStore.append;
    let calls = 0;
    homeLedgerStore.append = async (...args) => { calls++; return original(...args); };
    try {
      expect((await appendVerdictAsync(rec(), { store: 'home' })).ok).toBe(true);
      expect(await appendVerdictAsync(rec(), { store: 'home' })).toMatchObject({ ok: true, duplicate: true });
      expect(calls).toBe(2);
      expect(readVerdictLedger(REPO)).toHaveLength(1);
    } finally { homeLedgerStore.append = original; }
  });

  it('sync plugged writes miss without calling the adapter; async writes await it and contain rejection', async () => {
    let calls = 0;
    let fails = false;
    registerLedgerStore({
      name: 'async-test', capabilities: { durable: true, shared: true, ordering: 'total', singleWriter: 'single-object' },
      append: async () => { calls++; await Promise.resolve(); if (fails) throw new Error('down'); return { ok: true, appended: 1, duplicates: 0 }; },
      read: async () => ({ status: 'ok', rows: [] }),
    });
    const opts = { store: 'async-test', env: {}, warn: () => {} };
    const clear = appendVerdict(rec(), opts);
    expect(clear).toMatchObject({ ok: false, ledgerWriteMiss: true, git: { error: 'plugged store async-test is async; use appendVerdictAsync' } });
    expect(readVerdictLedger(REPO)).toEqual([]);
    expect(appendVerdict(rec({ verdict: 'human' }), opts)).toMatchObject({ ok: true, ledgerWriteMiss: true });
    expect(calls).toBe(0);
    expect(await appendVerdictAsync(rec(), opts)).toMatchObject({ ok: true, store: 'async-test' });
    fails = true;
    expect(await appendVerdictAsync(rec(), opts)).toMatchObject({ ok: false, ledgerWriteMiss: true });
    expect(await appendVerdictAsync(rec({ verdict: 'human' }), opts)).toMatchObject({ ok: true, ledgerWriteMiss: true });
    expect(calls).toBe(3);
  });
});


describe('configured shared ledger readers (Part B)', () => {
  let dir;
  const prev = process.env.WE_VERDICT_LEDGER_DIR;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'we-ledger-read-'));
    process.env.WE_VERDICT_LEDGER_DIR = dir;
  });
  afterEach(() => {
    if (prev === undefined) delete process.env.WE_VERDICT_LEDGER_DIR;
    else process.env.WE_VERDICT_LEDGER_DIR = prev;
    rmSync(dir, { recursive: true, force: true });
    rmSync(`${dir}-locks`, { recursive: true, force: true });
  });

  it('pins the read and write defaults to platformDefaults.ts', () => {
    const src = readFileSync(join(process.cwd(), 'config/platformDefaults.ts'), 'utf8');
    const settings = src.match(/PLATFORM_VERDICT_LEDGER_DEFAULTS = \{([\s\S]*?)\}/)[1];
    expect(settings.match(/\bstore: '([^']+)'/)[1]).toBe(DEFAULT_VERDICT_LEDGER_STORE);
    expect(settings.match(/\breadStore: '([^']+)'/)[1]).toBe(DEFAULT_VERDICT_LEDGER_READ_STORE);
  });

  it('resolves registered read stores independently of the write setting', () => {
    expect(resolveLedgerReadStore(undefined, {})).toBe('git');
    expect(resolveLedgerReadStore('bogus', {})).toBe('git');
    expect(resolveLedgerReadStore(undefined, { VITEST: 'true' })).toBe('home');
    expect(resolveLedgerReadStore('bogus', { WE_UNDER_TEST: '1' })).toBe('home');
    expect(resolveLedgerReadStore(undefined, { WE_VERDICT_LEDGER_READ_STORE: ' Git ', VITEST: '1' })).toBe('git');
    expect(resolveLedgerReadStore('home', { WE_VERDICT_LEDGER_READ_STORE: 'git' })).toBe('home');
    expect(resolveLedgerReadStore(undefined, { WE_VERDICT_LEDGER_STORE: 'home' })).toBe('git');
  });

  it('reads git-only events from a real shared branch while home stays empty; folds verdicts only', async () => {
    await withBareOrigin(async (ctx) => {
      ctx.seedOriginBranch(LEDGER_TRANSPORT_BRANCH, { 'README.md': 'transport\n' });
      const event = buildLedgerEvent({ type: 'ruling', repo: REPO, pr: 1, at: AT, source: 'test', findingKey: 'f1', ruling: 'block' });
      appendLedgerRows({ repo: REPO, board: ctx.clone, records: [rec(), event], sleep: () => {} });
      const opts = { board: ctx.clone, env: { WE_VERDICT_LEDGER_READ_STORE: 'git', WE_OPS_FETCH_TTL_MS: '0' } };
      // the caller's env now reaches the transport read: the broken-origin assertion below needs every read to fetch
      const shared = await readLedgerEventsFromStore(REPO, opts);
      expect(shared).toMatchObject({ status: 'ok', store: { name: 'git', shared: true } });
      expect(shared.rows.map((r) => r.id)).toEqual([ledgerEventId(rec()), ledgerEventId(event)]);
      expect(await readLedgerEventsFromStore(REPO, { store: 'home' }))
        .toMatchObject({ status: 'ok', rows: [], store: { name: 'home', shared: false } });
      const folded = await foldRepoFromStore(REPO, opts);
      expect(folded.rows).toEqual(shared.rows);
      expect(folded.folded).toEqual(foldVerdictLedger([{ ...rec(), id: ledgerEventId(rec()) }]));
      expect(folded.folded.get(1).history[0]).not.toHaveProperty('type');
      expect((await readLedgerEventsFromStore(REPO, { ...opts, from: 1 })).rows).toEqual([shared.rows[1]]);
      git(['remote', 'set-url', 'origin', join(ctx.tmp, 'missing.git')], { cwd: ctx.clone });
      const broken = await readLedgerEventsFromStore(REPO, opts);
      expect(broken).toMatchObject({ status: 'unreadable', store: { name: 'git' } });
      expect(broken.rows).toBeUndefined();
      vi.unstubAllEnvs();
    });
  });

  it('no board or an unknown override is unreadable, even when home has a verdict', async () => {
    appendVerdict(rec(), { store: 'home' });
    expect(await readLedgerEventsFromStore(REPO, { store: 'git', boardRoot: null, env: {} }))
      .toMatchObject({ status: 'unreadable', reason: 'no-board', store: { name: 'git' } });
    expect(await foldRepoFromStore(REPO, { store: 'missing-store', env: {} }))
      .toMatchObject({ status: 'unreadable', reason: 'unknown-store', store: { name: 'missing-store' } });
  });

  it('passes options to plugged stores and contains rejected or thrown reads', async () => {
    let seen;
    registerLedgerStore({ name: 'read-test', capabilities: { ...homeLedgerStore.capabilities, shared: true },
      append: async () => ({ ok: true, appended: 0, duplicates: 0 }),
      read: async (opts) => { seen = opts; return { status: 'ok', rows: [] }; } });
    expect(resolveLedgerReadStore('read-test', {})).toBe('read-test');
    const run = () => {};
    expect(await readLedgerEventsFromStore(REPO, { store: 'read-test', board: '/fixture', run }))
      .toMatchObject({ status: 'ok', store: { name: 'read-test', shared: true } });
    expect(seen).toMatchObject({ repo: REPO, board: '/fixture', run });
    for (const read of [() => { throw new Error('sync read failed'); }, async () => { throw new Error('async read failed'); }]) {
      registerLedgerStore({ ...homeLedgerStore, name: 'read-test', read });
      expect(await readLedgerEventsFromStore(REPO, { store: 'read-test' }))
        .toMatchObject({ status: 'unreadable', error: expect.stringContaining('read failed'), store: { name: 'read-test' } });
    }
  });

  it.each(['show', 'shadow-agreement'])('CLI %s honors the selected store and exits 2 on unreadable', (sub) => {
    appendVerdict(rec(), { store: 'home' });
    const cli = join(process.cwd(), 'scripts/lib/verdict-ledger.mjs');
    const run = (store) => execFileSync(process.execPath, [cli, sub, `--repo=${REPO}`, `--store=${store}`, '--json'],
      { encoding: 'utf8', env: { ...process.env, WE_UNDER_TEST: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
    expect(() => JSON.parse(run('home'))).not.toThrow();
    let failure;
    try { run('missing-store'); } catch (e) { failure = e; }
    expect(failure?.status).toBe(2);
    expect(String(failure?.stderr)).toMatch(/missing-store.*unknown-store/);
  });
});

describe('appendVerdictBatch: one git push for many holding rows', () => {
  let dir;
  const prevDir = process.env.WE_VERDICT_LEDGER_DIR;
  const mk = (verdict, pr) => buildVerdictRecord({
    repo: 'web-everything/web-everything', pr, verdict, at: '2026-10-07T12:00:00.000Z', source: 'test',
  });
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'we-verdict-ledger-batch-'));
    process.env.WE_VERDICT_LEDGER_DIR = dir;
  });
  afterEach(() => {
    if (prevDir === undefined) delete process.env.WE_VERDICT_LEDGER_DIR;
    else process.env.WE_VERDICT_LEDGER_DIR = prevDir;
    rmSync(dir, { recursive: true, force: true });
    rmSync(`${dir}-locks`, { recursive: true, force: true });
  });
  const opts = (calls, fail = false) => ({ store: 'dual', board: '/board', warn: () => {},
    gitAppend: (a) => { calls.push(a); if (fail) throw new Error('push exhausted'); return { status: 'appended' }; } });

  it('writes every holding row home but pushes git ONCE with all of them', () => {
    const calls = [];
    const out = appendVerdictBatch([mk('changes', 31), mk('changes', 32), mk('pending', 33)], opts(calls));
    expect(out).toHaveLength(3);
    expect(out.every((r) => r.ok && !r.ledgerWriteMiss)).toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0].records.map((r) => r.pr)).toEqual([31, 32, 33]);
    expect(readVerdictLedger('web-everything/web-everything')).toHaveLength(3);
  });

  it('a failed flush marks EVERY deferred row ledgerWriteMiss; the home rows stay (hold stands)', () => {
    const calls = [];
    const out = appendVerdictBatch([mk('changes', 41), mk('changes', 42)], opts(calls, true));
    expect(calls).toHaveLength(1);
    expect(out.every((r) => r.ok === true && r.ledgerWriteMiss === true && r.git.status === 'miss')).toBe(true);
    expect(readVerdictLedger('web-everything/web-everything')).toHaveLength(2);
  });

  it('clearing rows stay per-row and git order = call order (queued holding rows flush before a clearing row)', () => {
    const calls = [];
    const out = appendVerdictBatch([mk('changes', 51), mk('accepted', 52), mk('changes', 53)], opts(calls));
    expect(out.map((r) => r.ok)).toEqual([true, true, true]);
    expect(calls.map((c) => c.records.map((r) => r.pr))).toEqual([[51], [52], [53]]);
  });

  it('a clearing row whose git write misses is refused and writes no home row', () => {
    const calls = [];
    const out = appendVerdictBatch([mk('accepted', 61)], opts(calls, true));
    expect(out[0].ok).toBe(false);
    expect(readVerdictLedger('web-everything/web-everything')).toHaveLength(0);
  });

  it('an invalid record is refused and does not poison the others; empty input is a no-op', () => {
    const calls = [];
    const out = appendVerdictBatch([{ nope: true }, mk('changes', 71)], opts(calls));
    expect(out[0].ok).toBe(false);
    expect(out[1].ok).toBe(true);
    expect(calls[0].records.map((r) => r.pr)).toEqual([71]);
    expect(appendVerdictBatch([], opts(calls))).toEqual([]);
    expect(calls).toHaveLength(1);
  });

  it('store=home never touches git', () => {
    const calls = [];
    const out = appendVerdictBatch([mk('changes', 81), mk('changes', 82)], { ...opts(calls), store: 'home' });
    expect(out.every((r) => r.ok)).toBe(true);
    expect(calls).toHaveLength(0);
  });

  it('store=git rows (no home row to fall back on) are never deferred: each keeps its own push and spill', () => {
    const calls = [];
    const out = appendVerdictBatch([mk('changes', 91), mk('changes', 92)], { ...opts(calls), store: 'git', warn: () => {} });
    expect(out).toHaveLength(2);
    expect(calls.map((c) => c.records.length)).toEqual([1, 1]);
  });
});

// R883 slice 1 — ledger dispositions: `open` / `not-real`, `source: red-team`, stable red-team finding ids.
describe('R883 finding dispositions', () => {
  const SHA40 = 'a'.repeat(40);
  const base = { repo: REPO, pr: 7, at: AT, source: FINDING_SOURCE_RED_TEAM, writer: 'h:1:w', declaredActor: 'op', session: 's1', channel: 'c' };
  const fin = (o = {}) => ({ type: 'finding', headSha: SHA40, findingId: 'fi-0123456789ab', path: 'scripts/a.mjs', symbol: 'run', defectClass: 'fail-open', round: 1, ...o });

  it('keeps the old statuses first and in order, then adds open and not-real', () => {
    expect(FINDING_STATUS_VALUES.slice(0, 4)).toEqual(['raised', 'tolerated', 'fixed', 'carded']);
    expect(FINDING_STATUS_VALUES).toEqual(expect.arrayContaining(['open', 'not-real']));
    expect(FINDING_SOURCE_RED_TEAM).toBe('red-team');
  });

  it.each(['open', 'not-real'])('accepts a red-team %s finding row and round-trips it', (status) => {
    const ev = buildLedgerEvent({ ...base, ...fin({ status }) });
    expect(ev).toMatchObject({ status, source: 'red-team' });
    const { ok, line } = serializeLedgerEvent(ev);
    expect(ok).toBe(true);
    expect(parseLedgerEvents(`${line}\n`)).toEqual([ev]);
  });

  it.each(['open', 'not-real'].flatMap(status =>
    [undefined, null, '', '   ', 42, 'review-pr', 'other-writer', 'RED-TEAM', ' red-team ', 'red-team\n']
      .map(source => [status, source])))('rejects %s from an untrusted source %j in the schema and fold', (status, source) => {
    const trusted = buildLedgerEvent({ ...base, ...fin({ status: 'open' }) });
    const invalid = { ...trusted, status, source };
    expect(validateLedgerEvent(invalid).valid).toBe(false);
    expect(serializeLedgerEvent(invalid).ok).toBe(false);
    expect(parseLedgerEvents(`${JSON.stringify(invalid)}\n`)).toEqual([]);
    expect(() => buildLedgerEvent({ ...base, ...fin({ status }), source })).toThrow();
    expect(foldFindingDispositions([trusted, invalid], { pr: 7 })).toEqual(foldFindingDispositions([trusted], { pr: 7 }));
    expect(foldFindingDispositions([invalid], { pr: 7 }).size).toBe(0);
  });

  it('still parses an old row (no new fields) and still rejects an unknown status', () => {
    const old = buildLedgerEvent({ ...base, source: 'review-pr', ...fin({ status: 'raised' }) });
    expect(parseLedgerEvents(`${serializeLedgerEvent(old).line}\n`)).toEqual([old]);
    expect(() => buildLedgerEvent({ ...base, ...fin({ status: 'maybe' }) })).toThrow();
  });

  it('gives a red-team finding the same stable id on every head, and a different id on another PR', () => {
    const f = { file: 'scripts/a.mjs', line: 10, summary: 'x', severity: 'major' };
    const a = findingIdentity(f, { repo: REPO, pr: 7, symbol: 'run' });
    const b = findingIdentity({ ...f, line: 40, summary: 'reworded' }, { repo: REPO, pr: 7, symbol: 'run' });
    expect(a.findingId).toMatch(/^fi-[0-9a-f]{12}$/);
    expect(b.findingId).toBe(a.findingId);
    expect(findingIdentity(f, { repo: REPO, pr: 8, symbol: 'run' }).findingId).not.toBe(a.findingId);
  });

  const row = (o = {}) => ({ type: 'finding', pr: 7, headSha: 'p', findingId: 'fi-one', status: 'raised', round: 1, path: 'src/a.mjs', symbol: 'check', defectClass: 'fail-open', lines: [10], ...o });

  it('pin: open / not-real / red-team rows change no decision input (foldFindingStatuses is unchanged)', () => {
    const plain = [row(), row({ findingId: 'fi-two', status: 'tolerated' })];
    const extra = [...plain,
      row({ status: 'open', source: 'red-team', headSha: 'q' }), row({ status: 'not-real', source: 'red-team', headSha: 'r' }),
      row({ findingId: 'fi-three', status: 'open', source: 'red-team' }), row({ findingId: 'fi-two', status: 'not-real' })];
    expect(foldFindingStatuses(extra, { pr: 7, head: 'h' })).toEqual(foldFindingStatuses(plain, { pr: 7, head: 'h' }));
  });

  it.each(['raised', 'tolerated', 'fixed', 'carded'])('pin: the binding round decision for %s is identical with or without dispositions', (status) => {
    const scope = reviewScope({ priorHead: 'p', head: 'h', delta: { priorHead: 'p', head: 'h', files: { 'src/a.mjs': [500] } } });
    expect(scope.kind).toBe('delta');
    const finding = { file: 'src/a.mjs', line: 10, summary: 'x', severity: 'major' };
    const identity = { findingId: 'fi-one', path: 'src/a.mjs', symbol: 'check', defectClass: 'fail-open' };
    const rows = [row({ status })];
    const withNew = [...rows, row({ status: 'open', source: 'red-team', headSha: 'q' }), row({ status: 'not-real', source: 'red-team', headSha: 'r' })];
    const decide = (rs) => bindingRoundDecision({ finding, identity, prior: foldFindingStatuses(rs, { pr: 7, head: 'h' }).get('fi-one'), scope });
    expect(decide(withNew)).toEqual(decide(rows));
    expect(decide(rows).decision).toBe(status === 'raised' ? 'block' : 'card');
  });

  it('marks a finding not-real with its source while retaining the original finding and ledger history', () => {
    const raised = buildLedgerEvent({ ...base, source: 'review-pr', ...fin({ status: 'raised' }) });
    const disposition = buildLedgerEvent({ ...base, ...fin({ status: 'not-real', headSha: 'b'.repeat(40) }) });
    const history = [raised, disposition].map(ev => serializeLedgerEvent(ev).line).join('\n');
    const rows = parseLedgerEvents(history);
    const snapshot = structuredClone(rows);
    expect(foldFindingDispositions(rows, { pr: 7 }).get(raised.findingId)).toEqual({
      status: 'not-real', source: 'red-team', headSha: disposition.headSha, round: 1,
    });
    expect(foldFindingStatuses(rows, { pr: 7 }).get(raised.findingId).status).toBe('raised');
    expect(rows).toEqual(snapshot);
    expect(rows).toEqual([raised, disposition]);
  });

  it.each([undefined, null, '', '   ', 42])('ignores a not-real disposition without a recorded source: %j', (source) => {
    const open = row({ status: 'open', source: 'red-team' });
    const invalid = row({ status: 'not-real', source });
    expect(foldFindingDispositions([open, invalid], { pr: 7 })).toEqual(foldFindingDispositions([open], { pr: 7 }));
    expect(foldFindingDispositions([invalid], { pr: 7 }).size).toBe(0);
    expect(() => buildLedgerEvent({ ...base, source, ...fin({ status: 'not-real' }) })).toThrow();
  });

  it.each(['deleted', 'dismissed', 'NOT-REAL', null])('ignores unknown disposition %j without overwriting trusted evidence', (status) => {
    const rows = [row(), row({ status: 'not-real', source: 'red-team' })];
    const unknown = row({ status, source: 'red-team' });
    expect(foldFindingDispositions([...rows, unknown], { pr: 7 })).toEqual(foldFindingDispositions(rows, { pr: 7 }));
    expect(foldFindingDispositions([unknown], { pr: 7 }).size).toBe(0);
    expect(foldFindingStatuses([...rows, unknown], { pr: 7 })).toEqual(foldFindingStatuses(rows, { pr: 7 }));
  });

  it.each([false, true])('slice 2 net interdiff retains its subset and unreadable fallback with dispositions (unreadable=%s)', (unreadable) => {
    const rawFiles = { 'main-only.mjs': [20], 'src/a.mjs': [10] };
    const exec = (_cmd, args) => {
      if (unreadable) throw new Error('unreadable git evidence');
      if (args[0] === 'merge-base') return 'cccc';
      const path = args.at(-1);
      if (args.includes('ls-tree')) return `${path}\0`;
      if (args.includes('diff')) return path === 'src/a.mjs' && args.includes('bbbb') ? 'mode change\n' : '';
      throw new Error('unexpected git call');
    };
    const net = netInterdiff({ exec, priorHead: 'aaaa', head: 'bbbb', base: 'main', rawFiles });
    expect(net).toEqual(unreadable ? null : { files: { 'src/a.mjs': [10] }, dropped: ['main-only.mjs'] });
    const scope = reviewScope({ priorHead: 'aaaa', head: 'bbbb', delta: { priorHead: 'aaaa', head: 'bbbb', files: net?.files ?? rawFiles } });
    expect(scope.kind).toBe('delta');
    const finding = { file: 'src/a.mjs', line: 10, summary: 'x', severity: 'major' };
    const identity = { findingId: 'fi-one', path: 'src/a.mjs', symbol: 'check', defectClass: 'fail-open' };
    const rows = [row({ status: 'tolerated' })];
    const decide = rs => bindingRoundDecision({ finding, identity, prior: foldFindingStatuses(rs, { pr: 7, head: 'bbbb' }).get('fi-one'), scope });
    expect(decide([...rows, row({ status: 'not-real', source: 'red-team' })])).toEqual(decide(rows));
    expect(decide(rows).decision).toBe('block');
  });

  it('foldFindingDispositions: latest open / not-real per id for the PR, ignoring other statuses, PRs and the current head', () => {
    const rows = [row({ status: 'open', source: 'red-team' }), row({ status: 'raised' }),
      row({ findingId: 'fi-two', status: 'open', source: 'red-team' }), row({ findingId: 'fi-two', status: 'not-real', source: 'red-team', headSha: 'q' }),
      row({ findingId: 'fi-x', status: 'open', pr: 99 }), row({ findingId: 'fi-y', status: 'open', headSha: 'h' }), row({ findingId: 5, status: 'open' })];
    const out = foldFindingDispositions(rows, { pr: 7, head: 'h' });
    expect([...out.keys()].sort()).toEqual(['fi-one', 'fi-two']);
    expect(out.get('fi-one').status).toBe('open');
    expect(out.get('fi-two').status).toBe('not-real');
  });
});

// S0: origin is write-strict metadata, never read admission or identity.
const originBad = [null, 'unknown-origin', {}, 1, true, [], ['unknown-origin', 'unknown-origin'], [1], ['made-up'], ['z-unknown', 'a-unknown'], undefined];
const originArgs = { type: 'label-input', repo: REPO, pr: 1, at: AT, source: 'test', writer: 'fixture', label: 'review:human', sender: 'operator', change: 'added' };
const originForbidden = [
  { change: 'removed' }, { label: 'review:changes' }, { label: 'review:pending' },
  { type: 'hold', reasonCode: 'load-flake', holdSource: 'drain' },
];
describe('S0 strict origin writes', () => {
  it.each([...originBad.map(originReasonCodes => ({ originReasonCodes })), ...originForbidden.map(o => ({ ...o, originReasonCodes: ['unknown-origin'] }))])('refuses %j before selection or append', over => {
    expect(() => buildLedgerEvent({ ...originArgs, ...over })).toThrow(TypeError);
    const raw = { ...buildLedgerEvent({ ...originArgs, ...Object.fromEntries(Object.entries(over).filter(([k]) => k !== 'originReasonCodes')) }), originReasonCodes: over.originReasonCodes };
    expect(serializeLedgerEvent(raw).ok).toBe(false);
    expect(checkLedgerAppendRows([raw], REPO).ok).toBe(false);
  });
  it.each([...originBad, ['unknown-origin']].map(v => [v]))('forbids any verdict origin %j', originReasonCodes => {
    expect(() => rec({ writer: 'fixture', originReasonCodes })).toThrow(TypeError);
    const raw = { ...rec({ writer: 'fixture' }), originReasonCodes };
    expect(serializeVerdictRecord(raw).ok).toBe(false);
    expect(serializeLedgerEvent(raw).ok).toBe(false);
    expect(checkLedgerAppendRows([raw], REPO).ok).toBe(false);
    expect(() => buildLedgerEvent({ ...originArgs, type: 'verdict', originReasonCodes })).toThrow(TypeError);
  });
  it('cannot disguise verdict origin with ignored extra arguments or a non-enumerable key', () => {
    expect(() => rec({ writer: 'fixture', type: 'label-input', label: 'review:human', change: 'added', originReasonCodes: ['unknown-origin'] })).toThrow(TypeError);
    const raw = Object.defineProperty(rec({ writer: 'fixture' }), 'originReasonCodes', { value: ['unknown-origin'] });
    expect(serializeVerdictRecord(raw).ok).toBe(false);
    expect(serializeLedgerEvent(raw).ok).toBe(false);
    expect(buildLedgerEvent({ ...originArgs, ignoredExtra: true })).not.toHaveProperty('ignoredExtra');
    expect(rec({ writer: 'fixture', ignoredExtra: true })).not.toHaveProperty('ignoredExtra');
  });
  it('keeps absence absent and retains valid origin through build and serialization', () => {
    expect(buildLedgerEvent(originArgs)).not.toHaveProperty('originReasonCodes');
    expect(rec({ writer: 'fixture' })).not.toHaveProperty('originReasonCodes');
    const row = buildLedgerEvent({ ...originArgs, originReasonCodes: ['unknown-origin'] });
    expect(row.originReasonCodes).toEqual(['unknown-origin']);
    expect(JSON.parse(serializeLedgerEvent(row).line).originReasonCodes).toEqual(['unknown-origin']);
  });
});

describe('S0 read-acceptance boundary', () => {
  it('keeps accepted lines, order, payloads and IDs while dropping malformed or forbidden origin', () => {
    const added = buildLedgerEvent(originArgs);
    const rows = [
      { ...added, originReasonCodes: ['unknown-origin'] },
      ...originBad.map(originReasonCodes => ({ ...added, originReasonCodes })),
      ...originForbidden.map(over => ({ ...buildLedgerEvent({ ...originArgs, ...over }), originReasonCodes: ['unknown-origin'] })),
      { ...rec({ writer: 'fixture' }), originReasonCodes: ['unknown-origin'] },
    ];
    const strip = ({ originReasonCodes, ...r }) => r;
    const text = rs => ['','{not json', JSON.stringify({ ...added, kind: 'wrong' }), JSON.stringify({ ...rec({ writer: 'fixture' }), verdict: 'bogus' }), ...rs.map(r => JSON.stringify(r))].join('\n');
    for (const parse of [parseLedgerEvents, parseVerdictLog]) {
      const actual = parse(text(rows)), baseline = parse(text(rows.map(strip)));
      expect(actual).toHaveLength(parse === parseLedgerEvents ? rows.length : 1);
      expect(actual.map(strip)).toEqual(baseline);
      expect(actual.map(ledgerEventId)).toEqual(baseline.map(ledgerEventId));
      if (parse === parseLedgerEvents) expect(actual[0].originReasonCodes).toEqual(['unknown-origin']);
      for (const r of actual.slice(parse === parseLedgerEvents ? 1 : 0)) expect(r).not.toHaveProperty('originReasonCodes');
    }
  });
});

// Literal bytes and IDs captured at pre-S0, never rebuilt by the implementation under test.
const originLegacyJsonl = "{\"v\":2,\"kind\":\"we.review-verdict\",\"type\":\"label-input\",\"at\":\"2026-08-10T12:00:00.000Z\",\"repo\":\"web-everything/web-everything\",\"pr\":1,\"label\":\"review:human\",\"sender\":\"operator\",\"change\":\"added\",\"actor\":{\"declared\":\"\",\"session\":\"\",\"channel\":\"\",\"independence\":null,\"proves\":\"sanctioned-path\"},\"source\":\"test\",\"writer\":\"fixture\"}\n{\"v\":2,\"kind\":\"we.review-verdict\",\"type\":\"label-input\",\"at\":\"2026-08-10T12:00:00.000Z\",\"repo\":\"web-everything/web-everything\",\"pr\":1,\"label\":\"review:human\",\"sender\":\"operator\",\"change\":\"added\",\"actor\":{\"declared\":\"\",\"session\":\"\",\"channel\":\"\",\"independence\":null,\"proves\":\"sanctioned-path\"},\"source\":\"test\",\"writer\":\"fixture\",\"id\":\"legacy:label:0001\"}\n{\"v\":1,\"kind\":\"we.review-verdict\",\"at\":\"2026-08-10T12:00:00.000Z\",\"repo\":\"web-everything/web-everything\",\"pr\":1,\"verdict\":\"human\",\"clears\":false,\"reason\":\"\",\"coverage\":{\"headSha\":\"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb\",\"reviewedDiff\":null,\"reviewedContribution\":null},\"actor\":{\"declared\":\"\",\"session\":\"\",\"channel\":\"\",\"independence\":null,\"proves\":\"sanctioned-path\"},\"source\":\"test\",\"writer\":\"fixture\"}\n{\"v\":2,\"kind\":\"we.review-verdict\",\"type\":\"approval\",\"at\":\"2026-08-10T12:01:00.000Z\",\"repo\":\"web-everything/web-everything\",\"pr\":1,\"approval\":\"clear-human\",\"delegation\":{\"by\":\"op\",\"scope\":\"pr\",\"expires\":\"2026-08-11T12:00:00.000Z\"},\"headSha\":\"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb\",\"basis\":[\"sha256:37945182580157ef90ce34b1bbe8665e7f757e111caef49aaba3b859c57ff06a\"],\"actor\":{\"declared\":\"\",\"session\":\"\",\"channel\":\"\",\"independence\":null,\"proves\":\"sanctioned-path\"},\"source\":\"test\",\"writer\":\"fixture\"}";
const originLegacyIds = ["sha256:37945182580157ef90ce34b1bbe8665e7f757e111caef49aaba3b859c57ff06a","legacy:label:0001","sha256:6cd45a940524159071923af4e5191919d2613030fb122c5b4a3581acbd84a301","sha256:4e50ceb102d53c15a18f2dee72ec46601726826590d885483c2be8381576a045"];

describe('S0 frozen legacy identity and binding', () => {
  it('preserves literal IDs, explicit IDs, and home append deduplication', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'origin-home-'));
    vi.stubEnv('WE_VERDICT_LEDGER_DIR', join(dir, 'ledger'));
    vi.useFakeTimers(); vi.setSystemTime(new Date(AT));
    try {
      const rows = parseLedgerEvents(originLegacyJsonl);
      expect(rows.map(ledgerEventId)).toEqual(originLegacyIds);
      const stamped = { ...rows[0], originReasonCodes: ['unknown-origin'] };
      expect(ledgerEventId(stamped)).toBe(originLegacyIds[0]);
      expect(ledgerEventId({ ...rows[1], originReasonCodes: ['unknown-origin'] })).toBe(originLegacyIds[1]);
      expect(await homeLedgerStore.append([rows[0], stamped], { repo: REPO })).toMatchObject({ ok: true, appended: 1, duplicates: 1 });
      expect(parseLedgerEvents(readFileSync(verdictLedgerPath(REPO), 'utf8'))).toHaveLength(1);
    } finally { vi.useRealTimers(); vi.unstubAllEnvs(); rmSync(dir, { recursive: true, force: true }); }
  });
  it.each([
    ['valid', {}, false],
    ['wrong basis', { basis: ['unrelated:hold'] }, true],
    ['wrong head', { headSha: 'c'.repeat(40) }, true],
    ['expired delegation', { delegation: { by: 'op', scope: 'pr', expires: AT } }, true],
  ])('keeps %s approval binding before and after reload, with or without origin', (_name, over, held) => {
    const [label, , hold, approval] = parseLedgerEvents(originLegacyJsonl);
    const facts = { repo: REPO, pr: 1, now: '2026-08-10T13:00:00.000Z', state: 'OPEN', isDraft: false,
      head: { sha: 'b'.repeat(40), committedAt: AT }, requiredChecks: [{ name: 'test', state: 'green' }], sessions: [], handoffs: [], refusals: [] };
    const select = rows => { const s = derivePrState(rows, facts); return { holds: s.holds, clears: s.clears }; };
    // The verdict hold remains: this approval specifically binds the label-input hold.
    const baseline = [hold, label, { ...approval, ...over }];
    for (const origin of [{}, { originReasonCodes: ['unknown-origin'] }, { originReasonCodes: ['made-up'] }]) {
      const rows = [hold, { ...label, ...origin }, { ...approval, ...over }];
      for (const replay of [rows, parseLedgerEvents(rows.map(r => JSON.stringify(r)).join('\n'))]) {
        expect(select(replay)).toEqual(select(baseline));
        expect(select(replay).holds.some(h => h.code === 'label-input:review:human')).toBe(held);
      }
    }
  });
});
