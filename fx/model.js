// All the numbers of the dashboard. No screen code here, so it can be tested with: node --test
export const DAY = 86400000;
export const toDate = (s) => new Date(s + 'T00:00:00Z');
export const iso = (d) => d.toISOString().slice(0, 10);
export const addDays = (s, n) => iso(new Date(toDate(s).getTime() + n * DAY));
export const daysBetween = (a, b) => Math.round((toDate(b) - toDate(a)) / DAY);
const sum = (list, f) => list.reduce((t, x) => t + (f(x) || 0), 0);

export const ENDING_DAYS = 90;
const DEAD = new Set(['CANCEL', 'CANCELLED', 'DRAFT']);

// ---- rows of the Fusion query (K, C1..C18) to objects. An older query without the last columns still works ----
export function fromRows(rows) {
  const n = (v) => (v === '' || v == null ? 0 : Number(v)), s = (v) => v ?? '';
  const pick = (k) => rows.filter((r) => r.K === k);
  const units = pick('U').map((r) => ({ code: r.C1, number: s(r.C2), level: s(r.C3).toUpperCase(), size: n(r.C4), leasable: r.C5 === 'Y' && s(r.C3).toUpperCase() === 'UNIT', active: r.C6 !== 'N', text: s(r.C7) }));
  const leases = pick('L').map((r) => ({ number: r.C1, id: s(r.C2), units: [...new Set(s(r.C3).split('|').filter(Boolean))], status: s(r.C4), start: s(r.C5), end: s(r.C6), customer: s(r.C7), account: s(r.C8), name: s(r.C9), currency: s(r.C10), rateType: s(r.C11), fixedRate: n(r.C12) || n(r.C13) }));
  const invoices = pick('I').map((r) => ({ number: r.C1, id: s(r.C2), date: s(r.C3), created: s(r.C4), customer: s(r.C5), amount: n(r.C6), tax: n(r.C7), balance: n(r.C8), complete: r.C9 === 'Y', currency: s(r.C10), itemIds: s(r.C11).split(' ').filter(Boolean), lease: s(r.C12), fxRate: n(r.C13), fxDate: s(r.C15) }));
  const byItem = new Map(invoices.flatMap((v) => v.itemIds.map((i) => [i, v.number])));
  const items = pick('P').map((r) => ({ lease: r.C1, payment: s(r.C2), purpose: s(r.C3), type: s(r.C4), due: s(r.C5), from: s(r.C6), to: s(r.C7), amount: n(r.C8), approval: s(r.C9), ar: s(r.C10), id: s(r.C11), linked: !!r.C12, invoice: s(r.C12) || byItem.get(s(r.C11)) || '', currency: s(r.C13), fxRate: n(r.C14), unit: s(r.C16), manual: s(r.C17).toUpperCase(), eligible: s(r.C18) }));
  const b = pick('B')[0], ledger = b ? { currency: s(b.C1), rateType: s(b.C2) } : null, rates = pick('R').map((r) => ({ date: s(r.C1), rate: n(r.C2) })).filter((r) => r.date && r.rate).sort((x, y) => x.date.localeCompare(y.date));
  return { units, leases, items, invoices, ledger, rates };
}

