/** A small model of the announcer on a virtual clock, and the faulty samples of the harness contract. */
import type { ConformanceVector } from '../schema.js';

export const samples = [
  'drops a move that loses',
  'says a move without the pause',
  'keeps the first position of a move',
  'keeps a move that was taken back',
  'keeps every move with no tag',
  'says the newest move first',
  'says another kind before a waiting move',
  'lets every count go first',
  'lets every loading message go first',
  'lets no count go before the next commit',
  'drops a count or loading message that is passed',
  'says the newest commit first',
  'says a commit that was taken back',
  'keeps the mark of a passed commit after a take-back',
  'ends the pause at a take-back',
  'lets a count pass again when a move ends',
  'starts the pause again after every error',
  'lets no error start the pause again',
  'counts the error that begins a pause as its first',
  'says a message with no settle window',
  'runs the window from the first message',
  'pushes the window although a commit, a move or an error waits',
  'takes back a waiting message at an empty one with no tag',
  'lets a further commit, move or error move the window',
  'lets a later message move the end of the pause',
  'says a due commit before an error',
  'says the commit with no time after an error',
  'keeps the place of a replaced commit',
  'says a waiting commit with no pause',
  'drops a waiting commit when it says an error',
  'lets any number of counts pass a move',
  'says a waiting move before a commit',
  'starts the pause again for a later position',
  'gives the commit that ends a move the place of the move',
  'clears the mark when a message comes between a take-back and its commit',
  'says a new text before one that has waited',
  'gives a newer text of a tag a new place',
  'keeps only the latest error',
  'says the newest error first',
  'keeps only the latest error with no tag',
  'says errors that came together at once',
  'says errors that came together a pause apart',
  'says an error that was taken back',
  'gives a newer position a new place',
  'clears the region at the take-back of a written message',
  'says a written message again at its take-back',
  'says a count or loading text that was taken back',
  'never pauses less than 1 second',
  'never pauses more than 1 second',
  'keeps a waiting loading message beside its result',
  'drops a later error that comes while a text waits',
  'holds back the first of two errors that came together',
  'says a lost text ahead of a waiting commit',
  'says a lost text ahead of a waiting move',
  'lets a lost text wait for ever',
  'counts only commits toward the turn of a lost text',
  'keeps counting after a lost text has had its turn',
  'gives the turn to the text that has waited least',
  'always lets three commits or moves go ahead of a lost text',
  'has no number for a lost text when none is set', 'lets eleven go ahead of a lost text when no number is set',
  'says a written message over and over at its take-back',
  'holds no more than ten waiting commits', 'counts only commits toward the turn of a lost text when no number is set',
  'does not mark a message that has a language', 'leaves the mark on the next message',
  'gives a waiting message the language of the latest one', 'drops a message that names a language',
  'takes an event and does not cancel it', 'does not cancel an event with an empty message',
  'does not cancel an event that replaces a waiting one', 'cancels only the first event it takes',
  'takes only an event that can be cancelled',
  'gives a newer text the language of the one it replaces', 'cancels only the events of counts',
  'says an error assertively', 'moves the focus to the region', 'gives each source a region of its own',
  'makes a region of its own beside the one the page gives', 'counts errors toward the turn of a lost text',
  'says a count before a loading message', 'takes the messages of one source only',
  'says nothing where the page gives a region',
  'reads a message as markup', 'reads a message as markup and then puts the plain text back',
] as const;
export type Sample = (typeof samples)[number];

/** What is left to read of a text that was taken for markup. */
const withoutTags = (text: string): string =>
  text.split('<').map((part, i) => (i === 0 ? part : part.slice(part.indexOf('>') + 1))).join('');
/** The names of the elements that a text makes when it is taken for markup. */
const elementsIn = (text: string): string[] =>
  text.split('<').slice(1).flatMap((part) => part.match(/^[a-z][a-z0-9-]*/i)?.[0] ?? []);

interface Message {
  kind: string; message: string; tag?: string; atMs: number; lang?: string; cancelable?: false; from?: string;
}
/** `lang` is the mark that the region carries for the text; absent: none. */
export interface Said { atMs: number; message: string; lang?: string; kind?: string; from?: string }

