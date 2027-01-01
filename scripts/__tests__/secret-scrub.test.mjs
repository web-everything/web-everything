/**
 * @file secret-scrub.test.mjs — unit proof of the PUBLISH-SEAM detector (#3015, under #2978 Fork 3).
 *
 * WHAT THIS FILE IS FOR. `scrubPublish` is the gate standing between an authored/harvested string and a
 * COMMITTED, PUSHED artifact. Two failure modes matter and both are pinned here:
 *   • it must REJECT a credential in each family it claims to cover — otherwise the gate is theatre;
 *   • it must PASS ordinary, correct backlog/memory prose — a `we:`-prefixed repo path citation, a quoted
 *     identifier, a commit SHA. A gate that fires on correct authorship gets routed around, and then it
 *     protects nothing at all. That is why the detector is NARROWER than the append-seam `scrubReasons`,
 *     and the "should pass" block below is the load-bearing half of this file, not the courtesy half.
 *
 * THE CALIBRATION IS PART OF THE CONTRACT. The two entropy thresholds were measured against the whole
 * committed corpus (3,319 files). The pins at the bottom encode the measured margins, so tightening a
 * threshold on a hunch goes red here rather than reddening `check:standards` for everyone.
 *
 * NO REAL SECRET APPEARS IN THIS FILE. Every fixture is an obviously-synthetic marker (`SYNTHETIC`,
 * `NOTREAL`, `EXAMPLE`) or random-looking filler that was never issued by any service.
 */
import { describe, it, expect } from 'vitest';
import { SYNTHETIC_MARKER, pemBlock, ghTokenSynthetic, slackSynthetic, awsSynthetic } from './fixtures/sample-strings.mjs';
import {
  scrubPublish, scrubReasons, isOpaquePublishToken, shannonEntropy,
} from '../lib/secret-scrub.mjs';
import * as scrub from '../lib/secret-scrub.mjs';

/** The one marker the whole #3015 suite writes through real paths. Obviously synthetic; never issued. */
export { SYNTHETIC_MARKER };

describe('scrubPublish — rejects a credential in every family it claims', () => {
  const reject = (label, value) => it(label, () => {
    const reasons = scrubPublish(value);
    expect(reasons.length, `should reject: ${value}`).toBeGreaterThan(0);
  });

  reject('the suite-wide synthetic api-key marker', `we saw ${SYNTHETIC_MARKER} in the log`);
  reject('a PEM private-key block', pemBlock());
  reject('a GitHub token', `rotate ${ghTokenSynthetic()} now`);
  reject('a GitHub fine-grained PAT', `github_pat_${'S'}YNTHETIC00_${'a'.repeat(50)}`);
  // No digit run after the prefix, on purpose. The digits-then-digits-then-blob shape is what GitHub's own
  // push protection recognises as a live Slack token — it rejected this push when the fixture had one, even
  // though the value was invented. A fixture that trips a real scanner is a fixture that could be mistaken
  // for a credential, which is exactly what this repo must never commit. This still trips `xox[baprs]-`.
  reject('a Slack token', slackSynthetic());
  reject('an AWS access key id', `${awsSynthetic()} was in the env`);
  reject('a Google API key', `AIza${'S'}yNOTREALsynthetic0000000000000000000`);
  reject('a JWT', 'Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJTWU5USEVUSUMifQ.c3ludGhldGlj');
  reject('a URL with inline credentials', 'psql postgres://admin:hunter2Trombone@db.internal/app');
  reject('a labeled credential with a secret-shaped value', 'set password: hunter2Trombone in the env');
  reject('a labeled api_key', 'api_key=Synthetic0Value1Here2');
  reject('an unlabeled high-entropy opaque token', 'the value was Xk7Qz9Rw4Tn2Bv6Hy8Jm3Fd5Gs1Lp0Cw');
  reject('a long random base64 blob', 'blob n5FQ8vZ2xK7dW1jT6bR3yG9pC0mS4hL8uA5eN2qX7zV1oB6iD3kY9fJ4wP0tM8rH=');
  // #3015 review F2 — the PII arm had zero reject fixtures (the "PASSES ordinary prose" block only pins the
  // EXEMPTIONS, e.g. git@github.com, which stay green even if email/IPv4/IPv6 detection is deleted
  // entirely). Each fixture below is isolated on purpose — it trips exactly ONE PII rule and nothing else —
  // so deleting that rule's body (or dropping the PII_PATTERNS[2] IPv6 check) reddens exactly this test.
  reject('a personal-mailbox email in ordinary prose', 'reach out to jordan.smith@example.com if the run fails');
  reject('a public IPv4 address in ordinary prose', 'the staging bridge was reachable at 203.0.113.42 all afternoon');
  reject('an IPv6 address in ordinary prose', 'the fallback route pointed at 2001:0db8:85a3:0000:0000:8a2e:0370:7334');

  it('is TOTAL — a non-string is a reason, never a throw', () => {
    for (const v of [undefined, null, 42, {}, []]) expect(scrubPublish(v)).toEqual(['not a string']);
  });
});

