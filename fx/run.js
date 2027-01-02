// The actions of the screen on Fusion, step by step. No screen code and no address here: the caller gives `api`, so it works the same in another front end and in the tests.
//   api.read()            the live rows of the query, as fromRows returns them
//   api.lines()           the lines that wait in AutoInvoice, as linesIn returns them
//   api.send(step, body)  hold, upload, load, import, approve, tax or invoice: returns { id }
//   api.status(id)        returns { status } of a request
//   tell(key, { state, id, status })   state: run, ok, bad
// A step that writes is never sent again by itself. When something is not as expected the run stops with { why }, and nothing after it is sent.
import { preview, canSend, holdPlan, approvals, itemOf, lineOf, numberOf, others } from './rules.js?v=a1fee6bd';
import { csv, zip, CSV_NAME } from './fbdi.js?v=a1fee6bd';
import { ending } from './fusion.js?v=a1fee6bd';
import { isHeld } from './model.js?v=a1fee6bd';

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
// Reads the live rows, or the lines of AutoInvoice, until they show what the job did, three times at most. Before the first step one look is enough: tries = 1.
async function see({ api, tell, pause }, key, good, why, more, tries = 3, from = 'read') {
  tell(key, { state: 'run' }); let data, left; const bad = (w, o) => { tell(key, { state: 'bad' }); throw stop(w, { key, ...o, ...more }); };
  for (let n = 0; n < tries; n++) {
    if (n) await pause(EVERY);
    try { data = await api[from](); } catch (e) { if (e.why === 'ended') bad('ended'); if (from === 'lines' && e.why === 'denied') bad(key === 'start' ? 'nolines' : 'denied', { text: e.text }); if (n === tries - 1) bad('unread'); continue; }
    left = good(data); if (!left.length) { tell(key, { state: 'ok' }); return data; }
  }
  bad(why, { left, ...(from === 'read' ? { data } : {}) });
}

const holdKey = (x) => `hold ${x.leaseId} ${x.due}`, approveKey = (x) => `approve ${x.leaseId} ${x.due}`;
export const convertSteps = (chosen, rows) => [{ key: 'start', name: 'start' }, ...holdPlan(chosen, rows).map((x) => ({ key: holdKey(x), name: 'hold', lease: x.lease, due: x.due })), ...(chosen.some((r) => r.state === 'hold') ? [{ key: 'held', name: 'held' }] : []), ...['upload', 'load', 'import', 'check'].map((k) => ({ key: k, name: k }))];
const LAST = ['lines', 'tax', 'invoice', 'made'], named = (k) => ({ key: k, name: k });
export const approveSteps = (groups) => [named('start'), ...groups.map((x) => ({ key: approveKey(x), name: 'approve', lease: x.lease, due: x.due })), ...['approved', ...LAST].map(named)];
export const finishSteps = () => ['start', ...LAST].map(named);
// A run that stopped at one of these steps left payments that are approved, and maybe not invoiced. finish() goes on from there.
export const isLast = (key) => LAST.includes(key);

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

// Action 2: approve the reviewed pound payments, export them to Receivables, write their tax code and make the invoices. groups = the ones of approvals() that the person confirmed,
// typed = the manual rates, because a pound payment made at a far rate is only found with them.
// Fusion drops the tax code of a pound payment on its way to AutoInvoice, so the export does not start AutoInvoice: the code is written on the lines first.
export async function approve({ groups, typed, api, tell, pause = wait }) {
  const o = { api, tell, pause }, seen = (x) => JSON.stringify([x.key, [...x.items].sort((a, b) => a.id.localeCompare(b.id)), x.inTheWay]), items = groups.flatMap((x) => x.items), ids = new Set(items.map((x) => x.id)), dollars = new Set(groups.flatMap((x) => x.dollars));
  if (!groups.length || groups.some((x) => x.inTheWay.length)) throw stop('input');
  // first of all: this account can read the lines of AutoInvoice, and nothing of another payment waits there on these days
  await see(o, 'start', (l) => others(l, [], groups.map((x) => x.due)), 'foreign', {}, 1, 'lines');
  await see(o, 'start', (d) => { const all = approvals(d, preview(d, typed)); return groups.filter((x) => { const y = all.find((g) => g.key === x.key); return !y || seen(y) !== seen(x); }).map((x) => x.lease); }, 'changed', {}, 1);
  for (const x of groups) await follow(o, approveKey(x), await send(o, approveKey(x), 'approve', { leaseId: x.leaseId, due: x.due }));
  // nobody knows yet if this job can also release a payment on hold, so the dollar payments are looked at again, before any invoice
  const data = await see(o, 'approved', (d) => d.made.filter((m) => ids.has(m.id) && !/^(APPROVED|PROCESSED)/.test(m.approval)).map((m) => m.number), 'notapproved').catch((e) => { throw e.data ? released(e.data) || e : e; });
  const bad = released(data); if (bad) { tell('approved', { state: 'bad' }); throw bad; }
  await invoice(o, items);
  function released(d) { const left = [...dollars].filter((id) => { const x = d.dollars.find((i) => i.id === id); return !x || !isHeld(x); }); return left.length ? stop('released', { key: 'approved', left: left.map((id) => d.dollars.find((i) => i.id === id)?.number || id), data: d }) : null; }
}

// Action 3: the rest of an approval that stopped on its way. items = itemOf of the payments that wait. Nothing is approved again.
export async function finish({ items, typed, api, tell, pause = wait }) {
  const o = { api, tell, pause }, same = JSON.stringify; if (!items.length) throw stop('input');
  const lines = await see(o, 'start', () => [], '', {}, 3, 'lines');
  await see(o, 'start', (d) => { const now = preview(d, typed, lines).filter((r) => r.waits).map((r) => same(itemOf(r))); return items.filter((x) => !now.includes(same(x))).map((x) => x.number); }, 'changed', {}, 1);
  await invoice(o, items);
}

// From the lines in AutoInvoice to the invoices. AutoInvoice starts only when every payment has its one line, every line has its tax code, and nothing else waits on the same days.
async function invoice(o, items) {
  const { api, tell } = o, left = (list, wrong) => items.filter((x) => wrong(lineOf(list, x), x)).map((x) => x.number), coded = (l, x) => !x.code || l.code === x.code;
  const list = await see(o, 'lines', (l) => left(l, (y) => !y), 'noline', {}, 5, 'lines'); tell('tax', { state: 'run' });
  for (const x of items) {
    const l = lineOf(list, x); if (coded(l, x)) continue;          // no code to write, or it is there already
    // a lost answer does not stop the run here: the lines are read again below, and they tell if the code is there
    try { await api.send('tax', { line: l.id, code: x.code }); } catch (e) { if (e.why && e.why !== 'unreachable') { tell('tax', { state: 'bad' }); throw stop(e.why, { key: 'tax', left: [x.number], text: e.text }); } }
  }
  const ready = await see(o, 'tax', (l) => left(l, (y, x) => !y || !coded(y, x)), 'nocode', {}, 3, 'lines'), days = [...new Set(items.map((x) => lineOf(ready, x).date))].sort(), more = others(ready, items, days);
  if (more.length) { tell('invoice', { state: 'bad' }); throw stop('foreign', { key: 'invoice', left: more }); }
  for (const date of days) await follow(o, 'invoice', await send(o, 'invoice', 'invoice', { date }));
  // this job ends well also when it refuses a line, and a refused line stays there
  await see(o, 'made', (l) => items.filter((x) => l.some((y) => numberOf(y) === x.number)).map((x) => x.number), 'uninvoiced', {}, 3, 'lines');
}