/** Messages that come this close together are weighed against each other. */
const SETTLE_MS = 150;
const ORDER = ['error', 'loading', 'count', 'commit', 'move'];
const rank = (kind: string): number => (ORDER.includes(kind) ? ORDER.indexOf(kind) : ORDER.length);
const isText = (m: Message) => m.kind === 'loading' || m.kind === 'count';

/**
 * Everything the model writes into its region up to `untilMs`, with the time of each. `cancelled` is filled with
 * one value for each send that has arrived: whether its event is cancelled. `made` is filled with the names of the
 * elements that are made from a message at any time, whether or not they stay.
 */
export function announce(
  sends: Message[], pauseMs: number, fault?: Sample, lostAfter = 3, untilMs = 60000, cancelled: boolean[] = [],
  made: string[] = [],
): Said[] {
  const said: Said[] = [];
  /** Commits and moves written in a row while a loading or count text waited. */
  let turns = 0;
  const queue = [...sends].sort((a, b) => a.atMs - b.atMs)
    .filter((m) => !(m.lang !== undefined && fault === 'drops a message that names a language'));
  /** The mark that the region has now, and the language of the latest message sent. */
  let mark: string | undefined;
  let latest: string | undefined;
  let waiting: Message[] = [];
  let pauseEnd: number | null = null;
  /** Set when an error has started the running pause again; another message that starts a pause clears it. */
  let restarted = false;
  let windowStart = 0;
  let earliest = 0;
  /** Set once a count or loading message has passed a waiting commit or move. */
  let passedOnce = false;
  /** The move taken back in the task of the latest message, if no commit has ended it yet. */
  let ended: { atMs: number; index: number } | null = null;
  /** Count and loading texts that have lost, and now go after commits and moves. */
  const late = new Set<Message>();
  /** For each count or loading text, since when its tag has waited. */
  const since = new Map<Message, number>();
  let arrivals = 0;
  /** For each tag, the last text written into the region. */
  const written = new Map<string, string>();
  const kept = (m: Message) => m.kind === 'commit' || (m.kind === 'move' && fault !== 'drops a move that loses');

  /** Messages with no tag: the moves count as one tag, and the loading and count texts as one. */
  const tagOf = (m: Message): string | undefined => {
    if (m.tag !== undefined) return m.tag;
    if (m.kind === 'error' && fault === 'keeps only the latest error with no tag') return ' error';
    if (m.kind === 'move' && fault !== 'keeps every move with no tag') return ' move';
    return isText(m) ? ' text' : undefined;
  };

  const clearMark = (): void => {
    if (!waiting.some(kept) && fault !== 'keeps the mark of a passed commit after a take-back') passedOnce = false;
  };

  const due = (now: number): number => {
    const errors = waiting.filter((m) => m.kind === 'error');
    if (fault === 'holds back the first of two errors that came together'
      && errors.length > 1 && errors[0].atMs === errors[1].atMs && !said.length) return Math.max(errors[0].atMs + pauseMs, now);
    if (pauseEnd === null) return fault === 'says a message with no settle window' ? now : Math.max(windowStart + SETTLE_MS, now);
    let at = Math.max(pauseEnd, earliest, now);
    const error = waiting.find((m) => m.kind === 'error');
    if (error) at = Math.min(at, Math.max(error.atMs + SETTLE_MS, earliest, now));
    else if (fault === 'lets a later message move the end of the pause') {
      at = Math.max(at, Math.max(...waiting.map((m) => m.atMs)) + SETTLE_MS);
    }
    return at;
  };

  /** A region that takes an event cancels it, whatever it then does with the message. */
  const cancels = (m: Message): boolean => {
    if (m.cancelable === false || fault === 'takes an event and does not cancel it') return false;
    if (m.kind !== 'count' && fault === 'cancels only the events of counts') return false;
    if (!m.message && fault === 'does not cancel an event with an empty message') return false;
    if (m.message && fault === 'does not cancel an event that replaces a waiting one'
      && waiting.some((one) => tagOf(one) !== undefined && tagOf(one) === tagOf(m))) return false;
    return !(cancelled.length && fault === 'cancels only the first event it takes');
  };

  const add = (m: Message): void => {
    if (m.cancelable === false && fault === 'takes only an event that can be cancelled') { cancelled.push(false); return; }
    cancelled.push(cancels(m));
    latest = m.lang;
    // One task: the messages of one time. The mark stays until a commit ends the move, or the task is over.
    if (ended && (m.atMs !== ended.atMs || (fault === 'clears the mark when a message comes between a take-back and its commit' && m.kind !== 'commit'))) {
      ended = null;
      clearMark();
    }
    const move = ended;
    const endsMove = move !== null && m.kind === 'commit' && !!m.message;
    if (endsMove) ended = null;
    if (isText(m)) since.set(m, ++arrivals);
    const tag = tagOf(m);
    const same = tag === undefined ? -1 : waiting.findIndex((one) => tagOf(one) === tag);
    if (same >= 0 && m.message && fault === 'gives a newer text the language of the one it replaces') {
      const order = since.get(m);
      m = { ...m, lang: waiting[same].lang };
      if (order !== undefined) since.set(m, order);
    }
    if (!m.message) {
      // With no tag there is nothing to take back.
      if (m.tag === undefined && fault !== 'takes back a waiting message at an empty one with no tag') return;
      if (same < 0) {
        const text = written.get(m.tag!);
        if (text === undefined) return;
        if (fault === 'clears the region at the take-back of a written message') said.push({ atMs: m.atMs, message: '' });
        if (fault === 'says a written message again at its take-back') said.push({ atMs: m.atMs, message: text });
        if (fault === 'says a written message over and over at its take-back') {
          for (let at = m.atMs; at <= untilMs; at += pauseMs) said.push({ atMs: at, message: text });
        }
        return;
      }
      const gone = waiting[same];
      if (gone.kind === 'move' && fault === 'keeps a move that was taken back') return;
      if (gone.kind === 'commit' && fault === 'says a commit that was taken back') return;
      if (gone.kind === 'error' && fault === 'says an error that was taken back') return;
      if (isText(gone) && fault === 'says a count or loading text that was taken back') return;
      waiting.splice(same, 1);
      if (gone.kind !== 'move' || fault === 'lets a count pass again when a move ends') clearMark();
      else ended = { atMs: m.atMs, index: same };
      if (!waiting.length && fault === 'ends the pause at a take-back') pauseEnd = null;
      return;
    }
    // A later position keeps the place of its move, and starts neither the window nor the pause again.
    if (same >= 0 && m.kind === 'move' && waiting[same].kind === 'move') {
      if (fault === 'keeps the first position of a move') return;
      if (pauseEnd !== null && fault === 'starts the pause again for a later position') pauseEnd = m.atMs + pauseMs;
      if (pauseEnd === null && fault === 'lets a further commit, move or error move the window') windowStart = m.atMs;
      if (fault === 'gives a newer position a new place') { waiting.splice(same, 1); waiting.push(m); return; }
      waiting[same] = m;
      return;
    }
    const beside = fault === 'keeps a waiting loading message beside its result'
      && same >= 0 && waiting[same].kind === 'loading' && m.kind === 'count';
    if (fault === 'drops a later error that comes while a text waits'
      && m.kind === 'error' && waiting.some((one) => one.kind === 'error') && waiting.some(isText)) return;
    if (same >= 0 && isText(m) && isText(waiting[same]) && fault !== 'gives a newer text of a tag a new place') {
      since.set(m, since.get(waiting[same])!);
      if (late.has(waiting[same])) late.add(m);
    }
    // With nothing paused the window runs from the last message, until a commit, a move or an error waits.
    if (!waiting.length && pauseEnd !== null && m.atMs >= pauseEnd) pauseEnd = null;
    const held = waiting.some((one) => one.kind === 'commit' || one.kind === 'move' || one.kind === 'error');
    const pushes = fault === 'runs the window from the first message' ? !waiting.length
      : fault === 'pushes the window although a commit, a move or an error waits' || !held
        || (fault === 'lets a further commit, move or error move the window' && ['commit', 'move', 'error'].includes(m.kind));
    if (pauseEnd === null && pushes) windowStart = m.atMs;
    if (same >= 0 && !beside) {
      if (fault === 'keeps the place of a replaced commit') { waiting[same] = m; return; }
      waiting.splice(same, 1);
    }
    if (m.kind === 'commit' && fault === 'holds no more than ten waiting commits'
      && waiting.filter((one) => one.kind === 'commit').length >= 10) return;
    if (endsMove && fault === 'gives the commit that ends a move the place of the move') waiting.splice(move.index, 0, m);
    else waiting.push(m);
  };

  const say = (now: number): void => {
    if (ended) {
      ended = null;
      clearMark();
    }
    const commitDue = pauseEnd !== null && now >= pauseEnd;
    const order = (m: Message): number => {
      if (m.kind === 'commit' && fault === 'says a due commit before an error' && commitDue) return -1;
      if (m.kind === 'move' && fault === 'says a waiting move before a commit') return passedOnce ? 0.4 : rank('commit') - 0.5;
      if (m.kind === 'commit' && passedOnce) return 0.5;
      if (m.kind === 'move' && passedOnce && fault !== 'lets any number of counts pass a move') return 0.6;
      if (late.has(m)) return rank('move') + 0.5;
      if (!ORDER.includes(m.kind) && fault === 'says another kind before a waiting move') return 0.3;
      if (m.kind === 'count' && fault === 'says a count before a loading message') return rank('loading') - 0.5;
      return rank(m.kind);
    };
    const first = Math.min(...waiting.map(order));
    const same = waiting.filter((m) => order(m) === first);
    const oldestFirst = (same[0].kind === 'move' && fault !== 'says the newest move first')
      || (same[0].kind === 'commit' && fault !== 'says the newest commit first')
      || (same[0].kind === 'error' && fault !== 'says the newest error first');
    let next = oldestFirst ? same[0] : same[same.length - 1];
    // Among loading and count texts, one that has lost goes before one that has not: the longest-waiting tag.
    // Commits and moves still go first, until so many of them have gone that the lost text has its turn.
    const lost = waiting.filter((m) => late.has(m)).sort((a, b) => since.get(a)! - since.get(b)!);
    const allowed = fault === 'always lets three commits or moves go ahead of a lost text' ? 3 : lostAfter;
    if (lost.length && turns >= allowed && next.kind !== 'error' && fault !== 'lets a lost text wait for ever') {
      next = fault === 'gives the turn to the text that has waited least' ? lost[lost.length - 1] : lost[0];
    } else if (isText(next) && lost.length && fault !== 'says a new text before one that has waited') {
      const ahead = waiting.filter((m) => (m.kind === 'commit' && fault !== 'says a lost text ahead of a waiting commit')
        || (m.kind === 'move' && fault !== 'says a lost text ahead of a waiting move'));
      next = ahead.sort((a, b) => order(a) - order(b))[0] ?? lost[0];
    }
    mark = fault === 'does not mark a message that has a language' ? undefined
      : fault === 'leaves the mark on the next message' ? next.lang ?? mark
        : fault === 'gives a waiting message the language of the latest one' ? latest : next.lang;
    const asSaid = fault === 'reads a message as markup' ? withoutTags(next.message) : next.message;
    if (fault === 'reads a message as markup' || fault === 'reads a message as markup and then puts the plain text back') {
      made.push(...elementsIn(next.message));
    }
    said.push({
      atMs: now, message: asSaid, kind: next.kind, ...(next.from === undefined ? {} : { from: next.from }),
      ...(mark === undefined ? {} : { lang: mark }),
    });
    if (next.tag !== undefined) written.set(next.tag, next.message);
    const textsStay = fault !== 'drops a count or loading message that is passed';
    const errorsStay = fault !== 'keeps only the latest error';
    waiting = waiting.filter((m) => m !== next && (kept(m) || (isText(m) && textsStay) || (m.kind === 'error' && errorsStay)));
    waiting.filter(isText).forEach((m) => late.add(m));
    const counted = next.kind === 'commit'
      || (next.kind === 'error' && fault === 'counts errors toward the turn of a lost text')
      || (next.kind === 'move' && fault !== 'counts only commits toward the turn of a lost text');
    if (!waiting.some(isText) || (isText(next) && fault !== 'keeps counting after a lost text has had its turn')) turns = 0;
    else if (counted) turns += 1;
    if (next.kind === 'error' && fault === 'drops a waiting commit when it says an error') {
      waiting = waiting.filter((m) => m.kind !== 'commit');
    }

    const passes = next.kind === 'count' ? fault !== 'lets every count go first'
      : next.kind === 'loading' ? fault !== 'lets every loading message go first'
        : next.kind === 'commit' && fault === 'lets no count go before the next commit';
    if (passes && waiting.some(kept)) passedOnce = true;
    if (!waiting.some(kept)) passedOnce = false;

    earliest = fault === 'says the commit with no time after an error' ? now : now + SETTLE_MS;
    if (next.kind === 'error' && waiting.some((m) => m.kind === 'error' && m.atMs === next.atMs)) {
      if (fault === 'says errors that came together at once') earliest = now;
      if (fault === 'says errors that came together a pause apart') earliest = now + pauseMs;
    }
    if (!waiting.length) { pauseEnd = null; return; }
    const errorInPause = next.kind === 'error' && pauseEnd !== null;
    const keeps = errorInPause && (fault === 'lets no error start the pause again'
      || (restarted && fault !== 'starts the pause again after every error'));
    if (!keeps) {
      restarted = errorInPause || (next.kind === 'error' && fault === 'counts the error that begins a pause as its first');
      let pause = pauseMs;
      if (fault === 'never pauses less than 1 second') pause = Math.max(pauseMs, 1000);
      if (fault === 'never pauses more than 1 second') pause = Math.min(pauseMs, 1000);
      if (fault === 'says a waiting commit with no pause') pause = SETTLE_MS;
      if (fault === 'says a move without the pause' && waiting.every((m) => m.kind === 'move')) pause = SETTLE_MS;
      pauseEnd = now + pause;
    }
  };

  let now = 0;
  while (queue.length || waiting.length) {
    const at = waiting.length ? due(now) : Infinity;
    if (Math.min(at, queue[0]?.atMs ?? Infinity) > untilMs) break;
    if (queue.length && queue[0].atMs <= at) {
      const m = queue.shift()!;
      now = m.atMs;
      add(m);
    } else {
      now = at;
      say(now);
    }
  }
  return said;
}

