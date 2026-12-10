/** Operator decision 2026-10-13: manual intervention without a worker. Pure read-only explanation.
 * For a ready-to-merge PR, why prints GitHub's merge queue position (`mergeQueueEntry.position`, read live) only when GitHub says the PR is in the queue. Otherwise, after unreadable checks, failing CI and a stale base, it prints the drain's last hold line if it is recent log evidence for this head. It never prints a computed rank.
 */
import { op } from './registry.mjs';
import { compute } from './step-kinds.mjs';
import { CONSTELLATION_REPOS, DEFAULT_REPO_KEY } from '../lib/constellation-repos.mjs';

export const WHY_OP = 'why';
const compact = value => String(value ?? '').replace(/[\r\n]+/g, ' ');
const names = labels => (labels ?? []).map(l => l.name ?? l);
export function lastMentionLine(text, subject) {
  const id = String(subject.id).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = subject.kind === 'pr'
    ? new RegExp(`(?:#${id}\\b|\\bpr[= ]${id}\\b|"pr"\\s*:\\s*${id}\\b)`, 'i')
    : new RegExp(`(?:^|[^a-zA-Z0-9_])${id}(?=$|[^a-zA-Z0-9_])`);
  return String(text ?? '').split('\n').filter(line => { try { if (Object.hasOwn(JSON.parse(line), 'timings')) return false; } catch { /* decision prose */ } return pattern.test(line); }).at(-1) ?? null;
}

