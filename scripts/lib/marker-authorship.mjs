/**
 * @file scripts/lib/marker-authorship.mjs
 * @description THE ONE SHARED ANSWER TO "did a TRUSTED principal write this PR comment?" — closing the gap an
 *   adversarial coverage review found (epic #3383, 2026-09-24): every durable marker counter in this repo
 *   (`we:scripts/conveyor/stand-down.mjs#countStandDownComments`, `we:scripts/conveyor/rearm-review.mjs#countRearmComments`,
 *   `we:scripts/conveyor/ci-heal-mark.mjs#countCiHealComments`, `we:scripts/conveyor/advisory-fix-mark.mjs#countAdvisoryFixComments`,
 *   `we:scripts/conveyor/conflict-fix-round-count.mjs#countConflictFixComments`,
 *   `we:scripts/conveyor/advisory-round-count.mjs#countAdvisoryComments`) matched a comment's LEADING LINE against a
 *   fixed marker string with NO author check at all. WE's PRs are public, so any GitHub account can post one of
 *   these strings: a fake stand-down permanently blocks a fixer (terminal, no decay, per
 *   `we:scripts/conveyor/stand-down.mjs`'s own header), and a fake rearm/ci-heal/advisory-fix/conflict-fix marker
 *   inflates that PR's round count toward `cap-exhausted`, silently swallowing a real fixer's remaining rounds.
 *
 * THE SIGNAL: GitHub-assigned `author.login` (GraphQL) or `user.login` (REST), NOT a comment-body substring. `gh pr list/view --json comments` (the shape every
 * caller in this repo actually reads — confirmed live, `web-everything/web-everything#2578`/`#2602`/`#2607`,
 * 2026-09-24) returns each comment's poster as `author.login`, a field GitHub itself assigns from the real
 * authenticated identity that posted the comment. A comment BODY can say anything a commenter likes; `author.login`
 * cannot be forged by writing a comment. `viewerDidAuthor` (GitHub's "did the CURRENT read's credential post
 * this") is accepted as an ADDITIONAL signal — true whenever the read itself runs under the automation's own
 * credential — but never REQUIRED, because `author.login` is the READ-STABLE half: it means the same thing
 * whichever credential happens to be making the read (see `we:scripts/conveyor/stand-down.mjs#AUTOMATION_LOGINS`'s
 * own docblock, xaer296/#2587, for the incident this mirrors — `viewerDidAuthor` alone read `false` on every
 * marker comment when replayed against the real daemon-clone shape).
 *
 * TWO TRUSTED PRINCIPALS, ONE RULE. This repo's conveyor automation posts under its own GitHub identity
 * ({@link AUTOMATION_LOGINS}); the human operator sometimes posts the identical marker BY HAND (running the same
 * CLI a fix agent would — `/finish`, a manual re-arm, or an automation that fell back to the operator's own
 * personal `gh auth` when its own credential was unavailable, as happened for several hours on 2026-09-24). Both
 * are principals this repo already trusts with every write these scripts make (label swaps, comments, pushes),
 * so both count for dispatch decisions — the trust boundary that matters here is "was this posted by someone
 * this repo's own automation/operator already controls", not "was it posted by the automation's OWN credential
 * on THIS particular read". A comment from any OTHER GitHub login — however the body reads — is NEVER trusted,
 * however sympathetic-looking the text: {@link isTrustedMarkerAuthor} is the single gate every counter above now
 * runs its comments through before matching a marker line.
 *
 * #4140 UPDATE: every coverage-deciding marker reader in `we:scripts/lib/review-escalation.mjs` —
 * `#parseReviewedSha`, `#parseReviewedDiff`, `#parseReviewedContribution` and `#parseLatestHumanClearedSha` —
 * now runs every comment through {@link isTrustedMarkerAuthor} before matching its marker, exactly mirroring
 * this file's own pattern. All four are needed together: `acceptanceCoversHead` ORs THREE independent coverage
 * branches (SHA, diff fingerprint, contribution fingerprint), and `review-set-label.mjs`'s restamp path
 * (`decideRestampHumanClearance`) reaches all of them plus `cleared-human` — gating only some left the others
 * as a forge path (review round 1 on PR #2716). That restamp path also names the carried actor from TRUSTED
 * comments only. `parseOperatorClearance` itself stays ungated, and ONE caller still reads it over every
 * comment: `we:scripts/merge-ai-prs.mjs` feeds it to `decideReviewGate`, where (since #3184) a clearance
 * record also withholds re-applying `review:human` on a pass whose live diff read failed. That never lands
 * anything — the gate still parks — but a forged `cleared-human` comment can delay the hold's re-imposition.
 * Open follow-up, outside this item's file scope: filter that read through {@link isTrustedMarkerAuthor} too.
 *
 * NOT IN SCOPE HERE (documented residuals, unchanged by this file, each with its own existing acknowledgment):
 *   - `we:scripts/conveyor/stuck-pr-dispatch-marker.mjs` gates an inspection DISPATCH (diagnosis only — no
 *     label/code/branch change), not a round cap or a terminal refusal; forging it wastes at most one inspection
 *     agent, not a fixer's remaining rounds or a permanent stand-down.
 *   Flagged in this item's PR body as a follow-up candidate rather than folded in silently.
 *
 * No clock, no network. The automation logins are read ONCE at import: the `delivery.botLogins` setting
 * (`we:scripts/lib/github-app-identity.mjs#readBotLogins` — today's bot plus every per-role App's bot, e.g.
 * `plateau-reviewer[bot]`), with `WE_AUTOMATION_LOGINS` still winning when set.
 */
