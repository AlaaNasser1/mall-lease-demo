// The two actions of the screen on Fusion, step by step. No screen code and no address here: the caller gives `api`, so it works the same in another front end and in the tests.
//   api.read()            the live rows of the query, as fromRows returns them
//   api.send(step, body)  hold, upload, load, import or approve: returns { id }
//   api.status(id)        returns { status } of a request
//   tell(key, { state, id, status })   state: run, ok, bad
// A step that writes is never sent again by itself. When something is not as expected the run stops with { why }, and nothing after it is sent.
import { preview, canSend, holdPlan, approvals } from './rules.js?v=c3862a57';
import { csv, zip, CSV_NAME } from './fbdi.js?v=c3862a57';
import { ending } from './fusion.js?v=c3862a57';
import { isHeld } from './model.js?v=c3862a57';

const EVERY = 3000, LIMIT = 400, wait = (ms) => new Promise((r) => setTimeout(r, ms));          // a job is followed for 20 minutes
const stop = (why, more = {}) => Object.assign(new Error(why), { why, ...more });
export const base64 = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192)); return btoa(s); };
export const fileName = (at = new Date()) => { const two = (n) => String(n).padStart(2, '0'); return `FlaRevenueMiscPayments_${at.getFullYear()}${two(at.getMonth() + 1)}${two(at.getDate())}_${two(at.getHours())}${two(at.getMinutes())}${two(at.getSeconds())}.zip`; };

// Sends one step. No answer, or a broken one, means that nobody knows if Fusion took it: then a person has to look before it is sent again.
async function send({ api, tell }, key, step, body) {
  tell(key, { state: 'run' });
  try { const { id } = await api.send(step, body); tell(key, { state: 'run', id }); return id; }
  catch (e) { tell(key, { state: 'bad' }); throw stop(e.why === 'unreachable' || !e.why ? 'noanswer' : e.why, { key, text: e.text }); }
}
// Follows a job to its end. A lost answer about the status is only asked again.
async function follow({ api, tell, pause }, key, id, strict) {
  for (let n = 0, lost = 0; n < LIMIT; n++) {
    await pause(EVERY); let status;
    try { ({ status } = await api.status(id)); lost = 0; } catch (e) { if (e.why === 'ended' || ++lost >= 10) { tell(key, { state: 'bad', id }); throw stop(e.why === 'ended' ? 'ended' : 'lost', { key, id }); } continue; }
    const end = ending(status), bad = end === 'bad' || (strict && end === 'warn'); tell(key, { state: bad ? 'bad' : end ? 'ok' : 'run', id, status }); if (bad) throw stop('job', { key, id, status }); if (end) return;
  }
  tell(key, { state: 'bad', id }); throw stop('slow', { key, id });
}
// Reads the live rows until they show what the job did, three times at most. Before the first step one look is enough: tries = 1.
async function see({ api, tell, pause }, key, good, why, more, tries = 3) {
  tell(key, { state: 'run' }); let data, left;
  for (let n = 0; n < tries; n++) { if (n) await pause(EVERY); try { data = await api.read(); } catch (e) { if (e.why === 'ended' || n === tries - 1) { tell(key, { state: 'bad' }); throw stop(e.why === 'ended' ? 'ended' : 'unread', { key, ...more }); } continue; } left = good(data); if (!left.length) { tell(key, { state: 'ok' }); return data; } }
  tell(key, { state: 'bad' }); throw stop(why, { key, left, data, ...more });
}

const holdKey = (x) => `hold ${x.leaseId} ${x.due}`, approveKey = (x) => `approve ${x.leaseId} ${x.due}`;
export const convertSteps = (chosen, rows) => [{ key: 'start', name: 'start' }, ...holdPlan(chosen, rows).map((x) => ({ key: holdKey(x), name: 'hold', lease: x.lease, due: x.due })), ...(chosen.some((r) => r.state === 'hold') ? [{ key: 'held', name: 'held' }] : []), ...['upload', 'load', 'import', 'check'].map((k) => ({ key: k, name: k }))];
export const approveSteps = (groups) => [{ key: 'start', name: 'start' }, ...groups.map((x) => ({ key: approveKey(x), name: 'approve', lease: x.lease, due: x.due })), { key: 'check', name: 'check' }];

