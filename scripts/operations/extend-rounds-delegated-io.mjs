/** App-only sink: a fresh issue + ledger + complete thread inside the PR lock before posting. */
import { join } from 'node:path';
import { withFastDrainRoundLock } from '../lib/fast-drain-scope.mjs';
import { resolveCoordinationRoot } from './coordination-root.mjs';
import { AUTOMATION_LOGINS, OPERATOR_LOGINS } from '../lib/marker-authorship.mjs';
import { EXIT_CONTINUE_REPO, citedGrantHeads } from '../conveyor/standing-ruling-mark.mjs';
import { ghApp, readExitContinueRuling, readExitContinueLedger, readUneditedCommentIds, headBelongsToPr, redact } from '../conveyor/standing-ruling-io.mjs';
import { readCompletePrComments } from '../conveyor/pr-comments-complete.mjs';
import { countGrantedRoundExtensions, roundExtensionGrants } from '../conveyor/round-extension-mark.mjs';
import { DELEGATED_ROUND_EXTENSION_EFFECT, planDelegatedRoundExtension, delegatedGrantScope } from './extend-rounds-delegated.mjs';

export function createExtendRoundsDelegatedReader({ gh = ghApp, readComments = readCompletePrComments,
  readRuling = readExitContinueRuling, readLedger = readExitContinueLedger, unedited = readUneditedCommentIds,
  belongs = headBelongsToPr, now = () => new Date().toISOString(),
} = {}) {
  return ({ pr }) => {
    const repo = EXIT_CONTINUE_REPO;
    const comments = readComments(pr, { repo, exec: (_file, args) => gh(args) });
    if (!Array.isArray(comments)) throw new Error('complete comments read returned no array');
    const ruling = readRuling(repo), ledger = readLedger({ pr });
    const uneditedComments = unedited({ repo, number: pr });
    if (!Array.isArray(uneditedComments)) throw new Error('comment edit history unreadable');
    const heads = new Set(citedGrantHeads(comments));
    if (ledger?.firstGrantable?.head) heads.add(ledger.firstGrantable.head);
    const headsOfPr = [...heads].filter(head => belongs({ repo, number: pr, head }) === true);
    // Live head last: the potentially paged authority reads must finish before the point-of-action check.
    const thread = JSON.parse(String(gh(['pr', 'view', String(pr), '--repo', repo, '--json', 'state,headRefOid'])));
    return { state: thread?.state, headRefOid: thread?.headRefOid, comments, ruling, ledger, uneditedComments, headsOfPr, now: now() };
  };
}

async function withDelegatedLock(pr, fn) {
  const path = join(resolveCoordinationRoot(), 'delegated-round-extension', `we-${pr}`);
  const locked = await withFastDrainRoundLock(path, async stillHeld => {
    if (typeof stillHeld !== 'function' || !stillHeld()) throw new Error('delegated-round-extension lock lost; retry later');
    return fn(stillHeld);
  }, { waitMs: 5000 });
  if (!locked?.ok) throw new Error(`delegated-round-extension lock refused: ${locked?.reason ?? 'unknown'}; retry later`);
  return locked.value;
}

export function createExtendRoundsDelegatedSinks({ readContext = createExtendRoundsDelegatedReader(),
  readViewerLogin = () => String(ghApp(['api', 'user', '--jq', '.login'])).trim(),
  post = (repo, pr, body) => ghApp(['pr', 'comment', String(pr), '--repo', repo, '--body', body]),
  withLock = withDelegatedLock, regate,
} = {}) {
  return { [DELEGATED_ROUND_EXTENSION_EFFECT]: async payload => {
    const viewer = String(await readViewerLogin()).trim().toLowerCase();
    if (!AUTOMATION_LOGINS.includes(viewer) || OPERATOR_LOGINS.includes(viewer)) throw new Error('delegated round extension requires an automation viewer, excluding operators');
    const input = payload.input ?? { pr: payload.record?.pr, head: payload.record?.head, setAt: payload.record?.exitRuling?.setAt };
    if (!Number.isSafeInteger(input.pr) || input.pr <= 0) throw new Error('delegated round extension pr malformed');
    return withLock(input.pr, async stillHeld => {
      if (typeof stillHeld !== 'function' || !stillHeld()) throw new Error('delegated-round-extension lock evidence unreadable; retry later');
      const repo = EXIT_CONTINUE_REPO, pr = input.pr;
      const before = await readContext(input);
      const fresh = planDelegatedRoundExtension(before, input);
      let alreadyGranted = fresh.alreadyGranted === true;
      const total = read => countGrantedRoundExtensions(read.comments, { repo, pr, standingRuling: delegatedGrantScope(read) });
      const beforeTotal = total(before);
      if (!alreadyGranted) {
        if (fresh.body !== payload.body) throw new Error('delegated round extension body does not match fresh plan');
        if (!stillHeld()) throw new Error('delegated-round-extension lock lost before post; retry later');
        try { await post(repo, pr, fresh.body); }
        catch (error) {
          const recovered = await readContext(input);
          const replay = planDelegatedRoundExtension(recovered, input);
          if (!replay.alreadyGranted) throw error;
        }
        const after = await readContext(input);
        const counted = roundExtensionGrants(after.comments, { repo, pr, standingRuling: delegatedGrantScope(after) });
        if (total(after) !== beforeTotal + 1 || !counted.some(g => g.by === 1 && after.comments[g.index]?.body === fresh.body)) {
          throw new Error('could not prove the posted delegated grant increased the trusted total by +1; inspect the thread before retrying');
        }
      }
      if (!stillHeld()) throw new Error('delegated-round-extension lock lost before regate; retry later');
      let redTeamGate;
      try {
        if (typeof regate !== 'function') throw new Error('regate unavailable; rerun to retry');
        redTeamGate = await regate({ repo, pr });
        if (!redTeamGate || typeof redTeamGate.status !== 'string') throw new Error('regate returned no result; rerun to retry');
      } catch (error) { redTeamGate = { status: 'error', reason: redact(String(error?.message ?? error)).slice(0, 300) }; }
      return { ...(alreadyGranted ? { alreadyGranted: true } : { granted: 1 }), total: alreadyGranted ? beforeTotal : beforeTotal + 1, redTeamGate };
    });
  } };
}
