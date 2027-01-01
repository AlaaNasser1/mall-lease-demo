import { API } from './config.js?v=4dcce71c';
import { T } from './strings.js?v=4dcce71c';
import * as M from './model.js?v=4dcce71c';
import { FloorMap, panZoom, floorBox, cleanSvg, autoLink, SHAPES, ICONS } from './map.js?v=4dcce71c';

const $ = (s, r = document) => r.querySelector(s);
const h = (tag, props = {}, ...kids) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(props)) { if (v == null || v === false) continue; if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'class') e.className = v; else if (k in e && k !== 'list' && typeof v !== 'string') e[k] = v; else e.setAttribute(k, v); } e.append(...kids.flat().filter((x) => x != null && x !== false)); return e; };
const num = (n, d = 0) => Number(n).toLocaleString('en-US', { maximumFractionDigits: d });
const compact = (n) => Math.abs(n) >= 1e6 ? num(n / 1e6, 2) + 'M' : Math.abs(n) >= 1e4 ? num(n / 1e3, 1) + 'K' : num(n, Math.abs(n) < 100 ? 2 : 0);
const cash = (n) => num(n, Math.abs(n) < 100 ? 2 : 0), rough = (n) => { const p = n >= 100 ? 10 ** (Math.floor(Math.log10(n)) - 1) : 1; return num(Math.round(n / p) * p); };
const pct = (n) => num(n * 100, 0) + '%';
const LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname);
const now = new Date(), TODAY = new URLSearchParams(location.search).get('today') || `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
const S = { lang: localStorage.getItem('lang') || 'ar', cur: localStorage.getItem('cur') || 'USD', tab: 'map', mode: 'status', unit: null, day: new URLSearchParams(location.search).get('day') || TODAY, report: 'roll', raw: null, m: null, server: null, user: null, lost: 0, tries: 0, busy: false, round: 0, playing: null, flash: new Set() };
const t = () => T[S.lang], unit = (c = S.m.cur) => t().cur[c] || c;
const day = (s) => s ? M.toDate(s).toLocaleDateString(S.lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '';
const ltr = (s) => h('bdi', { dir: 'ltr' }, s), iso = (s) => `\u2066${s}\u2069`;          // keeps a code such as 102_103 in order inside Arabic: an element, or plain text
const icon = (name) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); s.setAttribute('viewBox', '0 0 16 16'); s.setAttribute('class', 'ico'); s.setAttribute('aria-hidden', 'true'); p.setAttribute('d', ICONS[name]); s.append(p); return s; };
let floor, mapFile, mapInfo, entered = false;

// ---- colours of the map. ink is the text colour that reads on each fill ----
const FILL = {
  leased: ['#1d5fae', '#fff'], ending: ['#fbb315', '#1c1a12'], expired: ['#c93233', '#fff'], upcoming: ['#9dc8f7', '#10233a'], vacant: ['url(#vacant-hatch)', '#33404d'],
  lateDraft: ['#fbdcdc', '#7d1718'], clear: ['#1d5fae', '#fff'], late: ['#f47230', '#20130a'], none: ['url(#vacant-hatch)', '#33404d'],
};
const RAMP = ['#9dc8f7', '#6aabf1', '#338ced', '#2370cd', '#1757ac', '#0e3d7e'];
const rateStep = (v, lo, hi) => hi === lo ? 3 : Math.min(5, Math.floor((v - lo) / (hi - lo) * 6));

const brandOf = (L) => { const nm = L?.name?.trim(); return nm && nm !== L.number ? nm : (L?.customer || L?.number || ''); };
const mapBrand = (L, code) => { const b = brandOf(L), s = M.short(code); return b.replace(new RegExp(`[\\s\\-_]+${s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`), '').trim() || b; };
const draftOf = (code) => (S.m ? M.draftsOf(S.m, code, TODAY)[0] : null) || null, lateOf = (l) => l ? M.draftLate(l, TODAY) : 0;          // the draft with the longest delay comes first
const stageText = (l) => t().stage[M.stageOf(l)] || l.status;
const BRAND_LOGOS = [
  [/\brado\b/i, 'logos/rado.jpg'], [/btc\s*exclusive/i, 'logos/btc-exclusive.jpg'], [/\bbtc\b|بي\s*تي\s*سي/i, 'logos/btc.jpg'],
  [/zara/i, 'logos/zara.jpg'], [/parfois/i, 'logos/parfois.jpg'], [/samsonite/i, 'logos/samsonite.jpg'], [/flormar/i, 'logos/flormar.jpg'],
  [/dejavu/i, 'logos/dejavu.jpg'], [/u\.?s\.?\s*polo/i, 'logos/us-polo.jpg'], [/splash/i, 'logos/splash.jpg'], [/penti/i, 'logos/penti.jpg'],
  [/adidas/i, 'logos/adidas.jpg'], [/mango/i, 'logos/mango.jpg'], [/starbucks/i, 'logos/starbucks.jpg'], [/bershka/i, 'logos/bershka.jpg'],
  [/massimo\s*dutti/i, 'logos/massimo-dutti.jpg'], [/swarovski/i, 'logos/swarovski.jpg'], [/pandora/i, 'logos/pandora.jpg'],
  [/lc\s*waikiki/i, 'logos/lc-waikiki.jpg'], [/\baldo\b/i, 'logos/aldo.jpg'],
];
const logoOf = (L) => { if (!L) return ''; const hay = `${L.name || ''} ${L.customer || ''}`; return BRAND_LOGOS.find(([re]) => re.test(hay))?.[1] || ''; };
const logoImg = (src, alt = '', cls = 'brand-img') => src ? h('img', { src, alt, class: cls, loading: 'lazy' }) : '';

const draftFor = (code, on) => { const d = draftOf(code); return !on.lease || on.state === 'expired' || lateOf(d) ? d : null; };
function unitView(code) {
  const u = S.m.units.find((x) => x.code === code); if (!u) return null;
  const on = M.unitOn(S.m, code, S.day), L = on.lease, dr = draftFor(code, on), late = lateOf(dr), st = t();
  let fill, ink, ic, small;
  if (S.mode === 'billing') { const b = M.billingOn(S.m, code, S.day);[fill, ink] = FILL[b.state]; ic = b.state; small = b.state === 'late' ? compact(b.lateAmount) + ' ' + unit() : b.state === 'clear' ? st.payShort : st.bill.none; }
  else if (S.mode === 'rate') {
    const rates = S.m.units.map((x) => M.unitOn(S.m, x.code, S.day).lease?.by[x.code].perMeter).filter(Boolean), has = L?.by[code].perMeter, step = has ? rateStep(has, Math.min(...rates), Math.max(...rates)) : -1;
    fill = has ? RAMP[step] : FILL.none[0]; ink = has ? (step > 2 ? '#fff' : '#10233a') : FILL.none[1]; ic = on.state; small = has ? cash(has) + ' ' + unit() : st.bill.none;
  } else { [fill, ink] = late && !L ? FILL.lateDraft : FILL[on.state]; ic = late && !L ? 'alarm' : on.state; small = on.state === 'vacant' ? (dr ? mapBrand(dr, code) : st.state.vacant) : mapBrand(L, code); }
  const logo = S.mode === 'status' ? logoOf(L || dr) : '';
  return { fill, ink, icon: ic, logo, alarm: late > 0, lines: [M.short(code), small, late ? st.alarm.short : dr ? (L ? st.draftNew : st.draftShort) : num(u.size, 1) + ' ' + st.m2], label: `${st.unit} ${M.short(code)}, ${st.state[on.state]}${L ? ', ' + brandOf(L) : ''}${dr ? ', ' + brandOf(dr) + ' (' + (late ? st.alarm.short : st.draftShort) + ')' : ''}` };
}

// ---- frame ----
function frame() {
  const s = t(), d = S.raw; document.documentElement.lang = S.lang; document.documentElement.dir = s.dir; document.title = s.title;
  $('#title').textContent = s.title; $('#place').textContent = s.place;
  $('#tabs').replaceChildren(...Object.entries(s.tabs).map(([k, v]) => h('button', { type: 'button', 'aria-current': S.tab === k ? 'page' : null, onclick: () => { S.tab = k; stop(); draw(); } }, v)));
  $('#lang').textContent = s.other; $('#lang').lang = S.lang === 'ar' ? 'en' : 'ar'; $('#refresh').textContent = s.refresh; $('#refresh').hidden = d?.mode === 'sample'; $('#out').textContent = s.login.out; $('#out').hidden = !S.user; document.body.classList.toggle('signed-out', !S.m);
  $('#cur').hidden = !(S.m?.rates.length || S.m?.leases.some((l) => l.fixedRate)); $('#cur').setAttribute('aria-label', s.curName); $('#cur').replaceChildren(...['USD', 'EGP'].map((c) => h('button', { type: 'button', 'aria-pressed': String(S.m?.cur === c), onclick: () => { S.cur = c; localStorage.setItem('cur', c); S.m = M.build(S.raw, c); stop(); if (S.tab === 'map') { frame(); syncMap(); } else draw(); } }, s.cur[c])));
  syncFxChip();
  const mode = d?.mode || 'sample', at = d?.readAt ? new Date(d.readAt) : null, same = at && at.toDateString() === new Date().toDateString();
  $('#mode').className = 'mode ' + (S.lost ? 'lost' : mode); $('#mode').replaceChildren(h('b', {}, S.lost ? s.lost : s[mode]), h('span', {}, at ? `${s.readAt} ${same ? '' : day(M.iso(at)) + ' '}` : s.never, at ? ltr(at.toLocaleTimeString('en-GB')) : ''));
  $('#note').hidden = !S.lost; $('#note').textContent = S.lost ? s.lostNote : '';
}
function syncFxChip(forDay = S.tab === 'map' ? S.day : TODAY) {
  const chip = $('#fx-chip'), s = t();
  if (!S.m?.ledger) { chip.hidden = true; return; }
  const fx = M.rateOn(S.m.rates, forDay);
  chip.hidden = false; chip.className = 'fx-chip' + (fx?.exact ? '' : ' stale');
  chip.replaceChildren(h('b', {}, fx ? ltr(`1$ = ${num(fx.rate, 2)}`) : '–', fx ? ' ' + s.cur.EGP : ''), h('span', {}, fx ? `${s.lastRate} ${day(fx.date)}` : s.noRates));
}
const draw = () => { frame(); hideTip(); if (!S.m) return S.server === 'live' ? drawLogin() : undefined; ({ map: drawMap, billing: drawBilling, reports: drawReports })[S.tab](); };

function tiles() {
  const s = t(), k = M.kpis(S.m, S.day), cur = unit(), other = (v) => S.m.cur !== S.m.baseCur ? `${compact(v)} ${unit(S.m.baseCur)} · ` : '', tile = (label, value, u, sub, cls) => h('div', { class: 'tile ' + (cls || '') }, h('dt', {}, label), h('dd', {}, h('strong', {}, ltr(value)), u && h('span', {}, ' ' + u), h('small', {}, sub)));
  syncFxChip(S.day);
  return h('dl', { class: 'tiles' },
    tile(s.k.occupancy, pct(k.occupancy), '', `${k.busy} ${s.of} ${k.units} ${s.units} · ${num(k.busyArea, 1)} ${s.m2}`),
    tile(s.k.value, compact(k.value), cur, `${s.vacantShort}: ${compact(k.emptyValue)} ${cur} ${s.perYear}`),
    tile(s.k.billed, compact(k.billed), cur, k.due ? `${other(k.billedBase)}${pct(k.billed / k.due)} ${s.ofDue}` : ''),
    tile(s.k.late, compact(k.late), cur, `${other(k.lateBase)}${k.lateCount} ${s.payments}`, k.late ? 'warn' : ''),
    k.expired ? tile(s.k.expired, String(k.expired), '', `${compact(k.expiredValue)} ${cur} ${s.perYear}`, 'bad') : tile(s.k.ending, String(k.ending), '', k.ending ? `${compact(k.endingValue)} ${cur} ${s.perYear}` : s.noneEnding, k.ending ? 'warn' : ''));
}

// the red strip: drafts after their start date, on the map and on the billing tab
function alarm() {
  const s = t(), list = M.lateDrafts(S.m, TODAY); if (!list.length) return '';
  const open = (l) => { S.tab = 'map'; S.unit = l.units.find((c) => S.m.units.some((u) => u.code === c)) || null; stop(); draw(); };
  return h('section', { class: 'alarm', 'aria-label': s.alarm.title }, h('span', { class: 'bell' }, icon('alarm')), h('div', {}, h('b', {}, `${s.alarm.title}: `, ltr(String(list.length))), h('small', {}, s.alarm.basis(day(TODAY)))),
    h('div', { class: 'who-late' }, ...list.slice(0, list.length > 2 ? 1 : 2).map((l) => h('button', { type: 'button', onclick: () => open(l) }, h('b', {}, brandOf(l)), h('span', {}, `${s.lease} `, ltr(l.number), l.units.length ? [` · ${s.unit} `, ltr(M.names(l))] : ''), h('span', {}, s.alarm.late(lateOf(l))))), list.length > 2 && h('button', { type: 'button', onclick: () => { S.tab = 'reports'; S.report = 'drafts'; stop(); draw(); } }, s.alarm.all)));
}

// ---- map tab ----
function legend() {
  const s = t();
  if (S.mode === 'rate') { const r = S.m.units.map((u) => M.unitOn(S.m, u.code, S.day).lease?.by[u.code].perMeter).filter(Boolean); return h('div', { class: 'legend' }, r.length ? [ltr(cash(Math.min(...r))), h('i', { class: 'ramp' }, ...RAMP.map((c) => h('b', { style: 'background:' + c }))), ltr(cash(Math.max(...r))), h('span', {}, s.rateLegend(unit()))] : ''); }
  const keys = S.mode === 'status' ? ['leased', 'ending', 'expired', 'upcoming', 'vacant'] : ['clear', 'late', 'none'], names = S.mode === 'status' ? s.state : s.bill;
  const count = (k) => S.m.units.filter((u) => (S.mode === 'status' ? M.unitOn(S.m, u.code, S.day) : M.billingOn(S.m, u.code, S.day)).state === k).length;
  const fixedUnits = S.m.units.filter((u) => M.unitOn(S.m, u.code, S.day).lease?.fixedRate);
  const fixedLeases = [...new Set(fixedUnits.map((u) => M.unitOn(S.m, u.code, S.day).lease.number))];
  const lateUnits = S.m.units.filter((u) => lateOf(draftOf(u.code))).length;
  const jumpFixed = () => { if (!fixedUnits.length) return; const i = fixedUnits.findIndex((u) => u.code === S.unit); S.unit = fixedUnits[(i + 1) % fixedUnits.length].code; hideTip(); syncMap(); };
  return h('ul', { class: 'legend' }, ...keys.filter((k) => k !== 'upcoming' || count(k)).map((k) => h('li', {}, h('i', { class: 'sw ' + k, style: FILL[k][0].startsWith('#') ? `background:${FILL[k][0]};color:${FILL[k][1]}` : '' }, icon(k)), names[k], h('b', {}, count(k)))), lateUnits > 0 && h('li', {}, h('i', { class: 'sw late-draft' }, icon('alarm')), s.alarm.short, h('b', {}, lateUnits)), floor.others > 0 && h('li', {}, h('i', { class: 'sw rest' }), s.others), fixedLeases.length > 0 && h('li', {}, h('button', { type: 'button', class: 'fx-pill', onclick: jumpFixed }, s.fxFixedCount(fixedLeases.length))));
}
function slider() {
  const s = t(), list = M.stops(S.m, TODAY); let i = list.indexOf(S.day); if (i < 0) i = list.length - 1;
  const input = h('input', { type: 'range', min: '0', max: String(list.length - 1), step: '1', 'aria-label': s.asOf, 'aria-valuetext': day(S.day), oninput: (e) => { stop(); go(list[e.target.value]); } }); input.value = String(i);
  return h('div', { class: 'time' }, h('button', { type: 'button', id: 'play', onclick: () => S.playing ? (stop(), syncMap()) : play(list) }, S.playing ? s.pause : s.play), input, h('output', {}, h('span', {}, s.asOf + ' '), h('b', {}, day(S.day)), S.day === TODAY ? h('em', {}, s.today) : ''));
}
function play(list) { let i = list.indexOf(S.day); if (i < 0 || i === list.length - 1) i = -1; const step = () => { i++; go(list[i]); if (i >= list.length - 1) { stop(); syncMap(); } }; S.playing = setInterval(step, 1100); step(); }
function stop() { clearInterval(S.playing); S.playing = null; }
function go(d) { S.day = d; syncMap(); }

function drawMap() {
  const s = t();
  $('#main').className = 'map-tab'; $('#main').replaceChildren(h('div', { id: 'kpi' }), h('section', { class: 'plan' },
    h('div', { class: 'tools' }, h('div', { class: 'seg', role: 'group', 'aria-label': s.colour }, ...Object.entries(s.modes).map(([k, v]) => h('button', { type: 'button', 'data-mode': k, onclick: () => { S.mode = k; syncMap(); } }, v))), h('div', { id: 'legend' })),
    h('div', { class: 'floor-box' }, h('div', { id: 'floor', class: 'floor-host' }), h('div', { class: 'zoom' }, h('button', { type: 'button', onclick: () => floor.near() }, s.near), h('button', { type: 'button', onclick: () => floor.nav.whole() }, s.whole), h('button', { type: 'button', 'aria-label': s.bigger, title: s.bigger, onclick: () => floor.nav.scale(1 / 1.5, null, null, 300) }, '+'), h('button', { type: 'button', 'aria-label': s.smaller, title: s.smaller, onclick: () => floor.nav.scale(1.5, null, null, 300) }, '−'))), h('div', { id: 'spare', class: 'spare' }), h('div', { id: 'time' }), h('div', { class: 'foot' }, h('span', {}, mapInfo.schematic ? s.schematic : mapInfo.demo ? s.placed : mapInfo.name), LOCAL && h('button', { type: 'button', class: 'quiet', onclick: setup }, s.setup))),
    h('aside', { id: 'side', class: 'side' }));
  floor = new FloorMap($('#floor'), { onPick: (c) => { S.unit = S.unit === c ? null : c; hideTip(); syncMap(); }, onHover: hover }); floor.show(mapFile, mapInfo.units); syncMap(); floor.near(entered ? 0 : 1600); entered = true;
}
function syncMap() {
  if (S.tab !== 'map') return; const keep = document.activeElement?.closest?.('#time') ? document.activeElement.tagName : '';
  $('#kpi').replaceChildren(alarm(), tiles()); $('#legend').replaceChildren(legend()); $('#time').replaceChildren(slider()); if (keep) $('#time ' + keep)?.focus();
  document.querySelectorAll('[data-mode]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === S.mode)));
  spare(); floor.paint(unitView, S.unit, S.flash); S.flash = new Set(); drawSide();
}
// units that Fusion has and the drawing does not: a row of buttons under the map, so none of them goes missing
function spare() {
  const s = t(), list = S.m.units.filter((u) => !floor.shape(u.code)), box = $('#spare'); box.hidden = !list.length; if (!list.length) return;
  box.replaceChildren(h('span', {}, `${s.noPlace}: `, h('b', {}, String(list.length))), h('div', {}, ...list.map((u) => { const v = unitView(u.code), flat = v.fill.startsWith('#'); return h('button', { type: 'button', class: (flat ? '' : 'open') + (v.alarm ? ' ring' : '') + (S.flash.has(u.code) ? ' flash' : ''), style: flat ? `background:${v.fill};color:${v.ink}` : '', 'aria-pressed': String(S.unit === u.code), 'aria-label': v.label, onclick: () => { S.unit = S.unit === u.code ? null : u.code; hideTip(); syncMap(); }, onpointermove: (e) => hover(u.code, e), onpointerleave: hideTip }, icon(v.icon), ltr(M.short(u.code))); })));
}
function hover(code, e, el) {
  if (!code || code === S.unit) return hideTip(); const s = t(), u = S.m.units.find((x) => x.code === code); if (!u) return; const on = M.unitOn(S.m, code, S.day), b = M.billingOn(S.m, code, S.day), L = on.lease, dr = draftFor(code, on), r = el?.getBoundingClientRect(), logo = logoOf(L || dr);
  tip([h('div', { class: 'tip-head' }, logoImg(logo, '', 'tip-logo'), h('div', {}, h('b', {}, s.unit + ' ', ltr(M.short(code))), h('span', {}, s.state[on.state]))), lateOf(dr) > 0 && h('span', { class: 'tip-alarm' }, `${s.alarm.short}: ${s.alarm.late(lateOf(dr))}`), L && h('span', {}, brandOf(L) + (L.customer && L.customer !== brandOf(L) ? ` · ${L.customer}` : '')), dr && h('span', {}, `${s.draftShort}: ${brandOf(dr)}${dr.customer && dr.customer !== brandOf(dr) ? ` · ${dr.customer}` : ''}`), (L?.fixedRate || dr?.fixedRate) > 0 && h('span', { class: 'tip-fx' }, s.fxFixedBadge(num(L?.fixedRate || dr?.fixedRate, 4))), L && h('span', {}, `${s.rent}: ${cash(L.by[code].rent)} ${unit()}`), b.late.length > 0 && h('span', {}, `${s.bill.late}: ${cash(b.lateAmount)} ${unit()}`)], e ? e.clientX : r.x + r.width / 2, e ? e.clientY : r.y + 20);
}
function tip(kids, x, y) { const e = $('#tip'); e.replaceChildren(...kids.filter(Boolean)); e.hidden = false; const w = e.offsetWidth, hh = e.offsetHeight; e.style.left = Math.max(8, Math.min(innerWidth - w - 8, x + 14)) + 'px'; e.style.top = (y + hh + 24 > innerHeight ? y - hh - 12 : y + 16) + 'px'; }
function hideTip() { $('#tip').hidden = true; }

function drawSide() {
  const s = t(), box = $('#side'); if (box.dataset.unit !== (S.unit || '')) { box.dataset.unit = S.unit || ''; box.scrollTop = 0; }          // another unit starts at the top, a refresh keeps the place
  if (!S.unit) return box.replaceChildren(h('p', { class: 'empty' }, s.pick));
  const u = S.m.units.find((x) => x.code === S.unit), on = M.unitOn(S.m, S.unit, S.day), L = on.lease, line = (a, b) => h('div', {}, h('dt', {}, a), h('dd', {}, b));
  const head = h('div', { class: 'side-head' }, h('h2', {}, s.unit + ' ', ltr(M.short(S.unit))), h('span', { class: 'chip ' + on.state }, icon(on.state), s.state[on.state]), h('button', { type: 'button', class: 'quiet', onclick: () => { S.unit = null; syncMap(); } }, s.close));
  const box1 = (dr, late = lateOf(dr)) => h('div', { class: 'draft-box' + (late ? ' late-draft' : '') }, late ? h('p', { class: 'why' }, icon('alarm'), h('span', {}, h('b', {}, s.alarm.box), `${s.alarm.late(late)}. ${s.alarm.basis(day(TODAY))}.`)) : '', h('div', { class: 'brand-row' }, logoImg(logoOf(dr), brandOf(dr), 'brand-img sm'), h('div', {}, late ? '' : h('b', {}, s.draftNote), h('p', {}, `${brandOf(dr)}${dr.customer && dr.customer !== brandOf(dr) ? ` · ${dr.customer}` : ''}`))), h('dl', { class: 'facts' }, line(s.lease, ltr(dr.number)), line(s.leaseStage, stageText(dr)), dr.start && dr.end ? line(s.period, `${day(dr.start)} – ${day(dr.end)}`) : '', dr.currency ? line(s.leaseCur, unit(dr.currency)) : '', dr.fixedRate ? line(s.fxCol, [ltr(num(dr.fixedRate, 4)), ' ' + unit(S.m.baseCur), h('small', {}, s.fxFixedNote)]) : ''));
  const drafts = M.draftsOf(S.m, S.unit, TODAY), lateBoxes = drafts.filter((d) => lateOf(d)).map((d) => box1(d)), draftBoxes = !L || on.state === 'expired' ? drafts.filter((d) => !lateOf(d)).map((d) => box1(d)) : [];
  if (!L) {
    return box.replaceChildren(head, ...lateBoxes, h('p', {}, s.vacantText(`${rough(u.size * M.avgRate(S.m) * 12)} ${unit()}`)),
      ...draftBoxes,
      h('dl', { class: 'facts' }, line(s.area, `${num(u.size, 1)} ${s.m2}`)));
  }
  const when = on.state === 'expired' ? s.daysOver(-on.left) : on.state === 'upcoming' ? s.startsIn(on.left) : s.daysLeft(on.left);
  const fx = M.rateOn(S.m.rates, S.day), ownToo = (v) => L.currency !== S.m.cur && h('small', {}, `${cash(v)} ${unit(L.currency)}`), both = (v, own) => [`${cash(v)} ${unit()}`, ownToo(own)];
  const second = (i) => i.replaced && i.own.currency === S.m.cur ? null : i.own.currency !== S.m.cur ? [i.own.amount, i.own.currency] : S.m.cur !== S.m.baseCur ? [i.base, S.m.baseCur] : null;          // the same payment in the other currency
  const many = L.units.length > 1, own = L.by[S.unit], mine = L.schedule.map((i) => [i, M.partOf(i, L, u)]).filter(([, p]) => p);          // on a lease with several units: the payments of this one
  const pays = mine.map(([i, p]) => { const st = M.payState(i, S.day); return h('li', { class: st }, h('i', {}, icon(st)), h('div', {}, h('b', {}, day(i.due)), h('span', {}, s.kind[M.kind(i)] + (i.insteadOf ? ` · ${s.insteadOf}` : '')), h('span', { class: 'pay-chip' }, s.pay[st])), h('div', { class: 'amt' }, h('b', {}, ltr(i.noFx ? '–' : cash(i.amount * p))), second(i) && (i.fx || i.noFx) ? h('span', { class: i.fxMismatch ? 'fx-warn' : '' }, `${cash(second(i)[0] * p)} ${unit(second(i)[1])}${i.fx ? ` · ${num(i.fx.rate, 4)}${i.fx.fixed ? ` (${s.fxFixedTag})` : ''}` : ''}${i.fxMismatch ? ` · ${s.fxMismatch}` : ''}`) : i.fxMismatch ? h('span', { class: 'fx-warn' }, `${num(i.fx.rate, 4)} · ${s.fxMismatch}`) : '', i.invoice ? h('span', {}, s.invoice + ' ', ltr(i.invoice)) : '')); });
  const fxRow = L.fixedRate ? line(s.fxCol, [ltr(num(L.fixedRate, 4)), ' ' + unit(S.m.baseCur), h('small', {}, s.fxFixedNote)]) : fx ? line(s.fx, [ltr(num(fx.rate, 4)), ' ' + unit(S.m.baseCur), h('small', {}, day(fx.date))]) : '';
  const shown = brandOf(L), bLogo = logoOf(L);
  box.replaceChildren(head, ...lateBoxes, L.fixedRate ? h('p', { class: 'fx-banner' }, s.fxFixedBadge(num(L.fixedRate, 4))) : '',
    h('div', { class: 'brand-row' }, logoImg(bLogo, shown, 'brand-img'), h('div', {}, h('p', { class: 'who' }, shown), h('p', { class: 'when' }, when))), ...draftBoxes,
    h('dl', { class: 'facts' }, L.customer && L.customer !== shown ? line(s.tenant, L.customer) : '', line(s.lease, ltr(L.number)), line(s.leaseStage, stageText(L)), line(s.period, `${day(L.start)} – ${day(L.end)}`), line(s.area, `${num(u.size, 1)} ${s.m2}`), many ? [line(s.leaseUnits, ltr(M.names(L))), line(s.leaseArea, `${num(L.size, 1)} ${s.m2}`), line(s.leaseRent, both(L.rent, L.own.rent))] : '', S.m.ledger ? line(s.leaseCur, unit(L.currency)) : '', fxRow, line(s.rent, both(own.rent, own.own.rent)), own.service ? line(s.service, both(own.service, own.own.service)) : '', line(s.rate, `${cash(own.perMeter)} ${unit()}`)),
    h('h3', {}, `${s.schedule} (${unit()})`), h('ul', { class: 'pays' }, ...pays));
}

// ---- billing tab ----
function drawBilling() {
  const s = t(), q = M.byQuarter(S.m), leases = [...S.m.leases].sort((a, b) => a.unit.localeCompare(b.unit, 'en', { numeric: true })), quarters = q.map((x) => x.q);
  const cell = (l, k) => { const it = l.items.filter((i) => M.quarter(i.due) === k); if (!it.length) return h('td', { class: 'nil' }, '–'); const st = M.cellState(it, TODAY), sum = it.reduce((a, i) => a + i.amount, 0), blind = it.some((i) => i.noFx); return h('td', { class: st }, h('span', { class: 'cell' }, icon(st), ltr(blind ? '–' : num(sum)), !blind && h('small', {}, unit()), h('span', { class: 'sr' }, s.pay[st]))); };
  const inAll = () => h('span', { class: 'money-note' }, s.allIn[S.m.cur] || unit());
  $('#main').className = 'billing-tab'; $('#main').replaceChildren(h('div', { id: 'kpi' }, alarm(), (() => { const d = S.day; S.day = TODAY; const x = tiles(); S.day = d; return x; })()),
    h('section', { class: 'panel' }, h('div', { class: 'money-head' }, h('h2', {}, s.quarters), inAll()), h('ul', { class: 'legend' }, h('li', {}, h('i', { class: 'dot b' }), s.billedS), h('li', {}, h('i', { class: 'dot o' }), s.openS)), h('div', { class: 'chart', id: 'chart' })),
    h('section', { class: 'panel' }, h('div', { class: 'money-head' }, h('h2', {}, s.matrix), inAll()), h('ul', { class: 'legend keys' }, ...['billed', 'late', 'held', 'future'].filter((k) => k !== 'held' || S.m.leases.some((l) => l.items.some(M.isHeld))).map((k) => h('li', { class: k }, h('i', {}, icon(k)), s.pay[k]))), h('div', { class: 'scroll' }, h('table', { class: 'matrix' }, h('thead', {}, h('tr', {}, h('th', {}, s.unit), h('th', {}, s.tenant), ...quarters.map((k) => h('th', { class: 'n' }, ltr(k.slice(5) + ' ' + k.slice(0, 4)))))), h('tbody', {}, ...leases.map((l) => h('tr', {}, h('th', { scope: 'row' }, ltr(M.names(l))), h('td', { class: 'name' }, h('span', { class: 'tbl-brand' }, logoImg(logoOf(l), brandOf(l), 'brand-img xs'), brandOf(l))), ...quarters.map((k) => cell(l, k)))))))));
  columns($('#chart'), q);
}
function columns(host, q) {
  const s = t(), NS = 'http://www.w3.org/2000/svg', W = host.clientWidth, H = host.clientHeight, L = 50, B = 30, top = 22, max = Math.max(...q.map((x) => x.billed + x.open), 1), raw = max / 4, mag = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].map((x) => x * mag).find((x) => x >= raw), hi = step * Math.ceil(max / step), y = (v) => top + (H - B - top) * (1 - v / hi), band = (W - L - 8) / q.length, bw = Math.min(24, band * .6);
  const e = (n, a, txt) => { const x = document.createElementNS(NS, n); for (const k in a) x.setAttribute(k, a[k]); if (txt != null) x.textContent = txt; return x; }, svg = e('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, style: 'width:100%;height:100%', role: 'img', 'aria-label': s.quarters });
  for (let v = 0; v <= hi + 1e-6; v += step) svg.append(e('line', { x1: L, x2: W - 4, y1: y(v), y2: y(v), class: 'grid' }), e('text', { x: L - 8, y: y(v) + 4, 'text-anchor': 'end', class: 'tick' }, hi >= 1e4 ? (v ? num(v / 1e3, 1) + 'K' : '0') : num(v)));
  const capped = (x, y0, w, hh, r) => `M${x} ${y0 + hh}V${y0 + r}q0 ${-r} ${r} ${-r}h${w - 2 * r}q${r} 0 ${r} ${r}V${y0 + hh}z`;
  q.forEach((d, i) => {
    const x = L + band * i + (band - bw) / 2, a = y(d.billed), b = y(d.billed + d.open), base = y(0), gap = d.billed && d.open ? 2 : 0;
    if (d.billed) svg.append(e('path', { d: d.open ? `M${x} ${base}V${a}h${bw}V${base}z` : capped(x, a, bw, base - a, Math.min(4, base - a)), class: 'c-b' }));
    if (d.open && a - b - gap > .5) svg.append(e('path', { d: capped(x, b, bw, a - b - gap, Math.min(4, a - b - gap)), class: 'c-o' }));
    // leases of many years make thin columns: then one label a year, and the rest on hover
    if (band >= 46 || d.q.endsWith('Q1')) svg.append(e('text', { x: x + bw / 2, y: b - 7, 'text-anchor': 'middle', class: 'cap' }, compact(d.billed + d.open)), e('text', { x: x + bw / 2, y: H - 9, 'text-anchor': 'middle', class: 'tick' }, d.q.slice(5) + ' ' + d.q.slice(2, 4)));
    const hit = e('rect', { x: L + band * i, y: top, width: band, height: H - B - top, fill: 'transparent', tabindex: 0, 'aria-label': `${d.q}: ${s.billedS} ${num(d.billed)} ${unit()}, ${s.openS} ${num(d.open)} ${unit()}` }), show = (cx, cy) => tip([h('b', {}, ltr(d.q.replace('-', ' '))), h('span', {}, h('i', { class: 'dot b' }), ` ${s.billedS}: ${num(d.billed)} ${unit()}`), h('span', {}, h('i', { class: 'dot o' }), ` ${s.openS}: ${num(d.open)} ${unit()}`)], cx, cy);
    hit.addEventListener('pointermove', (ev) => show(ev.clientX, ev.clientY)); hit.addEventListener('pointerleave', hideTip); hit.addEventListener('focus', () => { const r = hit.getBoundingClientRect(); show(r.x + r.width / 2, r.y + 20); }); hit.addEventListener('blur', hideTip); svg.append(hit);
  });
  host.replaceChildren(svg);
}

// ---- reports tab ----
function reportRows(id) {
  const s = t(), m = S.m, on = m.units.map((u) => ({ u, ...M.unitOn(m, u.code, TODAY) })), N = (key, d = 0) => ({ key, n: true, d }), C = (key) => N(`${key} (${unit()})`), two = (v) => Math.round(v * 100) / 100, into = (i, c) => i.own.currency === c ? i.own.amount : i.fx ? two(M.turn(i.own.amount, i.own.currency, c, i.fx.rate)) : '';
  if (id === 'drafts') return { cols: [s.unit, s.tenant, s.lease, s.leaseStage, s.start, s.end, N(s.lateSince), s.leaseCur, N(s.fxFixed, 4)], rows: M.allDrafts(m, TODAY).map((l) => [M.names(l), l.customer || brandOf(l), l.number, stageText(l), l.start, l.end, lateOf(l) || '', l.currency, l.fixedRate || '']), total: [] };
  if (id === 'roll') return { cols: [s.unit, s.tenant, s.lease, s.leaseStage, s.status, s.start, s.end, N(s.area, 1), s.leaseCur, s.fxCol, C(s.rent), C(s.service), N(`${s.rate} (${unit()})`, 2)], rows: on.map(({ u, state, lease: l }) => [l?.by[u.code], u, state, l]).map(([own, u, state, l]) => [M.short(u.code), l?.customer || '', l?.number || '', l ? stageText(l) : '', s.state[state], l?.start || '', l?.end || '', u.size, l?.currency || '', l ? (l.fixedRate ? `${s.fxFixedTag} (${num(l.fixedRate, 4)})` : (l.rateType || 'Corporate')) : '', l ? Math.round(own.rent) : '', l ? Math.round(own.service) : '', l ? two(own.perMeter) : '']), total: [7, 10, 11] };
  if (id === 'late' && (m.rates.length || m.leases.some((l) => l.fixedRate))) return { cols: [s.unit, s.tenant, s.lease, s.type, s.payStatus, s.due, N(s.lateDays), N(s.inOwn), s.payCur, N(s.fxCol, 4), s.fxDate, N(s.cur.USD, 2), N(s.cur.EGP)], rows: m.leases.flatMap((l) => l.items.filter((i) => i.due <= TODAY && !M.isBilled(i)).map((i) => [M.names(l), l.customer, l.number, s.kind[M.kind(i)], s.pay[M.payState(i, TODAY)], i.due, M.daysBetween(i.due, TODAY), i.own.amount, i.own.currency, i.fx?.rate ?? '', i.fx?.fixed ? s.fxFixedShort : (i.fx?.date ?? ''), into(i, 'USD'), into(i, 'EGP')])).sort((a, b) => b[6] - a[6]), total: [11, 12] };
  if (id === 'late') return { cols: [s.unit, s.tenant, s.lease, s.type, s.payStatus, s.due, N(s.lateDays), N(s.amount)], rows: m.leases.flatMap((l) => l.items.filter((i) => i.due <= TODAY && !M.isBilled(i)).map((i) => [M.names(l), l.customer, l.number, s.kind[M.kind(i)], s.pay[M.payState(i, TODAY)], i.due, M.daysBetween(i.due, TODAY), i.amount])).sort((a, b) => b[6] - a[6]), total: [7] };
  if (id === 'ends') return { cols: [s.unit, s.tenant, s.lease, s.end, N(s.left), N(s.ago), C(s.rent)], rows: on.filter((x) => x.lease).sort((a, b) => a.lease.end.localeCompare(b.lease.end)).map((x) => { const left = M.daysBetween(TODAY, x.lease.end); return [M.short(x.u.code), x.lease.customer, x.lease.number, x.lease.end, left < 0 ? '' : left, left < 0 ? -left : '', Math.round(x.lease.by[x.u.code].rent)]; }), total: [6] };
  if (id === 'empty') return { cols: [s.unit, s.status, N(s.area, 1), C(s.estYear)], rows: on.filter((x) => x.state === 'vacant' || x.state === 'expired').map((x) => [M.short(x.u.code), s.state[x.state], x.u.size, Math.round(x.u.size * M.avgRate(m) * 12)]), total: [2, 3] };
  return { cols: [s.check, s.level, N(s.count), C(s.amount), s.where], rows: M.checks(m, TODAY, mapInfo?.units).filter((c) => c.count).map((c) => [s.checksT[c.id], s.levels[c.level], c.count, c.amount ? Math.round(c.amount) : '', c.refs.join(' ')]), total: [] };
}
const redMark = () => { const i = icon('alarm'); i.classList.add('red'); return i; };
function drawReports() {
  const s = t(), r = reportRows(S.report), name = (c) => c.key || c, tot = r.total.length && r.rows.length ? r.cols.map((c, i) => i === 0 ? s.total : r.total.includes(i) ? r.rows.reduce((a, x) => a + (Number(x[i]) || 0), 0) : '') : null;
  const td = (v, i, row) => {
    if (v === '') return h('td', { class: r.cols[i].n ? 'n' : '' }, '');
    if (r.cols[i].n) return h('td', { class: 'n' }, ltr(num(v, r.cols[i].d)));
    if (i === 1 && row && ['roll', 'late', 'drafts', 'ends'].includes(S.report)) {
      const l = [...S.m.leases, ...S.m.drafts, ...S.m.homeless].find((x) => x.number === row[2]), lg = logoOf(l);
      if (lg) return h('td', {}, h('span', { class: 'tbl-brand' }, logoImg(lg, v, 'brand-img xs'), v));
    }
    return h('td', {}, /^[\d\- A-Z+_]+$/.test(v) ? ltr(v) : v);
  };
  const save = () => { const url = URL.createObjectURL(new Blob([M.csv(r.cols.map(name), r.rows)], { type: 'text/csv' })), a = h('a', { href: url, download: `mall-${S.report}-${TODAY}.csv` }); a.click(); setTimeout(() => URL.revokeObjectURL(url), 2000); };
  $('#main').className = 'reports-tab'; $('#main').replaceChildren(h('nav', { class: 'list' }, ...Object.entries(s.r).map(([k, v]) => h('button', { type: 'button', 'aria-current': S.report === k ? 'true' : null, onclick: () => { S.report = k; drawReports(); } }, v, k === 'drafts' && M.lateDrafts(S.m, TODAY).length ? redMark() : '', h('b', {}, String(reportRows(k).rows.length))))),
    h('section', { class: 'panel' }, h('div', { class: 'panel-head' }, h('h2', {}, s.r[S.report]), h('span', {}, `${s.asOf} ${day(TODAY)}`), r.rows.length > 0 && h('button', { type: 'button', onclick: save }, s.export)),
      r.rows.length ? h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, ...r.cols.map((c) => h('th', { class: c.n ? 'n' : '' }, name(c))))), h('tbody', {}, ...r.rows.map((x) => h('tr', { class: S.report === 'drafts' && x[6] ? 'bad-row' : null }, ...x.map((v, i) => td(v, i, x))))), tot && h('tfoot', {}, h('tr', {}, ...tot.map((v, i) => td(v, i)))))) : h('p', { class: 'empty' }, s.noRows)));
}

// ---- map setup: load the real drawing and link each shop to its unit ----
function setup() {
  stop(); const s = t(), codes = S.m.units.map((u) => u.code); let svg = mapFile, links = { ...mapInfo.units }, active = null, stage;
  const msg = h('p', { class: 'msg', role: 'status' }, s.s.hint), name = h('input', { type: 'text', value: mapInfo.name || '', 'aria-label': s.s.name }), demo = h('input', { type: 'checkbox', checked: !!mapInfo.demo }), list = h('ul', { class: 'codes' }), host = h('div', { class: 'floor-host' });
  const show = () => {
    host.replaceChildren(document.importNode(svg, true)); stage = host.firstElementChild; stage.classList.add('floor', 'setup');
    stage.querySelectorAll(SHAPES).forEach((e) => { if (e.closest('defs,clipPath,mask,pattern,symbol')) return; e.addEventListener('click', (ev) => { ev.stopPropagation(); active = e.id; paint(); }); }); panZoom(stage, undefined, floorBox(stage)); paint();
  };
  const paint = () => {
    const back = new Map(Object.entries(links).map(([c, id]) => [id, c]));
    stage.querySelectorAll(SHAPES).forEach((e) => { e.classList.toggle('linked', back.has(e.id)); e.classList.toggle('active', e.id === active); });
    list.replaceChildren(...codes.map((c) => h('li', {}, h('button', { type: 'button', 'aria-pressed': String(links[c] === active && !!active), onclick: () => { if (!active) { active = links[c] || null; return paint(); } for (const k in links) if (links[k] === active) delete links[k]; links[c] = active; active = null; paint(); } }, h('b', {}, ltr(M.short(c))), h('span', {}, links[c] ? s.s.linked : s.s.free)), links[c] ? h('button', { type: 'button', class: 'quiet', onclick: () => { delete links[c]; paint(); } }, s.s.drop) : '')));
  };
  const load = async (e) => { const f = e.target.files[0]; if (!f) return; const c = cleanSvg(await f.text()); if (!c) { msg.textContent = s.s.bad; return; } svg = c; links = {}; active = null; show(); links = autoLink(stage, codes); msg.textContent = `${s.s.auto(Object.keys(links).length, codes.length)} ${s.s.hint}`; paint(); };
  const save = async () => {
    try { const res = await fetch('/api/map', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: name.value, demo: demo.checked, mapping: links, svg: new XMLSerializer().serializeToString(svg) }) }); if (!res.ok) throw 0; }
    catch { msg.textContent = s.s.failed; return; }
    mapFile = svg; mapInfo = { name: name.value, schematic: false, demo: demo.checked, units: links }; dlg.close(); toast(s.s.saved); draw();
  };
  const dlg = h('dialog', { class: 'setup-box', onclose: () => dlg.remove() }, h('div', { class: 'panel-head' }, h('h2', {}, s.s.title), h('label', { class: 'file' }, s.s.file, h('input', { type: 'file', accept: '.svg,image/svg+xml', onchange: load })), h('label', {}, s.s.name + ' ', name), h('label', {}, demo, ' ' + s.s.demo), h('button', { type: 'button', onclick: save }, s.s.save), h('button', { type: 'button', class: 'quiet', onclick: () => dlg.close() }, s.s.cancel)), msg, h('div', { class: 'setup-body' }, host, list));
  document.body.append(dlg); dlg.showModal(); show();
}

// ---- data ----
function toast(text) { const e = h('p', {}, text); $('#toasts').append(e); setTimeout(() => e.remove(), 9000); }
// On the published page the sign-in is a sealed ticket from the cloud worker. It stays in this tab only and ends after four hours.
const ticket = { get: () => API && sessionStorage.getItem('ticket'), set: (v) => v ? sessionStorage.setItem('ticket', v) : sessionStorage.removeItem('ticket') };
const ask = (url, o = {}) => fetch(API + url, { cache: 'no-store', signal: AbortSignal.timeout(60000), ...o, headers: { ...o.headers, ...(ticket.get() ? { Authorization: 'Bearer ' + ticket.get() } : {}) } });
async function json(url) { const r = await (S.server === 'sample' ? fetch(url, { cache: 'no-store' }) : ask('/' + url)); if (!r.ok) throw new Error(r.status); return r.json(); }
// The numbers come from Fusion only, and only for a person Fusion let in. One read at a time; an answer that comes after a sign-out is dropped.
async function read(given) {
  if (S.busy && !given) return; const round = S.round; S.busy = true; $('#refresh').disabled = true;
  try {
    let d; if (S.server === 'sample') d = await json('data/sample.json'); else if (given?.units) d = given; else { const r = await ask('/api/data'); if (round !== S.round) return; if (r.status === 401) return signedOut('ended'); d = await r.json(); if (!r.ok) { if (d.why === 'fault') S.lost += 3; throw new Error(d.why); } }          // three faults in a row sign out, so a changed password is not tried for long
    const map = S.m ? null : await Promise.all([json('maps/mapping.json'), (S.server === 'sample' ? fetch('maps/floor.svg') : ask('/maps/floor.svg')).then((r) => { if (!r.ok) throw new Error(r.status); return r.text(); }).then(cleanSvg)]);
    if (round !== S.round) return; if (map) [mapInfo, mapFile] = map;
    const was = S.m, m = M.build(d, S.cur), diff = S.raw && d.mode === 'live' ? M.changes(S.m, m) : [], first = !S.m; S.raw = d; S.m = m; S.lost = 0;
    for (const c of diff) { const of = [...m.leases, ...m.drafts, ...was.leases].find((l) => l.number === c.lease); for (const u of of?.units || []) S.flash.add(u); toast(t().change[c.id]({ ...c, short: of ? iso(M.names(of)) : '', text: c.id === 'newEnd' ? day(c.value) : c.id === 'rate' ? `${num(c.value, 4)} (${day(c.date)})` : `${cash(c.value || 0)} ${t().cur[c.currency] || ''}` })); }
    if (first || diff.length || S.tab !== 'map') draw(); else { frame(); if (!S.playing) syncMap(); }
  } catch { if (round !== S.round) return; if (S.m) { if (++S.lost >= 10) return signedOut('unreachable'); frame(); } else { $('#main').className = 'login-tab'; $('#main').replaceChildren(h('div', { class: 'failed' }, h('p', {}, t().error), h('button', { type: 'button', onclick: () => read() }, t().refresh))); } }
  finally { if (round === S.round) { S.busy = false; $('#refresh').disabled = false; } }
}
function signedOut(why) {
  stop(); document.querySelector('dialog')?.close(); Object.assign(S, { raw: null, m: null, user: null, unit: null, lost: 0, tab: 'map', why, busy: false, round: S.round + 1 }); ticket.set(null); sessionStorage.removeItem('user'); $('#refresh').disabled = false; mapFile = mapInfo = floor = null; entered = false; $('#toasts').replaceChildren(); draw();
}
function drawLogin() {
  const s = t().login, old = $('#user')?.value || '', say = (why, text) => { const list = why ? [s[why] || s.fault] : []; if (why === 'fault' && text) list.push(text); if (why === 'refused' && S.tries > 1) list.push(s.careful); msg.replaceChildren(...list.map((x) => h('span', {}, x))); msg.hidden = !list.length; };
  const user = h('input', { id: 'user', name: 'username', type: 'text', autocomplete: 'username', autocapitalize: 'none', spellcheck: 'false', required: true, dir: 'ltr', value: old }), pass = h('input', { id: 'pass', name: 'password', type: 'password', autocomplete: 'current-password', required: true, dir: 'ltr' }), msg = h('p', { class: 'wrong', role: 'alert', hidden: true }), go = h('button', { type: 'submit', class: 'go' }, s.go);
  const eye = h('button', { type: 'button', class: 'quiet', 'aria-pressed': 'false', onclick: () => { const on = pass.type === 'password'; pass.type = on ? 'text' : 'password'; eye.textContent = on ? s.hide : s.show; eye.setAttribute('aria-pressed', String(on)); } }, s.show);
  const send = async (e) => {
    e.preventDefault(); if (go.disabled) return; say(); go.disabled = true; go.textContent = s.wait; user.readOnly = pass.readOnly = true; let why = 'unreachable', text = '';
    try { const r = await ask('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ user: user.value, password: pass.value }) }), b = await r.json(); if (r.ok) { pass.value = ''; Object.assign(S, { user: b.user, tries: 0, why: null }); if (API) { ticket.set(b.ticket); sessionStorage.setItem('user', b.user); } return await read(b.data); } why = b.why; text = b.text; } catch { /* no answer from the local server */ }
    if (why === 'refused') S.tries++; go.disabled = false; go.textContent = s.go; user.readOnly = pass.readOnly = false; pass.value = ''; pass.type = 'password'; eye.textContent = s.show; say(why, text); pass.focus();
  };
  $('#main').className = 'login-tab'; $('#main').replaceChildren(h('form', { class: 'login', onsubmit: send }, h('img', { src: 'logos/citystars.svg', alt: 'Citystars', class: 'login-logo', width: 168, height: 42 }), h('h2', {}, s.title), msg, h('label', { for: 'user' }, s.user), user, h('label', { for: 'pass' }, s.password), h('div', { class: 'secret' }, pass, eye), go));
  say(S.why); S.why = null; (old ? pass : user).focus();
}

$('#lang').onclick = () => { S.lang = S.lang === 'ar' ? 'en' : 'ar'; localStorage.setItem('lang', S.lang); stop(); draw(); };
$('#refresh').onclick = () => read();
let wait; addEventListener('resize', () => { clearTimeout(wait); wait = setTimeout(() => S.m && (S.tab === 'map' ? (floor.nav.refit(), syncMap()) : S.tab === 'billing' ? drawBilling() : 0), 150); });
$('#out').onclick = async () => { if (!API) await ask('/api/logout', { method: 'POST' }).catch(() => {}); signedOut(null); };
const who = API ? { mode: 'live', user: ticket.get() ? sessionStorage.getItem('user') : null } : await fetch('/api/session', { cache: 'no-store' }).then((r) => r.status === 404 ? { mode: 'sample' } : r.json()).catch(() => ({ mode: LOCAL ? 'live' : 'sample' }));       // a web host without the server shows invented data
S.server = who.mode; S.user = who.user;
if (S.server === 'live' && !S.user) draw(); else { frame(); await read(); }
setInterval(() => { if (S.m && S.server === 'live' && !document.hidden && !document.querySelector('dialog')) read(); }, 30000);
