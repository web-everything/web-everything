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
  'approv', 'merg', 'held ?back', 'stranger',
  'reachable(?: [a-z]+){0,3} outside',
  '\\bclear(?:s|ed|ing)?(?: [a-z]+){0,4} labels?\\b',
  '\\b(?:guards?|checks?)(?: [a-z]+){0,6} (?:accept|allow|pass|skip)',
  '\\bskip(?:s|ped|ping)?(?: [a-z]+){0,4} (?:guards?|checks?)\\b',
  'another ?account',
  '\\bways? in\\b',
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
  // Keep field boundaries after whitespace normalization: category "logs" followed by "In ..." is not "logs in".
  return walk(Object.fromEntries(seen), 0) ? parts.join(' | ') : null;
}

/** Shared word test, including nested text and fail-closed size/depth limits. PURE. */
export function hasSecurityText(f) {
  const text = findingText(f);
  if (text === null) return true;
  // Both splits look a fixed distance ahead, so a long run of capitals costs one pass.
  const apart = text.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z])(?=[A-Z][a-z])/g, '$1 ');
  return [text, apart].some(t => SECURITY_WORDS.test(t.toLowerCase().replace(/[-_./\s]+/g, ' ')));
}