// ---- small rules ----
// as: the kind of the held payment that a miscellaneous payment stands for. Its own type is empty in the older query, and can be another one in the newer query
export const kind = (i) => i.as || (!i.type && !i.purpose ? 'other' : /DEPOSIT/i.test(i.type) ? 'deposit' : /RENT/i.test(i.type) && /RENT/i.test(i.purpose) ? 'rent' : 'service');
export const isBilled = (i) => i.approval === 'APPROVED' && (i.ar === 'INTERFACED' || i.ar === 'INPROCESS' || !!i.invoice);
// Fusion has two holds: of the approval (approval = HOLD) and of the export to Receivables (eligible = HOLD). Other spellings count too. A released hold is not a hold.
const words = (s) => String(s || '').toUpperCase().split(/[^A-Z]+/);
export const isHeld = (i) => !isBilled(i) && [i.approval, i.ar, i.eligible].map(words).some((w) => w.some((x) => ['HOLD', 'HELD', 'ONHOLD'].includes(x)) && !w.some((x) => ['RELEASE', 'RELEASED', 'NO', 'NOT'].includes(x)));
// one payment on a day: billed | replaced (held, and another payment goes out instead) | held | approved (not sent yet) | late | future
export const payState = (i, day) => isBilled(i) ? 'billed' : i.replaced ? 'replaced' : isHeld(i) ? 'held' : i.approval === 'APPROVED' ? 'approved' : i.due <= day ? 'late' : 'future';
// several payments in one cell: billed | late | held | future
export function cellState(items, day) { const open = items.filter((i) => !isBilled(i)); return !open.length ? 'billed' : open.some((i) => !isHeld(i) && i.due <= day) ? 'late' : open.some(isHeld) ? 'held' : 'future'; }
// draft | final | other (a status this page does not know: show the code of Fusion itself)
export const stageOf = (l) => l.status === 'DRAFT' ? 'draft' : /^(ACT|ACTIVE|FINAL|FINALIZED)$/.test(l.status) ? 'final' : 'other';
// days a lease is still a draft after its start date, 0 when it is not late. Counted to the real day of today, because Fusion only tells the status of now.
export const draftLate = (l, today) => l.status === 'DRAFT' && l.start && l.start < today ? daysBetween(l.start, today) : 0;
const lateFirst = (today) => (a, b) => draftLate(b, today) - draftLate(a, today) || (a.start || '9999').localeCompare(b.start || '9999') || a.number.localeCompare(b.number);
export const allDrafts = (m, today) => [...m.drafts, ...m.homeless.filter((l) => l.status === 'DRAFT')].sort(lateFirst(today));
export const draftsOf = (m, code, today) => m.drafts.filter((l) => l.units.includes(code)).sort(lateFirst(today));
export const lateDrafts = (m, today) => allDrafts(m, today).filter((l) => draftLate(l, today));
export const short = (code) => code.split('-').pop();
export const names = (l) => l.units.map(short).join(' + ');
// the part of a payment that belongs to one unit of its lease. Fusion ties a payment to one unit (i.unit); a payment without one is divided by area
export const share = (l, u) => l.size ? u.size / l.size : 1 / l.units.length;
export const partOf = (i, l, u) => l.units.includes(i.unit) ? (i.unit === u.code ? 1 : 0) : share(l, u);
export const zoneOf = (code) => code.split('-').slice(0, -1).join('-');
const months = (l) => Math.max(1, Math.round((daysBetween(l.start, l.end) + 1) / 30.4375));

// ---- money ----
// pounds for one dollar on a day. Without a rate for that very day: the last one before it, and exact is false. Before the first rate there is none: null.
export function rateOn(rates, day) { let r = null; for (const x of rates || []) { if (x.date > day) break; r = x; } return r && { ...r, exact: r.date === day }; }
export function turn(amount, from, to, rate) { if (!from || from === to) return amount; if (!rate) return 0; return from === 'USD' && to === 'EGP' ? amount * rate : from === 'EGP' && to === 'USD' ? amount / rate : 0; }

// A held dollar payment stays on the lease, and a miscellaneous payment in pounds is sent instead. Fusion keeps no link between the two, so the pair is found here:
// same lease, same due date, same unit when both have one, one in dollars and the other in pounds, and one payment replaces one.
// The pounds divided by the dollars must also be near a rate we know (fixed or Corporate), so an unrelated payment of that day is never taken for a replacement.
// The newer query tells which payment was made by hand (manual): only such a payment can be a replacement, the amount decides, and the type only chooses between equals,
// because a miscellaneous payment is often typed with another type. The older query does not tell (manual is empty): then the type must be the same or unknown.
// Without any known rate the amount proves nothing, so the same type is a must. Returns Map(held => { by, rate }).
const NEAR = .25, EXACT = .005;
const byRank = (a, b) => { const n = a.rank.findIndex((x, k) => x !== b.rank[k]); return n < 0 ? 0 : a.rank[n] - b.rank[n]; };
export function pairHeld(items, curOf, ratesFor) {
  const days = new Map(), pairs = []; for (const i of items) { const k = i.lease + '|' + i.due; days.set(k, [...(days.get(k) || []), i]); }
  for (const list of days.values()) for (const held of list.filter(isHeld)) for (const by of list) {
    const two = [curOf(held), curOf(by)], same = kind(held) === kind(by) && kind(by) !== 'other', told = !!by.manual;
    if (isHeld(by) || !two.includes('USD') || !two.includes('EGP') || (held.unit && by.unit && held.unit !== by.unit)) continue;
    if (told ? by.manual !== 'MANUAL' : !same && kind(by) !== 'other') continue;
    const rate = two[1] === 'EGP' ? by.amount / held.amount : held.amount / by.amount, gaps = ratesFor(held).filter(Boolean).map((r) => Math.abs(rate / r - 1)), gap = gaps.length ? Math.min(...gaps) : null;
    if (!(rate > 0 && Number.isFinite(rate)) || (gap == null ? !same : gap > NEAR)) continue;
    const type = same ? 0 : 1, unit = held.unit && held.unit === by.unit ? 0 : 1; pairs.push({ held, by, rate, rank: told ? [gap != null && gap <= EXACT ? 0 : 1, unit, type, gap ?? 1] : [type, unit, gap ?? 1] });
  }
  const out = new Map(), used = new Set();
  for (const p of pairs.sort(byRank)) if (!out.has(p.held) && !used.has(p.by)) { out.set(p.held, { by: p.by, rate: p.rate }); used.add(p.by); }
  return out;
}

