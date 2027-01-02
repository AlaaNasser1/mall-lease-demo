// The screen: it shows the preview, takes a rate typed by hand, asks for a clear yes, and shows each step of a run on Fusion. The rules are in rules.js, the steps in run.js, and the server is behind client.js.
import { T } from './strings.js?v=a1fee6bd';
import * as R from './rules.js?v=a1fee6bd';
import * as Run from './run.js?v=a1fee6bd';
import { csv, zip, CSV_NAME } from './fbdi.js?v=a1fee6bd';
import { api, leave, signedIn, signIn, signOut, store } from './client.js?v=a1fee6bd';
import { kind } from './model.js?v=a1fee6bd';

const $ = (id) => document.getElementById(id), h = (tag, props = {}, ...kids) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(props)) { if (v == null || v === false) continue; if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'class') e.className = v; else e.setAttribute(k, v === true ? '' : v); } e.append(...kids.flat().filter((x) => x != null && x !== false && x !== '')); return e; };
const ltr = (s) => h('bdi', { dir: 'ltr' }, String(s)), money = (n) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }), rateText = (n) => n.toLocaleString('en-US', { maximumFractionDigits: 6, useGrouping: false });
const ask = new URLSearchParams(location.search), now = new Date(), today = ask.get('today') || `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`, monthEnd = new Date(Date.UTC(+today.slice(0, 4), +today.slice(5, 7), 0)).toISOString().slice(0, 10);
const S = { lang: store.get('lang') || 'ar', sample: ask.has('demo'), data: null, lines: [], rows: [], groups: new Map(), typed: {}, text: {}, pick: {}, pass: {}, from: '', until: monthEnd, lease: '', state: 'all', files: {}, why: '', busy: false, running: false }, cells = new Map();
const t = () => T[S.lang], day = (s) => new Date(s + 'T00:00:00Z').toLocaleDateString(S.lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

const near = () => R.within(S.rows, S);
// A payment that is on hold already is selected by itself, unless it was sent or is in a file. One that must be held first, and a pound payment that waits for approval, are only selected by a person.
// The two kinds of selection are kept apart (pick, pass), so a payment that was selected for one action is never selected for the other when its state changes.
const groupOf = (r) => S.groups.get(r.id), canPass = (r) => r.state === 'made' && !!groupOf(r) && !groupOf(r).inTheWay.length;
const picked = (r) => r.state === 'made' ? canPass(r) && !!S.pass[r.id] : R.canSend(r) && (S.pick[r.id] ?? (r.state === 'ready' && !S.files[r.id])), chosen = () => near().filter((r) => R.canSend(r) && picked(r)), passed = () => [...new Set(near().filter((r) => r.state === 'made' && picked(r)).map(groupOf))];
const shown = () => near().filter((r) => S.state === 'all' || r.state === S.state), bulk = () => shown().filter(S.state === 'made' ? canPass : (r) => r.state === 'ready');
// The approve job takes a whole day of a lease, so its pound payments are selected together.
function choose(r, on) { if (r.state !== 'made') { S.pick[r.id] = on; return [r.id]; } const ids = groupOf(r)?.dollars || []; for (const id of ids) S.pass[id] = on; return ids; }
function judge() { S.rows = R.preview(S.data, S.typed, S.lines); S.groups = new Map(R.approvals(S.data, S.rows).flatMap((g) => g.dollars.map((id) => [id, g]))); }

const NUM = new Set(['usd', 'egp', 'tax']);          // the columns of amounts

// ---- one payment ----
function rateInfo(r) {
  const s = t(), from = (p) => [ltr(rateText(p.rate)), ` (${s.source[p.source]})`], last = r.last && [`${s.last} `, ltr(rateText(r.last.rate)), ` ${s.on} ${day(r.last.date)}`];
  if (r.by) return ['–'];
  if (S.typed[r.id] === 0) return [h('small', { class: 'bad' }, s.wrong)];
  if (r.source === 'manual') return [h('div', {}, h('span', { class: 'manual' }, s.source.manual)), h('small', {}, s.original + ' ', r.proposed ? from(r.proposed) : s.noOriginal), !r.proposed && last && h('small', {}, last), r.far && h('small', { class: 'bad' }, s.far), h('button', { type: 'button', class: 'quiet', onclick: () => reset(r.id) }, r.proposed ? s.reset : s.clear)];
  return r.proposed ? [h('small', {}, s.source[r.proposed.source])] : [h('small', {}, s.noOriginal), last && h('small', {}, last)];
}
const taxInfo = (r) => r.taxCode ? [r.tax ? ltr(money(r.tax)) : '–', h('small', {}, ltr(r.taxCode))] : ['–'];
const stateInfo = (r) => { const f = S.files[r.id]; return [h('span', { class: 'tag ' + (r.waits ? 'hold' : r.state) }, r.waits ? t().waits : t().state[r.state]), r.issues.map((i) => h('small', {}, t().issue[i], i === 'twice' && ' ', i === 'twice' && ltr(r.maybe.join(', ')))), r.by && h('small', {}, t().by + ' ', ltr(r.by.number), r.sure ? '' : ` (${t().byGuess})`), r.state === 'made' && groupOf(r)?.inTheWay.length > 0 && h('small', { class: 'bad' }, t().ask.inTheWay(groupOf(r).inTheWay.join('، '))), f && !r.by && h('small', {}, `${f.sent ? t().sent : t().file} ${day(f.day)}`)]; };
function row(r) {
  const s = t(), name = `${s.col.lease} ${r.lease}، ${r.number}`, box = h('input', { type: 'checkbox', 'aria-label': `${s.pick}، ${name}`, onchange: () => { for (const id of choose(S.rows.find((x) => x.id === r.id), box.checked)) show(id); totals(); } });
  const rate = r.by ? null : h('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', 'aria-label': `${s.col.rate}، ${name}`, oninput: () => type(r.id, rate.value), onchange: () => { if (!rate.value.trim()) show(r.id, true); } });
  const c = { box, rate, info: h('div'), egp: h('td', { class: 'num' }), tax: h('td', { class: 'num' }), state: h('td') }; cells.set(r.id, c);
  const e = h('tr', {}, h('td', {}, box), h('td', {}, h('b', {}, r.leaseName || r.customer), h('small', { class: 'nowrap' }, ltr(r.lease), r.unit && ' · ', r.unit && ltr(r.unit))), h('td', { class: 'nowrap' }, day(r.due)), h('td', {}, s.kind[kind(r)], h('small', {}, ltr(r.number))), h('td', { class: 'num' }, ltr(money(r.amount))), h('td', { class: 'rate' }, rate, c.info), c.egp, c.tax, h('td', {}, r.template ? ltr(r.template) : '–'), c.state);
  show(r.id, true); return e;
}
// Only the parts that depend on the rate are written again, so a click that follows the typing never lands on a part that is gone.
function show(id, value) {
  const r = S.rows.find((x) => x.id === id), c = cells.get(id); if (!c) return;
  c.box.disabled = !(R.canSend(r) || canPass(r)); c.box.checked = picked(r); if (c.rate) { if (value) c.rate.value = S.text[id] ?? (r.rate ? rateText(r.rate) : ''); if (S.typed[id] === 0) c.rate.setAttribute('aria-invalid', 'true'); else c.rate.removeAttribute('aria-invalid'); }
  c.info.replaceChildren(...rateInfo(r).filter(Boolean)); c.egp.replaceChildren(r.pounds ? h('b', {}, ltr(money(r.pounds))) : '–'); c.tax.replaceChildren(...taxInfo(r)); c.state.replaceChildren(...stateInfo(r).flat().filter(Boolean));
}
function type(id, text) { const x = R.typedRate(text); if (x.wrong) { S.typed[id] = 0; S.text[id] = text; } else if (x.rate) { S.typed[id] = x.rate; S.text[id] = text; } else { delete S.typed[id]; delete S.text[id]; } judge(); show(id); totals(); rest(); }
function reset(id) { delete S.typed[id]; delete S.text[id]; judge(); show(id, true); totals(); rest(); cells.get(id).rate.focus(); }