describe('scrubPublish — PASSES ordinary, correct backlog/memory prose', () => {
  // Each fixture is real shape lifted from the committed corpus. A red here means the gate would block
  // authorship the repo requires — which is how a security gate gets disabled.
  const pass = (label, value) => it(label, () => {
    expect(scrubPublish(value), `should pass: ${value}`).toEqual([]);
  });

  pass('a we:-prefixed repo path citation (#883 REQUIRES this shape)',
    'The funnel is we:scripts/backlog.mjs `writeBacklogMd` (line 96), mirrored in we:scripts/backlog-guard.mjs.');
  pass('a Grounding-filter citation with a line locus',
    'Corroborated by we:scripts/lib/secret-scrub.mjs:120 and we:docs/agent/platform-decisions.md#deterministic-core-thin-judgment.');
  pass('a quoted code identifier and a call shape',
    'Call `scrubPublish(content)` before `writeBacklogMdUnguarded(...)` and `die()` on any hit.');
  pass('a fenced code block (CODE_PATTERNS is retired at this seam)',
    'Example:\n```js\nconst reasons = scrubPublish(content);\nif (reasons.length) die(reasons.join("; "));\n```');
  pass('a site-relative route', 'The card renders at /backlog/3015-move-the-learnings-secret-scrub and links /api/backlog.');
  pass('the repo\'s own documented machine paths',
    'Run it in a lane clone (~/workspace/.lanes/web-everything/lane-N); hooks live in ~/.claude/settings.json.');
  pass('a git SHA citation', 'Landed as 0722238c375844a363ea7c611eb82b381a64998b on main.');
  pass('a UUID a card legitimately quotes', 'session 43c091c2-3478-4489-a078-8bb6c34d20bb dropped the entry');
  pass('hyphenated prose the append-seam detector flags', 'a UTF-16-code-unit offset, JS-first-vs-CSS-first, branch-vs-branch');
  pass('a long module path (the append-seam base64 rule\'s worst false positive)',
    'we:plugs/webregistries/CustomElementRegistry and we:blocks/renderers/component/declarativeComponent');
  pass('a screaming-snake identifier', 'The REGISTRY_SCRIPT_TYPE constant and pullRefreshThresholdPx knob.');
  pass('a localhost address', 'the worker forwards frames to 127.0.0.1:<port>/bridge on the host');
  pass('a machine-account email and a test-vector placeholder',
    'origin is `git@github.com:web-everything/web-everything.git`; the vector sets the email field to a@b.com');
  pass('a plain generalized sentence', 'the lane gate is too coarse for docs-only diffs');
});

describe('scrubPublish vs scrubReasons — the widths differ ON PURPOSE (#3015)', () => {
  const narrowedAway = [
    ['fenced code', '```js\nconst x = 1;\n```'],
    ['an ES import', 'import { scrubPublish } from "./secret-scrub.mjs"'],
    ['a repo-relative source path', 'we:scripts/conveyor/learnings-drop.mjs is the append seam'],
    ['the repo name itself', 'this lives in web-everything, not frontier ui'],
    ['an absolute POSIX path', 'the file /etc/nginx/nginx.conf was read'],
    ['a home-relative path', 'it lives under ~/workspace/webeverything/scripts'],
    ['a bare 40-char hex token', 'value was 0722238c375844a363ea7c611eb82b381a64998b'],
  ];
  it.each(narrowedAway)('the append seam rejects %s; the publish seam deliberately does not', (_label, value) => {
    expect(scrubReasons(value).length).toBeGreaterThan(0);
    expect(scrubPublish(value)).toEqual([]);
  });

  it('both seams still reject a real credential — the narrowing never crosses that line', () => {
    for (const v of [SYNTHETIC_MARKER, ghTokenSynthetic(), awsSynthetic()]) {
      expect(scrubReasons(v).length).toBeGreaterThan(0);
      expect(scrubPublish(v).length).toBeGreaterThan(0);
    }
  });
});