// A lease and an invoice keep the currency they have on Fusion (own). amount is the same money in the currency of the screen (cur), base is in the ledger currency.
// The rate of a foreign payment: its real invoice first, then the contract fixed rate, then the rate Fusion put on the payment, then the daily Corporate rate. noFx: no rate at all, so there is no amount to show.
// Money in the ledger currency always uses the daily rate: the rate Fusion keeps on such rows is 1. For the same reason a 1 on a foreign payment means no rate was set.
export function build(data, cur) {
  const base = data.ledger?.currency || 'EGP', rates = data.rates || [];
  const validFx = (r) => r > 0 && r !== 1 ? r : 0;
  const fixedOf = new Map(data.leases.map((l) => [l.number, validFx(l.fixedRate)]));
  const hasAnyFx = rates.length > 0 || [...fixedOf.values()].some(Boolean), on = hasAnyFx && cur ? cur : base;
  const known = (rate, date, fixed = false) => validFx(rate) ? { rate, date, exact: true, fixed } : null;
  const money = (x, c, day, real, fix = 0, tied = 0) => {          // tied: pounds for a dollar between a replacement and the held payment it stands for
    const fx = (tied && { rate: tied, date: day, exact: true, fixed: !!fix && Math.abs(tied - fix) <= 0.01 }) || (c !== base && (real || known(fix, '', true) || known(x.fxRate, x.fxDate || day))) || rateOn(rates, day);
    const fxMismatch = !!(fix && (tied ? Math.abs(tied - fix) > 0.01 : c !== base && real && Math.abs(real.rate - fix) > 0.01));
    return { own: { amount: x.amount, currency: c }, fx, fxMismatch, noFx: c !== on && !fx, base: turn(x.amount, c, base, fx?.rate), amount: turn(x.amount, c, on, fx?.rate) };
  };
  const ownOf = new Map(data.leases.map((l) => [l.number, l.currency])), curOf = (i) => i.currency || ownOf.get(i.lease) || base;
  const bills = new Map(data.invoices.map((v) => [v.number, v])), on1 = new Map();          // what the payments of one invoice add up to, in the ledger currency and in the foreign one
  for (const i of data.items) if (i.invoice) { const x = on1.get(i.invoice) || { base: 0, foreign: 0 }; x[curOf(i) === base ? 'base' : 'foreign'] += i.amount; on1.set(i.invoice, x); }
  const billed = (i) => { const v = bills.get(i.invoice), x = on1.get(i.invoice); return !v || !x ? null : (v.currency || base) === base ? x.foreign ? known((v.amount - x.base) / x.foreign, v.date) : null : known(v.fxRate, v.fxDate || v.date); };
  const pairs = pairHeld(data.items, curOf, (i) => [fixedOf.get(i.lease), rateOn(rates, i.due)?.rate || rates[0]?.rate]), standsFor = new Map([...pairs].map(([held, p]) => [p.by, { held, rate: p.rate }]));
  const item = (i) => { const s = standsFor.get(i), x = { ...i, ...money(i, curOf(i), i.due, billed(i), fixedOf.get(i.lease), s?.rate) }; if (pairs.has(i)) x.replaced = pairs.get(i).by.payment || true; if (s) Object.assign(x, { as: kind(s.held), unit: i.unit || s.held.unit, insteadOf: s.held.payment || true }); return x; };
  data = { ...data, items: data.items.map(item), invoices: data.invoices.map((v) => ({ ...v, ...money(v, v.currency || base, v.date) })) };
  const units = data.units.filter((u) => u.leasable && u.active).sort((a, b) => a.code.localeCompare(b.code, 'en', { numeric: true }));
  const normLease = (l) => ({ ...l, units: l.units || (l.unit ? [l.unit] : []), fixedRate: validFx(l.fixedRate) });
  const drafts = data.leases.map(normLease).filter((l) => l.status === 'DRAFT' && l.units.length), homeless = data.leases.map(normLease).filter((l) => !l.units.length && (l.status === 'DRAFT' || !DEAD.has(l.status)));
  const leases = data.leases.map(normLease).filter((l) => !DEAD.has(l.status) && l.units.length && l.start && l.end).map((l) => {
    // schedule: every payment Fusion has, for the eye. items: the ones that count, without a held payment that another one replaces, so no sum takes the same money twice
    const schedule = data.items.filter((i) => i.lease === l.number).sort((a, b) => a.due.localeCompare(b.due) || a.payment.localeCompare(b.payment)), items = schedule.filter((i) => !i.replaced);
    const currency = l.currency || schedule[0]?.own.currency || base, inLease = (i) => turn(i.own.amount, i.own.currency, currency, i.fx?.rate);          // a pound replacement on a dollar lease counts as its dollars
    const size = sum(data.units.filter((u) => l.units.includes(u.code)), (u) => u.size);
    const yearly = (k) => sum(items.filter((i) => kind(i) === k), (i) => i.amount) / months(l) * 12;
    const rent = yearly('rent'), service = yearly('service'), own = (k) => sum(items.filter((i) => kind(i) === k), inLease) / months(l) * 12;
    // the same numbers for each unit of the lease: by[code]
    const by = Object.fromEntries(data.units.filter((u) => l.units.includes(u.code)).map((u) => { const y = (k, v) => sum(items.filter((i) => kind(i) === k), (i) => v(i) * partOf(i, { ...l, size }, u)) / months(l) * 12, r = y('rent', (i) => i.amount), c = y('service', (i) => i.amount); return [u.code, { rent: r, service: c, own: { rent: y('rent', inLease), service: y('service', inLease) }, value: r + c, perMeter: u.size ? r / 12 / u.size : 0 }]; }));
    return { ...l, unit: l.units[0], currency, schedule, items, size, by, rent, service, own: { rent: own('rent'), service: own('service') }, value: rent + service, perMeter: size ? rent / 12 / size : 0 };
  });
  return { ...data, allUnits: data.units, units, leases, drafts, homeless, cur: on, baseCur: base, rates };
}