/** Latest conclusive hold/clear in the existing drain tail; attempts are not clearance evidence. */
export function drainHold(text, pr) {
  if (!/^[1-9]\d*$/.test(String(pr))) return null;
  const subject = new RegExp(`(?:^|\\s)(\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(?:\\.\\d+)?Z)\\s+enqueue-on-event: (?:catch-up )?#${pr}(?!\\d)(.*)$`);
  let held = null;
  for (const line of String(text ?? '').split('\n')) {
    const match = line.match(subject);
    if (!match || !Number.isFinite(Date.parse(match[1]))) continue;
    const [, at, body] = match;
    const backoff = body.match(/^ — backed off: (.+) at head ([0-9a-f]{9}) \(/i);
    const miss = body.match(/ — miss-backoff: skipped \(reason (.+)\) until head\/labels change or TTL$/);
    const skip = body.match(/^ — skipped: (.+)$/);
    if (backoff) held = { at, reason: backoff[1], head: backoff[2] };
    else if (miss) held = { at, reason: miss[1], head: null };
    else if (skip) held = skip[1] === 'already queued' ? null : { at, reason: skip[1], head: null };
    else if (/\bfast drain exit 0\b/.test(body) && !/\bunverified:/.test(body)
      && /\[outcome=enqueued\]|passed every drain gate — enqueued/.test(body)) held = null;
  }
  return held;
}

/** Recent historical evidence only: the drain's in-memory invalidations are not observable here. */
export function holdStatus(f) {
  const hold = f.drainHold;
  const ignored = reason => ({ qualifies: false, ignored: reason });
  if (!hold) return ignored(null);
  const at = Date.parse(hold.at);
  if (!Number.isFinite(at)) return ignored('hold time unreadable');
  if (!Number.isFinite(f.readAtMs)) return ignored('read time unknown');
  if (at > f.readAtMs) return ignored('hold time in the future');
  const policy = f.drainHoldPolicy;
  if (!policy || typeof policy.enabled !== 'boolean' || !Number.isInteger(policy.ttlMinutes)
    || policy.ttlMinutes < 1 || policy.ttlMinutes > 1440) return ignored('TTL unknown');
  if (!policy.enabled) return ignored('miss-backoff disabled');
  const head = f.pr?.headRefOid;
  if (typeof head !== 'string' || !head.trim()) return ignored('head unknown');
  if (hold.head != null) {
    if (typeof hold.head !== 'string' || !/^[0-9a-f]{7,40}$/i.test(hold.head)) return ignored('hold head malformed');
    if (!head.toLowerCase().startsWith(hold.head.toLowerCase())) return ignored('head moved');
  }
  const committed = Date.parse(f.headCommittedDate);
  if (!Number.isFinite(committed)) return ignored('head date unknown');
  if (at < committed) return ignored('older than the head commit');
  if (f.readAtMs - at >= policy.ttlMinutes * 60000) return ignored(`older than ${policy.ttlMinutes} min`);
  return { qualifies: true, ignored: null };
}

export function explainWhy(facts) {
  const f = facts, subject = f.subject, isPr = subject.kind === 'pr';
  const labels = names(f.pr?.labels), has = label => labels.includes(label);
  const log = name => f.logs?.find(l => l.name === name)?.line ?? '';
  const target = `--${subject.kind}=${subject.id} --repo=${f.repo ?? CONSTELLATION_REPOS[DEFAULT_REPO_KEY].slug}`;
  const audit = '--actor=<login> --channel=<where> --reason="<why>"';
  const command = (name, extra = '') => `node scripts/operations/run.mjs ${name} --preview ${target}${extra ? ` ${extra}` : ''} ${audit}`;
  const row = (owner, waitingFor, suggestedOp = null) => ({ owner, waitingFor, suggestedOp });
  const refusal = log(has('review:changes') ? 'fix' : 'review');
  const claim = f.claims?.find(c => c.live === true) ?? f.claims?.[0];
  const parked = f.buildHolds?.[0] ?? f.backoffs?.find(b => b.exhausted || b.reason === 'dispatch-backoff-exhausted');
  const linked = f.linkedPrs?.[0];
  const hold = f.drainHold ? `last drain hold: ${f.drainHold.reason}${f.drainHold.head ? ` at head ${f.drainHold.head.slice(0, 9)}` : ''} (drain log ${f.drainHold.at})` : null;
  const holdEvidence = isPr && has('ready-to-merge') ? holdStatus(f) : { qualifies: false, ignored: null };
  // A send-back only counts while it is the latest round verdict AND newer than the current head (a push since then means a stale one).
  // Only operator-authored verdicts count, and a send-back that names another head ("on head <sha>") is not about this head.
  const verdicts = (f.pr?.comments ?? []).filter(c => (f.operatorLogins ?? []).includes(String(c?.author?.login ?? c?.user?.login ?? '').toLowerCase()) && f.operatorLogins.length > 0).map(c => {
    const trimmed = String(c.body ?? '').trimStart(), v = trimmed.startsWith('🔁 review — changes requested') ? { decision: 'changes', createdAt: c.createdAt, round: true } : trimmed.startsWith('✅ review — accepted') ? { decision: 'accept', createdAt: c.createdAt, round: true } : null, named = String(c.body ?? '').match(/\bhead\s+`?([0-9a-f]{7,40})\b/i)?.[1];
    return v && { ...v, otherHead: Boolean(named && f.pr?.headRefOid && !String(f.pr.headRefOid).toLowerCase().startsWith(named.toLowerCase())) };
  }).filter(v => v?.round), latest = verdicts.at(-1);
  const sentAt = Date.parse(latest?.createdAt ?? ''), headAt = Date.parse(f.headCommittedDate ?? '');
  const sentBack = isPr && has('review:human') && latest?.decision === 'changes' && !latest.otherHead && Number.isFinite(sentAt) && Number.isFinite(headAt) && sentAt >= headAt;
  const fixRefusal = log('fix');
  const headMove = isPr && has('review:human') && !has('advisory:changes') ? (f.advisoryHeadMove ?? { owed: false }) : { owed: false };
  const delegated = isPr && has('review:human') && f.humanHoldDelegated === true;
  const rules = [
    [isPr && /^(merged|closed)$/i.test(f.pr?.state ?? ''), () => row('nobody', 'nothing (closed)')],
    [isPr && f.standDown, () => row('orchestrator (R1035 stand-down)', `stand-down answer (${f.standDown.reason ?? 'unknown'})`, `node scripts/conveyor/stand-down-answer.mjs ${subject.id} --preview --repo=${f.repo} ${audit}`)],
    [sentBack, () => {
      const live = f.claims?.find(c => c.live === true);
      if (live) return row(`fix daemon (${live.session ?? live.owner ?? 'unknown'})`, `fix round in progress: ${live.session ?? live.owner ?? 'unknown'}`);
      return row('fix daemon', /refus|skip|cap/i.test(fixRefusal) ? fixRefusal : 'fix dispatch', /round[- ]?(?:cap|limit)|max.*round/i.test(fixRefusal) ? command('grant-rounds', '--kind=fix --n=1') : /refus|skip/i.test(fixRefusal) ? command('rearm') : null);
    }],
    [isPr && claim && (delegated || !has('review:human')), () => claim.live === true ? row(`fix daemon (${claim.session ?? claim.owner ?? 'unknown'})`, 'fix round in progress')
      : claim.live === false ? row('nobody (stale fix claim)', 'stale fix claim', command('clear-claim', `--kind=${claim.kind ?? 'fix'}`)) : row('unknown', 'fix claim liveness unavailable')],
    [isPr && has('review:human') && headMove.owed && f.advisoryReviewOnHumanHandoff === 'on', () => row('review daemon', `advisory re-run on ${headMove.head.slice(0, 9)}`)],
    [isPr && has('review:human') && !delegated && headMove.unreadable && f.advisoryReviewOnHumanHandoff === 'on', () => row('operator', 'human review / park (advisory unreadable, no re-run dispatched)', command('unpark'))],
    [isPr && has('review:human') && !delegated, () => row('operator', 'human review / park', /round[- ]?(?:cap|limit)|max.*round/i.test(log('fix')) ? command('grant-rounds', '--kind=fix --n=1') : command('unpark'))],
    [isPr && (has('review:changes') || has('review:pending')), () => row(has('review:changes') ? 'fix daemon' : 'review daemon', /refus|skip/i.test(refusal) ? refusal : has('review:changes') ? 'fix dispatch' : 'review', /refus|skip/i.test(refusal) ? command('rearm') : null)],
    [delegated, () => {
      const failing = (f.checks ?? []).filter(c => /^(failure|timed_out|cancelled|action_required|startup_failure)$/i.test(c.conclusion ?? c.state ?? ''));
      const blockers = [
        ...(f.checksUnavailable ? ['required checks unavailable'] : failing.length ? [`CI failing: ${failing.map(c => c.name).join(', ')}`] : []),
        ...['red-team:blocked', 'red-team:pending'].filter(has),
        ...(headMove.unreadable && f.advisoryReviewOnHumanHandoff === 'on' ? ['advisory unreadable'] : []),
      ];
      return row('orchestrator (R1035)', blockers.length ? `human hold; blocker: ${blockers.join(', ')}` : 'human review / park',
        /round[- ]?(?:cap|limit)|max.*round/i.test(fixRefusal) ? command('grant-rounds', '--kind=fix --n=1') : blockers.length ? null : command('unpark'));
    }],
    [isPr && has('ready-to-merge'), () => {
      if (f.checksUnavailable) return row('drain', 'required checks unavailable');
      if ((f.checks ?? []).some(c => !/^(success|neutral|skipped)$/i.test(c.conclusion ?? c.state ?? ''))) return row('drain', 'CI');
      if (f.mergeQueue?.inQueue === true) return row('drain', `GitHub merge queue position ${f.mergeQueue.position} (${f.mergeQueue.state})`);
      if (/behind|stale/i.test(log('drain'))) return row('drain', log('drain'), command('refresh'));
      if (holdEvidence.qualifies) return row('drain', hold);
      return row('drain', f.mergeQueue?.inQueue === false ? 'not in the GitHub merge queue (position unknown)' : 'merge queue position unknown (GitHub read failed)');
    }],
    [!isPr && parked, () => row(`nobody (parked: ${parked.reason ?? parked.meta?.reason ?? 'build hold'})`, 'operator unpark', command(['prepare-unstamped', 'prepare-stamp-pending'].includes(parked.reason ?? parked.meta?.reason) ? 'retry-prepare' : 'unpark'))],
    [!isPr && f.prepareFailures?.some(p => p.held && !p.completed), () => row('nobody (parked: prepare failure)', 'prepare failure held', command('retry-prepare'))],
    [!isPr && f.card?.status === 'active' && linked, () => row(linked.explanation?.owner ?? 'unknown', `see why --pr=${linked.number}`)],
    [!isPr && f.card?.status === 'open' && f.card?.queued, () => row('builder', log('builder') || 'queued; builder log has no mention')],
    [true, () => row('unknown', 'no signal found')],
  ];
  const result = rules.find(([matches]) => matches)[1]();
  const section = (name, lines) => ({ name, lines: lines.length ? lines.map(compact) : ['—'] });
  const sections = [
    section('state', isPr ? [`${f.pr?.state ?? 'unknown'}; draft=${f.pr?.isDraft ?? 'unknown'}; mergeable=${f.pr?.mergeable ?? 'unknown'}`, `labels: ${labels.join(', ') || '—'}`]
      : [`${f.card?.status ?? 'unknown'}; type=${f.card?.type ?? 'unknown'}; linked PRs: ${(f.linkedPrs ?? []).map(p => `#${p.number}`).join(', ') || '—'}`]),
    section('checks', (f.checks ?? []).map(c => `${c.name}: ${c.conclusion ?? c.state ?? c.status ?? 'missing'} (head ${f.pr?.headRefOid ?? 'unknown'})`)),
    section('daemons', (f.logs ?? []).map(l => `${l.name}: ${l.line ? compact(l.line).slice(0, 160) : `no mention in last ${l.kb ?? 512} KB`}`)),
    section('holds', [
      ...(f.standDown ? [`stand-down: ${f.standDown.reason}`] : []),
      ...(f.claims ?? []).map(c => `${c.kind ?? 'fix'} claim: ${c.session ?? c.owner}; live=${c.live ?? 'unknown'}`),
      ...(f.buildHolds ?? []).map(h => `build hold: ${h.reason ?? h.meta?.reason ?? 'held'}`),
      ...(f.backoffs ?? []).map(b => `build backoff: ${b.reason}; attempts=${b.attempts ?? '?'}`),
      ...(f.prepareFailures ?? []).map(p => `prepare: ${p.cause ?? 'unknown'}; held=${p.held}; completed=${p.completed ?? false}`),
      ...(f.roundExtensions != null ? [`round extensions granted: ${f.roundExtensions}`] : []),
    ]),
    section('queue', isPr ? [f.queueSection ?? 'not in the queue',
      f.mergeQueue?.inQueue === true ? `merge queue: position ${f.mergeQueue.position}, ${f.mergeQueue.state} (source: GitHub mergeQueueEntry)`
        : f.mergeQueue?.inQueue === false ? 'merge queue: not in the GitHub merge queue'
          : `merge queue: unknown (${f.gaps?.find(g => g.source === 'merge queue')?.error ?? 'GitHub read unavailable'})`,
      ...(hold ? [`${hold}${holdEvidence.ignored ? `; ignored: ${holdEvidence.ignored}` : ''}`] : []),
    ] : [f.card?.queued == null ? '—' : `queued: ${f.card.queued}`]),
    section('owner', [`owner: ${result.owner}`, `waiting for: ${result.waitingFor}`]),
  ];
  // Preserve complete structured evidence; bound only the operator's screen, with explicit omitted counts.
  const screen = [`why ${subject.kind} ${subject.id}`, ...sections.flatMap(s => [s.name, ...s.lines.slice(0, s.name === 'daemons' ? 7 : 3).map(l => `  ${l}`), ...(s.lines.length > (s.name === 'daemons' ? 7 : 3) ? [`  … ${s.lines.length - (s.name === 'daemons' ? 7 : 3)} more (see --json)`] : [])]),
    ...(result.suggestedOp ? [`suggested: ${result.suggestedOp}`] : []),
    ...((f.gaps ?? []).length ? ['gaps', ...f.gaps.slice(0, 5).map(g => `  ${compact(g.source)}: ${compact(g.error)}`), ...(f.gaps.length > 5 ? [`  … ${f.gaps.length - 5} more gaps (see --json)`] : [])] : [])].join('\n');
  return { subject, ...result, head: f.pr?.headRefOid ?? null, sections, screen };
}

export function whyOperation({ readWhy } = {}) {
  if (typeof readWhy !== 'function') throw new TypeError('why: needs a readWhy reader');
  return op(WHY_OP, {
    input: { pr: { type: 'number', required: false, default: 0 }, item: { type: 'string', required: false, default: '' }, repo: { type: 'string', required: false, default: CONSTELLATION_REPOS[DEFAULT_REPO_KEY].slug } },
    verdictFrom: 'explain',
    read: compute({ reads: ['input.pr', 'input.item', 'input.repo'], fn: ({ input }) => {
      if ((input.pr > 0) === Boolean(input.item?.trim()) || !Number.isInteger(input.pr) || input.pr < 0) throw new Error('why: give exactly one of pr or item');
      return readWhy(input);
    } }),
    explain: compute({ reads: ['findings.read'], fn: ({ findings }) => explainWhy(findings.read) }),
  });
}