// ---- the frame around them ----
function totals() {
  const s = t(), list = near(), on = chosen(), go = passed(), made = go.flatMap((x) => x.made), count = (k) => k === 'all' ? list.length : list.filter((r) => r.state === k).length;
  const have = [...$('states').children]; Object.keys(s.state).forEach((k, i) => { const b = have[i]; b.textContent = s.state[k]; b.append(h('b', {}, String(count(k)))); b.setAttribute('aria-pressed', String(S.state === k)); });
  const sums = [...(on.length ? [h('b', {}, s.count(on.length)), h('span', {}, h('b', {}, ltr(money(R.total(on, (r) => r.amount)))), ' ' + s.usd), h('span', {}, h('b', {}, ltr(money(R.total(on, (r) => r.pounds)))), ' ' + s.egp)] : []), made.length && h('span', {}, s.toApprove + ' ', h('b', {}, s.count(made.length)), ' · ', h('b', {}, ltr(money(R.total(made, (m) => m.amount)))), ' ' + s.egp)].filter(Boolean); $('sum').replaceChildren(...(sums.length ? sums : [s.none]));
  const bu = !!S.data?.bu.name; $('make').disabled = !bu || !on.some((r) => r.state === 'ready'); $('convert').disabled = S.sample || S.busy || !bu || !on.length; $('approve').disabled = S.sample || S.busy || !go.length;
  const all = $('all'), ready = bulk(), sure = ready.filter(picked); if (all) { all.disabled = !ready.length; all.checked = !!ready.length && sure.length === ready.length; all.indeterminate = sure.length > 0 && sure.length < ready.length; }
}
function draw() {
  const s = t(), open = !!S.data, me = signedIn(), word = (o) => { for (const [id, x] of Object.entries(o)) $(id).textContent = x; };
  document.documentElement.lang = S.lang; document.documentElement.dir = s.dir; document.title = s.title; $('lang').lang = S.lang === 'ar' ? 'en' : 'ar';
  word({ title: s.title, lang: s.other, out: s.out, refresh: s.refresh, make: s.make, convert: s.convert, approve: s.approve, 'from-name': s.from, 'until-name': s.until, 'lease-name': s.lease, 'login-title': s.login.title, 'user-name': s.login.user, 'pass-name': s.login.pass, go: S.busy ? s.login.busy : s.login.go, 'login-why': S.why ? s.why[S.why] || s.why.fault : '', mode: s.sample });
  const reading = !open && (!!me || S.sample) && S.busy; $('login').hidden = open || reading || S.sample || (!!me && !!S.why && S.why !== 'ended'); $('go').disabled = S.busy; $('out').hidden = S.sample || !me; $('refresh').hidden = S.sample || !me; $('refresh').disabled = S.busy; $('mode').hidden = !S.sample;
  $('work').hidden = !$('login').hidden; $('foot').hidden = !open; $('bu').textContent = S.data?.bu.name || ''; $('read').textContent = open && S.data.readAt ? `${s.read} ${new Date(S.data.readAt).toLocaleTimeString(S.lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { hour: 'numeric', minute: '2-digit' })}` : '';
  document.querySelector('.tools').hidden = !open; document.querySelector('.scroll table').hidden = !open; old(); rest();
  if (!open) { $('empty').hidden = false; $('empty').textContent = reading ? s.reading : S.why ? s.why[S.why] || s.why.fault : ''; return; }
  if ($('from').value !== S.from) $('from').value = S.from; $('until').value = S.until; const leases = new Map(S.data.dollars.map((d) => [d.lease, d.leaseName || d.customer])); $('lease').replaceChildren(h('option', { value: '' }, s.allLeases), ...[...leases].sort().map(([n, name]) => h('option', { value: n, selected: n === S.lease }, n === name ? n : `${n} · ${name}`)));
  $('states').replaceChildren(...Object.keys(s.state).map((k) => h('button', { type: 'button', onclick: () => { S.state = k; draw(); [...$('states').children][Object.keys(s.state).indexOf(k)].focus(); } })));
  $('head').replaceChildren(h('tr', {}, h('th', {}, h('input', { id: 'all', type: 'checkbox', 'aria-label': s.pickAll, onchange: (e) => { for (const r of bulk()) choose(r, e.target.checked); for (const r of near()) show(r.id); totals(); } })), Object.entries(s.col).map(([k, v]) => h('th', { class: NUM.has(k) ? 'num' : null }, v))));
  const list = shown(); cells.clear(); $('rows').replaceChildren(...list.map(row)); $('empty').hidden = !!list.length; $('empty').textContent = s.empty; totals();
}
function take(data) { S.data = data; S.lines = []; S.pass = {}; judge(); S.why = ''; if (!S.sample) waiting(); }
// The lines that wait in AutoInvoice come after the payments. Only the parts that depend on them are written again, because a person may be typing already.
// An account that may not read them sees no difference here, and its approval stops before anything is sent.
async function waiting() {
  const data = S.data; let lines; try { lines = await api.lines(); } catch { return; } if (S.data !== data) return;
  S.lines = lines; judge(); for (const r of S.rows) if (r.state === 'done') show(r.id); totals(); rest();
}
async function read() {
  S.busy = true; draw(); try { take(await api.read()); } catch (e) { S.why = e.why; if (e.why === 'ended') { signOut(); S.data = null; } else if (S.data) { S.busy = false; draw(); $('read').textContent = t().why[e.why] || t().why.fault; return; } } S.busy = false; draw();
}