// what one unit looks like on a day: leased | ending | expired | upcoming | vacant
export function unitOn(m, code, day) {
  const mine = m.leases.filter((l) => l.units.includes(code)).sort((a, b) => a.start.localeCompare(b.start));
  const now = mine.find((l) => l.start <= day && day <= l.end), next = mine.find((l) => l.start > day), last = mine.filter((l) => l.end < day).pop();
  if (now) {
    const left = daysBetween(day, now.end), renewed = mine.some((l) => l !== now && l.start > now.start && l.end > now.end);
    return { state: left <= ENDING_DAYS && !renewed ? 'ending' : 'leased', lease: now, left };
  }
  if (next) return { state: 'upcoming', lease: next, left: daysBetween(day, next.start) };
  if (last) return { state: 'expired', lease: last, left: daysBetween(day, last.end) };
  return { state: 'vacant', lease: null, left: 0 };
}

// billing of one unit on a day: none | clear | late
export function billingOn(m, code, day) {
  const u = unitOn(m, code, day); if (!u.lease) return { state: 'none', late: [], lateAmount: 0 };
  const unit = m.units.find((x) => x.code === code), mine = m.leases.filter((l) => l.units.includes(code)), open = (l) => l.items.filter((i) => i.due <= day && !isBilled(i) && partOf(i, l, unit) > 0), late = mine.flatMap(open);
  return { state: late.length ? 'late' : 'clear', late, lateAmount: sum(mine, (l) => sum(open(l), (i) => i.amount * partOf(i, l, unit))) };
}