import { cascadePolicy, readPlatformPreferences } from './policy-cascade.mjs';
import { readBotLogins } from './github-app-identity.mjs';
import { readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { handoffHome } from './handoff-path.mjs';

/**
 * we:scripts/lib/marker-authorship.mjs#AUTOMATION_LOGINS — the GitHub login(s) this repo's own conveyor
 * automation posts comments under. Overridable via `WE_AUTOMATION_LOGINS` (comma-separated) for a
 * differently-named install; the default is the `delivery.botLogins` setting, which covers both shapes actually observed live in this repo — the plain
 * GraphQL-backed `gh pr list/view --json comments` shape (`web-everything`, confirmed on
 * `web-everything/web-everything#2578`/`#2602`/`#2607`) and the REST App-bot shape some `gh` paths/installs surface
 * (`web-everything[bot]`) — so a caller reading either shape resolves the same way. Compared case-insensitively.
 * @returns {string[]}
 */
function readLoginList(envVar, fallback) {
  const raw = process.env[envVar];
  const list = raw ? raw.split(',') : fallback;
  return list.map((s) => String(s).trim().toLowerCase()).filter(Boolean);
}

export const AUTOMATION_LOGINS = Object.freeze(
  readLoginList('WE_AUTOMATION_LOGINS', readBotLogins()),
);

/**
 * we:scripts/lib/marker-authorship.mjs#OPERATOR_LOGINS — the repo operator's own GitHub login(s), trusted for
 * EVERY marker (not just the human review ceremony) per this item's ratified rule: an operator login is a human
 * (or a daemon that fell back to the operator's own credential) — a principal this repo already trusts with
 * every write these scripts make — so it is never narrower-trusted than the automation's own login. Overridable
 * via `WE_OPERATOR_LOGINS` (comma-separated); default is the repo owner observed live (`chalbert`).
 * @returns {string[]}
 */
/** Delegation trust root: source only; even an empty override disables delegation at read time. */
export const SOURCE_OPERATOR_LOGINS = Object.freeze(['chalbert']);
export const OPERATOR_LOGINS_ENV_OVERRIDDEN = Object.hasOwn(process.env, 'WE_OPERATOR_LOGINS');
export const OPERATOR_LOGINS = Object.freeze(
  readLoginList('WE_OPERATOR_LOGINS', ['chalbert']),
);

/** Body of one comment (`gh --json comments` shape or a bare string) — same tolerant read every sibling counter
 *  in this repo uses. */
const bodyOf = (c) => (typeof c === 'string' ? c : c?.body);

/** The comment's GraphQL `author.login` or REST `user.login`, lower-cased, or `''` when absent/not-an-object/bare-string (a bare string has
 *  no author at all, and is therefore never automation- or operator-authored — fail closed). */
const loginOf = (c) => {
  if (typeof c !== 'object' || c === null) return '';
  const login = c.author?.login ?? c.user?.login;
  return typeof login === 'string' ? login.toLowerCase() : '';
};

/**
 * we:scripts/lib/marker-authorship.mjs#isAutomationAuthored — did THIS repo's own conveyor automation write this
 * comment? PRIMARY signal: `author.login` / `user.login` against {@link AUTOMATION_LOGINS} (read-stable — see this file's own
 * header for why `viewerDidAuthor` alone is not). `viewerDidAuthor === true` is accepted as an ADDITIONAL path
 * (true whenever the read itself runs under the automation's own credential). Fails closed on anything else,
 * including a bare string (no author at all) or a missing/blank login.
 * @param {{viewerDidAuthor?:boolean, author?:{login?:string}, user?:{login?:string}}|string|null|undefined} c
 * @returns {boolean}
 */
export function isAutomationAuthored(c) {
  if (typeof c !== 'object' || c === null) return false;
  if (c.viewerDidAuthor === true) return true;
  const login = loginOf(c);
  return login.length > 0 && AUTOMATION_LOGINS.includes(login);
}

/**
 * we:scripts/lib/marker-authorship.mjs#isOperatorAuthored — did the repo OPERATOR write this comment (by hand,
 * or a daemon that fell back to the operator's own credential)? `author.login` / `user.login` against {@link OPERATOR_LOGINS}
 * only — the operator's read credential is never assumed to make `viewerDidAuthor` meaningful here, since the
 * usual reader is the automation's own credential, not the operator's.
 * @param {{author?:{login?:string}, user?:{login?:string}}|string|null|undefined} c
 * @returns {boolean}
 */
export function isOperatorAuthored(c) {
  const login = loginOf(c);
  return login.length > 0 && OPERATOR_LOGINS.includes(login);
}

/**
 * we:scripts/lib/marker-authorship.mjs#isTrustedMarkerAuthor — THE gate every durable marker counter in this
 * repo runs a comment through before matching its leading line. True iff the comment is automation-authored
 * ({@link isAutomationAuthored}) OR operator-authored ({@link isOperatorAuthored}) — see this file's header for
 * why both principals count identically for every marker. A comment from any other login, or with no author
 * information at all (a bare string, or an object with neither `author` nor `user`), is never trusted — fail closed, the
 * direction every sibling counter in this repo already takes on a malformed/missing field.
 * @param {{viewerDidAuthor?:boolean, author?:{login?:string}, user?:{login?:string}}|string|null|undefined} c
 * @returns {boolean}
 */
export function isTrustedMarkerAuthor(c) {
  return isAutomationAuthored(c) || isOperatorAuthored(c);
}

/**
 * we:scripts/lib/marker-authorship.mjs#countTrustedLeadingMarker — the ONE shared leading-line + trusted-author
 * count every marker counter in this repo now delegates to, so the narrowing rule (leading line, trusted author,
 * tolerant shapes) is written exactly once. Pure.
 * @param {Array<{body?:string, viewerDidAuthor?:boolean, author?:{login?:string}, user?:{login?:string}}|string>|null|undefined} comments
 * @param {string} marker - the marker's stable leading-line string.
 * @returns {number}
 */
export function countTrustedLeadingMarker(comments, marker) {
  if (!Array.isArray(comments)) return 0;
  let n = 0;
  for (const c of comments) {
    const body = bodyOf(c);
    if (typeof body === 'string' && body.trimStart().startsWith(marker) && isTrustedMarkerAuthor(c)) n += 1;
  }
  return n;
}

/** Distinct R10 authority; never an operator login. */
export const JUDGE_ACTOR = 'judge:r10';
export const JUDGE_ATTRIBUTION = 'Ruled by acting judge (R10), not the operator';
/** Review-clearance tokens a judge comment may never carry, anywhere: every judge writer and reader shares this. */
export const JUDGE_RESERVED_TOKEN_RE = /reviewed-sha|cleared-human/i;
const judgePolicyLogged = new WeakMap();
export function readJudgeActorPolicy({ env = process.env, platform, tool, log = console.error } = {}) {
  if (platform === undefined) {
    const preferences = readPlatformPreferences({ env });
    if (preferences.errors.length) throw new Error('unreadable judge actor policy; ask the operator');
    platform = Object.hasOwn(preferences.prefs, 'judgeActor') ? preferences.prefs.judgeActor : {};
  }
  const valid = { enabled: v => typeof v === 'boolean', actor: v => v === JUDGE_ACTOR };
  for (const block of [platform, tool]) {
    if (block !== undefined && (!block || typeof block !== 'object' || Array.isArray(block)
      || Object.entries(block).some(([k,v]) => !valid[k]?.(v)))) throw new Error('invalid judge actor policy; ask the operator');
  }
  const enabled = env.WE_JUDGE_ACTOR_ENABLED;
  const r = cascadePolicy('judgeActor', tool, { standard: { enabled: true, actor: JUDGE_ACTOR }, platform, env, log, valid,
    envValues: { enabled: enabled === undefined ? undefined : enabled === 'true' ? true : enabled === 'false' ? false : enabled,
      actor: env.WE_JUDGE_ACTOR } });
  if (r.invalid.length) throw new Error('invalid judge actor policy; ask the operator');
  // Gate readers resolve this once per pass; log each distinct line once per sink, not once per comment (#6494 F2).
  const line = `policy-cascade judgeActor enabled=${r.value.enabled} (${r.sources.enabled}) actor=${r.value.actor} (${r.sources.actor})`;
  const seen = judgePolicyLogged.get(log) ?? new Set();
  if (!seen.has(line)) { seen.add(line); judgePolicyLogged.set(log, seen); log(line); }
  return r;
}

/** Default OFF. Only record-decision's delivery.judgeNotRealMode may opt in; lower layers may only narrow it. */
export function readJudgeNotRealGateMode({ env = process.env, log = console.error, readFile = readFileSync } = {}) {
  if (env.WE_JUDGE_NOT_REAL_MODE !== undefined && !['off', 'evidence-required', 'open'].includes(env.WE_JUDGE_NOT_REAL_MODE))
    throw new Error('invalid judge not-real environment mode; finding stays held');
  let setting;
  try {
    const raw = readFile(env.WE_OPERATOR_SETTINGS ?? join(handoffHome(), 'operator-settings.json'), 'utf8');
    if (Buffer.byteLength(raw) > 4 * 1024 * 1024) throw new Error('oversized operator settings; use record-decision to repair');
    const doc = JSON.parse(raw);
    if (!doc || typeof doc !== 'object' || Array.isArray(doc)) throw new Error('invalid operator settings');
    setting = doc.delivery?.judgeNotRealMode;
    if (setting !== undefined && (!setting || !['off', 'evidence-required'].includes(setting.value)
      || typeof setting.quote !== 'string' || !setting.quote.trim() || typeof setting.setAt !== 'string' || !setting.setAt.trim()))
      throw new Error('invalid recorded opt-in; use record-decision');
  } catch (error) { throw new Error(`unreadable judge not-real operator opt-in; finding stays held: ${error.message}`); }
  const { prefs, errors } = readPlatformPreferences({ env });
  if (errors.length) throw new Error('unreadable judge not-real gate mode; finding stays held');
  const platform = prefs.judgeNotReal;
  if (platform !== undefined && (!platform || typeof platform !== 'object' || Array.isArray(platform)
    || Object.keys(platform).some(k => k !== 'judgeNotRealMode') || !['off', 'evidence-required', 'open'].includes(platform.judgeNotRealMode)))
    throw new Error('invalid judge not-real gate mode; finding stays held');
  const value = setting?.value !== 'evidence-required' || env.WE_JUDGE_NOT_REAL_MODE === 'off' ? 'off' : platform?.judgeNotRealMode ?? 'evidence-required';
  const source = setting?.value !== 'evidence-required' ? 'operator opt-in absent/off; standard off'
    : env.WE_JUDGE_NOT_REAL_MODE === 'off' ? 'env' : platform ? 'platform' : 'operator-settings (record-decision)';
  const line = `judgeNotReal gate=${value} (${source})`;
  const seen = judgePolicyLogged.get(log) ?? new Set();
  if (!seen.has(line)) { seen.add(line); judgePolicyLogged.set(log, seen); log(line); }
  return value;
}

/**
 * The policy a judge WRITER must hold (#6494 F7). Every gate reader resolves the judge policy without a tool layer
 * (standard → platform → env), so a tool block may only narrow it: when the gate-visible policy is disabled the
 * writer is disabled too, at planning and at effect time alike. Otherwise a tool-enabled plan would post a block
 * the gate then ignores. The tool block still resolves and logs as the writer's own layer.
 */
export function readJudgeWriterPolicy({ env = process.env, tool, log = console.error } = {}) {
  const own = readJudgeActorPolicy({ env, tool, log });
  if (tool === undefined || !own.value.enabled) return own;
  const gate = readJudgeActorPolicy({ env, log });
  if (gate.value.enabled) return own;
  return { ...own, value: { ...own.value, enabled: false }, sources: { ...own.sources, enabled: `gate-${gate.sources.enabled}` } };
}
export function isSecurityClass(value) {
  return /^security(?:[-/]|$)/i.test(String(value ?? ''));
}

/** The writer and the gate share the same protected surface, including confirmation and policy dependencies. */
export const JUDGE_NOT_REAL_ROUTE = /^scripts\/(?:operations\/record-referral-ruling[^/]*\.mjs|lib\/(?:jury-core|marker-authorship|ruling-ledger|verdict-ledger|review-independence|operator-identity|codex-judge-spawn|judge-spawn|policy-cascade|handoff-path)\.mjs)$/i;
export const JUDGE_NOT_REAL_EXCLUDED = /^(?:scripts\/lib\/(?:protected-path-floor\.mjs|guard-path-floor\.mjs|settings-registry[^/]*\.mjs|settings-registry-metadata\.d\/.*|delivery-platform-preferences\.json)|scripts\/settings\/.*)$|\.plist$/i;
export function judgeNotRealPath(value) {
  if (typeof value !== 'string' || !value.trim() || /[\x00-\x1f]|\.\./.test(value)) return null;
  const file = posix.normalize(value.replaceAll('\\', '/').replace(/^we:/i, ''));
  if (!file.startsWith('/')) return file;
  const parts = file.split('/scripts/');
  return parts.length === 2 ? `scripts/${parts[1]}` : null;
}
export function judgeNotRealFindingRefusal(f) {
  if (f.alsoClasses !== undefined && !Array.isArray(f.alsoClasses)) return 'conflicting or missing classification';
  const classes = [f.findingClass, ...(f.alsoClasses ?? []), f.category].filter(x => typeof x === 'string' && x.trim()).map(x => x.trim().toLowerCase());
  if (new Set(classes).size !== 1) return 'conflicting or missing classification';
  if (classes.some(isSecurityClass) || f.securityReachableToday === true) return 'protected or security finding is operator-only';
  let lens;
  try { lens = JSON.parse(f.key)[0]; } catch { return 'unreadable finding lens'; }
  const file = judgeNotRealPath(f.file);
  if (!file || typeof lens !== 'string' || !lens || typeof f.seat !== 'string' || !f.seat
    || [f.seat, lens].some(x => /security/i.test(x)) || /guard|security|launchd|drain|merge|firewall|codex-shim/i.test(file)
    || JUDGE_NOT_REAL_EXCLUDED.test(file) || JUDGE_NOT_REAL_ROUTE.test(file)) return 'excluded file or security lens; finding stays held';
  return null;
}

/** R671 v1 only adds holds; every releasing action remains operator-only. */
export function assertJudgeAuthority(read, input) {
  if (input.actor !== JUDGE_ACTOR) return;
  if (input.ruling !== 'block')
    throw new Error(`judge ${input.ruling ?? 'grant'} is refused in v1; operator-only`);
  const policy = (read.judgeActorPolicy ?? readJudgeActorPolicy()).value;
  if (!policy || typeof policy.enabled !== 'boolean' || policy.actor !== JUDGE_ACTOR)
    throw new Error('invalid judge actor policy; ask the operator');
  if (!policy.enabled) throw new Error('judge actor disabled; ask the operator');
  // Explicit (`--supersedes`, a string) or derived (a planned row's id list) supersession are both refused.
  const supersedes = Array.isArray(input.supersedes) ? input.supersedes.join(',') : String(input.supersedes ?? '');
  if (supersedes.trim()) throw new Error('judge cannot supersede rulings; operator-only');
}
export function isJudgeAuthored(c) {
  return AUTOMATION_LOGINS.includes(loginOf(c));
}
