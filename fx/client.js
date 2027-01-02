// The only file of this screen that talks to its server. The sign-in is a ticket that ends after four hours; no password is kept in the page.
// The ticket stays in the browser (localStorage), so the page opens with live data when it is opened again. A page inside another one may have no storage: then it stays in memory only.
import { API } from './config.js?v=a1fee6bd';

export const store = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* no storage here */ } } };
const KEY = 'fx-ticket', SPARE = 10 * 60000; let mine = null;          // a ticket with less than ten minutes left is not used, because a run must not end in the middle
const fail = (why, text) => Object.assign(new Error(why), { why, text });
export const signedIn = () => { if (!mine) try { mine = JSON.parse(store.get(KEY)); } catch { mine = null; } if (mine && !(mine.until - Date.now() > SPARE)) signOut(); return mine; };
export function signOut() { mine = null; store.set(KEY, null); }

async function ask(path, body, ticket = mine?.ticket) {
  let r, a; try { r = await fetch(API + '/api/fx/' + path, { method: body ? 'POST' : 'GET', cache: 'no-store', headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(ticket ? { Authorization: 'Bearer ' + ticket } : {}) }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(60000) }); a = await r.json(); } catch { throw fail('unreachable'); }
  if (!r.ok) throw fail(a?.why || 'fault', a?.text); return a;
}
export async function signIn(user, password) { const { data, ...t } = await ask('login', { user, password }, ''); mine = t; store.set(KEY, JSON.stringify(t)); return data; }
export async function leave() { const t = mine?.ticket; signOut(); if (!API && t) await ask('logout', {}, t).catch(() => {}); }
export const api = { read: () => ask('data'), lines: () => ask('lines'), send: (step, body) => ask(step, body), status: (id) => ask('status?id=' + encodeURIComponent(id)) };