export function kpis(m, day) {
  const on = m.units.map((u) => ({ u, ...unitOn(m, u.code, day) })), busy = on.filter((x) => x.state === 'leased' || x.state === 'ending');
  const area = sum(m.units, (u) => u.size), busyArea = sum(busy, (x) => x.u.size), due = m.leases.flatMap((l) => l.items).filter((i) => i.due <= day);
  const late = due.filter((i) => !isBilled(i)), empty = on.filter((x) => x.state === 'vacant' || x.state === 'expired');
  const rate = avgRate(m), part = (x) => x.lease.by[x.u.code].value;          // a lease on three units is counted once
  return {
    units: m.units.length, busy: busy.length, area, busyArea, occupancy: area ? busyArea / area : 0,
    value: sum(busy, part),
    due: sum(due, (i) => i.amount), billed: sum(due.filter(isBilled), (i) => i.amount), late: sum(late, (i) => i.amount), lateCount: late.length, billedBase: sum(due.filter(isBilled), (i) => i.base), lateBase: sum(late, (i) => i.base),
    ending: on.filter((x) => x.state === 'ending').length, endingValue: sum(on.filter((x) => x.state === 'ending'), part),
    expired: on.filter((x) => x.state === 'expired').length, expiredValue: sum(on.filter((x) => x.state === 'expired'), part),
    empty: empty.length, emptyArea: sum(empty, (x) => x.u.size), rate, emptyValue: sum(empty, (x) => x.u.size) * rate * 12,
  };
}
// average monthly rent for one square metre, weighted by area, over each unit's latest lease
export function avgRate(m) {
  const latest = new Map(); for (const l of [...m.leases].sort((a, b) => a.end.localeCompare(b.end))) for (const c of l.units) if (l.by[c]?.perMeter) latest.set(c, l.by[c]);
  const list = m.allUnits.filter((u) => latest.has(u.code)), size = sum(list, (u) => u.size); return size ? sum(list, (u) => latest.get(u.code).perMeter * u.size) / size : 0;
}

export const quarter = (s) => `${s.slice(0, 4)}-Q${Math.ceil(Number(s.slice(5, 7)) / 3)}`;
export function byQuarter(m) {
  const out = new Map();
  for (const i of m.leases.flatMap((l) => l.items)) { const q = quarter(i.due), x = out.get(q) || { q, billed: 0, open: 0 }; x[isBilled(i) ? 'billed' : 'open'] += i.amount; out.set(q, x); }
  return [...out.values()].sort((a, b) => a.q.localeCompare(b.q));
}

// the stops of the time slider: the end of every month, and today
export function stops(m, today) {
  if (!m.leases.length) return [today];
  const first = m.leases.map((l) => l.start).sort()[0], lastEnd = m.leases.map((l) => l.end).sort().pop(), last = lastEnd > today ? lastEnd : today, out = new Set([today]);
  let y = Number(first.slice(0, 4)), mo = Number(first.slice(5, 7));
  for (let guard = 0; guard < 240; guard++) { const end = iso(new Date(Date.UTC(y, mo, 0))); if (end > last) break; out.add(end); if (++mo > 12) { mo = 1; y++; } }
  return [...out].sort();
}

