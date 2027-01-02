// The rules of the dollar to pound screen: which payment is ready, at which rate, and how many pounds. No screen code and no calls here,
// so it can be tested with node --test and moved to another front end as it is. It shares the rules of hold and of matching with the dashboard.
import { isBilled, isHeld, pairHeld, rateOn } from './model.js?v=50757fe0';

// ---- rows of the USD_TO_EGP query (K, C1..C28) to objects ----
export function fromRows(rows) {
  const s = (v) => v ?? '', n = (v) => (v === '' || v == null ? 0 : Number(v)), pick = (k) => rows.filter((r) => r.K === k), b = pick('B')[0] || {};
  const pay = (r) => ({
    lease: s(r.C1), leaseId: s(r.C2), leaseStatus: s(r.C3), leaseName: s(r.C4), customer: s(r.C5), account: s(r.C6), billSite: s(r.C7), shipSite: s(r.C8), id: s(r.C9), number: s(r.C10), due: s(r.C11), amount: n(r.C12),
    approval: s(r.C13), ar: s(r.C14), eligible: s(r.C15), type: s(r.C16), purpose: s(r.C17), asset: s(r.C18), unit: s(r.C19), template: s(r.C20), fixedRate: n(r.C21), from: s(r.C22), to: s(r.C23), link: s(r.C24), arAccount: s(r.C25), revAccount: s(r.C26), taxCode: s(r.C27), taxRate: n(r.C28),
  });
  return {
    bu: { name: s(b.C1), id: s(b.C2), currency: s(b.C3), rateType: s(b.C4), taxed: b.C5 === 'TAX' },          // taxed = the query on Fusion tells the tax, so an empty code means that there is none
    dollars: pick('D').map((r) => ({ ...pay(r), currency: 'USD' })), made: pick('M').map((r) => ({ ...pay(r), currency: 'EGP', manual: 'MANUAL' })), other: pick('S').map(pay),
    rates: pick('R').map((r) => ({ date: s(r.C1), rate: n(r.C2) })).filter((r) => r.date && r.rate > 0).sort((x, y) => x.date.localeCompare(y.date)),
  };
}

// ---- money: whole numbers only, so 2.675 x 100 never loses a piastre ----
const whole = (v) => { const m = /^(\d*)\.?(\d*)$/.exec(String(v)); return m ? { n: BigInt((m[1] || '0') + m[2]), d: m[2].length } : null; };
// dollars times rate, in pounds with two decimals, half a piastre goes up
export function pounds(amount, rate) {
  const a = whole(amount), r = whole(rate); if (!a || !r) return 0;
  const d = a.d + r.d, p = a.n * r.n; return Number(d <= 2 ? p * 10n ** BigInt(2 - d) : (p + 5n * 10n ** BigInt(d - 3)) / 10n ** BigInt(d - 2)) / 100;
}
// the tax on an amount in pounds, added to it. rate = percent
export const taxOn = (amount, rate) => pounds(amount, Number((rate / 100).toFixed(8)));
export const total = (list, f) => list.reduce((t, x) => t + Math.round(f(x) * 100), 0) / 100;

// A rate typed by a person. Arabic digits are fine; a comma is refused, because it can mean a thousand or a decimal point.
export function typedRate(text) {
  const t = String(text ?? '').trim().replace(/[٠-٩]/g, (c) => '٠١٢٣٤٥٦٧٨٩'.indexOf(c)).replace(/٫/g, '.'); if (!t) return { rate: null };
  return /^\d{1,4}(\.\d{1,6})?$/.test(t) && Number(t) > 0 ? { rate: Number(t) } : { rate: null, wrong: true };
}
const FAR = .25;
// The rate this screen proposes: the one fixed in the contract, then the Corporate rate of the due date itself. An older rate is only told (last), never used.
export function proposedRate(d, rates) {
  const near = rateOn(rates, d.due), fixed = d.fixedRate > 0 && d.fixedRate !== 1 ? d.fixedRate : 0;
  return { proposed: fixed ? { rate: fixed, source: 'fixed' } : near?.exact ? { rate: near.rate, source: 'corporate' } : null, last: near ? { rate: near.rate, date: near.date } : null };
}

