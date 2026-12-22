import { isKnownMachineBody, latestAcceptRecord, laterReviewHold } from './accept-carry-forward.mjs';
import { isTrustedMarkerAuthor } from './marker-authorship.mjs';

// Pending ship/working-model v0.1.21 AX: removals owe a review, never carry or clear one.
export const LEGACY_CREATED_BEFORE = '2026-12-19T00:00:00Z';
export const LEGACY_RECOGNIZE_UNTIL = '2026-12-29T00:00:00Z';
const realHead = sha => typeof sha === 'string' && /^[a-f0-9]{40}(?![\s\S])/i.test(sha);
const MARKED = /^Removed from the merge queue: [^<>\r\n]{1,300}\.\n\n<!-- drain-queue-removal: pr=([1-9]\d*) head=([a-f0-9]{40}) cause=stuck -->(?![\s\S])/;
const LEGACY = /^Removed from the merge queue: #(\d+) in queue (\d+|unknown) min, state ([A-Z_]+|unknown), CI ([A-Z_]+|unknown)(; standards job failed on \d+ distinct group commits|; group rebuilt \d+ times \(max \d+\))?\.(?![\s\S])/;

/** Dependency-free marker builder; an unbound producer never falls through to the legacy shape. */
export function drainQueueRemovalMarker({ pr, before, after, cause = 'send-back' }) {
  if (!['stuck', 'send-back'].includes(cause)) throw Error('dequeue: unknown removal cause');
  const head = realHead(before) && before === after ? before : 'unknown';
  return `<!-- drain-queue-removal: pr=${pr} head=${head} cause=${cause} -->`;
}

function removalShape(comment, pr, now) {
  if (!isTrustedMarkerAuthor(comment)) return null;
  const marked = MARKED.exec(comment.body);
  if (marked) return Number(marked[1]) === pr ? { head: marked[2] } : null;
  const legacy = LEGACY.exec(comment.body);
  const created = Date.parse(comment.createdAt ?? comment.created_at ?? '');
  return legacy && Number(legacy[1]) === pr && Number.isFinite(created)
    && created < Date.parse(LEGACY_CREATED_BEFORE) && now < Date.parse(LEGACY_RECOGNIZE_UNTIL)
    ? { head: null } : null;
}

/** Pure and fail closed. Thread indexes establish order; dates only narrow legacy eligibility. */
export function drainRemovalOnlySupersession({ comments, reviews, labels, pr, head, now } = {}) {
  const refuse = reason => ({ ok: false, reason });
  try {
    if (!Array.isArray(comments) || !Array.isArray(reviews) || !Array.isArray(labels)
      || !Number.isSafeInteger(pr) || pr < 1 || !realHead(head) || head !== head.toLowerCase()
      || !Number.isFinite(now)) return refuse('unreadable');
    for (const comment of comments) if (typeof comment?.body !== 'string') return refuse('unreadable');
    for (const review of reviews) if (typeof review?.state !== 'string') return refuse('unreadable');
    const names = Array.from(labels, label => typeof label === 'string' ? label : label?.name);
    if (names.some(name => typeof name !== 'string' || !name.trim())) return refuse('unreadable');
    const acceptance = latestAcceptRecord(comments, reviews);
    if (!realHead(acceptance?.sha) || acceptance.sha === head || acceptance.laterVerdict !== true
      || acceptance.laterBodyDerivedHold !== false || acceptance.reviewsUnreadable !== false) return refuse('acceptance');
    if (laterReviewHold(reviews, acceptance.at) || laterReviewHold(reviews)) return refuse('formal-review');
    if (names.some(name => name.startsWith('hold:'))) return refuse('hold-label');
    const shapes = comments.map(comment => removalShape(comment, pr, now));
    const drop = new Set();
    for (let index = acceptance.index + 1; index < comments.length; index++) {
      const comment = comments[index];
      if (isKnownMachineBody(comment.body, comment, { comments, acceptIndex: acceptance.index })) continue;
      const removal = shapes[index];
      if (!removal || removal.head !== null && removal.head !== acceptance.sha) return refuse('other-comment');
      drop.add(index);
    }
    if (!drop.size) return refuse('no-removal');
    const count = shapes.filter(Boolean).length;
    if (count > 3) return { ok: false, reason: 'cap', removals: count };
    const filtered = comments.filter((_comment, index) => !drop.has(index));
    const clean = latestAcceptRecord(filtered, reviews);
    if (clean?.index !== acceptance.index || clean.sha !== acceptance.sha || clean.laterVerdict !== false
      || clean.laterBodyDerivedHold !== false || clean.reviewsUnreadable !== false) return refuse('filtered-acceptance');
    return { ok: true, comments: filtered, removals: drop.size };
  } catch { return refuse('unreadable'); }
}
