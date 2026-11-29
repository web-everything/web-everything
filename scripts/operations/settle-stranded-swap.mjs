/** Orchestrator-only reconciliation of a proven, already-applied review label swap.
 * No sinks, ledger readers/writers or remote mutations are used here.
 */
import { pathToFileURL } from 'node:url';
import { resolve as resolvePath } from 'node:path';
import { isTrustedMarkerAuthor, isOperatorAuthored } from '../lib/marker-authorship.mjs';
import { ABANDONED_REVIEW_AFTER_MS } from '../lib/drain-red-team-evidence.mjs';

// Same reviewed-sha grammar as accept-carry-forward.mjs (its regex is private).
const reviewedShaRe = /<!--\s*reviewed-sha:\s*([0-9a-f]{40})\s*-->/gi;
const timestamp = value => typeof value === 'string' && value.trim() ? Date.parse(value) : NaN;
const refuse = message => ({ refusal: `${message}; leave the run unchanged and inspect the evidence before re-running` });

/** Pure proof. Unreadable or incomplete evidence never authorizes a settlement. */
export function proveAndSettle(run, live, { declaration, now } = {}) {
  try {
    const cursor = run?.cursor;
    const steps = declaration?.steps;
    if (run?.op !== 'review-pr' || run.resumeOf != null || run.settled != null || Object.hasOwn(run, 'outcome')
      || !Number.isSafeInteger(cursor) || cursor < 0 || run.pending?.kind !== 'effect'
      || run.pending.step !== 'record' || run.pending.stepIndex !== cursor) return refuse('not a stranded review record');
    if (!Array.isArray(steps) || steps[cursor]?.name !== 'record'
      || steps.length !== cursor + 2 || steps[cursor + 1]?.name !== 'ledgerEvents') return refuse('unexpected declaration tail');
    const effects = run.effects;
    if (!Array.isArray(effects) || effects.some(e => !e || !Number.isSafeInteger(e.stepIndex) || e.stepIndex < 0
      || !Number.isSafeInteger(e.index) || e.index < 0 || e.key !== `${run.id}#${e.stepIndex}#${e.index}`)
      || new Set(effects.map(e => e.key)).size !== effects.length) return refuse('malformed effects');
    if (effects.some(e => e.stepIndex > cursor || e.stepIndex < cursor && e.status !== 'applied')) return refuse('unfinished earlier or later effect');
    const record = effects.filter(e => e.stepIndex === cursor).sort((a, b) => a.index - b.index);
    const [swap, ledger, notice] = record;
    if (record.length !== 3 || record.some((e, i) => e.index !== i)
      || swap.type !== 'review.label-swap' || ledger.type !== 'verdict-ledger.append' || notice.type !== 'review.notice'
      || ledger.status !== 'declared' || notice.status !== 'declared') return refuse('unexpected record effects');
    const read = run.findings?.read;
    const head = read?.netBasis?.rev;
    const payload = swap.payload;
    const attemptAt = timestamp(swap.lastAttemptAt);
    if (!/^[0-9a-f]{40}$/.test(head ?? '') || swap.status !== 'pending' || swap.idempotent !== false
      || swap.error != null || payload?.to !== 'accepted' || payload.reviewedHead !== head
      || !Number.isFinite(attemptAt)) return refuse('swap does not prove an interrupted accept');
    if (!Number.isFinite(now) || now - attemptAt < ABANDONED_REVIEW_AFTER_MS) return refuse('quiet period not satisfied');
    if (!['accept', 'prevention-outstanding'].includes(run.verdict?.verdict) || run.findings?.confirm !== 'accept') return refuse('verdict is not confirmed acceptance');
    const writeUps = effects.filter(e => e.stepIndex < cursor && e.type === 'review.write-up');
    if (writeUps.length !== 1 || typeof writeUps[0].payload?.body !== 'string' || !writeUps[0].payload.body.trim()) return refuse('missing applied write-up');
    const readStart = timestamp(run.stepTimings?.find(t => t?.step === 'read')?.startedAt);
    if (!Number.isFinite(readStart) || typeof read?.repo !== 'string' || !read.repo
      || !Number.isSafeInteger(Number(read.pr)) || Number(read.pr) <= 0
      || payload.repo !== read.repo || Number(payload.pr) !== Number(read.pr)) return refuse('unreadable review basis');
    const pr = live?.pr;
    if (pr?.state !== 'OPEN' || pr.headRefOid !== head || !Array.isArray(pr.labels)
      || pr.labels.some(l => typeof (typeof l === 'string' ? l : l?.name) !== 'string')) return refuse('PR is not open on the reviewed head');
    const labels = pr.labels.map(l => typeof l === 'string' ? l : l.name);
    if (typeof payload.addLabel !== 'string' || !payload.addLabel || !Array.isArray(payload.removeLabels)
      || payload.removeLabels.some(l => typeof l !== 'string' || !l)
      || !labels.includes(payload.addLabel) || payload.removeLabels.some(l => labels.includes(l))) return refuse('label swap is not proven');
    const comments = live?.comments;
    if (!Array.isArray(comments) || comments.some(c => !c || typeof c.body !== 'string'
      || typeof c.id !== 'string' || !c.id || !Number.isFinite(timestamp(c.createdAt)))) return refuse('incomplete or malformed comments');
    if (comments.some(c => isOperatorAuthored(c) && timestamp(c.createdAt) > readStart)) return refuse('operator comment veto');
    // review.write-up stages a LOCAL file; review.label-swap posts it to GitHub
    // (review-pr-io.mjs). Staging time cannot prove this swap posted the comment.
    // Count trusted head/time matches BEFORE comparing the write-up body.
    const matches = comments.filter(c => isTrustedMarkerAuthor(c) && timestamp(c.createdAt) >= attemptAt
      && [...c.body.matchAll(new RegExp(reviewedShaRe))].some(m => m[1].toLowerCase() === head));
    if (matches.length !== 1) return refuse('expected exactly one trusted head/time comment');
    const comment = matches[0];
    if (!comment.body.includes(writeUps[0].payload.body)) return refuse('write-up body mismatch');
    const at = new Date(now).toISOString();
    const evidence = { head, labels, comment: { id: comment.id, createdAt: comment.createdAt, reviewedSha: head, bodyMatched: true },
      attemptAt: swap.lastAttemptAt, checkedAt: at };
    const settled = { ...run, effects: effects.map(e => e === swap ? { ...e, status: 'applied', error: null,
      result: { reconciled: true, provedFromLiveState: true, settledBy: 'settle-stranded-swap', evidence } } : e),
      pending: null, cursor: steps.length,
      settled: { by: 'settle-stranded-swap', at, skippedEffects: [ledger.key, notice.key], skippedSteps: ['ledgerEvents'], ledgerWrites: 0 } };
    return { run: settled, evidence };
  } catch { return refuse('unreadable proof inputs'); }
}