// Action 1: hold what is not held, then make the pound payments. chosen = the rows that the person saw and confirmed, typed = the manual rates.
export async function convert({ chosen, typed, api, tell, pause = wait, at = new Date() }) {
  const o = { api, tell, pause }, seen = (r) => [r.leaseId, r.due, r.amount, r.rate, r.pounds, r.template, r.arAccount, r.revAccount, r.taxCode, r.tax, r.state].join('|'), now = (data) => { const rows = preview(data, typed); return { rows, mine: chosen.map((c) => rows.find((r) => r.id === c.id)) }; };
  if (!chosen.length || !chosen.every(canSend)) throw stop('input');
  // the same payments, as Fusion has them at this moment: somebody else can have changed one since the page was read
  let data = await see(o, 'start', (d) => now(d).mine.map((r, i) => (!r || seen(r) !== seen(chosen[i])) && chosen[i].number).filter(Boolean), 'changed', {}, 1), { rows, mine } = now(data);
  const file = (list) => { try { return csv(list, data.bu.name); } catch (e) { tell('start', { state: 'bad' }); throw stop('file', { key: 'start', text: e.message }); } }; file(mine.map((r) => ({ ...r, state: 'ready' })));          // the file must be right before anything is held
  const holds = holdPlan(mine, rows);
  for (const x of holds) await follow(o, holdKey(x), await send(o, holdKey(x), 'hold', { leaseId: x.leaseId, due: x.due }));
  if (holds.length) { data = await see(o, 'held', (d) => now(d).mine.map((r, i) => (r?.state !== 'ready' || r.pounds !== chosen[i].pounds) && chosen[i].number).filter(Boolean), 'nothold'); mine = now(data).mine; }
  const documentId = await send(o, 'upload', 'upload', { name: fileName(at), content: base64(zip(CSV_NAME, file(mine), at)) }); tell('upload', { state: 'ok', id: documentId });
  const loadId = await send(o, 'load', 'load', { documentId }); await follow(o, 'load', loadId, true);
  const importId = await send(o, 'import', 'import', { loadId }); await follow(o, 'import', importId);
  // the job can succeed and still refuse a line, so only the live rows tell if every payment is there
  return see(o, 'check', (d) => now(d).mine.map((r, i) => !['made', 'done'].includes(r?.state) && chosen[i].number).filter(Boolean), 'missing', { id: importId });
}

// Action 2: approve the reviewed pound payments, export them to Receivables and start AutoInvoice. groups = the ones of approvals() that the person confirmed,
// typed = the manual rates, because a pound payment made at a far rate is only found with them.
export async function approve({ groups, typed, api, tell, pause = wait }) {
  const o = { api, tell, pause }, seen = (x) => [x.key, x.pounds, x.made.map((m) => m.id).sort(), x.inTheWay].join('|'), ids = new Set(groups.flatMap((x) => x.made.map((m) => m.id))), dollars = new Set(groups.flatMap((x) => x.dollars));
  if (!groups.length || groups.some((x) => x.inTheWay.length)) throw stop('input');
  await see(o, 'start', (d) => { const all = approvals(d, preview(d, typed)); return groups.filter((x) => { const y = all.find((g) => g.key === x.key); return !y || seen(y) !== seen(x); }).map((x) => x.lease); }, 'changed', {}, 1);
  for (const x of groups) await follow(o, approveKey(x), await send(o, approveKey(x), 'approve', { leaseId: x.leaseId, due: x.due }));
  // nobody knows yet if this job can also release a payment on hold, so the dollar payments are looked at again, and first
  const data = await see(o, 'check', (d) => d.made.filter((m) => ids.has(m.id) && !/^(APPROVED|PROCESSED)/.test(m.approval)).map((m) => m.number), 'notapproved').catch((e) => { throw e.data ? released(e.data) || e : e; });
  const bad = released(data); if (bad) { tell('check', { state: 'bad' }); throw bad; } return data;
  function released(d) { const left = [...dollars].filter((id) => { const x = d.dollars.find((i) => i.id === id); return !x || !isHeld(x); }); return left.length ? stop('released', { key: 'check', left: left.map((id) => d.dollars.find((i) => i.id === id)?.number || id), data: d }) : null; }
}