describe('the entropy calibration is part of the contract (measured against the committed corpus)', () => {
  it('the corpus\'s most-random 40-char run stays under the blob threshold, with margin', () => {
    // The highest-entropy ≥40-char run in the 3,319-file corpus, measured: 4.55 bits/char. Threshold 4.8.
    const worst = '/backlog/3051-benchmark-which-reviewer-prompt-formulation-actually-fin';
    expect(shannonEntropy(worst)).toBeLessThan(4.8);
    expect(scrubPublish(worst)).toEqual([]);
  });
  it('a random base64 secret is caught by the BLOB rule alone — the threshold is load-bearing', () => {
    // This fixture is deliberately slash-segmented so no segment reaches the opaque-token rule's 20-char
    // minimum. Without it the two rules mask each other: a slash-free blob is caught by BOTH, so loosening
    // the blob threshold would leave every test green while the rule silently stopped working.
    const blob = 'n5FQ8vZ2xK7dW1j/T6bR3yG9pC0mS4h/L8uA5eN2qX7zV1o/B6iD3kY9fJ4wP0tM8rH';
    for (const seg of blob.split('/')) expect(isOpaquePublishToken(seg)).toBe(false);
    expect(shannonEntropy(blob)).toBeGreaterThanOrEqual(4.8);
    expect(scrubPublish(blob)).toEqual(['long opaque blob (≥40 chars, secret-level entropy)']);
  });
  it('the corpus\'s least-pronounceable long identifier stays under the token threshold', () => {
    // Measured minimum vowel ratio among ≥20-char corpus identifiers: 0.222 (`REGISTRY_SCRIPT_TYPE`).
    // Threshold 0.20 — the margin is what keeps a future identifier from reddening check:standards.
    expect(isOpaquePublishToken('REGISTRY_SCRIPT_TYPE')).toBe(false);
    expect(isOpaquePublishToken('pullRefreshThresholdPx')).toBe(false);
    expect(isOpaquePublishToken('CustomScriptTypeRegistry')).toBe(false);
  });
  it('pure hex is EXEMPT from the opaque-token rule — a git SHA and a hex token look identical', () => {
    expect(isOpaquePublishToken('0722238c375844a363ea7c611eb82b381a64998b')).toBe(false);
    // ...and the append seam still catches it (its "≥20 hex chars" rule), which is why the two seams are
    // separate functions rather than one with a flag.
    expect(scrubReasons('0722238c375844a363ea7c611eb82b381a64998b').join(' ')).toMatch(/hex/i);
  });

  // #3015 review F1 (CRITICAL) — the two fixtures above pin far-side boundaries (4.55 well under 4.8; the
  // pronounceable identifiers well over 0.20), not the CONSTANTS themselves. A threshold could be loosened
  // by a full point (BLOB_ENTROPY_MIN 4.8 → 5.5, TOKEN_VOWEL_MAX 0.20 → 0.05) and every existing test above
  // would stay green. These two fixtures sit INSIDE the real margin, in the direction that catches a
  // loosened threshold, so a future author can't turn the gate off by two digits without reddening here.
  it('a blob just inside the calibrated margin is still caught — pins the constant, not a distant fixture', () => {
    // Entropy 4.853055907333274 bits/char (computed with this file's own shannonEntropy — verified, not
    // guessed), inside the requested ~4.83-4.88 window and just above BLOB_ENTROPY_MIN (4.8). Chosen so it
    // does NOT independently trip the opaque-token rule (see the assertion below) — otherwise raising
    // BLOB_ENTROPY_MIN alone (e.g. to 5.5) wouldn't redden this test, because the token rule would still
    // catch the same string and mask the miss.
    const nearThreshold = 'EaWUkzyI2EDhCuWmaPKCB9RrTZsSadbq2vnjpjpn';
    expect(shannonEntropy(nearThreshold)).toBeGreaterThan(4.83);
    expect(shannonEntropy(nearThreshold)).toBeLessThan(4.88);
    expect(isOpaquePublishToken(nearThreshold)).toBe(false); // isolates the blob rule as the sole catcher
    expect(scrubPublish(`the value looked like ${nearThreshold} in the log`))
      .toEqual(['long opaque blob (≥40 chars, secret-level entropy)']);
  });
  it('a low-but-nonzero-vowel opaque token is still caught — pins the ceiling, not just the ratio-0 shape', () => {
    // 2 vowels over 11 alphabetic chars (the other 11 chars are digits) = 0.1818 vowel ratio — inside the
    // margin under TOKEN_VOWEL_MAX (0.20), unlike every OTHER positive fixture in this file, which sits at
    // vowel ratio exactly 0 and pins nothing about the actual ceiling.
    const lowVowel = 'XG6o6V1Tq753257UJY5cq1';
    expect(isOpaquePublishToken(lowVowel)).toBe(true);
    expect(scrubPublish(`the value looked like ${lowVowel} in the log`))
      .toEqual(['opaque token (unpronounceable ≥20-char key/secret)']);
  });
});

describe('the `/` in publishSegments\' split regex is load-bearing (#3015 review F5)', () => {
  it('an opaque token embedded in a URL path is detected', () => {
    // `value.split(/[\s/]+/)` — the `/` splits a URL path into segments, so a secret glued onto the end of
    // a route (`https://api.example.com/v1/<token>`, no surrounding whitespace) still isolates to its own
    // segment. Without the `/` in the split, this whole string is one token, which fails
    // isOpaquePublishToken's `^[A-Za-z0-9+=_]+$` charset check (the `:`, `.`, `/` disqualify it) and the
    // secret goes undetected — exactly the mutation this test pins against.
    const url = 'https://api.example.com/v1/Xk7Qz9Rw4Tn2Bv6Hy8Jm3Fd5Gs1Lp0Cw';
    expect(scrubPublish(url)).toEqual(['opaque token (unpronounceable ≥20-char key/secret)']);
  });
});

