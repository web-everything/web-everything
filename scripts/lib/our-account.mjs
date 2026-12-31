/**
 * @file scripts/lib/our-account.mjs
 * @description The one shared answer to "is this one of our accounts?", by the account GitHub names: its number and
 *   its type. The login plays no part here.
 *
 *   Accepted shapes: REST `user` (`{id, type}`) and GraphQL `author { __typename ... on Bot { databaseId }
 *   ... on User { databaseId } }`. Pure.
 */
import { OUR_ACCOUNTS } from './github-app-identity.mjs';

/**
 * The type and number a comment or account carries, or `null` when it carries neither (the `gh --json comments`
 * shape, login only). `user` is read before `author`, since some readers keep both.
 * @param {object|null|undefined} comment
 * @returns {{type:unknown, id:unknown}|null}
 */
export function accountFacts(comment) {
  for (const a of [comment?.user, comment?.author]) {
    if (!a || typeof a !== 'object') continue;
    const type = a.__typename ?? a.type;
    // A string `id` is GraphQL's node id, not the account number.
    const id = a.databaseId ?? (typeof a.id === 'number' ? a.id : undefined);
    if (type !== undefined || id !== undefined) return { type, id };
  }
  return null;
}

/**
 * Our account with exactly this type and number, or `null`. A missing or mismatched half is not ours.
 * @param {{type?:unknown, id?:unknown}|null} facts
 * @returns {{login:string, type:'Bot'|'User', id:number}|null}
 */
export function ourAccount(facts) {
  return OUR_ACCOUNTS.find((a) => a.type === facts?.type && a.id === facts?.id) ?? null;
}

/** The public wording for every start that is held back because of who opened the request. */
export const OWN_REQUESTS_ONLY = 'Reviews, red teams and repairs start only for requests from our own accounts.';

/** True, false, or `null` when the read does not say whether the request comes from a fork. */
function forkFact(request) {
  if (typeof request?.isCrossRepository === 'boolean') return request.isCrossRepository;
  const head = request?.head?.repo?.full_name;
  const base = request?.base?.repo?.full_name;
  if (typeof head !== 'string' || typeof base !== 'string' || !head || !base) return null;
  return head.toLowerCase() !== base.toLowerCase();
}

/**
 * Whose request is this? Read from the author's number and type and the head repository. Takes a REST pull object
 * (`user`, `head.repo`, `base.repo`) or a listed row (`author` with number and type, `isCrossRepository`).
 * A fact that is missing gives `unknown`: nothing starts, and the next pass reads again.
 * @param {object|null|undefined} request
 * @returns {'ours'|'not-ours'|'unknown'}
 */
export function requestOwner(request) {
  const fork = forkFact(request);
  if (fork === true) return 'not-ours';
  const facts = accountFacts(request);
  if (fork === null || typeof facts?.type !== 'string' || typeof facts.id !== 'number') return 'unknown';
  return ourAccount(facts) ? 'ours' : 'not-ours';
}