/** Injected readers must throw if a read is incomplete, as readCompletePrComments does. */
export async function settleStrandedSwap({ runId, store, declaration, now, readPrState, readComments, apply = false }) {
  try {
    const original = store.read(runId);
    const serialized = JSON.stringify(original);
    const read = original?.findings?.read;
    const live = { pr: await readPrState(read?.repo, read?.pr), comments: await readComments(read?.pr, { repo: read?.repo }) };
    const result = proveAndSettle(original, live, { declaration, now });
    if (result.refusal || !apply) return { ...result, original, applied: false };
    if (JSON.stringify(store.read(runId)) !== serialized) return refuse('record changed during proof');
    store.write(result.run);
    return { ...result, original, applied: true };
  } catch { return refuse('record or live read failed'); }
}

/** CLI ports keep fixtures independent of the host, checkout, clock and GitHub. */
export async function main(argv = process.argv.slice(2), ports = {}) {
  const print = ports.print ?? (line => console.log(line));
  let dir = ports.dir;
  try {
    if (dir == null) dir = (await import('./run-store.mjs')).resolveRunsDir();
    dir = resolvePath(dir);
    print(JSON.stringify({ runsDir: dir }));
    const runs = argv.filter(a => a.startsWith('--run='));
    if (runs.length !== 1 || !runs[0].slice(6) || argv.some(a => a !== '--apply' && !a.startsWith('--run='))) {
      print(JSON.stringify({ predicate: 'refused', refusal: 'usage: settle-stranded-swap.mjs --run=<runId> [--apply]' })); return 2;
    }
    const runId = runs[0].slice(6);
    const store = ports.store ?? (await import('./run-store.mjs')).createFileRunStore(dir);
    const resolve = ports.resolve ?? (await import('./run.mjs')).resolveOperation;
    const { declaration } = await resolve('review-pr');
    const readPrState = ports.readPrState ?? (await import('../lib/review-label-provider.mjs')).createGhProvider().readPrState;
    const readComments = ports.readComments ?? (await import('../conveyor/pr-comments-complete.mjs')).readCompletePrComments;
    const result = await settleStrandedSwap({ runId, store, declaration, now: (ports.now ?? Date.now)(),
      readPrState, readComments, apply: argv.includes('--apply') });
    print(JSON.stringify({ predicate: result.refusal ? 'refused' : 'proven', ...result }));
    return result.refusal ? 2 : 0;
  } catch { print(JSON.stringify({ predicate: 'refused', ...refuse('command evidence unavailable') })); return 2; }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolvePath(process.argv[1])).href) {
  process.exitCode = await main();
}