// OPS-BROKER-V1.S0.1: pure fixtures, assembled without reading checkout or host state.
const mailbox = (local, domain) => [local, domain].join(String.fromCharCode(64));
const labeledSample = () => ['token: ', 'hunter2', 'Trombone'].join('');
const opaqueSample = () => ['Xk7Qz9Rw4Tn2Bv6H', 'y8Jm3Fd5Gs1Lp0Cw'].join('');
const blobSample = () => ['n5FQ8vZ2xK7dW1j', 'T6bR3yG9pC0mS4h', 'L8uA5eN2qX7zV1o', 'B6iD3kY9fJ4wP0tM8rH'].join('/');
const jwtSample = () => ['ey', 'J', 'A'.repeat(10), '.', 'B'.repeat(10), '.', 'C'.repeat(6)].join('');
const publishSamples = () => [
  pemBlock().split('\n')[0].slice(0, -5),
  SYNTHETIC_MARKER,
  ghTokenSynthetic(),
  ['github', '_pat_', 'A'.repeat(40)].join(''),
  slackSynthetic(),
  awsSynthetic(),
  ['AI', 'za', 'A'.repeat(30)].join(''),
  jwtSample(),
  ['https://admin:', 'hunter2', 'Trombone', String.fromCharCode(64)].join(''),
  labeledSample(),
  blobSample(),
  opaqueSample(),
  mailbox('real.person', 'example.org'),
  '8.8.8.8',
  '2001:0db8:85a3:0000:8a2e',
];
const repeatedSampleText = (sample, category) => category === 11
  ? '😀 /`' + sample + '` ; /`' + sample + '`'
  : '😀 ' + sample + ' ; ' + sample;

const expectedPublishTable = [
  { name: 'pem', class: 'secrets', kind: 'regex', reason: 'PEM key/cert block', category: 0, expand: 'pem-block' },
  { name: 'api-key-sk', class: 'secrets', kind: 'regex', reason: 'api-key-shaped token (sk-/pk-/rk-)', category: 1,
    join: { prefixes: ['sk-', 'pk-', 'rk-'], charClass: '[A-Za-z0-9]' } },
  { name: 'github-token', class: 'secrets', kind: 'regex', reason: 'GitHub token (ghp_/gho_/…)', category: 2,
    join: { prefixes: ['ghp_', 'gho_', 'ghs_', 'ghr_', 'ghu_'], charClass: '[A-Za-z0-9]' } },
  { name: 'github-pat', class: 'secrets', kind: 'regex', reason: 'GitHub fine-grained PAT (github_pat_…)', category: 3,
    join: { prefixes: ['github_pat_'], charClass: '[A-Za-z0-9_]' } },
  { name: 'slack-token', class: 'secrets', kind: 'regex', reason: 'Slack token (xox…)', category: 4,
    join: { prefixes: ['xoxb-', 'xoxa-', 'xoxp-', 'xoxr-', 'xoxs-'], charClass: '[A-Za-z0-9-]' } },
  { name: 'aws-key-id', class: 'secrets', kind: 'regex', reason: 'AWS access key id (AKIA…)', category: 5,
    join: { prefixes: ['AKIA'], charClass: '[0-9A-Z]' } },
  { name: 'google-api-key', class: 'secrets', kind: 'regex', reason: 'Google API key (AIza…)', category: 6,
    join: { prefixes: ['AIza'], charClass: '[0-9A-Za-z_-]' } },
  { name: 'jwt', class: 'secrets', kind: 'regex', reason: 'JWT (eyJ….….…)', category: 7,
    join: { prefixes: ['eyJ'], charClass: '[A-Za-z0-9_.-]' } },
  { name: 'url-inline-cred', class: 'secrets', kind: 'regex', reason: 'URL with inline credentials (user:pass@host)', category: 8 },
  { name: 'cred-label', class: 'secrets', kind: 'labeled', reason: 'inline credential (secret-shaped value)', category: 9 },
  { name: 'opaque-blob', class: 'secrets', kind: 'entropy-run', reason: 'long opaque blob (≥40 chars, secret-level entropy)', category: 10 },
  { name: 'opaque-token', class: 'secrets', kind: 'segment', reason: 'opaque token (unpronounceable ≥20-char key/secret)', category: 11 },
  { name: 'email', class: 'operator-identity', kind: 'filtered', reason: 'email address (personal mailbox)', category: 12 },
  { name: 'ipv4', class: 'operator-identity', kind: 'filtered', reason: 'IPv4 address (public)', category: 13 },
  { name: 'ipv6', class: 'operator-identity', kind: 'regex', reason: 'IPv6 address', category: 14 },
];