// ---- data checks: what the system can notice by itself ----
const TAX = { rent: .01, service: .14 };          // table tax on rent, VAT on services
// places: the units that have a shop on the map, when the page knows them
export function checks(m, day, places) {
  const items = m.leases.flatMap((l) => l.items.map((i) => ({ ...i, customer: l.customer })));
  const late = items.filter((i) => i.due <= day && !isBilled(i)), loose = items.filter((i) => isBilled(i) && !i.linked);
  const noTax = m.invoices.filter((v) => !v.tax && v.amount), old = m.invoices.filter((v) => v.created && daysBetween(v.date, v.created) > 0);
  const wrongTax = m.invoices.filter((v) => { const on = items.filter((i) => i.invoice === v.number), all = sum(on, (i) => i.amount); return v.tax && all && on.every((i) => TAX[kind(i)]) && Math.abs(v.tax - v.own.amount * sum(on, (i) => i.amount * TAX[kind(i)]) / all) > .5; });
  const wrongFx = m.invoices.filter((v) => items.some((i) => i.invoice === v.number && i.fxMismatch));
  const waiting = lateDrafts(m, day), held = items.filter(isHeld);          // items has no held payment with a replacement, so these still need one
  const expired = m.units.map((u) => ({ u, ...unitOn(m, u.code, day) })).filter((x) => x.state === 'expired'), lost = places ? m.units.filter((u) => !places[u.code]) : [];
  const hollow = m.allUnits.filter((p) => p.level !== 'UNIT' && !m.allUnits.some((u) => u.level === 'UNIT' && u.code.startsWith(p.code + '-')));
  const pounds = m.leases.filter((l) => m.ledger && l.currency !== 'USD'), noRate = items.filter((i) => i.noFx || (late.includes(i) && i.own.currency !== m.baseCur && !i.fx?.exact)), lastRate = m.rates[m.rates.length - 1]?.date;
  return [
    { id: 'lateDraft', level: 'high', count: waiting.length, amount: 0, refs: waiting.map((l) => l.number) },
    { id: 'held', level: 'high', count: held.length, amount: sum(held, (i) => i.amount), refs: [...new Set(held.map((i) => i.lease))] },
    { id: 'pounds', level: 'high', count: pounds.length, amount: sum(pounds, (l) => l.value), refs: pounds.map((l) => l.number) },
    { id: 'noRate', level: 'high', count: noRate.length, amount: sum(noRate, (i) => i.amount), refs: [...new Set(noRate.map((i) => i.lease))] },
    { id: 'oldRate', level: 'high', count: m.ledger && (!lastRate || lastRate < day) ? 1 : 0, amount: 0, refs: lastRate ? [lastRate] : [] },
    { id: 'late', level: 'high', count: late.length, amount: sum(late, (i) => i.amount), refs: [...new Set(late.map((i) => i.lease))] },
    { id: 'expired', level: 'high', count: expired.length, amount: sum(expired, (x) => x.lease.by[x.u.code].value), refs: [...new Set(expired.map((x) => x.lease.number))] },
    { id: 'noTax', level: 'high', count: noTax.length, amount: sum(noTax, (v) => v.amount), refs: noTax.map((v) => v.number) },
    { id: 'wrongTax', level: 'high', count: wrongTax.length, amount: sum(wrongTax, (v) => v.amount), refs: wrongTax.map((v) => v.number) },
    { id: 'wrongFx', level: 'high', count: wrongFx.length, amount: sum(wrongFx, (v) => v.amount), refs: wrongFx.map((v) => v.number) },
    { id: 'noUnit', level: 'mid', count: m.homeless.length, amount: 0, refs: m.homeless.map((l) => l.number) },
    { id: 'noPlace', level: 'mid', count: lost.length, amount: 0, refs: lost.map((u) => short(u.code)) },
    { id: 'old', level: 'mid', count: old.length, amount: sum(old, (v) => v.amount), refs: old.map((v) => v.number) },
    { id: 'loose', level: 'mid', count: loose.length, amount: sum(loose, (i) => i.amount), refs: [...new Set(loose.map((i) => i.lease))] },
    { id: 'hollow', level: 'low', count: hollow.length, amount: 0, refs: hollow.map((p) => p.code) },
  ];
}

// ---- what changed between two reads of Fusion ----
export function changes(a, b) {
  if (!a || !b) return [];
  const out = [], was = new Map(a.leases.map((l) => [l.number, l]));
  const known = new Set([...a.drafts, ...a.homeless].map((l) => l.number));
  for (const l of [...b.drafts, ...b.homeless]) if (l.status === 'DRAFT' && !known.has(l.number)) out.push({ id: 'newDraft', lease: l.number, unit: l.units[0] || '' });
  for (const l of b.leases) {
    const o = was.get(l.number);
    if (!o) { out.push({ id: 'newLease', lease: l.number, unit: l.unit }); continue; }
    if (o.end !== l.end) out.push({ id: 'newEnd', lease: l.number, unit: l.unit, value: l.end });
    const byCur = (x) => x.items.filter(isBilled).reduce((a, i) => a.set(i.own.currency, (a.get(i.own.currency) || 0) + i.own.amount), new Map()), before = byCur(o);          // a dollar lease can be invoiced in pounds
    for (const [currency, after] of byCur(l)) { const value = after - (before.get(currency) || 0); if (value > 0) out.push({ id: 'billed', lease: l.number, unit: l.unit, value, currency }); }
  }
  const ra = a.rates[a.rates.length - 1], rb = b.rates[b.rates.length - 1]; if (ra && rb && (ra.date !== rb.date || ra.rate !== rb.rate)) out.push({ id: 'rate', unit: '', value: rb.rate, date: rb.date });
  for (const l of a.leases) if (!b.leases.some((x) => x.number === l.number)) out.push({ id: 'gone', lease: l.number, unit: l.unit });
  return out;
}

export const csv = (head, rows) => '\ufeff' + [head, ...rows].map((r) => r.map((v) => { const t = String(v ?? ''), safe = /^[=+\-@\t\r]/.test(t) && !/^-?\d+(\.\d+)?$/.test(t) ? "'" + t : t; return /[",\n]/.test(safe) ? '"' + safe.replace(/"/g, '""') + '"' : safe; }).join(',')).join('\r\n');