// ---- which dollar payment already has its pound payment ----
export const madeNumber = (d) => 'USD-' + d.id;          // MISC_PAYMENT_NUMBER of the pound payment
// The id this screen writes comes first, but the import of Fusion drops it. Without it: the same rule as the dashboard (lease, due date, near amount), for held payments and then for the rest.
// typed: the rate typed for a payment counts as a known rate too, so its pound payment is still found when that rate is far from the contract and Corporate ones, or is the only one.
// A pound payment counts here even when somebody put it on hold, because a second one would charge the tenant twice. Returns Map(dollar payment id => { by, sure }).
export function replacements({ dollars, made, rates }, typed = {}) {
  const out = new Map(), used = new Set(), take = (d, by, sure) => { out.set(d.id, { by, sure }); used.add(by); };
  for (const d of dollars) { const by = made.find((m) => !used.has(m) && m.lease === d.lease && (m.number === madeNumber(d) || m.link === d.id)); if (by) take(d, by, true); }
  for (const held of [true, false]) {
    const items = [...dollars.filter((d) => !out.has(d.id) && isHeld(d) === held).map((d) => ({ ...d, approval: 'HOLD', ar: '', own: d })), ...made.filter((m) => !used.has(m) && !/^USD-\d+$/.test(m.number)).map((m) => ({ ...m, approval: 'DRAFT', ar: '', eligible: '', own: m }))];
    for (const [d, p] of pairHeld(items, (i) => i.currency, (i) => [i.fixedRate, rateOn(rates, i.due)?.rate, typed[i.id]])) take(d.own, p.by.own, false);
  }
  return out;
}

// ---- one lease on one day: the hold and the approve jobs take all of it, so the screen looks at all of it too ----
const open = (i) => !isBilled(i) && !isHeld(i), sameDay = (a) => (b) => b.leaseId === a.leaseId && b.due === a.due;
// the payments that are not in dollars, and that a hold of this lease on this day would stop by mistake
const notDollars = (data, d) => [...data.made, ...data.other || []].filter(sameDay(d)).filter(open);

// ---- the preview ----
// state: ready (held, has all it needs) | hold (must be held first) | blocked (see issues) | made (held, and its pound payment waits for approval) | done (held, and its pound payment is approved)
// issues: doubled = the pound payment exists but the dollar one is not held, so both would be invoiced | approved = on its way to an invoice in dollars | lease = not active | amount | template | rate
//         twice = a pound payment made by hand has the same lease, day, type and template, and no dollar payment matches it: it may be the one of this payment at a rate that nobody typed here,
//         so a second one could charge the tenant twice. Only unmatched ones count, because a lease can have several payments of one kind on one day. Typing its real rate matches the two
//         accounts = no Receivables or no Revenue account on the payment and on its template, and the import refuses such a line
//         mixed = another payment of this lease on this day is not in dollars, and the hold job would stop it too | stopped = the pound payment itself is on hold
// A payment that has its pound payment shows the real amount of that one, and has no rate here.
// taxCode, tax = the tax classification that the invoice gets, and its amount in pounds: the one of the pound payment, or the one of the dollar payment, because the run writes it on the line before the invoice.
// A payment that is done tells only its own: nobody can see here what its invoice has.
// waits = approved, and its line still waits in AutoInvoice, because a run stopped on its way
// typed: { payment id: rate typed by the accountant }. A 0 means that something wrong is typed there: then there is no rate at all, and not the proposed one
// lines: the lines that wait in AutoInvoice, as the server gives them
export function preview(data, typed = {}, lines = []) {
  const pairs = replacements(data, typed), used = new Set([...pairs.values()].map((p) => p.by)), loose = data.made.filter((m) => !used.has(m) && !/^USD-\d+$/.test(m.number));
  return data.dollars.map((d) => {
    const held = isHeld(d), pair = pairs.get(d.id), maybe = pair ? [] : loose.filter((m) => sameDay(d)(m) && m.type === d.type && m.template === d.template), { proposed, last } = proposedRate(d, data.rates), own = typed[d.id] > 0 && typed[d.id] !== proposed?.rate ? typed[d.id] : 0;
    const rate = pair || typed[d.id] === 0 ? 0 : own || proposed?.rate || 0, ref = proposed?.rate || last?.rate || 0;
    const stop = pair && !held ? ['doubled'] : pair ? [] : [!/^ACT/.test(d.leaseStatus) && 'lease', !held && /^(APPROVED|PROCESSED)/.test(d.approval) && 'approved', !(d.amount > 0) && 'amount'].filter(Boolean);
    const miss = pair ? [isHeld(pair.by) && held && 'stopped'].filter(Boolean) : [!d.template && 'template', !(d.arAccount && d.revAccount) && 'accounts', maybe.length && 'twice', !rate && 'rate', !held && !stop.length && notDollars(data, d).length && 'mixed'].filter(Boolean);
    const state = pair && held ? /^(APPROVED|PROCESSED)/.test(pair.by.approval) && !isHeld(pair.by) ? 'done' : 'made' : stop.length || (held && miss.length) ? 'blocked' : held ? 'ready' : 'hold';
    const egp = pair ? pair.by.amount : rate ? pounds(d.amount, rate) : 0, waits = state === 'done' && lines.some((l) => numberOf(l) === pair.by.number), of = pair && (pair.by.taxCode || (state === 'done' && !waits)) ? pair.by : d;
    return { ...d, held, by: pair?.by || null, sure: !!pair?.sure, maybe: maybe.map((m) => m.number), proposed, last, rate, source: !rate ? '' : own ? 'manual' : proposed.source, far: !!(rate && own && ref && Math.abs(own / ref - 1) > FAR), pounds: egp, taxCode: of.taxCode, taxRate: of.taxRate, tax: of.taxCode && of.taxRate ? taxOn(egp, of.taxRate) : 0, waits, state, issues: [...stop, ...miss] };
  }).sort((a, b) => a.due.localeCompare(b.due) || a.lease.localeCompare(b.lease, 'en', { numeric: true }) || a.number.localeCompare(b.number, 'en', { numeric: true }));
}
// What the screen shows, and the only payments it can send: due from one day to another, both included, and of one lease. An empty from or lease leaves nothing out.
export const within = (rows, { from, until, lease }) => rows.filter((r) => r.due >= (from || '') && r.due <= until && (!lease || r.lease === lease));
// a payment that can be sent to Fusion from here: held already, or only the hold is missing
export const canSend = (r) => r.state === 'ready' || (r.state === 'hold' && !r.issues.length);