// ---- before anything happens: a clear look at what will be done ----
function look(title, kids, go, act) {
  const s = t(), box = $('ask'); box.replaceChildren(h('h2', { id: 'ask-title' }, title), ...kids.flat().filter(Boolean), h('div', { class: 'end' }, go && h('button', { type: 'button', class: 'main', onclick: () => { box.close(); act(); } }, go), h('button', { type: 'button', onclick: () => box.close() }, s.cancel)));
  box.showModal();
}
const head = (keys) => h('thead', {}, h('tr', {}, keys.map((k) => h('th', { class: NUM.has(k) ? 'num' : null }, t().col[k])))), account = () => h('p', { class: 'as' }, t().as + ' ', ltr(signedIn()?.user || ''));
function table(on) {
  const s = t(), manual = on.filter((r) => r.source === 'manual');
  return h('div', { class: 'list' }, h('table', {}, head(['lease', 'due', 'item', 'usd', 'rate', 'egp', 'tax', 'template']),
    h('tbody', {}, on.map((r) => h('tr', {}, h('td', {}, ltr(r.lease), h('small', {}, r.leaseName || r.customer)), h('td', { class: 'nowrap' }, day(r.due)), h('td', {}, s.kind[kind(r)], h('small', {}, ltr(r.number))), h('td', { class: 'num' }, ltr(money(r.amount))), h('td', {}, ltr(rateText(r.rate)), r.source === 'manual' && h('small', {}, h('span', { class: 'manual' }, s.source.manual)), r.source === 'manual' && h('small', {}, s.original + ' ', r.proposed ? ltr(rateText(r.proposed.rate)) : s.noOriginal), r.far && h('small', { class: 'bad' }, s.far)), h('td', { class: 'num' }, ltr(money(r.pounds))), h('td', { class: 'num' }, taxInfo(r)), h('td', {}, ltr(r.template))))),
    h('tfoot', {}, h('tr', {}, h('td', { colspan: 3 }, `${s.total}: ${s.count(on.length)}`), h('td', { class: 'num' }, ltr(money(R.total(on, (r) => r.amount)))), h('td', {}, manual.length ? s.manualCount(manual.length) : ''), h('td', { class: 'num' }, ltr(money(R.total(on, (r) => r.pounds)))), h('td', { class: 'num' }, ltr(money(R.total(on, (r) => r.tax)))), h('td')))));
}
const againNote = (on) => { const n = on.filter((r) => S.files[r.id]).length; return n && h('p', { class: 'warn' }, t().again(n)); };
function askConvert() {
  const s = t(), on = chosen(), holds = R.holdPlan(on, S.rows), sum = R.total(on, (r) => r.pounds);
  look(s.ask.convert, [table(on), holds.length && h('p', {}, h('b', {}, s.ask.holds), ...holds.map((x) => h('small', {}, h('br'), ltr(x.lease), ` · ${day(x.due)}`, x.along.length ? ` · ${s.ask.along(x.along.join('، '))}` : ''))), againNote(on), account(), holds.length && h('p', { class: 'warn' }, s.ask.holdFinal)], s.ask.goConvert(on.length, money(sum)), () => go('convert', Run.convertSteps(on, S.rows), (o) => Run.convert({ ...o, chosen: on, typed: { ...S.typed } }), on, sum));
}
// the pound payments that will be invoiced, with the tax that each one gets
function invoices(rows) {
  const s = t(), bare = rows.filter((r) => S.data.bu.taxed && !r.taxCode);
  return [h('div', { class: 'list' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, s.col.lease), h('th', {}, s.col.due), h('th', {}, s.ask.made), h('th', { class: 'num' }, s.col.egp), h('th', { class: 'num' }, s.col.tax))),
    h('tbody', {}, rows.map((r) => h('tr', {}, h('td', {}, ltr(r.lease), h('small', {}, r.leaseName || r.customer)), h('td', { class: 'nowrap' }, day(r.by.due)), h('td', {}, s.kind[kind(r)], h('small', {}, ltr(r.by.number))), h('td', { class: 'num' }, h('b', {}, ltr(money(r.pounds)))), h('td', { class: 'num' }, taxInfo(r))))),
    h('tfoot', {}, h('tr', {}, h('td', { colspan: 3 }, `${s.total}: ${s.count(rows.length)}`), h('td', { class: 'num' }, ltr(money(R.total(rows, (r) => r.pounds)))), h('td', { class: 'num' }, ltr(money(R.total(rows, (r) => r.tax)))))))), bare.length && h('p', { class: 'warn' }, s.ask.untaxed(bare.map((r) => r.by.number).join('، ')))];
}
function askApprove() {
  const s = t(), list = passed(), rows = list.flatMap((x) => S.rows.filter((r) => x.dollars.includes(r.id))), sum = R.total(rows, (r) => r.pounds);
  look(s.ask.approve, [...invoices(rows), h('p', {}, s.ask.final), account()], s.ask.goApprove(rows.length, money(sum)), () => go('approve', Run.approveSteps(list), (o) => Run.approve({ ...o, groups: list, typed: { ...S.typed } }), rows, sum));
}
// the payments of an approval that stopped on its way: the same look, and then only the steps that are left
function askFinish() {
  const s = t(), rows = S.rows.filter((r) => r.waits), sum = R.total(rows, (r) => r.pounds);
  look(s.run.finish, [...invoices(rows), account()], s.ask.goFinish(rows.length, money(sum)), () => go('finish', Run.finishSteps(), (o) => Run.finish({ ...o, items: rows.map(R.itemOf), typed: { ...S.typed } }), rows, sum));
}
function askMake() { const s = t(), on = chosen().filter((r) => r.state === 'ready'); look(s.ask.make, [table(on), againNote(on)], s.ask.goMake, () => download(on)); }
function download(list) {
  const at = new Date(), url = URL.createObjectURL(new Blob([zip(CSV_NAME, csv(list, S.data.bu.name), at)], { type: 'application/zip' })), a = h('a', { href: url, download: Run.fileName(at) }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 10000); mark(list, false); draw();
}
function mark(list, sent) { for (const r of list) { S.files[r.id] = { day: today, sent }; delete S.pick[r.id]; } if (!S.sample) store.set('fx-files', JSON.stringify(S.files)); }