const boundaryCases = [
  ['seven-character label', ['token: ', 'hunter', '2'].join(''), []],
  ['eight-character label', ['token: ', 'hunter', '22'].join(''), [9]],
  ['one-class label', ['token: ', 'a'.repeat(8)].join(''), []],
  ['one-character local', mailbox('a', 'example.org'), []],
  ['one-character domain label', mailbox('real.person', 'b.org'), []],
  ['double-dot domain', mailbox('real.person', 'example..org'), []],
  ...['git', 'noreply', 'no-reply', 'postmaster', 'hostmaster', 'webmaster', 'mailer-daemon', 'abuse']
    .flatMap((local) => [local, local.toUpperCase()].map((part) => [`service ${part}`, mailbox(part, 'example.org'), []])),
  ['public lower 172 boundary', '172.15.0.1', [13]],
  ['private lower 172 boundary', [172, 16, 0, 1].join('.'), []],
  ['private upper 172 boundary', [172, 31, 0, 1].join('.'), []],
  ['public upper 172 boundary', '172.32.0.1', [13]],
  ['invalid octet', '8.8.8.256', []],
  ...['127.0.0.1', [10, 0, 0, 1].join('.'), '0.1.2.3', '255.1.2.3', [192, 168, 1, 1].join('.'), [169, 254, 1, 1].join('.')]
    .map((ip) => ['private or reserved address', ip, []]),
  ['hex SHA', ['0722238c375844a363ea', '7c611eb82b381a64998b'].join(''), []],
  ['pronounceable identifier', 'CustomScriptTypeRegistry', []],
];

const spanFixtures = () => [
  ['token: short ' + labeledSample(), [{ pattern: 'cred-label', class: 'secrets', start: 13, end: 35 }]],
  [[10, 0, 0, 1].join('.') + ' and 8.8.8.8', [{ pattern: 'ipv4', class: 'operator-identity', start: 13, end: 20 }]],
  [mailbox('git', 'github.com') + ' and ' + mailbox('real.person', 'example.org'),
    [{ pattern: 'email', class: 'operator-identity', start: 19, end: 42 }]],
  ['😀 ' + ['gh', 'p_', 'A'.repeat(36)].join(''),
    [{ pattern: 'github-token', class: 'secrets', start: 3, end: 43 }]],
];