// The hold jobs that the chosen payments need: one for each lease and due date. along = the other dollar payments of that day, which the job holds too.
export function holdPlan(chosen, rows) {
  const out = new Map(); for (const r of chosen.filter((x) => x.state === 'hold')) { const k = r.leaseId + '|' + r.due, x = out.get(k) || { lease: r.lease, leaseId: r.leaseId, due: r.due, ids: [] }; x.ids.push(r.id); out.set(k, x); }
  return [...out.values()].map((x) => ({ ...x, along: rows.filter((r) => r.leaseId === x.leaseId && r.due === x.due && !r.held && !x.ids.includes(r.id)).map((r) => r.number) }));
}
// What a run needs to find the line of a pound payment in AutoInvoice, and the tax code that it writes there.
export const itemOf = (r) => ({ id: r.by.id, number: r.by.number, lease: r.lease, amount: r.by.amount, code: r.taxCode });
// A line has no id of its payment, but its text ends with the number of the payment: "Invoice for lease number: 800101 Billing Purpose: BASE_RENT ... Billing Number: Manual-3100"
export const numberOf = (line) => /\S*$/.exec(line.text)[0];
// The line of a payment, or null: there must be one only, of the same lease, for the same amount in pounds, and with a date.
export function lineOf(lines, x) { const [l, more] = lines.filter((i) => numberOf(i) === x.number); return l && !more && l.text.split(/\s+/).includes(x.lease) && l.currency === 'EGP' && Math.round(l.amount * 100) === Math.round(x.amount * 100) && /^\d{4}-\d\d-\d\d$/.test(l.date) ? l : null; }
// Import AutoInvoice takes every line of a day, so a line of something else on that day, or without a day, stops a run: nobody confirmed it here. Returns them as "lease / number".
export const others = (lines, items, days) => lines.filter((l) => (!l.date || days.includes(l.date)) && !items.some((x) => x.number === numberOf(l))).map((l) => [/number:\s*(\S+)/i.exec(l.text)?.[1], numberOf(l)].filter(Boolean).join(' / ') || l.id);

// The pound payments that wait for approval, one group for each lease and due date, because the approve job takes the whole day.
// inTheWay = other open payments of that day. The job would approve them too, and a dollar one would become an invoice, so such a group cannot be sent.
export function approvals(data, rows) {
  const out = new Map(); for (const r of rows.filter((x) => x.state === 'made' && !x.issues.length)) { const k = r.leaseId + '|' + r.by.due, x = out.get(k) || { key: k, lease: r.lease, leaseId: r.leaseId, leaseName: r.leaseName || r.customer, due: r.by.due, made: [], dollars: [], items: [] }; x.made.push(r.by); x.dollars.push(r.id); x.items.push(itemOf(r)); out.set(k, x); }
  return [...out.values()].map((x) => ({ ...x, pounds: total(x.made, (m) => m.amount), inTheWay: [...data.dollars, ...data.made, ...data.other || []].filter(sameDay(x)).filter(open).filter((i) => !x.made.includes(i)).map((i) => i.number) }));
}