// ---- a run on Fusion, step by step ----
async function go(what, steps, work, list, sum) {
  const box = $('run'), state = new Map(steps.map((x) => [x.key, { state: 'wait' }])), ids = []; let end = null; S.running = S.busy = true; totals();
  const paint = () => {
    const s = t(), done = steps.filter((x) => state.get(x.key).state === 'ok').length, left = end?.left?.length ? [' ', ltr([...new Set(end.left)].join(', '))] : [];
    box.replaceChildren(h('h2', { id: 'run-title' }, s.run[what]), h('progress', { max: steps.length, value: end === true ? steps.length : done }), h('ol', {}, steps.map((x) => { const c = state.get(x.key); return h('li', { 'data-state': c.state }, h('span', { class: 'mark' }, c.state === 'ok' ? '✓' : c.state === 'bad' ? '!' : ''), h('span', {}, x.name === 'approve' ? s.run.approveDay : s.run[x.name], x.lease && h('small', {}, `${s.col.lease} `, ltr(x.lease), ` · ${day(x.due)}`)), c.ids && h('span', { class: 'id' }, h('small', {}, x.name === 'upload' ? s.run.document : s.run.request), ltr(c.ids.join(', ')), c.status && h('small', {}, ltr(c.status)))); })),
      end === true ? h('p', { class: 'good', role: 'status' }, s.run.done[what](list.length, money(sum))) : '', end && end !== true ? h('p', { class: 'warn', role: 'alert' }, s.stop[end.why] || s.stop.fault, left, end.text ? h('small', {}, h('br'), ltr(end.text)) : '', Run.isLast(end.key) && end.why !== 'noline' ? [h('br'), s.stop.rest] : '') : '', end ? h('div', { class: 'end' }, h('button', { type: 'button', class: 'main', onclick: () => box.close() }, s.close)) : '');
  };
  const tell = (key, c) => { const old = state.get(key); state.set(key, { ...old, ...c, ids: c.id && !old.ids?.includes(c.id) ? [...(old.ids || []), c.id] : old.ids }); if (c.id && !ids.includes(c.id)) { ids.push(c.id); store.set('fx-run', JSON.stringify(ids)); } paint(); };
  paint(); box.showModal(); let data = null;
  try { data = await work({ api, tell }); end = true; } catch (e) { if (!e.why) console.error(e); end = e.why ? e : { why: 'input', text: e.message }; data = e.data || null; }
  // the lines are on Fusion, or may be there although the page could not see it: they are not selected again by themselves, also after the page is opened again without the typed rates
  if (what === 'convert' && (end === true || ['load', 'import', 'check'].includes(end.key))) mark(list, true);
  store.set('fx-run', null); S.running = false; paint(); box.querySelector('.end button').focus(); if (end === true) S.pick = {};
  if (data) take(data); S.busy = false; if (end?.why === 'ended') { signOut(); S.data = null; S.why = 'ended'; draw(); } else if (data) draw(); else read();
}
// rest: payments that were approved and have no invoice yet. old: a run whose page was closed before the end
function rest() { const on = S.data ? S.rows.filter((r) => r.waits) : [], box = $('rest'); box.hidden = !on.length; if (on.length) box.replaceChildren(t().run.rest + ' ', ltr(on.map((r) => r.by.number).join(', ')), h('button', { type: 'button', disabled: S.busy, onclick: askFinish }, t().run.goRest)); }
function old() { const ids = S.running ? null : JSON.parse(store.get('fx-run') || 'null'), box = $('old'); box.hidden = !ids?.length || !S.data; if (!box.hidden) box.replaceChildren(t().run.old + ' ', ltr(ids.join(', ')), h('button', { type: 'button', onclick: () => { store.set('fx-run', null); old(); } }, t().run.seen)); }