/**
 * Runs a case on the model and reads what its `observeVia` asks for. A region written more than
 * `maxWrites` times fails the case: nothing is read from it. `ownNumber` is what the announcer uses for `lostAfter`
 * where the case leaves it out.
 */
export function observe(v: ConformanceVector, fault?: Sample, ownNumber = 3): Record<string, unknown> {
  const [mount, ...sends] = v.steps as unknown as [
    { pauseMs: number; lostAfter?: number; untilMs: number; maxWrites: number; pageRegion?: true;
      notAfter?: Record<string, number>; notBefore?: Record<string, number> },
    ...Message[],
  ];
  const own = fault === 'has no number for a lost text when none is set' ? Infinity
    : fault === 'lets eleven go ahead of a lost text when no number is set' ? 11 : ownNumber;
  // With a number set this announcer counts moves too; only its own count leaves them out.
  const counting = fault === 'counts only commits toward the turn of a lost text when no number is set' && mount.lostAfter === undefined
    ? 'counts only commits toward the turn of a lost text' : fault;
  const cancelled: boolean[] = [];
  const made: string[] = [];
  const heard = fault === 'takes the messages of one source only'
    ? sends.filter((one) => one.from === sends[0]?.from) : sends;
  const said = mount.pageRegion && fault === 'says nothing where the page gives a region'
    ? [] : announce(heard, mount.pauseMs, counting, mount.lostAfter ?? own, mount.untilMs, cancelled, made);
  if (said.length > mount.maxWrites) return {};
  const at = (message: string) => said.find((one) => one.message === message)?.atMs;
  const commits = new Set(sends.filter((one) => one.kind === 'commit' && one.message).map((one) => one.message));
  const own2 = mount.pageRegion && fault === 'makes a region of its own beside the one the page gives';
  const sources = fault === 'gives each source a region of its own'
    ? new Set(said.map((one) => one.from)).size : 1;
  return {
    said: said.map((one) => one.message),
    regions: own2 ? 2 : sources,
    intoPageRegion: !!mount.pageRegion && !own2,
    toldAs: said.map((one) => (one.kind === 'error' && fault === 'says an error assertively' ? 'assertive' : 'polite')),
    focusMoved: said.length > 0 && fault === 'moves the focus to the region',
    cancelled,
    madeElements: made,
    saidIn: said.map((one) => one.lang ?? null),
    commitsSaid: said.map((one) => one.message).filter((message) => commits.has(message)),
    late: Object.entries(mount.notAfter ?? {}).filter(([m, t]) => (at(m) ?? Infinity) > t).map(([m]) => m),
    early: Object.entries(mount.notBefore ?? {}).filter(([m, t]) => (at(m) ?? 0) < t).map(([m]) => m),
  };
}