describe('publish match API (OPS-BROKER-V1.S0.1)', () => {
  it('T1 exports the exact 15-entry publish metadata table, including absent keys', () => {
    expect(scrub.PUBLISH_PATTERN_TABLE).toStrictEqual(expectedPublishTable);
  });

  it('T2 keeps prefix reasons in detector order, excluding append-only base64 and hex', () => {
    expect(scrub.PUBLISH_PATTERN_TABLE.slice(0, 8).map((entry) => entry.reason)).toEqual(
      scrub.SECRET_PATTERNS.filter(([, reason]) => !reason.startsWith('long base64') && !reason.startsWith('long hex'))
        .map(([, reason]) => reason),
    );
  });

  it('findPublishMatches returns ordered half-open UTF-16 spans (T3)', () => {
    for (const [text, expected] of spanFixtures()) expect(scrub.findPublishMatches(text)).toStrictEqual(expected);
    const overlap = ['gh', 'p_', opaqueSample(), '/', blobSample()].join('');
    const text = '8.8.8.8 ' + overlap;
    expect(scrub.findPublishMatches(text)).toStrictEqual([
      { pattern: 'ipv4', class: 'operator-identity', start: 0, end: 7 },
      { pattern: 'opaque-blob', class: 'secrets', start: 8, end: text.length },
      { pattern: 'github-token', class: 'secrets', start: 8, end: 8 + 4 + opaqueSample().length },
      { pattern: 'opaque-token', class: 'secrets', start: 8, end: 8 + 4 + opaqueSample().length },
    ]);
  });

  it('T4 joins describe the regex suffixes, including the JWT dot exception', () => {
    const joins = scrub.PUBLISH_PATTERN_TABLE.filter((entry) => entry.join);
    expect(joins).toHaveLength(7);
    for (const entry of joins) {
      const regex = scrub.SECRET_PATTERNS.find(([, reason]) => reason === entry.reason)[0];
      if (entry.name === 'jwt') {
        expect(entry.join.charClass).toBe('[A-Za-z0-9_.-]');
        expect(regex.source).toContain('[A-Za-z0-9_-]{');
        expect(regex.test(['ey', 'J', 'A'.repeat(10), '.', 'B'.repeat(20)].join(''))).toBe(false);
      } else {
        expect(regex.source).toContain(entry.join.charClass + '{');
      }
      for (const prefix of entry.join.prefixes) {
        const body = entry.name === 'jwt' ? ['A'.repeat(10), 'B'.repeat(10), 'C'.repeat(6)].join('.') : 'A'.repeat(40);
        expect(regex.test(prefix + body), entry.name).toBe(true);
      }
    }
  });

  it('T5 returns every repeat in all 15 families and preserves trimmed segment offsets', () => {
    const samples = publishSamples();
    expect(samples).toHaveLength(15);
    for (const [category, sample] of samples.entries()) {
      const entry = expectedPublishTable[category];
      const text = repeatedSampleText(sample, category);
      const hits = scrub.findPublishMatches(text).filter((span) => span.pattern === entry.name);
      const first = text.indexOf(sample), second = text.indexOf(sample, first + sample.length);
      expect(hits, entry.name).toStrictEqual([first, second].map((start) => ({
        pattern: entry.name, class: entry.class, start, end: start + sample.length,
      })));
      for (const hit of hits) expect(text.slice(hit.start, hit.end), entry.name).toBe(sample);
    }
  });

  it('T6 is repeatable, interleavable and isolated from exported regex lastIndex', () => {
    const text = labeledSample();
    const regexes = [scrub.CRED_LABEL, ...scrub.SECRET_PATTERNS.map(([re]) => re), ...scrub.PII_PATTERNS.map(([re]) => re)];
    const saved = regexes.map((re) => re.lastIndex);
    try {
      expect(scrub.CRED_LABEL.lastIndex).toBe(0);
      const expected = scrub.findPublishMatches(text);
      expect(expected).toStrictEqual([{ pattern: 'cred-label', class: 'secrets', start: 0, end: text.length }]);
      for (let i = 0; i < 3; i++) {
        scrub.findPublishMatches(publishSamples().join(' ; '));
        expect(scrub.findPublishMatches(text)).toStrictEqual(expected);
      }
      for (const re of regexes) re.lastIndex = 50;
      expect(scrub.findPublishMatches(text)).toStrictEqual(expected);
      expect(regexes.map((re) => re.lastIndex)).toEqual(regexes.map(() => 50));
      scrub.CRED_LABEL.lastIndex = 0;
      expect(scrub.CRED_LABEL.test(text)).toBe(true);
      const advanced = scrub.CRED_LABEL.lastIndex;
      expect(advanced).toBeGreaterThan(0);
      expect(scrub.findPublishMatches(text)).toStrictEqual(expected);
      expect(scrub.CRED_LABEL.lastIndex).toBe(advanced);
    } finally {
      regexes.forEach((re, index) => { re.lastIndex = saved[index]; });
    }
  });

  it('T7 freezes every metadata layer and returns fresh arrays and span objects', () => {
    const table = scrub.PUBLISH_PATTERN_TABLE;
    expect(() => { table.push({}); }).toThrow(TypeError);
    expect(() => { table[0].name = 'changed'; }).toThrow(TypeError);
    expect(() => { table[1].join.charClass = '.'; }).toThrow(TypeError);
    expect(() => { table[1].join.prefixes.push('changed'); }).toThrow(TypeError);
    for (const entry of table) {
      expect(Object.isFrozen(entry)).toBe(true);
      expect(Object.values(entry).some((value) => value instanceof RegExp)).toBe(false);
      if (entry.join) {
        expect(Object.isFrozen(entry.join)).toBe(true);
        expect(Object.isFrozen(entry.join.prefixes)).toBe(true);
      }
    }
    const text = labeledSample(), expected = scrub.findPublishMatches(text);
    const changed = scrub.findPublishMatches(text);
    changed[0].start = 999;
    changed.push({});
    expect(scrub.findPublishMatches(text)).toStrictEqual(expected);
    const clean = scrub.findPublishMatches('clean');
    clean.push({});
    expect(scrub.findPublishMatches('clean')).toEqual([]);
  });

  it('T8 matches pristine category-ordered publish reasons for existing fixtures and refuses non-strings', () => {
    const samples = publishSamples();
    const fixtures = [
      '', ...samples, ...spanFixtures().map(([text]) => text),
      ...samples.map(repeatedSampleText),
      ...boundaryCases.map(([, text]) => text),
      `we saw ${SYNTHETIC_MARKER} in the log`, pemBlock(), `rotate ${ghTokenSynthetic()} now`,
      ['github', '_pat_', 'S', 'YNTHETIC00_', 'a'.repeat(50)].join(''),
      `${awsSynthetic()} was in the env`, ['AI', 'za', 'S', 'yNOTREALsynthetic', '0'.repeat(19)].join(''),
      ['Authorization: Bearer ey', 'JhbGciOiJIUzI1NiJ9.', 'ey', 'JzdWIiOiJTWU5USEVUSUMifQ.', 'c3ludGhldGlj'].join(''),
      ['psql postgres://admin:', 'hunter2', 'Trombone', String.fromCharCode(64), 'db.internal/app'].join(''),
      ['set password: ', 'hunter2', 'Trombone in the env'].join(''),
      ['api_key=', 'Synthetic0', 'Value1Here2'].join(''),
      'the value was ' + opaqueSample(), 'blob ' + blobSample().replaceAll('/', '') + '=',
      'reach out to ' + mailbox('jordan.smith', 'example.com') + ' if the run fails',
      'the staging bridge was reachable at 203.0.113.42 all afternoon',
      'the fallback route pointed at 2001:0db8:85a3:0000:0000:8a2e:0370:7334',
      'The funnel is we:scripts/backlog.mjs `writeBacklogMd` (line 96), mirrored in we:scripts/backlog-guard.mjs.',
      'Corroborated by we:scripts/lib/secret-scrub.mjs:120 and we:docs/agent/platform-decisions.md#deterministic-core-thin-judgment.',
      'Call `scrubPublish(content)` before `writeBacklogMdUnguarded(...)` and `die()` on any hit.',
      'Example:\n```js\nconst reasons = scrubPublish(content);\nif (reasons.length) die(reasons.join("; "));\n```',
      'The card renders at /backlog/3015-move-the-learnings-secret-scrub and links /api/backlog.',
      ['Run it in a lane clone (', '~', '/workspace/.lanes/web-everything/lane-N); hooks live in ', '~', '/.claude/settings.json.'].join(''),
      'Landed as ' + boundaryCases.find(([label]) => label === 'hex SHA')[1] + ' on main.',
      'session 43c091c2-3478-4489-a078-8bb6c34d20bb dropped the entry',
      'a UTF-16-code-unit offset, JS-first-vs-CSS-first, branch-vs-branch',
      'we:plugs/webregistries/CustomElementRegistry and we:blocks/renderers/component/declarativeComponent',
      'The REGISTRY_SCRIPT_TYPE constant and pullRefreshThresholdPx knob.',
      'the worker forwards frames to 127.0.0.1:<port>/bridge on the host',
      'origin is `' + mailbox('git', 'github.com') + ':web-everything/web-everything.git`; the vector sets the email field to ' + mailbox('a', 'b.com'),
      'the lane gate is too coarse for docs-only diffs', '```js\nconst x = 1;\n```',
      'import { scrubPublish } from "./secret-scrub.mjs"',
      'we:scripts/conveyor/learnings-drop.mjs is the append seam', 'this lives in web-everything, not frontier ui',
      'the file /etc/nginx/nginx.conf was read', ['it lives under ', '~', '/workspace/webeverything/scripts'].join(''),
      'value was ' + boundaryCases.find(([label]) => label === 'hex SHA')[1],
      '/backlog/3051-benchmark-which-reviewer-prompt-formulation-actually-fin',
      'REGISTRY_SCRIPT_TYPE', 'pullRefreshThresholdPx', 'CustomScriptTypeRegistry',
      'the value looked like ' + ['EaWUkzyI2EDhCuWmaPKCB', '9RrTZsSadbq2vnjpjpn'].join('') + ' in the log',
      'the value looked like ' + ['XG6o6V1Tq75', '3257UJY5cq1'].join('') + ' in the log',
      'https://api.example.com/v1/' + opaqueSample(),
    ];
    for (const text of fixtures) {
      expect(scrub.CRED_LABEL.lastIndex).toBe(0);
      const hits = new Set(scrub.findPublishMatches(text).map((span) => span.pattern));
      const reasons = scrub.PUBLISH_PATTERN_TABLE.filter((entry) => hits.has(entry.name)).map((entry) => entry.reason);
      expect(reasons).toStrictEqual(scrubPublish(text));
    }
    for (const value of [undefined, null, 42, {}, []]) {
      expect(scrub.findPublishMatches(value)).toBeNull();
      expect(scrubPublish(value)).toEqual(['not a string']);
    }
    for (const [, text, categories] of boundaryCases) {
      expect(scrub.findPublishMatches(text).map((span) => span.pattern)).toEqual(categories.map((n) => expectedPublishTable[n].name));
    }
  });

  it('T9 pins label, email and IPv4 exemptions and boundaries before helper extraction', () => {
    for (const [label, text, categories] of boundaryCases) {
      expect(scrubPublish(text), label).toEqual(categories.map((n) => expectedPublishTable[n].reason));
    }
  });
});