$('from').addEventListener('change', (e) => { S.from = e.target.value; draw(); }); $('until').addEventListener('change', (e) => { if (e.target.value) { S.until = e.target.value; draw(); } }); $('lease').addEventListener('change', (e) => { S.lease = e.target.value; draw(); });
$('lang').addEventListener('click', () => { S.lang = S.lang === 'ar' ? 'en' : 'ar'; store.set('lang', S.lang); draw(); }); $('make').addEventListener('click', askMake); $('convert').addEventListener('click', askConvert); $('approve').addEventListener('click', askApprove);
$('refresh').addEventListener('click', read); $('out').addEventListener('click', async () => { await leave(); Object.assign(S, { data: null, lines: [], rows: [], groups: new Map(), typed: {}, text: {}, pick: {}, pass: {}, why: '' }); draw(); });
$('run').addEventListener('cancel', (e) => { if (S.running) e.preventDefault(); }); addEventListener('beforeunload', (e) => { if (S.running) e.preventDefault(); });
$('login').addEventListener('submit', async (e) => { e.preventDefault(); const user = $('user').value.trim(), pass = $('pass').value; S.busy = true; S.why = ''; draw(); try { take(await signIn(user, pass)); } catch (x) { S.why = x.why; } $('pass').value = ''; S.busy = false; draw(); if (S.why) $('pass').focus(); });

// Inside Fusion the page shows no bar of its own. Inside any other site it stays closed, so nobody can lead a person to press its buttons there.
const framed = window.top !== window; document.documentElement.classList.toggle('framed', framed);
if (framed && [...(location.ancestorOrigins || [])].some((o) => o !== location.origin && !/^https:\/\/([\w-]+\.)+oraclecloud\.com$/.test(o))) document.body.replaceChildren(h('p', { class: 'warn' }, t().strange));
else {
  try { S.files = S.sample ? {} : JSON.parse(store.get('fx-files') || '{}'); } catch { S.files = {}; }
  if (S.sample) { try { take(R.fromRows(await (await fetch('sample.json')).json())); } catch (e) { console.error(e); S.why = 'fault'; } draw(); } else if (signedIn()) read(); else draw();
}
