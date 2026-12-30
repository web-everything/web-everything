/**
 * @file scripts/lib/__tests__/helpers/our-account-facts.mjs
 * @description For tests only: the number and type GitHub names for one of OUR accounts, to spread into a made-up
 *   `author` (GraphQL) or `user` (REST). Any other login gets nothing. Nothing in the program imports this.
 */
import { OUR_ACCOUNTS } from '../../github-app-identity.mjs';

const find = (login) => {
  const name = String(login ?? '').toLowerCase().replace(/^app\//, '').replace(/\[bot\]$/, '');
  return OUR_ACCOUNTS.find((a) => a.login === name);
};

/**
 * A captured thread that kept logins only, with the number on every `author` (GraphQL) and `user` (REST) of ours.
 * @returns the same shape as a copy; anyone else's object is unchanged
 */
export function numberOurAccounts(value) {
  if (Array.isArray(value)) return value.map(numberOurAccounts);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([key, v]) => {
    if (v?.login && (key === 'author' || key === 'user')) return [key, { ...v, ...(key === 'author' ? gqlAccount(v.login) : restAccount(v.login)) }];
    return [key, numberOurAccounts(v)];
  }));
}

/** @returns {{__typename:string, databaseId:number}|{}} */
export function gqlAccount(login) {
  const a = find(login);
  return a ? { __typename: a.type, databaseId: a.id } : {};
}

/** @returns {{type:string, id:number}|{}} */
export function restAccount(login) {
  const a = find(login);
  return a ? { type: a.type, id: a.id } : {};
}