describe('address and key shapes: speed and reach', () => {
  const URL_REASON = 'URL with inline credentials (user:pass@host)';
  const login = (scheme) => [`${scheme}://admin`, ['hunter2', 'Trombone', '@db.internal/app'].join('')].join(':');
  const patterns = (text) => scrub.introducedCredentials(text).map((hit) => hit.pattern);

  it('reads 160 kB of letters and dots in under two seconds', () => {
    const text = 'a.'.repeat(80_000);
    const started = Date.now();
    expect(scrubPublish(text)).toEqual([]);
    expect(scrub.introducedCredentials(text)).toEqual([]);
    expect(Date.now() - started).toBeLessThan(2000);
  }, 200_000);

  it('reads a long run of colons after a scheme in under two seconds', () => {
    const text = 'x://' + 'z:'.repeat(80_000);
    const started = Date.now();
    expect(scrubPublish(text)).toEqual([]);
    expect(Date.now() - started).toBeLessThan(2000);
  }, 200_000);

  it('finds a login whatever the case of the scheme', () => {
    for (const scheme of ['HTTPS', 'Postgres']) {
      expect(scrubPublish(login(scheme)), scheme).toContain(URL_REASON);
      expect(patterns(login(scheme)), scheme).toEqual(['url-inline-cred']);
    }
  });

  it('still finds a login after a scheme run longer than the bound', () => {
    expect(scrubPublish(login('x'.repeat(600)))).toContain(URL_REASON);
    expect(patterns(login('x'.repeat(600)))).toEqual(['url-inline-cred']);
  });

  const word = ['hunter', '2Trombone'].join('');
  const filler = 'a'.repeat(17_000);
  it('compares an unterminated key block beyond the former fallback limit', () => {
    const header = ['-----', 'BEGIN PRIV', 'ATE KEY-----'].join('');
    const prefix = `${header}\n${('Ab1+'.repeat(16) + '\n').repeat(200)}`;
    const baseline = `${prefix}${'Cd2/'.repeat(16)}\n`;
    expect(scrub.introducedCredentials(baseline, baseline)).toEqual([]);
    expect(scrub.introducedCredentials(`${prefix}${'Ef3/'.repeat(16)}\n`, baseline))
      .toEqual([{ pattern: 'pem', line: 1 }]);
  });

  it('compares a key block up to its end, however long it is', () => {
    const block = (last) => [['-----', 'BEGIN PRIV', 'ATE KEY-----'].join(''), ...Array.from({ length: 200 }, () => 'Ab1+'.repeat(16)), last.repeat(16), ['-----', 'END PRIV', 'ATE KEY-----'].join('')].join('\n');
    expect(scrub.introducedCredentials(block('Cd2/'), block('Cd2/'))).toEqual([]);
    expect(scrub.introducedCredentials(block('Ef3/'), block('Cd2/'))).toEqual([{ pattern: 'pem', line: 1 }]);
  });
  it.each([
    ['a template expression', (tail) => ['postgres://app', `\${ '${filler}' || '${tail}' }@db.internal/x`].join(':')],
    ['a login with an early at sign', (tail) => ['postgres://app', `pw@${filler}${tail}@db.internal/x`].join(':')],
    ['an expression it cannot read', (tail) => ['postgres://app', `\${ a/b } ${filler} ${tail}@db.internal/x`].join(':')],
  ])('compares all that is left uncertain after the read limit: %s', (_, make) => {
    expect(scrub.introducedCredentials(make(`${word}x`), make(word))).toEqual([{ pattern: 'url-inline-cred', line: 1 }]);
    expect(scrub.introducedCredentials(make(word), make(word))).toEqual([]);
  });

  it('reads many uncertain addresses with a long rest in under five seconds', () => {
    const text = `${['x://u', '${a/b}@h\n'].join(':').repeat(2_000)}${'z\n'.repeat(500_000)}`;
    const started = Date.now();
    expect(scrub.introducedCredentials(text, text)).toEqual([]);
    expect(Date.now() - started).toBeLessThan(5000);
  }, 200_000);

  it('does not take a long run with no at sign for a login', () => {
    expect(scrub.introducedCredentials(`see https://${filler}${filler}`)).toEqual([]);
  });

  it('numbers the lines of many hits late in a long file in under five seconds', () => {
    const line = `key = ${['gh', 'p_', 'a1B2'.repeat(9)].join('')}\n`;
    const text = '\n'.repeat(1_000_000) + line.repeat(2_000);
    const started = Date.now();
    const hits = scrub.introducedCredentials(text);
    expect(Date.now() - started).toBeLessThan(5000);
    expect([hits.length, hits[0].line, hits.at(-1).line]).toEqual([2000, 1_000_001, 1_002_000]);
  }, 200_000);

  it('finds an npm token with the other key shapes', () => {
    const token = ['npm', '_', 'a1B2'.repeat(9)].join('');
    expect(scrubPublish(`registry ${token}`)).toContain('api-key-shaped token (sk-/pk-/rk-)');
    expect(patterns(`const k = '${token}';`)).toContain('api-key-sk');
    expect(patterns(['npm', '_', 'a'.repeat(35)].join(''))).toEqual([]);
    expect(patterns('npm_config_cache and npm_package_version')).toEqual([]);
  });

  it('gives the same mailbox spans for a local part that starts in punctuation or follows another address', () => {
    const first = mailbox('real.person', 'example.org');
    const text = `..${first}.x${mailbox('', 'example.org')} é.${first}`;
    const spans = scrub.findPublishMatches(text).filter((span) => span.pattern === 'email');
    expect(spans.map(({ start, end }) => text.slice(start, end)))
      .toEqual([first, mailbox('.x', 'example.org'), first]);
  });
});
